import pytest
from pydantic import ValidationError

from app.evaluation_contracts import FunctionalConfig, RunnerResult
from app.services import controlled_evaluation as service


def config():
    return {
        "function_name": "answer",
        "test_cases": [
            {"name": "one", "args": [1], "expected": 2},
            {"name": "two", "args": [2], "expected": 4},
        ],
    }


@pytest.mark.parametrize(
    "change",
    [
        {"function_name": "not valid"},
        {"function_name": "class"},
        {"test_cases": []},
        {"timeout_seconds": 10},
        {"test_cases": [{"name": "x", "expected": float("nan")}]},
        {"test_cases": [{"name": "x", "expected": 1, "weight": 0}]},
        {"test_cases": [{"name": "same", "expected": 1}, {"name": "same", "expected": 2}]},
        {"assignment_type": "script", "test_cases": [{"name": "x", "expected": 1}]},
        {"scoring": {"syntax": 50, "concepts": 50, "functional": 50}},
        {"test_cases": [{"name": "x", "expected": "x" * 17000}]},
    ],
)
def test_invalid_contract(change):
    with pytest.raises(ValidationError):
        FunctionalConfig.model_validate({**config(), **change})


def test_json_numeric_boolean_integrity():
    assert service.json_equal({"a": [1, 2]}, {"a": [1.0, 2]})
    assert not service.json_equal(True, 1)
    assert not service.json_equal([True], [1])
    assert not service.json_equal({"value": True}, {"value": 1})


@pytest.mark.parametrize("hybrid,expected", [(False, 50), (True, 70)])
def test_hybrid_weighting(monkeypatch, hybrid, expected):
    monkeypatch.setattr(
        service,
        "worker_results",
        lambda *_: [
            RunnerResult(status="returned", value=2),
            RunnerResult(status="returned", value=9),
        ],
    )
    score, _, results, breakdown, status = service.evaluate_controlled(
        "def answer(x): return x*2", config(), {"required_concepts": ["functions"]}, hybrid
    )
    assert score == expected
    assert status == "completed"
    assert breakdown["tests_passed"] == 1
    assert results[1]["status"] == "failed"
    assert round(sum(breakdown["contributions"].values()), 2) == score


def test_infrastructure_has_no_score(monkeypatch):
    monkeypatch.setattr(
        service,
        "worker_results",
        lambda *_: [
            RunnerResult(status="infrastructure_unavailable"),
            RunnerResult(status="infrastructure_unavailable"),
        ],
    )
    score, _, _, breakdown, status = service.evaluate_controlled(
        "def answer(x): return x", config(), None, False
    )
    assert score is None and status == "infrastructure_unavailable"
    assert breakdown["scores"]["functional"] is None


def test_syntax_prevents_execution(monkeypatch):
    def forbidden(*_):
        pytest.fail("Must not execute invalid syntax")

    monkeypatch.setattr(service, "worker_results", forbidden)
    score, feedback, results, _, status = service.evaluate_controlled(
        "def broken(:", config(), {"required_concepts": ["functions"]}, True
    )
    assert score == 0
    assert feedback[1]["reason"] == "not_evaluated"
    assert all(case["status"] == "not_evaluated" for case in results)
    assert status == "completed"


def test_disabled_functional_api_and_capabilities(client, task_data):
    body = {**task_data, "evaluation_mode": "functional", "functional_assessment": config()}
    task = client.post("/api/v1/tasks", json=body)
    assert task.status_code == 201, task.text
    result = client.post(
        f"/api/v1/tasks/{task.json()['id']}/evaluations",
        json={"response": "def answer(x): return x"},
    )
    assert result.status_code == 503
    assert client.get("/api/v1/capabilities").json()["functional_execution"] is False


@pytest.mark.parametrize("unavailable", [False, True])
def test_api_private_worker_transport_score_and_hidden_result_projection(
    client, task_data, monkeypatch, unavailable
):
    import httpx
    from pydantic import SecretStr

    from app.config import settings

    monkeypatch.setattr(settings, "functional_enabled", True)
    monkeypatch.setattr(settings, "functional_trusted_local", True)
    monkeypatch.setattr(settings, "runner_token", SecretStr("w" * 40))
    original = httpx.Client

    def handler(request):
        if request.url.path == "/ready":
            return httpx.Response(200, json={"status": "ready"})
        import json

        body = json.loads(request.content)
        assert all("expected" not in case for case in body["cases"])
        if unavailable:
            return httpx.Response(503)
        return httpx.Response(
            200,
            json=[
                {"status": "returned", "value": case["args"][0], "reason": "returned"}
                for case in body["cases"]
            ],
        )

    transport = httpx.MockTransport(handler)
    monkeypatch.setattr(httpx, "Client", lambda **kwargs: original(transport=transport, **kwargs))
    assert client.get("/api/v1/capabilities").json()["functional_execution"] is True
    body = {
        **task_data,
        "evaluation_mode": "functional",
        "functional_assessment": {
            "function_name": "f",
            "test_cases": [
                {"name": "public", "args": [1], "expected": 2},
                {
                    "name": "private",
                    "description": "HIDDEN-DESCRIPTION",
                    "args": [3],
                    "expected": 3,
                    "visibility": "hidden",
                },
            ],
        },
    }
    task = client.post("/api/v1/tasks", json=body).json()
    response = client.post(
        f"/api/v1/tasks/{task['id']}/evaluations", json={"response": "def f(x): return x"}
    )
    assert response.status_code == 201, response.text
    result = response.json()
    assert result["score"] == (None if unavailable else 50)
    assert result["status"] == ("infrastructure_unavailable" if unavailable else "completed")
    if unavailable:
        assert client.post(f"/api/v1/evaluations/{result['id']}/ai", json={}).status_code == 409
    else:
        from app.services.presentation import public_snapshot

        snapshot = public_snapshot(result["task_snapshot"])
        assert "HIDDEN-DESCRIPTION" not in str(snapshot)
        assert len(snapshot["functional_assessment"]["test_cases"]) == 1
