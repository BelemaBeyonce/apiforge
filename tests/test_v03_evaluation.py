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
