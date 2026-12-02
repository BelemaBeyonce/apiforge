from datetime import UTC, datetime, timedelta

import pytest
from limits.storage import MemoryStorage
from limits.strategies import FixedWindowRateLimiter
from sqlalchemy import select

from app import security
from app.database import get_db
from app.main import app
from app.models import RefreshCredential, SessionFamily
from app.services.sessions import digest

ROOT = "/api/v1"


@pytest.fixture(autouse=True)
def isolate_session_rate_limit(monkeypatch):
    monkeypatch.setattr(security, "limiter", FixedWindowRateLimiter(MemoryStorage()))
    monkeypatch.setattr(security, "rate_keys", {})
    monkeypatch.setattr(security.settings, "auth_rate_limit", 100)


@pytest.fixture
def signed_in(client):
    data = {"email": "session@example.com", "password": "SyntheticSession123!"}
    user = client.post(ROOT + "/auth/register", json=data).json()
    response = client.post(ROOT + "/auth/login", json=data)
    assert response.status_code == 200
    return (
        client,
        user,
        response.json(),
        client.cookies.get("af_csrf"),
        client.cookies.get("af_refresh"),
    )


def edit_session(callback):
    generator = app.dependency_overrides[get_db]()
    db = next(generator)
    try:
        callback(db)
        db.commit()
    finally:
        generator.close()


def test_refresh_restores_without_persistent_bearer(signed_in):
    client, _, token, csrf, raw = signed_in
    assert token["expires_in"] <= 300
    response = client.post(ROOT + "/auth/refresh", headers={"X-CSRF-Token": csrf})
    assert response.status_code == 200
    assert client.cookies.get("af_refresh") != raw
    assert (
        client.get(
            ROOT + "/auth/me",
            headers={"Authorization": "Bearer " + response.json()["access_token"]},
        ).status_code
        == 200
    )
    assert response.headers["Cache-Control"] == "no-store"
    assert any(
        "HttpOnly" in value
        for value in response.headers.get_list("set-cookie")
        if "af_refresh" in value
    )
    edit_session(
        lambda db: (
            (db.get(RefreshCredential, digest(raw)) is not None)
            or pytest.fail("Hashed token missing")
        )
    )


@pytest.mark.parametrize(
    "headers",
    [{}, {"X-CSRF-Token": "incorrect"}, {"Origin": "https://evil.example"}, {"Origin": "null"}],
)
def test_refresh_csrf_and_origin(signed_in, headers):
    client, _, _, csrf, _ = signed_in
    if "Origin" in headers:
        headers = {**headers, "X-CSRF-Token": csrf}
    assert client.post(ROOT + "/auth/refresh", headers=headers).status_code == 403


def test_logout_revokes_access_and_refresh(signed_in):
    client, _, token, csrf, _ = signed_in
    assert client.post(ROOT + "/auth/logout", headers={"X-CSRF-Token": csrf}).status_code == 204
    assert (
        client.get(
            ROOT + "/auth/me", headers={"Authorization": "Bearer " + token["access_token"]}
        ).status_code
        == 401
    )
    assert client.post(ROOT + "/auth/refresh", headers={"X-CSRF-Token": csrf}).status_code == 401
    assert client.cookies.get("af_refresh") is None


def test_role_change_and_disable_invalidate_refresh(signed_in):
    client, user, _, csrf, _ = signed_in
    assert (
        client.put(
            ROOT + f"/users/{user['id']}", json={"role": "evaluator", "is_active": False}
        ).status_code
        == 200
    )
    assert client.post(ROOT + "/auth/refresh", headers={"X-CSRF-Token": csrf}).status_code == 401


def test_expired_family(signed_in):
    client, _, token, csrf, _ = signed_in
    edit_session(
        lambda db: setattr(
            db.scalar(select(SessionFamily)), "expires_at", datetime.now(UTC) - timedelta(seconds=1)
        )
    )
    assert client.post(ROOT + "/auth/refresh", headers={"X-CSRF-Token": csrf}).status_code == 401
    assert (
        client.get(
            ROOT + "/auth/me", headers={"Authorization": "Bearer " + token["access_token"]}
        ).status_code
        == 401
    )


def test_concurrent_refresh_then_replay(signed_in):
    client, _, _, csrf, raw = signed_in
    first = client.post(ROOT + "/auth/refresh", headers={"X-CSRF-Token": csrf})
    assert first.status_code == 200
    stale_headers = {"X-CSRF-Token": csrf, "Cookie": f"af_refresh={raw}; af_csrf={csrf}"}
    race = client.post(ROOT + "/auth/refresh", headers=stale_headers)
    assert race.status_code == 409
    assert "set-cookie" not in race.headers
    edit_session(
        lambda db: setattr(
            db.get(RefreshCredential, digest(raw)),
            "used_at",
            datetime.now(UTC) - timedelta(seconds=3),
        )
    )
    assert client.post(ROOT + "/auth/refresh", headers=stale_headers).status_code == 401
    assert (
        client.get(
            ROOT + "/auth/me", headers={"Authorization": "Bearer " + first.json()["access_token"]}
        ).status_code
        == 401
    )


def test_rejected_login_origin_does_not_set_session(client):
    data = {"email": "origin@example.com", "password": "SyntheticSession123!"}
    client.post(ROOT + "/auth/register", json=data)
    response = client.post(
        ROOT + "/auth/login", json=data, headers={"Origin": "https://evil.example"}
    )
    assert response.status_code == 403
    assert "set-cookie" not in response.headers


def test_unknown_refresh_and_idempotent_logout(client):
    assert (
        client.post(ROOT + "/auth/refresh", headers={"Cookie": "af_refresh=unknown"}).status_code
        == 401
    )
    assert client.post(ROOT + "/auth/logout").status_code == 204


def test_production_cookie_security_attributes(monkeypatch):
    from fastapi import Response

    from app.config import settings
    from app.services.sessions import clear_cookies, cookies

    monkeypatch.setattr(settings, "environment", "production")
    response = Response()
    cookies(response, "synthetic-refresh", "synthetic-csrf", datetime.now(UTC) + timedelta(days=1))
    refresh = [
        value for value in response.headers.getlist("set-cookie") if "__Host-af_refresh" in value
    ][0]
    assert (
        "HttpOnly" in refresh
        and "Secure" in refresh
        and "SameSite=strict" in refresh
        and "Path=/" in refresh
    )
    assert "Domain=" not in refresh
    clear_cookies(response)
    assert any(
        "Max-Age=0" in value and "__Host-af_refresh" in value
        for value in response.headers.getlist("set-cookie")
    )


def test_switching_browser_accounts_revokes_previous_family(signed_in):
    client, _, previous, _, _ = signed_in
    data = {"email": "other-session@example.com", "password": "AnotherSynthetic123!"}
    new_user = client.post(ROOT + "/auth/register", json=data).json()
    current = client.post(ROOT + "/auth/login", json=data)
    assert current.status_code == 200
    assert (
        client.get(
            ROOT + "/auth/me", headers={"Authorization": "Bearer " + previous["access_token"]}
        ).status_code
        == 401
    )
    assert (
        client.get(
            ROOT + "/auth/me", headers={"Authorization": "Bearer " + current.json()["access_token"]}
        ).json()["id"]
        == new_user["id"]
    )
