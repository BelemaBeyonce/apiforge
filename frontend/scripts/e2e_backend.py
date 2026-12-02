"""Disposable real integration backend. Never connects to a developer database."""

import os
import secrets
import tempfile
from pathlib import Path

# Set every sensitive service setting before importing application modules.
with tempfile.TemporaryDirectory(prefix="apiforge-e2e-") as directory:
    os.environ.update(
        DATABASE_URL=f"sqlite:///{Path(directory) / 'integration.db'}",
        ENVIRONMENT="test",
        JWT_SECRET=secrets.token_urlsafe(48),
        AI_ENABLED="true",
        AI_PROVIDER="mock",
        AI_ALLOW_EXTERNAL="false",
        AUTH_RATE_LIMIT="1000",
        LOG_LEVEL="ERROR",
        FUNCTIONAL_ENABLED="true" if os.environ.get("RUN_CONTROLLED_TESTS") == "1" else "false",
        FUNCTIONAL_TRUSTED_LOCAL="true"
        if os.environ.get("RUN_CONTROLLED_TESTS") == "1"
        else "false",
    )
    from alembic import command
    from alembic.config import Config

    command.upgrade(Config("alembic.ini"), "head")
    from app.database import SessionLocal
    from app.models import User
    from app.security import hash_password

    password = os.environ["E2E_PASSWORD"]
    with SessionLocal() as db:
        for name, role in [
            ("admin", "admin"),
            ("evaluator", "evaluator"),
            ("reviewer", "evaluator"),
            ("viewer", "viewer"),
        ]:
            db.add(
                User(email=f"{name}@example.com", password_hash=hash_password(password), role=role)
            )
        db.commit()
    import uvicorn

    uvicorn.run("app.main:app", host="127.0.0.1", port=8010, access_log=False, log_level="error")
