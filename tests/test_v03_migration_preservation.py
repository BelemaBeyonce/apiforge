import os
from datetime import UTC, datetime

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import MetaData, select, text
from sqlalchemy.exc import IntegrityError

from app.config import settings
from app.database import build_engine


def test_v02_accounts_grants_ai_and_history_survive_v03(tmp_path, monkeypatch):
    # Optional PostgreSQL URL is used ONLY by the dedicated disposable verification job.
    url = os.environ.get("TEST_POSTGRES_URL") or f"sqlite:///{tmp_path / 'v02-preserved.db'}"
    monkeypatch.setattr(settings, "database_url", url)
    config = Config("alembic.ini")
    command.upgrade(config, "5beb88141925")
    engine = build_engine(url)
    metadata = MetaData()
    metadata.reflect(engine)
    now = datetime.now(UTC)
    with engine.begin() as db:
        users = metadata.tables["users"]
        for user_id, role in [(1, "admin"), (2, "viewer")]:
            db.execute(
                users.insert().values(
                    id=user_id,
                    email=f"preserved-{user_id}@example.com",
                    password_hash="synthetic-not-a-credential",
                    role=role,
                    is_active=True,
                    token_version=1,
                    created_at=now,
                    updated_at=now,
                )
            )
        db.execute(metadata.tables["bootstrap_state"].insert().values(id=1))
        db.execute(
            metadata.tables["tasks"]
            .insert()
            .values(
                id=1,
                owner_id=1,
                title="Existing assessment",
                description="Preserve me",
                language="python",
                difficulty="easy",
                expected_outcome="private-reference",
                criteria=[
                    {
                        "name": "output",
                        "kind": "exact",
                        "reference": "private-reference",
                        "weight": 1,
                        "category": "general",
                    }
                ],
                categories=[{"name": "general", "weight": 1}],
                python_assessment=None,
                revision=7,
                created_at=now,
                updated_at=now,
            )
        )
        snapshot = {
            "title": "Old snapshot",
            "revision": 3,
            "expected_outcome": "old-private-reference",
        }
        db.execute(
            metadata.tables["evaluations"]
            .insert()
            .values(
                id=1,
                task_id=1,
                author_id=1,
                status="completed",
                response="Original inert response",
                score=75.0,
                feedback=[],
                task_snapshot=snapshot,
                engine_version="deterministic-v2",
                created_at=now,
            )
        )
        db.execute(
            metadata.tables["task_access"]
            .insert()
            .values(id=1, task_id=1, user_id=2, permission="reader")
        )
        db.execute(
            metadata.tables["ai_evaluations"]
            .insert()
            .values(
                id=1,
                evaluation_id=1,
                requested_by=1,
                provider="mock",
                model_name="mock-contract-v1",
                prompt_version="rubric-judge-v1",
                status="pending_review",
                feedback=None,
                safe_metadata={},
                created_at=now,
            )
        )

    def rows(schema):
        with engine.connect() as db:
            return {
                name: [
                    dict(row)
                    for row in db.execute(
                        select(table).order_by(*table.primary_key.columns)
                    ).mappings()
                ]
                for name, table in schema.tables.items()
                if name != "alembic_version"
            }

    before = rows(metadata)
    command.upgrade(config, "head")
    command.check(config)

    def assert_preserved():
        new = MetaData()
        new.reflect(engine)
        after = rows(new)
        for name, records in before.items():
            for i, record in enumerate(records):
                for key, value in record.items():
                    assert after[name][i][key] == value, (name, key)

    assert_preserved()
    with pytest.raises(IntegrityError), engine.begin() as db:
        db.execute(text("UPDATE tasks SET evaluation_mode='unsupported' WHERE id=1"))
    command.downgrade(config, "5beb88141925")
    assert_preserved()
    command.upgrade(config, "head")
    assert_preserved()
    with engine.begin() as db:
        db.execute(text("UPDATE tasks SET evaluation_mode='text' WHERE id=1"))
    with pytest.raises(RuntimeError, match="v0.3 data exists"):
        command.downgrade(config, "5beb88141925")
    assert_preserved()
    engine.dispose()
