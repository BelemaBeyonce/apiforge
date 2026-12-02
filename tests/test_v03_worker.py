import pytest
from fastapi.testclient import TestClient

from app import runner
from app.evaluation_contracts import CaseInput, RunnerJob, bounded_json
from app.services import controlled_evaluation as coordinator


@pytest.fixture
def worker(monkeypatch):
    monkeypatch.setenv("RUNNER_TRUSTED_LOCAL", "true")
    monkeypatch.setenv("RUNNER_TOKEN", "w" * 40)
    runner.quarantined.clear()
    with TestClient(runner.app) as client:
        yield client
    runner.quarantined.clear()


def job():
    return {
        "code": "def f(): return 1",
        "assignment_type": "function",
        "function_name": "f",
        "cases": [{}],
        "timeout_seconds": 1,
    }


def test_worker_auth_disabled_and_job_validation(worker, monkeypatch):
    assert worker.post("/evaluate", json=job()).status_code == 403
    monkeypatch.setenv("RUNNER_TRUSTED_LOCAL", "false")
    assert (
        worker.post("/evaluate", json=job(), headers={"X-Runner-Key": "w" * 40}).status_code == 503
    )
    with pytest.raises(ValueError):
        RunnerJob.model_validate({**job(), "function_name": "not valid"})
    with pytest.raises(ValueError):
        bounded_json(float("inf"))
    value = []
    for _ in range(14):
        value = [value]
    with pytest.raises(ValueError):
        bounded_json(value)
    assert CaseInput().args == []


def test_private_worker_does_not_receive_expected_values(worker, monkeypatch):
    captured = []
    monkeypatch.setattr(
        runner,
        "run_isolated",
        lambda request, **kwargs: (
            captured.append(request) or {"status": "returned", "value": 1, "reason": "returned"}
        ),
    )
    response = worker.post("/evaluate", json=job(), headers={"X-Runner-Key": "w" * 40})
    assert response.status_code == 200
    assert response.json()[0]["value"] == 1
    assert "expected" not in captured[0]
    invalid = {**job(), "cases": [{"expected": "secret"}]}
    assert (
        worker.post("/evaluate", json=invalid, headers={"X-Runner-Key": "w" * 40}).status_code
        == 422
    )


def test_cleanup_failure_quarantines_worker(worker, monkeypatch):
    monkeypatch.setattr(
        runner,
        "run_isolated",
        lambda *a, **k: {"status": "infrastructure_unavailable", "reason": "cleanup_failed"},
    )
    response = worker.post("/evaluate", json=job(), headers={"X-Runner-Key": "w" * 40})
    assert response.status_code == 200
    assert response.json()[0]["status"] == "infrastructure_unavailable"
    assert (
        worker.post("/evaluate", json=job(), headers={"X-Runner-Key": "w" * 40}).status_code == 503
    )


def test_worker_concurrency_limit(worker):
    runner.slots.acquire()
    runner.slots.acquire()
    try:
        assert (
            worker.post("/evaluate", json=job(), headers={"X-Runner-Key": "w" * 40}).status_code
            == 429
        )
    finally:
        runner.slots.release()
        runner.slots.release()


def test_transport_fail_closed_does_not_return_zero(monkeypatch):
    from app.config import settings
    from app.evaluation_contracts import FunctionalConfig

    monkeypatch.setattr(settings, "runner_token", __import__("pydantic").SecretStr("w" * 40))
    monkeypatch.setattr(settings, "runner_url", "http://127.0.0.1:1")
    results = coordinator.worker_results(
        "def f(): return 1",
        FunctionalConfig(function_name="f", test_cases=[{"name": "one", "expected": 1}]),
    )
    assert results[0].status == "infrastructure_unavailable"
    assert results[0].value is None
