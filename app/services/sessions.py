"""Rotating, hashed, revocable refresh families. Browser credentials never enter logs."""

from datetime import UTC, datetime, timedelta
from hashlib import sha256
from secrets import compare_digest, token_urlsafe
from uuid import uuid4

from fastapi import HTTPException, Request, Response
from sqlalchemy import update
from sqlalchemy.orm import Session

from app.config import settings
from app.models import RefreshCredential, SessionFamily, User
from app.security import issue_token


def digest(value):
    return sha256(value.encode()).hexdigest()


def refresh_name():
    return "__Host-af_refresh" if settings.environment == "production" else "af_refresh"


def aware(value):
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value


def check_origin(request: Request):
    origin = request.headers.get("origin")
    allowed = set(settings.session_origins) | {str(request.base_url).rstrip("/")}
    if settings.environment != "production":
        allowed |= {"http://localhost:5173", "http://127.0.0.1:5173"}
    if origin is not None and origin not in allowed:
        raise HTTPException(403, "Session request origin is not allowed")


def csrf(request: Request, family: SessionFamily):
    check_origin(request)
    cookie = request.cookies.get("af_csrf", "")
    header = request.headers.get("X-CSRF-Token", "")
    if (
        not cookie
        or not compare_digest(cookie, header)
        or not compare_digest(digest(cookie), family.csrf_hash)
    ):
        raise HTTPException(403, "Valid CSRF token required")


def cookies(response, refresh, csrf_token, expires_at):
    seconds = max(0, int((aware(expires_at) - datetime.now(UTC)).total_seconds()))
    args = {
        "secure": settings.environment == "production",
        "samesite": "strict",
        "path": "/",
        "max_age": seconds,
    }
    response.set_cookie(refresh_name(), refresh, httponly=True, **args)
    response.set_cookie("af_csrf", csrf_token, httponly=False, **args)
    response.headers["Cache-Control"] = "no-store"


def clear_cookies(response):
    response.delete_cookie(
        refresh_name(),
        path="/",
        secure=settings.environment == "production",
        httponly=True,
        samesite="strict",
    )
    response.delete_cookie(
        "af_csrf", path="/", secure=settings.environment == "production", samesite="strict"
    )
    response.headers["Cache-Control"] = "no-store"


def start(db: Session, user: User, request: Request, response: Response):
    check_origin(request)
    prior = request.cookies.get(refresh_name(), "")
    previous = db.get(RefreshCredential, digest(prior)) if prior else None
    if previous:
        old_family = db.get(SessionFamily, previous.family_id)
        if old_family:
            old_family.revoked = True
    raw, csrf_token = token_urlsafe(48), token_urlsafe(32)
    family = SessionFamily(
        id=str(uuid4()),
        user_id=user.id,
        token_version=user.token_version,
        csrf_hash=digest(csrf_token),
        expires_at=datetime.now(UTC) + timedelta(days=settings.session_days),
        revoked=False,
    )
    db.add(family)
    db.flush()
    db.add(RefreshCredential(token_hash=digest(raw), family_id=family.id))
    db.commit()
    cookies(response, raw, csrf_token, family.expires_at)
    return {
        "access_token": issue_token(user, session_id=family.id),
        "token_type": "bearer",
        "expires_in": min(settings.token_minutes, 5) * 60,
    }


def locate(db, request):
    raw = request.cookies.get(refresh_name(), "")
    record = db.get(RefreshCredential, digest(raw)) if raw else None
    family = db.get(SessionFamily, record.family_id) if record else None
    if record is None or family is None:
        raise HTTPException(401, "Session expired; sign in again")
    return record, family


def refresh(db: Session, request: Request, response: Response):
    record, family = locate(db, request)
    csrf(request, family)
    now = datetime.now(UTC)
    user = db.get(User, family.user_id)
    if (
        family.revoked
        or aware(family.expires_at) <= now
        or not user
        or not user.is_active
        or family.token_version != user.token_version
    ):
        raise HTTPException(401, "Session expired or revoked; sign in again")
    if record.used_at is not None:
        if (now - aware(record.used_at)).total_seconds() < 2:
            # A simultaneous browser request receives NO credentials; retry using the
            # winner's shared cookie. Do not revoke a valid family for a benign race.
            raise HTTPException(409, "Concurrent refresh; retry with current session cookie")
        family.revoked = True
        db.commit()
        raise HTTPException(401, "Refresh replay detected; session revoked")
    claimed = db.execute(
        update(RefreshCredential)
        .where(
            RefreshCredential.token_hash == record.token_hash, RefreshCredential.used_at.is_(None)
        )
        .values(used_at=now)
        .execution_options(synchronize_session=False)
    )
    if claimed.rowcount != 1:
        db.rollback()
        raise HTTPException(409, "Concurrent refresh; retry with current session cookie")
    raw = token_urlsafe(48)
    db.add(RefreshCredential(token_hash=digest(raw), family_id=family.id))
    db.commit()
    cookies(response, raw, request.cookies["af_csrf"], family.expires_at)
    return {
        "access_token": issue_token(user, session_id=family.id),
        "token_type": "bearer",
        "expires_in": min(settings.token_minutes, 5) * 60,
    }


def logout(db: Session, request: Request, response: Response):
    if request.cookies.get(refresh_name()):
        try:
            _, family = locate(db, request)
        except HTTPException:
            check_origin(request)
        else:
            csrf(request, family)
            family.revoked = True
            db.commit()
    clear_cookies(response)
