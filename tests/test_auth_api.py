import pytest
from limits.storage import MemoryStorage
from limits.strategies import FixedWindowRateLimiter

from app import security

PREFIX = "/api/v1"

USER = {
    "email": "newuser@example.com",
    "password": "TestPassword123!",
}


@pytest.fixture(autouse=True)
def isolate_rate_limit(monkeypatch):
    monkeypatch.setattr(
        security,
        "limiter",
        FixedWindowRateLimiter(MemoryStorage()),
    )
    monkeypatch.setattr(security, "rate_keys", {})
    monkeypatch.setattr(security.settings, "auth_rate_limit", 100)


def register(client):
    response = client.post(f"{PREFIX}/auth/register", json=USER)
    assert response.status_code == 201, response.text
    return response.json()


def login(client):
    response = client.post(f"{PREFIX}/auth/login", json=USER)
    assert response.status_code == 200, response.text
    return response.json()["access_token"]


def headers(token):
    return {"Authorization": f"Bearer {token}"}


def test_registration(client):
    user = register(client)
    assert user["email"] == USER["email"]
    assert user["role"] == "viewer"
    assert user["is_active"] is True
    assert "password_hash" not in user


def test_email_normalization(client):
    response = client.post(
        f"{PREFIX}/auth/register",
        json={**USER, "email": USER["email"].upper()},
    )
    assert response.status_code == 201
    assert response.json()["email"] == USER["email"]


def test_duplicate_registration(client):
    register(client)
    response = client.post(f"{PREFIX}/auth/register", json=USER)
    assert response.status_code == 409


@pytest.mark.parametrize(
    "patch",
    [
        {"email": "invalid-email"},
        {"password": "short"},
        {"password": "x" * 129},
        {"role": "admin"},
    ],
)
def test_invalid_registration(client, patch):
    response = client.post(
        f"{PREFIX}/auth/register",
        json={**USER, **patch},
    )
    assert response.status_code == 422


def test_login_and_profile(client):
    user = register(client)
    token = login(client)

    response = client.get(f"{PREFIX}/auth/me", headers=headers(token))
    assert response.status_code == 200
    assert response.json()["id"] == user["id"]


@pytest.mark.parametrize(
    "patch",
    [
        {"password": "WrongPassword123!"},
        {"email": "missing@example.com"},
    ],
)
def test_invalid_login(client, patch):
    register(client)
    response = client.post(
        f"{PREFIX}/auth/login",
        json={**USER, **patch},
    )
    assert response.status_code == 401


def test_unauthenticated_profile(client):
    client.headers.pop("Authorization", None)
    response = client.get(f"{PREFIX}/auth/me")
    assert response.status_code == 401


def test_admin_list_users(client):
    register(client)
    response = client.get(f"{PREFIX}/users")
    assert response.status_code == 200
    assert len(response.json()) == 2
    assert all("password_hash" not in user for user in response.json())


def test_user_pagination(client):
    register(client)
    first = client.get(
        f"{PREFIX}/users",
        params={"limit": 1, "offset": 0},
    )
    second = client.get(
        f"{PREFIX}/users",
        params={"limit": 1, "offset": 1},
    )
    assert first.status_code == 200
    assert second.status_code == 200
    assert first.json()[0]["id"] != second.json()[0]["id"]


def test_viewer_cannot_list_users(client):
    register(client)
    token = login(client)
    response = client.get(f"{PREFIX}/users", headers=headers(token))
    assert response.status_code == 403


def test_viewer_cannot_promote_self(client):
    user = register(client)
    token = login(client)
    response = client.put(
        f"{PREFIX}/users/{user['id']}",
        json={"role": "admin", "is_active": True},
        headers=headers(token),
    )
    assert response.status_code == 403


def test_missing_user(client):
    response = client.put(
        f"{PREFIX}/users/999999",
        json={"role": "viewer", "is_active": True},
    )
    assert response.status_code == 404


@pytest.mark.parametrize(
    "data",
    [
        {"role": "viewer", "is_active": True},
        {"role": "evaluator", "is_active": True},
        {"role": "admin", "is_active": False},
    ],
)
def test_admin_cannot_demote_or_disable_self(client, data):
    admin = client.get(f"{PREFIX}/auth/me").json()
    response = client.put(f"{PREFIX}/users/{admin['id']}", json=data)
    assert response.status_code == 409


def test_role_change_invalidates_token(client):
    user = register(client)
    old_token = login(client)

    response = client.put(
        f"{PREFIX}/users/{user['id']}",
        json={"role": "evaluator", "is_active": True},
    )
    assert response.status_code == 200
    assert response.json()["role"] == "evaluator"

    response = client.get(f"{PREFIX}/auth/me", headers=headers(old_token))
    assert response.status_code == 401

    new_token = login(client)
    response = client.get(f"{PREFIX}/auth/me", headers=headers(new_token))
    assert response.status_code == 200
    assert response.json()["role"] == "evaluator"


def test_disabled_user_cannot_login(client):
    user = register(client)
    token = login(client)

    response = client.put(
        f"{PREFIX}/users/{user['id']}",
        json={"role": "viewer", "is_active": False},
    )
    assert response.status_code == 200

    response = client.post(f"{PREFIX}/auth/login", json=USER)
    assert response.status_code == 401

    response = client.get(f"{PREFIX}/auth/me", headers=headers(token))
    assert response.status_code == 401


def test_login_rate_limit(client, monkeypatch):
    monkeypatch.setattr(security.settings, "auth_rate_limit", 2)

    for _ in range(2):
        response = client.post(f"{PREFIX}/auth/login", json=USER)
        assert response.status_code == 401

    response = client.post(f"{PREFIX}/auth/login", json=USER)
    assert response.status_code == 429
    assert response.headers["Retry-After"] == "60"
