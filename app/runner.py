"""Private opt-in controlled worker. Run separately; NEVER mount its socket in the API."""

import os
import time
from secrets import compare_digest
from threading import BoundedSemaphore, Event
from typing import Annotated

from fastapi import FastAPI, Header, HTTPException
from pydantic import SecretStr

from app.evaluation_contracts import RunnerJob, RunnerResult
from app.services.code_runner import run_isolated

app = FastAPI(title="APIForge private controlled worker", docs_url=None, redoc_url=None)
slots = BoundedSemaphore(2)
quarantined = Event()


@app.post("/evaluate", response_model=list[RunnerResult])
def evaluate(job: RunnerJob, key: Annotated[str, Header(alias="X-Runner-Key")] = ""):
    configured = SecretStr(os.environ.get("RUNNER_TOKEN", ""))
    if os.environ.get("RUNNER_TRUSTED_LOCAL") != "true" or len(configured.get_secret_value()) < 32:
        raise HTTPException(503, "Worker disabled")
    if not compare_digest(key, configured.get_secret_value()):
        raise HTTPException(403, "Unauthorized")
    if quarantined.is_set():
        raise HTTPException(503, "Worker requires operator recovery")
    if not slots.acquire(blocking=False):
        raise HTTPException(429, "Worker busy")
    try:
        results = []
        started = time.monotonic()
        for index, case in enumerate(job.cases):
            if time.monotonic() - started > 90:
                results.extend(
                    {"status": "infrastructure_unavailable", "reason": "worker_budget"}
                    for _ in job.cases[index:]
                )
                break
            result = run_isolated(
                {
                    **case.model_dump(),
                    "code": job.code,
                    "assignment_type": job.assignment_type,
                    "function_name": job.function_name,
                },
                timeout=job.timeout_seconds,
                image=os.environ.get("RUNNER_IMAGE", ""),
                docker_host=os.environ.get("RUNNER_DOCKER_HOST", "unix:///var/run/docker.sock"),
            )
            results.append(result)
            if result["reason"] == "cleanup_failed":
                quarantined.set()
            if result["status"] == "infrastructure_unavailable":
                results.extend(
                    {"status": "infrastructure_unavailable", "reason": "worker_unavailable"}
                    for _ in job.cases[index + 1 :]
                )
                break
        return results
    finally:
        slots.release()
