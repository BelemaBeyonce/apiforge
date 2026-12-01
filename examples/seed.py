"""Explicit, idempotent sample data loading; migrate before invoking."""

import json
import os
from pathlib import Path

from sqlalchemy import select

from app.database import SessionLocal
from app.models import Task, User
from app.schemas import TaskInput
from app.services.tasks import save_task


def main():
    samples = json.loads(Path(__file__).with_name("tasks.json").read_text())

    email = os.environ["DEMO_ADMIN_EMAIL"].lower()

    with SessionLocal() as db:
        actor = db.scalar(
            select(User).where(
                User.email == email,
                User.role == "admin",
                User.is_active.is_(True),
            )
        )

        if actor is None:
            raise RuntimeError("An active administrator must exist before seeding.")

        for data in samples:
            existing = db.scalar(
                select(Task.id).where(
                    Task.title == data["title"],
                    Task.archived_at.is_(None),
                )
            )

            if existing is None:
                task = save_task(db, TaskInput(**data), actor)
                print(f"Created task {task.id}: {task.title}")


if __name__ == "__main__":
    main()
