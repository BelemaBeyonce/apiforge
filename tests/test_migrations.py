from alembic import command
from alembic.config import Config
from sqlalchemy import inspect
from sqlalchemy.orm import Session

from app.config import settings
from app.database import build_engine
from app.models import User
from app.schemas import TaskInput
from app.security import hash_password
from app.services.tasks import save_task, submit


def test_migration_roundtrip(tmp_path, monkeypatch, task_data):
    url = f"sqlite:///{tmp_path / 'migration.db'}"
    monkeypatch.setattr(settings, "database_url", url)
    config = Config("alembic.ini")
    command.upgrade(config, "head")
    command.check(config)
    engine = build_engine(url)
    with Session(engine) as db:
        admin = User(
            email="admin@example.com",
            password_hash=hash_password("TestPassword123!"),
            role="admin",
            is_active=True,
        )
        db.add(admin)
        db.commit()
        db.refresh(admin)

        task = save_task(db, TaskInput(**task_data), actor=admin)
        assert task.owner_id == admin.id

        evaluation = submit(db, task.id, "sorted stable", actor=admin)
        assert evaluation.score == 100
        assert evaluation.author_id == admin.id
    assert {"tasks", "evaluations"} <= set(inspect(engine).get_table_names())
    engine.dispose()
    command.downgrade(config, "base")
    engine = build_engine(url)
    assert "tasks" not in inspect(engine).get_table_names()
    engine.dispose()
    command.upgrade(config, "head")


def test_migration_preserves_existing_data(tmp_path, monkeypatch):
    from datetime import datetime, timezone

    from sqlalchemy import MetaData, Table, select, text

    url = f"sqlite:///{tmp_path / 'preservation.db'}"
    monkeypatch.setattr(settings, "database_url", url)
    config = Config("alembic.ini")

    command.upgrade(config, "0001")

    engine = build_engine(url)
    metadata = MetaData()

    tasks = Table("tasks", metadata, autoload_with=engine)
    evaluations = Table("evaluations", metadata, autoload_with=engine)

    now = datetime.now(timezone.utc)

    with engine.begin() as connection:
        connection.execute(
            tasks.insert().values(
                id=1,
                title="Legacy sorting task",
                description="Explain Python sorting",
                language="python",
                difficulty="easy",
                expected_outcome="Mention sorted and stability",
                criteria=[],
                revision=1,
                created_at=now,
                updated_at=now,
            )
        )

        connection.execute(
            evaluations.insert().values(
                id=1,
                task_id=1,
                response="sorted stable",
                score=100.0,
                feedback=[],
                task_snapshot={"title": "Legacy sorting task"},
                engine_version="0.1.0",
                created_at=now,
            )
        )

        original_task = connection.execute(select(tasks)).mappings().one()

        original_evaluation = connection.execute(select(evaluations)).mappings().one()

    engine.dispose()

    def verify_records():
        engine = build_engine(url)
        metadata = MetaData()

        tasks = Table("tasks", metadata, autoload_with=engine)
        evaluations = Table("evaluations", metadata, autoload_with=engine)

        try:
            with engine.connect() as connection:
                task = connection.execute(select(tasks)).mappings().one()

                evaluation = connection.execute(select(evaluations)).mappings().one()

                for key, value in original_task.items():
                    assert task[key] == value

                for key, value in original_evaluation.items():
                    assert evaluation[key] == value

                violations = connection.execute(text("PRAGMA foreign_key_check")).fetchall()

                assert violations == []
        finally:
            engine.dispose()

    command.upgrade(config, "head")
    verify_records()

    command.downgrade(config, "0001")
    verify_records()

    command.upgrade(config, "head")
    verify_records()
