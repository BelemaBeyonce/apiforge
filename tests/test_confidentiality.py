import json

import pytest
from limits.storage import MemoryStorage
from limits.strategies import FixedWindowRateLimiter

from app import security

PREFIX = "/api/v1"
SECRET = "CONFIDENTIAL-REFERENCE-927654"


@pytest.fixture(autouse=True)
def limits(monkeypatch):
    monkeypatch.setattr(security, "limiter", FixedWindowRateLimiter(MemoryStorage()))
    monkeypatch.setattr(security, "rate_keys", {})


def participant(client, role="viewer"):
    credentials = {"email": f"{role}@example.com", "password": "SyntheticPassword123!"}
    user = client.post(f"{PREFIX}/auth/register", json=credentials).json()
    client.put(f"{PREFIX}/users/{user['id']}", json={"role": role})
    token = client.post(f"{PREFIX}/auth/login", json=credentials).json()["access_token"]
    return user["id"], {"Authorization": f"Bearer {token}"}


@pytest.mark.parametrize(
    "role,permission,management",
    [
        ("viewer", "reader", False),
        ("viewer", "editor", False),
        ("evaluator", "reader", False),
        ("evaluator", "editor", True),
    ],
)
def test_all_read_surfaces_redact_without_mutating_history(
    client, task_data, monkeypatch, role, permission, management
):
    task_data["expected_outcome"] = SECRET
    task_data["criteria"][0]["reference"] = SECRET
    task_data["criteria"][0]["name"] = SECRET
    task = client.post(f"{PREFIX}/tasks", json=task_data).json()
    evaluation = client.post(
        f"{PREFIX}/tasks/{task['id']}/evaluations", json={"response": "PRIVATE-SUBMISSION stable"}
    ).json()
    # Persist provider text deliberately containing a confidential historical answer.
    from app.config import settings
    from app.main import app
    from app.services.ai import AIFeedback, get_provider

    class EchoProvider:
        def evaluate(self, payload):
            return AIFeedback(
                score=10, summary=SECRET, strengths=[SECRET], weaknesses=[], uncertainty=SECRET
            ), {}

    monkeypatch.setattr(settings, "ai_enabled", True)
    monkeypatch.setattr(settings, "ai_provider", "mock")
    app.dependency_overrides[get_provider] = lambda: EchoProvider()
    try:
        assert (
            client.post(f"{PREFIX}/evaluations/{evaluation['id']}/ai", json={}).status_code == 201
        )
    finally:
        app.dependency_overrides.pop(get_provider)
    user_id, headers = participant(client, role)
    assert (
        client.put(
            f"{PREFIX}/tasks/{task['id']}/access/{user_id}", json={"permission": permission}
        ).status_code
        == 200
    )
    for url in [
        f"/tasks/{task['id']}",
        "/tasks",
        f"/tasks/{task['id']}/evaluations",
        f"/evaluations/{evaluation['id']}",
        f"/evaluations/{evaluation['id']}/compare/{evaluation['id']}",
        f"/evaluations/{evaluation['id']}/ai",
    ]:
        response = client.get(PREFIX + url, headers=headers)
        assert response.status_code == 200, response.text
        assert (SECRET in response.text) is management, url
        if not management:
            assert "PRIVATE-SUBMISSION" not in response.text
    # Owner/admin continue to see the original stored snapshot, not a redacted mutation.
    original = client.get(f"{PREFIX}/evaluations/{evaluation['id']}").json()
    assert original["task_snapshot"]["criteria"][0]["reference"] == SECRET
    assert original["score"] == evaluation["score"]
    assert SECRET in json.dumps(original)
    assert (
        client.delete(
            f"{PREFIX}/tasks/{task['id']}", headers={"If-Match": str(task["revision"])}
        ).status_code
        == 204
    )
    archived = client.get(f"{PREFIX}/tasks/{task['id']}?include_archived=true", headers=headers)
    assert archived.status_code == 200
    assert (SECRET in archived.text) is management


@pytest.mark.parametrize(
    "role,permission", [("viewer", "reader"), ("viewer", "editor"), ("evaluator", "reader")]
)
def test_functional_hidden_cases_redacted_across_history_archive_and_revocation(
    client, task_data, monkeypatch, role, permission
):
    from app.config import settings
    from app.evaluation_contracts import RunnerResult
    from app.services import controlled_evaluation

    monkeypatch.setattr(settings, "functional_enabled", True)
    monkeypatch.setattr(settings, "functional_trusted_local", True)
    monkeypatch.setattr(
        controlled_evaluation,
        "worker_results",
        lambda *_: [
            RunnerResult(status="returned", value=2),
            RunnerResult(status="returned", value=SECRET),
        ],
    )
    body = {
        **task_data,
        "expected_outcome": SECRET,
        "evaluation_mode": "functional",
        "functional_assessment": {
            "function_name": "f",
            "test_cases": [
                {"name": "public", "args": [1], "expected": 2},
                {
                    "name": SECRET,
                    "description": SECRET,
                    "args": [SECRET],
                    "kwargs": {"secret": SECRET},
                    "expected": SECRET,
                    "visibility": "hidden",
                },
            ],
        },
    }
    task = client.post(PREFIX + "/tasks", json=body).json()
    evaluation = client.post(
        f"{PREFIX}/tasks/{task['id']}/evaluations", json={"response": "def f(x): return x"}
    ).json()
    assert evaluation["score"] == 100
    user_id, headers = participant(client, role)
    assert (
        client.put(
            f"{PREFIX}/tasks/{task['id']}/access/{user_id}", json={"permission": permission}
        ).status_code
        == 200
    )
    urls = [
        f"/tasks/{task['id']}",
        "/tasks",
        f"/tasks/{task['id']}/evaluations",
        f"/evaluations/{evaluation['id']}",
        f"/evaluations/{evaluation['id']}/compare/{evaluation['id']}",
    ]
    for url in urls:
        response = client.get(PREFIX + url, headers=headers)
        assert response.status_code == 200, response.text
        assert SECRET not in response.text, url
    viewed = client.get(f"{PREFIX}/evaluations/{evaluation['id']}", headers=headers).json()
    assert viewed["response"] is None
    assert viewed["test_results"][1] == {"visibility": "hidden", "status": "passed", "weight": 1}
    assert (
        client.post(
            f"{PREFIX}/tasks/{task['id']}/evaluations",
            headers=headers,
            json={"response": "def f(x): return x"},
        ).status_code
        == 403
    )
    assert client.delete(f"{PREFIX}/tasks/{task['id']}/access/{user_id}").status_code == 204
    for url in [
        f"/tasks/{task['id']}",
        f"/tasks/{task['id']}/evaluations",
        f"/evaluations/{evaluation['id']}",
    ]:
        assert client.get(PREFIX + url, headers=headers).status_code == 404
    assert (
        client.put(
            f"{PREFIX}/tasks/{task['id']}/access/{user_id}", json={"permission": permission}
        ).status_code
        == 200
    )
    assert (
        client.delete(
            f"{PREFIX}/tasks/{task['id']}", headers={"If-Match": str(task["revision"])}
        ).status_code
        == 204
    )
    archived = client.get(f"{PREFIX}/tasks/{task['id']}?include_archived=true", headers=headers)
    assert archived.status_code == 200 and SECRET not in archived.text
    history = client.get(f"{PREFIX}/evaluations/{evaluation['id']}", headers=headers)
    assert history.status_code == 200 and SECRET not in history.text
    # Stored hidden evidence remains available to its authorized administrator.
    assert SECRET in client.get(f"{PREFIX}/evaluations/{evaluation['id']}").text
