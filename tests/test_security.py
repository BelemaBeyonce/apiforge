from datetime import UTC, datetime, timedelta
from unittest.mock import Mock

import jwt
import pytest
from fastapi import HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials
from limits.storage import MemoryStorage
from limits.strategies import FixedWindowRateLimiter
from sqlalchemy.orm import Session

from app import security
from app.database import Base, build_engine
from app.models import User


@pytest.fixture
def user_context(tmp_path):
    engine = build_engine(f"sqlite:///{tmp_path / 'security.db'}")
    Base.metadata.create_all(engine)

    try:
        with Session(engine, expire_on_commit=False) as db:
            user = User(
                email="security@example.com",
                password_hash=security.hash_password("SecurePassword123!"),
                role="admin",
                is_active=True,
            )

            db.add(user)
            db.commit()
            db.refresh(user)

            yield db, user
    finally:
        engine.dispose()


def credentials(token):
    return HTTPAuthorizationCredentials(
        scheme="Bearer",
        credentials=token,
    )


def token_payload(user):
    now = datetime.now(UTC)

    return {
        "sub": str(user.id),
        "exp": now + timedelta(minutes=30),
        "iat": now,
        "iss": "apiforge",
        "aud": "apiforge-api",
        "jti": "test-token-id",
        "ver": user.token_version,
    }


def encode_token(payload):
    return jwt.encode(
        payload,
        security.settings.jwt_secret.get_secret_value(),
        algorithm="HS256",
    )


def test_password_hashing():
    password = "SecurePassword123!"
    encoded = security.hash_password(password)

    assert encoded != password
    assert encoded.startswith("$argon2")
    assert security.verify_password(encoded, password)


def test_password_hashes_use_unique_salts():
    password = "SecurePassword123!"

    first = security.hash_password(password)
    second = security.hash_password(password)

    assert first != second
    assert security.verify_password(first, password)
    assert security.verify_password(second, password)


def test_incorrect_password():
    encoded = security.hash_password("SecurePassword123!")

    assert security.verify_password(encoded, "IncorrectPassword123!") is False


def test_invalid_password_hash():
    assert (
        security.verify_password(
            "not-a-valid-hash",
            "SecurePassword123!",
        )
        is False
    )


def test_issue_token(user_context):
    _, user = user_context

    token = security.issue_token(user)

    payload = jwt.decode(
        token,
        security.settings.jwt_secret.get_secret_value(),
        algorithms=["HS256"],
        issuer="apiforge",
        audience="apiforge-api",
    )

    assert payload["sub"] == str(user.id)
    assert payload["ver"] == user.token_version
    assert payload["iss"] == "apiforge"
    assert payload["aud"] == "apiforge-api"
    assert payload["exp"] > payload["iat"]
    assert payload["jti"]


def test_tokens_have_unique_identifiers(user_context):
    _, user = user_context

    first = security.issue_token(user)
    second = security.issue_token(user)

    assert first != second


def test_current_user_valid_token(user_context):
    db, user = user_context

    result = security.current_user(
        credentials(security.issue_token(user)),
        db,
    )

    assert result.id == user.id
    assert result.email == user.email


def test_missing_credentials(user_context):
    db, _ = user_context

    with pytest.raises(HTTPException) as exc:
        security.current_user(None, db)

    assert exc.value.status_code == 401
    assert exc.value.headers["WWW-Authenticate"] == "Bearer"


def test_malformed_token(user_context):
    db, _ = user_context

    with pytest.raises(HTTPException) as exc:
        security.current_user(
            credentials("invalid-token"),
            db,
        )

    assert exc.value.status_code == 401


def test_expired_token(user_context):
    db, user = user_context

    payload = token_payload(user)
    payload["exp"] = datetime.now(UTC) - timedelta(minutes=1)

    with pytest.raises(HTTPException) as exc:
        security.current_user(
            credentials(encode_token(payload)),
            db,
        )

    assert exc.value.status_code == 401


def test_token_signed_with_wrong_secret(user_context):
    db, user = user_context

    token = jwt.encode(
        token_payload(user),
        "incorrect-test-secret-" * 3,
        algorithm="HS256",
    )

    with pytest.raises(HTTPException) as exc:
        security.current_user(credentials(token), db)

    assert exc.value.status_code == 401


@pytest.mark.parametrize(
    "field,value",
    [
        ("iss", "wrong-issuer"),
        ("aud", "wrong-audience"),
        ("sub", "not-a-number"),
    ],
)
def test_invalid_token_claims(user_context, field, value):
    db, user = user_context

    payload = token_payload(user)
    payload[field] = value

    with pytest.raises(HTTPException) as exc:
        security.current_user(
            credentials(encode_token(payload)),
            db,
        )

    assert exc.value.status_code == 401


@pytest.mark.parametrize(
    "claim",
    ["sub", "exp", "iat", "jti", "ver"],
)
def test_missing_required_claim(user_context, claim):
    db, user = user_context

    payload = token_payload(user)
    del payload[claim]

    with pytest.raises(HTTPException) as exc:
        security.current_user(
            credentials(encode_token(payload)),
            db,
        )

    assert exc.value.status_code == 401


def test_token_for_missing_user(user_context):
    db, user = user_context

    payload = token_payload(user)
    payload["sub"] = "999999"

    with pytest.raises(HTTPException) as exc:
        security.current_user(
            credentials(encode_token(payload)),
            db,
        )

    assert exc.value.status_code == 401


def test_inactive_user_token_rejected(user_context):
    db, user = user_context

    token = security.issue_token(user)

    user.is_active = False
    db.commit()

    with pytest.raises(HTTPException) as exc:
        security.current_user(credentials(token), db)

    assert exc.value.status_code == 401


def test_token_version_invalidation(user_context):
    db, user = user_context

    old_token = security.issue_token(user)

    user.token_version += 1
    db.commit()

    with pytest.raises(HTTPException) as exc:
        security.current_user(
            credentials(old_token),
            db,
        )

    assert exc.value.status_code == 401

    new_token = security.issue_token(user)

    result = security.current_user(
        credentials(new_token),
        db,
    )

    assert result.id == user.id


def test_admin_access_allowed():
    user = User(role="admin")

    assert security.admin_user(user) is user


@pytest.mark.parametrize("role", ["viewer", "evaluator"])
def test_non_admin_access_rejected(role):
    user = User(role=role)

    with pytest.raises(HTTPException) as exc:
        security.admin_user(user)

    assert exc.value.status_code == 403


@pytest.fixture
def isolated_rate_limiter(monkeypatch):
    monkeypatch.setattr(
        security,
        "limiter",
        FixedWindowRateLimiter(MemoryStorage()),
    )
    monkeypatch.setattr(security, "rate_keys", {})
    monkeypatch.setattr(
        security.settings,
        "auth_rate_limit",
        2,
    )


def make_request(host="127.0.0.1", forwarded=None):
    headers = []

    if forwarded is not None:
        headers.append((b"x-forwarded-for", forwarded.encode()))

    return Request(
        {
            "type": "http",
            "method": "POST",
            "path": "/auth/login",
            "headers": headers,
            "client": (host, 12345) if host else None,
        }
    )


def test_rate_limit_allows_initial_requests(
    isolated_rate_limiter,
):
    request = make_request()

    security.auth_rate_limit(request)
    security.auth_rate_limit(request)

    assert "127.0.0.1" in security.rate_keys


def test_rate_limit_blocks_excessive_requests(
    isolated_rate_limiter,
):
    request = make_request()

    security.auth_rate_limit(request)
    security.auth_rate_limit(request)

    with pytest.raises(HTTPException) as exc:
        security.auth_rate_limit(request)

    assert exc.value.status_code == 429
    assert exc.value.headers["Retry-After"] == "60"


def test_rate_limit_separates_clients(
    isolated_rate_limiter,
):
    first = make_request("192.0.2.1")
    second = make_request("192.0.2.2")

    security.auth_rate_limit(first)
    security.auth_rate_limit(first)
    security.auth_rate_limit(second)

    assert len(security.rate_keys) == 2


def test_forwarded_header_cannot_bypass_rate_limit(
    isolated_rate_limiter,
):
    security.auth_rate_limit(make_request(forwarded="192.0.2.1"))
    security.auth_rate_limit(make_request(forwarded="192.0.2.2"))

    with pytest.raises(HTTPException) as exc:
        security.auth_rate_limit(make_request(forwarded="192.0.2.3"))

    assert exc.value.status_code == 429


def test_rate_limit_unknown_client(
    isolated_rate_limiter,
):
    security.auth_rate_limit(make_request(host=None))

    assert "unknown" in security.rate_keys


def test_expired_rate_keys_are_removed(
    isolated_rate_limiter,
):
    security.rate_keys["expired-client"] = 0

    security.auth_rate_limit(make_request())

    assert "expired-client" not in security.rate_keys


def test_rate_limit_capacity(
    isolated_rate_limiter,
    monkeypatch,
):
    import time

    expiry = time.monotonic() + 60

    security.rate_keys.update({f"client-{index}": expiry for index in range(10000)})

    mocked_limiter = Mock()
    monkeypatch.setattr(
        security,
        "limiter",
        mocked_limiter,
    )

    with pytest.raises(HTTPException) as exc:
        security.auth_rate_limit(make_request())

    assert exc.value.status_code == 429
    assert "capacity" in exc.value.detail
    mocked_limiter.hit.assert_not_called()
