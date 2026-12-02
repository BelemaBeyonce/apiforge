"""Trusted scoring coordinator; the API never imports Docker or executes submissions."""

import httpx
from pydantic import ValidationError

from app.config import settings
from app.evaluation_contracts import CaseInput, FunctionalConfig, RunnerJob, RunnerResult
from app.services.concept_checker import check_concepts
from app.services.syntax_checker import check_syntax


def json_equal(left, right):
    if isinstance(left, bool) or isinstance(right, bool):
        return type(left) is type(right) and left == right
    if isinstance(left, list) and isinstance(right, list):
        return len(left) == len(right) and all(
            json_equal(a, b) for a, b in zip(left, right, strict=True)
        )
    if isinstance(left, dict) and isinstance(right, dict):
        return left.keys() == right.keys() and all(json_equal(left[k], right[k]) for k in left)
    return left == right


def worker_results(code, config):
    job = RunnerJob(
        code=code,
        assignment_type=config.assignment_type,
        function_name=config.function_name,
        cases=[
            CaseInput(**case.model_dump(include={"args", "kwargs", "stdin"}))
            for case in config.test_cases
        ],
        timeout_seconds=config.timeout_seconds,
    )
    try:
        with httpx.Client(trust_env=False, follow_redirects=False) as client:
            with client.stream(
                "POST",
                settings.runner_url + "/evaluate",
                json=job.model_dump(),
                headers={"X-Runner-Key": settings.runner_token.get_secret_value()},
                timeout=120,
            ) as response:
                response.raise_for_status()
                raw = bytearray()
                for chunk in response.iter_bytes():
                    raw.extend(chunk)
                    if len(raw) > 400000:
                        raise ValueError("Worker response budget")
                from pydantic import TypeAdapter

                results = TypeAdapter(list[RunnerResult]).validate_json(raw)
                if len(results) != len(config.test_cases):
                    raise ValueError("Incomplete worker response")
                return results
    except (httpx.HTTPError, ValueError, ValidationError):
        return [
            RunnerResult(status="infrastructure_unavailable", reason="worker_unavailable")
            for _ in config.test_cases
        ]


def evaluate_controlled(code: str, raw_config: dict, python_config: dict | None, hybrid: bool):
    config = FunctionalConfig.model_validate(raw_config)
    syntax = check_syntax(code)
    concepts = (python_config or {}).get("required_concepts", [])
    concept_results = check_concepts(code, concepts)["results"] if syntax["passed"] else {}
    weights = (
        config.scoring.model_dump() if hybrid else {"syntax": 0, "concepts": 0, "functional": 100}
    )
    feedback = [
        {
            "criterion": "Python Syntax",
            "passed": syntax["passed"],
            "earned_weight": int(syntax["passed"]),
            "possible_weight": 1,
            "message": syntax["message"],
            "category": "syntax",
            "reason": "valid_syntax" if syntax["passed"] else "syntax_error",
            "contribution": weights["syntax"] if syntax["passed"] else 0,
        }
    ]
    for concept in concepts:
        passed = concept_results.get(concept, False)
        feedback.append(
            {
                "criterion": f"Concept: {concept}",
                "passed": passed,
                "earned_weight": int(passed),
                "possible_weight": 1,
                "message": (
                    f"Required concept '{concept}' " + ("detected" if passed else "not detected")
                )
                if syntax["passed"]
                else "Not evaluated because syntax is invalid",
                "category": "concepts",
                "reason": ("concept_detected" if passed else "concept_missing")
                if syntax["passed"]
                else "not_evaluated",
                "contribution": weights["concepts"] / len(concepts) if passed else 0,
            }
        )
    results = worker_results(code, config) if syntax["passed"] else None
    cases = []
    for index, case in enumerate(config.test_cases):
        run = results[index] if results else None
        status = run.status if run else "not_evaluated"
        actual = run.value if run and status == "returned" else None
        expected = case.expected
        if status == "returned":
            if config.assignment_type == "script" and config.output_comparison == "strip":
                passed = isinstance(actual, str) and actual.strip() == expected.strip()
            else:
                passed = json_equal(actual, expected)
            status = "passed" if passed else "failed"
        cases.append(
            {
                **case.model_dump(),
                "actual": actual,
                "status": status,
                "reason": run.reason if run else "invalid_syntax",
                "duration_ms": run.duration_ms if run else None,
            }
        )
    unavailable = any(case["status"] == "infrastructure_unavailable" for case in cases)
    functional = round(
        100
        * sum(case["weight"] for case in cases if case["status"] == "passed")
        / sum(case["weight"] for case in cases),
        6,
    )
    components = {
        "syntax": 100 if syntax["passed"] else 0,
        "concepts": 100 * sum(concept_results.values()) / len(concepts) if concepts else 0,
        "functional": None if unavailable else functional,
    }
    score = (
        None
        if unavailable
        else round(sum(components[key] * weight / 100 for key, weight in weights.items()), 2)
    )
    breakdown = {
        "version": 1,
        "weights": weights,
        "scores": components,
        "contributions": {
            key: None if components[key] is None else round(components[key] * weight / 100, 6)
            for key, weight in weights.items()
        },
        "tests_passed": sum(case["status"] == "passed" for case in cases),
        "tests_total": len(cases),
    }
    return (
        score,
        feedback,
        cases,
        breakdown,
        "infrastructure_unavailable" if unavailable else "completed",
    )
