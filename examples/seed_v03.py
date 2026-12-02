"""Explicit idempotent synthetic portfolio data. No production or paid-provider calls."""

import argparse
import os

from sqlalchemy import select

from app.config import settings
from app.database import SessionLocal
from app.models import Evaluation, Task, User
from app.schemas import TaskInput
from app.services.tasks import save_task, submit

SAMPLES = [
    (
        "Even number filtering",
        "filter_even",
        [
            ([1, 2, 3, 4, 5, 6], [2, 4, 6]),
            ([-4, -3, 0, 7, 8], [-4, 0, 8]),
            ([], []),
            ([1, 3, 5], []),
            ([2, 4, 6], [2, 4, 6]),
        ],
    ),
    ("Palindrome detection", "is_palindrome", [("radar", True), ("python", False), ("", True)]),
    (
        "Word frequency counting",
        "word_frequency",
        [("one two one", {"one": 2, "two": 1}), ("", {})],
    ),
    ("Finding the largest number", "largest", [([1, 4, 2], 4), ([-3, -1], -1)]),
    ("Data validation", "valid_age", [(18, True), (-1, False)]),
    ("Dictionary aggregation", "sum_values", [({"a": 2, "b": 3}, 5), ({}, 0)]),
    ("Basic algorithmic problem solving", "factorial", [(0, 1), (5, 120)]),
    (
        "Simple data transformation",
        "uppercase",
        [(["hello", "world"], ["HELLO", "WORLD"]), ([], [])],
    ),
]


def seed(db, actor, evaluate_functional=False):
    if settings.environment == "production":
        raise ValueError("Synthetic seeding is disabled in production")
    if evaluate_functional and (actor.role != "admin" or not settings.functional_enabled):
        raise ValueError(
            "Functional demo requires enabled controlled local administrator execution"
        )
    for title, function_name, pairs in SAMPLES:
        title = "[Synthetic demo] " + title
        task = db.scalar(
            select(Task).where(
                Task.owner_id == actor.id, Task.title == title, Task.archived_at.is_(None)
            )
        )
        if task is None:
            task = save_task(
                db,
                TaskInput(
                    title=title,
                    description=f"Implement {function_name}. Examples define the input/output contract. This assessment is synthetic demonstration data.",
                    language="python",
                    difficulty="easy",
                    expected_outcome="Return the specified JSON-compatible result.",
                    evaluation_mode="functional",
                    criteria=[],
                    categories=[],
                    functional_assessment={
                        "function_name": function_name,
                        "test_cases": [
                            {
                                "name": f"Case {i + 1}",
                                "args": [args],
                                "expected": expected,
                                "visibility": "public" if i == 0 else "hidden",
                            }
                            for i, (args, expected) in enumerate(pairs)
                        ],
                    },
                ),
                actor,
            )
        if evaluate_functional and function_name == "filter_even":
            for code in [
                "def filter_even(numbers):\n    return [n for n in numbers if n % 2 == 0]",
                "def filter_even(numbers):\n    return numbers",
                "def filter_even(numbers):\n    return []",
            ]:
                if (
                    db.scalar(
                        select(Evaluation.id).where(
                            Evaluation.task_id == task.id, Evaluation.response == code
                        )
                    )
                    is None
                ):
                    submit(db, task.id, code, actor)
    for title, concepts, code in [
        (
            "Object oriented programming",
            ["classes", "functions"],
            "class Counter:\n    def value(self):\n        return 1",
        ),
        (
            "Error handling",
            ["try_except"],
            "try:\n    value = int('1')\nexcept ValueError:\n    value = 0",
        ),
    ]:
        title = "[Synthetic demo] " + title
        task = db.scalar(
            select(Task).where(
                Task.owner_id == actor.id, Task.title == title, Task.archived_at.is_(None)
            )
        )
        if task is None:
            task = save_task(
                db,
                TaskInput(
                    title=title,
                    description="Demonstrate the required Python concepts. Synthetic practice assessment.",
                    language="python",
                    difficulty="medium",
                    expected_outcome="Use valid syntax and the required concepts.",
                    evaluation_mode="static",
                    criteria=[],
                    categories=[],
                    python_assessment={
                        "required_concepts": concepts,
                        "assignment_type": "class" if "classes" in concepts else "script",
                    },
                ),
                actor,
            )
        for response in [code, "pass", "def invalid(:"]:
            if (
                db.scalar(
                    select(Evaluation.id).where(
                        Evaluation.task_id == task.id, Evaluation.response == response
                    )
                )
                is None
            ):
                submit(db, task.id, response, actor)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--evaluate-functional",
        action="store_true",
        help="Explicit controlled Docker execution; generates real results for the even-filtering demo",
    )
    args = parser.parse_args()
    with SessionLocal() as db:
        actor = db.scalar(
            select(User).where(
                User.email == os.environ["DEMO_ADMIN_EMAIL"].lower(),
                User.role == "admin",
                User.is_active.is_(True),
            )
        )
        if actor is None:
            raise ValueError("Set DEMO_ADMIN_EMAIL to an existing active administrator")
        seed(db, actor, args.evaluate_functional)
    print(
        "Synthetic assessments seeded idempotently. Scores, when present, come from evaluation services."
    )


if __name__ == "__main__":
    main()
