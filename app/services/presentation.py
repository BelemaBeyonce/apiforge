"""Authorization-aware output projection. Never mutate stored ORM JSON/snapshots."""

from copy import deepcopy

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Evaluation, Task, TaskAccess, User


def can_manage(db: Session, task: Task, actor: User) -> bool:
    if actor.role == "admin":
        return True
    if actor.role != "evaluator":
        return False
    return (
        task.owner_id == actor.id
        or db.scalar(
            select(TaskAccess.id).where(
                TaskAccess.task_id == task.id,
                TaskAccess.user_id == actor.id,
                TaskAccess.permission == "editor",
            )
        )
        is not None
    )


def public_snapshot(snapshot: dict) -> dict:
    # Explicit allowlist also applies to historical/unknown legacy snapshot fields.
    fields = {
        "title",
        "description",
        "language",
        "difficulty",
        "categories",
        "revision",
        "python_assessment",
        "evaluation_mode",
    }
    result = {key: deepcopy(value) for key, value in snapshot.items() if key in fields}
    config = snapshot.get("functional_assessment")
    if isinstance(config, dict):
        result["functional_assessment"] = {
            key: deepcopy(value)
            for key, value in config.items()
            if key in {"version", "assignment_type", "function_name", "scoring", "timeout_seconds"}
        }
        result["functional_assessment"]["test_cases"] = [
            deepcopy(case)
            for case in config.get("test_cases", [])
            if case.get("visibility") == "public"
        ]
    return result


def task_read(db: Session, task: Task, actor: User) -> dict:
    from app.schemas import TaskRead

    result = TaskRead.model_validate(task).model_dump()
    manage = can_manage(db, task, actor)
    result["can_edit"] = manage and task.archived_at is None
    result["can_manage_access"] = (
        actor.role == "admin" or (actor.role == "evaluator" and task.owner_id == actor.id)
    ) and task.archived_at is None
    result["confidential_fields_redacted"] = not manage
    if not manage:
        result["expected_outcome"] = None
        result["criteria"] = []
        if "functional_assessment" in result:
            result["functional_assessment"] = public_snapshot(result).get("functional_assessment")
    return result


def feedback_read(feedback: list[dict], manage: bool) -> list[dict]:
    if manage:
        return deepcopy(feedback)
    return [
        {
            **item,
            "criterion": f"Check {index + 1}",
            "message": "Check passed" if item.get("passed") else "Check did not pass",
        }
        for index, item in enumerate(feedback)
    ]


def evaluation_read(db: Session, evaluation: Evaluation, actor: User) -> dict:
    from app.schemas import EvaluationRead

    task = db.get(Task, evaluation.task_id)
    manage = can_manage(db, task, actor)
    result = EvaluationRead.model_validate(evaluation).model_dump()
    if not manage:
        if evaluation.author_id != actor.id:
            result["response"] = None
            result["submission_redacted"] = True
        result["task_snapshot"] = public_snapshot(result["task_snapshot"])
        result["feedback"] = feedback_read(result["feedback"], False)
        # New test result projection will redact all non-public cases here too.
        result["test_results"] = [
            case
            if case.get("visibility") == "public"
            else {
                "visibility": "hidden",
                "status": case.get("status"),
                "weight": case.get("weight"),
            }
            for case in result.get("test_results", [])
        ]
    return result


def ai_read(db: Session, result, actor: User) -> dict:
    from app.api.ai import AIRead

    evaluation = db.get(Evaluation, result.evaluation_id)
    task = db.get(Task, evaluation.task_id)
    data = AIRead.model_validate(result).model_dump()
    if not can_manage(db, task, actor):
        # Legacy provider text/review notes may quote confidential rubric content.
        data.update(feedback=None, review_note=None, safe_metadata={})
    return data
