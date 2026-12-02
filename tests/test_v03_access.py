import pytest
from limits.storage import MemoryStorage
from limits.strategies import FixedWindowRateLimiter

from app import security


@pytest.fixture(autouse=True)
def limits(monkeypatch):
    monkeypatch.setattr(security, "limiter", FixedWindowRateLimiter(MemoryStorage()))
    monkeypatch.setattr(security, "rate_keys", {})
    monkeypatch.setattr(security.settings, "auth_rate_limit", 100)


def test_search_listing_and_revocation_authorization(client, task_data):
    task = client.post("/api/v1/tasks", json=task_data).json()
    credentials = {"email": "access-viewer@example.com", "password": "SyntheticAccess123!"}
    viewer = client.post("/api/v1/auth/register", json=credentials).json()
    bearer = client.post("/api/v1/auth/login", json=credentials).json()["access_token"]
    headers = {"Authorization": "Bearer " + bearer}
    assert (
        client.put(
            f"/api/v1/tasks/{task['id']}/access/{viewer['id']}", json={"permission": "reader"}
        ).status_code
        == 200
    )
    page = client.get(f"/api/v1/tasks/{task['id']}/access?limit=1&offset=0").json()
    assert page["total"] == 1
    assert page["items"][0]["permission"] == "reader"
    search = client.get(f"/api/v1/tasks/{task['id']}/eligible-users?search=access-viewer").json()
    assert search["items"][0]["email"] == credentials["email"]
    for path in ["access", "eligible-users?search=access"]:
        assert client.get(f"/api/v1/tasks/{task['id']}/{path}", headers=headers).status_code == 403
    assert client.get(f"/api/v1/tasks/{task['id']}/eligible-users?search=%20%20").status_code == 422
    assert (
        client.put(
            f"/api/v1/users/{viewer['id']}", json={"role": "viewer", "is_active": False}
        ).status_code
        == 200
    )
    assert (
        client.put(
            f"/api/v1/tasks/{task['id']}/access/{viewer['id']}", json={"permission": "editor"}
        ).status_code
        == 409
    )
    assert (
        client.get(f"/api/v1/tasks/{task['id']}/eligible-users?search=access-viewer").json()[
            "total"
        ]
        == 0
    )
