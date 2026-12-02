"""Private opt-in controlled worker. Run separately; NEVER mount its socket in the API."""

import os
import time
from secrets import compare_digest
from threading import BoundedSemaphore, Event
from typing import Annotated

from fastapi import FastAPI, Header, HTTPException
from pydantic import SecretStr

from app.evaluation_contracts import RunnerJob, RunnerResult
from app.middleware import RequestLimits
from app.services.code_runner import resource_limits_available, run_isolated

app = FastAPI(title="APIForge private controlled worker", docs_url=None, redoc_url=None)
app.add_middleware(RequestLimits, max_bytes=262144)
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


@app.get("/ready")
def ready(key: Annotated[str, Header(alias="X-Runner-Key")] = ""):
    import re
    import subprocess

    token = os.environ.get("RUNNER_TOKEN", "")
    image = os.environ.get("RUNNER_IMAGE", "")
    host = os.environ.get("RUNNER_DOCKER_HOST", "unix:///var/run/docker.sock")
    if (
        os.environ.get("RUNNER_TRUSTED_LOCAL") != "true"
        or len(token) < 32
        or not compare_digest(key, token)
    ):
        raise HTTPException(403, "Worker access required")
    if (
        quarantined.is_set()
        or not re.fullmatch(r"sha256:[a-f0-9]{64}", image)
        or not host.startswith("unix:///")
    ):
        raise HTTPException(503, "Worker unavailable")
    if not resource_limits_available(host):
        raise HTTPException(503, "Worker resource limits are unavailable")
    try:
        result = subprocess.run(
            ["docker", "--host", host, "image", "inspect", image],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=2,
            check=False,
        )
        if result.returncode:
            raise HTTPException(503, "Worker image unavailable")
    except (OSError, subprocess.SubprocessError):
        raise HTTPException(503, "Worker unavailable") from None
    return {"status": "ready", "scope": "controlled_local_only"}
