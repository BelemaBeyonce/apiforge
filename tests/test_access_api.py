import pytest
from limits.storage import MemoryStorage
from limits.strategies import FixedWindowRateLimiter

from app import security

PREFIX = "/api/v1"
PASSWORD = "TestPassword123!"


@pytest.fixture(autouse=True)
def isolate_rate_limit(monkeypatch):
    monkeypatch.setattr(
        security,
        "limiter",
        FixedWindowRateLimiter(MemoryStorage()),
    )
    monkeypatch.setattr(security, "rate_keys", {})
    monkeypatch.setattr(security.settings, "auth_rate_limit", 100)


def create_user(client, name, role="evaluator"):
    # These helper identities represent independent clients, not an account switch.
    client.cookies.clear()
    credentials = {
        "email": f"{name}@example.com",
        "password": PASSWORD,
    }

    response = client.post(f"{PREFIX}/auth/register", json=credentials)
    assert response.status_code == 201, response.text
    user = response.json()

    response = client.put(
        f"{PREFIX}/users/{user['id']}",
        json={"role": role, "is_active": True},
    )
    assert response.status_code == 200, response.text

    response = client.post(f"{PREFIX}/auth/login", json=credentials)
    assert response.status_code == 200, response.text

    return {
        "id": user["id"],
        "headers": {"Authorization": (f"Bearer {response.json()['access_token']}")},
    }


def create_task(client, task_data, headers=None):
    response = client.post(
        f"{PREFIX}/tasks",
        json=task_data,
        headers=headers,
    )
    assert response.status_code == 201, response.text
    return response.json()


def grant(client, task, user, permission, headers=None):
    return client.put(
        f"{PREFIX}/tasks/{task['id']}/access/{user['id']}",
        json={"permission": permission},
        headers=headers,
    )


def revoke(client, task, user, headers=None):
    return client.delete(
        f"{PREFIX}/tasks/{task['id']}/access/{user['id']}",
        headers=headers,
    )


def test_admin_grants_reader_access(client, task_data):
    task = create_task(client, task_data)
    reader = create_user(client, "reader", "viewer")

    response = grant(client, task, reader, "reader")

    assert response.status_code == 200
    assert response.json() == {
        "user_id": reader["id"],
        "permission": "reader",
    }

    response = client.get(
        f"{PREFIX}/tasks/{task['id']}",
        headers=reader["headers"],
    )
    assert response.status_code == 200


def test_owner_grants_access(client, task_data):
    owner = create_user(client, "owner")
    reader = create_user(client, "reader", "viewer")

    task = create_task(client, task_data, owner["headers"])

    response = grant(client, task, reader, "reader", owner["headers"])

    assert response.status_code == 200


def test_grant_updates_existing_permission(client, task_data):
    task = create_task(client, task_data)
    user = create_user(client, "editor")

    assert grant(client, task, user, "reader").status_code == 200

    response = grant(client, task, user, "editor")

    assert response.status_code == 200
    assert response.json()["permission"] == "editor"

    response = client.put(
        f"{PREFIX}/tasks/{task['id']}",
        json={
            **task_data,
            "title": "Updated by editor",
            "expected_revision": task["revision"],
        },
        headers=user["headers"],
    )
    assert response.status_code == 200


def test_grant_missing_user(client, task_data):
    task = create_task(client, task_data)

    response = grant(client, task, {"id": 999999}, "reader")

    assert response.status_code == 404
    assert response.json()["error"]["message"] == "User not found"


def test_invalid_permission(client, task_data):
    task = create_task(client, task_data)
    user = create_user(client, "reader")

    response = grant(client, task, user, "admin")

    assert response.status_code == 422


def test_editor_cannot_grant_access(client, task_data):
    owner = create_user(client, "owner")
    editor = create_user(client, "editor")
    outsider = create_user(client, "outsider")

    task = create_task(client, task_data, owner["headers"])

    assert grant(client, task, editor, "editor", owner["headers"]).status_code == 200

    response = grant(client, task, outsider, "reader", editor["headers"])

    assert response.status_code == 403
    assert response.json()["error"]["message"] == ("Only the owner or admin may grant access")


def test_reader_cannot_modify_task(client, task_data):
    task = create_task(client, task_data)
    reader = create_user(client, "reader")

    assert grant(client, task, reader, "reader").status_code == 200

    response = client.put(
        f"{PREFIX}/tasks/{task['id']}",
        json={
            **task_data,
            "expected_revision": task["revision"],
        },
        headers=reader["headers"],
    )

    assert response.status_code == 403


def test_outsider_cannot_view_task(client, task_data):
    task = create_task(client, task_data)
    outsider = create_user(client, "outsider")

    response = client.get(
        f"{PREFIX}/tasks/{task['id']}",
        headers=outsider["headers"],
    )

    assert response.status_code == 404


def test_task_list_respects_visibility(client, task_data):
    owner = create_user(client, "owner")
    outsider = create_user(client, "outsider")

    task = create_task(client, task_data, owner["headers"])

    response = client.get(f"{PREFIX}/tasks", headers=outsider["headers"])

    assert response.status_code == 200
    assert response.json()["total"] == 0

    assert grant(client, task, outsider, "reader").status_code == 200

    response = client.get(f"{PREFIX}/tasks", headers=outsider["headers"])

    assert response.status_code == 200
    assert response.json()["total"] == 1
    assert response.json()["items"][0]["id"] == task["id"]


def test_revoke_removes_access(client, task_data):
    task = create_task(client, task_data)
    user = create_user(client, "reader")

    assert grant(client, task, user, "reader").status_code == 200

    response = revoke(client, task, user)
    assert response.status_code == 204

    response = client.get(
        f"{PREFIX}/tasks/{task['id']}",
        headers=user["headers"],
    )

    assert response.status_code == 404


def test_revoke_nonexistent_access(client, task_data):
    task = create_task(client, task_data)
    user = create_user(client, "reader")

    response = revoke(client, task, user)

    assert response.status_code == 204


def test_owner_can_revoke_access(client, task_data):
    owner = create_user(client, "owner")
    user = create_user(client, "reader")

    task = create_task(client, task_data, owner["headers"])

    assert grant(client, task, user, "reader", owner["headers"]).status_code == 200

    response = revoke(client, task, user, owner["headers"])

    assert response.status_code == 204


def test_editor_cannot_revoke_access(client, task_data):
    owner = create_user(client, "owner")
    editor = create_user(client, "editor")
    reader = create_user(client, "reader")

    task = create_task(client, task_data, owner["headers"])

    assert grant(client, task, editor, "editor").status_code == 200
    assert grant(client, task, reader, "reader").status_code == 200

    response = revoke(client, task, reader, editor["headers"])

    assert response.status_code == 403
    assert response.json()["error"]["message"] == ("Only the owner or admin may revoke access")


def submit(client, task, answer):
    response = client.post(
        f"{PREFIX}/tasks/{task['id']}/evaluations",
        json={"response": answer},
    )

    assert response.status_code == 201, response.text
    return response.json()


def compare(client, left, right, headers=None):
    return client.get(
        f"{PREFIX}/evaluations/{left['id']}/compare/{right['id']}",
        headers=headers,
    )


def test_compare_evaluations_same_task(client, task_data):
    task = create_task(client, task_data)

    left = submit(client, task, "Incorrect answer")
    right = submit(client, task, "Python sorted is stable")

    response = compare(client, left, right)

    assert response.status_code == 200

    result = response.json()

    assert result["left_id"] == left["id"]
    assert result["right_id"] == right["id"]
    assert result["left_score"] == left["score"]
    assert result["right_score"] == right["score"]
    assert result["score_delta"] == round(right["score"] - left["score"], 2)
    assert result["score_delta"] > 0
    assert result["same_task"] is True
    assert result["same_rubric"] is True
    assert result["same_engine"] is True
    assert result["left_feedback"] == left["feedback"]
    assert result["right_feedback"] == right["feedback"]
    assert "warning" in result


def test_compare_different_tasks(client, task_data):
    first = create_task(client, task_data)

    second = create_task(
        client,
        {**task_data, "title": "Another task"},
    )

    left = submit(client, first, "Python sorted is stable")
    right = submit(client, second, "Python sorted is stable")

    response = compare(client, left, right)

    assert response.status_code == 200
    assert response.json()["same_task"] is False
    assert response.json()["same_rubric"] is False


def test_compare_changed_rubric(client, task_data):
    task = create_task(client, task_data)

    left = submit(client, task, "Python sorted is stable")

    response = client.put(
        f"{PREFIX}/tasks/{task['id']}",
        json={
            **task_data,
            "criteria": [{**task_data["criteria"][0], "weight": 1}],
            "expected_revision": task["revision"],
        },
    )

    assert response.status_code == 200, response.text

    right = submit(client, task, "Python sorted is stable")

    response = compare(client, left, right)

    assert response.status_code == 200
    assert response.json()["same_task"] is True
    assert response.json()["same_rubric"] is False


def test_compare_missing_evaluation(client, task_data):
    task = create_task(client, task_data)
    left = submit(client, task, "Python sorted is stable")

    response = compare(client, left, {"id": 999999})

    assert response.status_code == 404


def test_compare_requires_access_to_both_tasks(client, task_data):
    first = create_task(client, task_data)

    second = create_task(
        client,
        {**task_data, "title": "Restricted task"},
    )

    left = submit(client, first, "Python sorted is stable")
    right = submit(client, second, "Python sorted is stable")

    reader = create_user(client, "reader", "viewer")

    assert grant(client, first, reader, "reader").status_code == 200

    response = compare(client, left, right, reader["headers"])

    assert response.status_code == 404
