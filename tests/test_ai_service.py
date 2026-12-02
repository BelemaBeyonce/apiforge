from unittest.mock import Mock

import pytest
from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import Base, build_engine
from app.models import AIEvaluation, Evaluation, TaskAccess, User
from app.schemas import TaskInput
from app.services import ai
from app.services.tasks import save_task, submit


@pytest.fixture
def context(tmp_path, task_data, monkeypatch):
    monkeypatch.setattr(ai.settings, "ai_enabled", True)
    monkeypatch.setattr(ai.settings, "ai_provider", "mock")
    monkeypatch.setattr(ai.settings, "ai_allow_external", False)

    engine = build_engine(f"sqlite:///{tmp_path / 'ai_test.db'}")
    Base.metadata.create_all(engine)

    try:
        with Session(engine, expire_on_commit=False) as db:
            owner = User(
                email="owner@example.com",
                password_hash="unused-test-hash",
                role="evaluator",
                is_active=True,
            )

            reviewer = User(
                email="reviewer@example.com",
                password_hash="unused-test-hash",
                role="admin",
                is_active=True,
            )

            viewer = User(
                email="viewer@example.com",
                password_hash="unused-test-hash",
                role="viewer",
                is_active=True,
            )

            outsider = User(
                email="outsider@example.com",
                password_hash="unused-test-hash",
                role="evaluator",
                is_active=True,
            )

            db.add_all([owner, reviewer, viewer, outsider])
            db.commit()

            task = save_task(
                db,
                TaskInput.model_validate(task_data),
                owner,
            )

            evaluation = submit(
                db,
                task.id,
                "Python sorted is stable",
                owner,
            )

            db.add(
                TaskAccess(
                    task_id=task.id,
                    user_id=viewer.id,
                    permission="reader",
                )
            )
            db.commit()

            yield {
                "db": db,
                "owner": owner,
                "reviewer": reviewer,
                "viewer": viewer,
                "outsider": outsider,
                "task": task,
                "evaluation": evaluation,
            }
    finally:
        engine.dispose()


def request_feedback(context, provider=None, consent=False):
    return ai.request_ai(
        context["db"],
        context["evaluation"].id,
        context["owner"],
        consent,
        provider if provider is not None else ai.MockProvider(),
    )


def test_ai_disabled(context, monkeypatch):
    monkeypatch.setattr(ai.settings, "ai_enabled", False)
    provider = Mock()

    with pytest.raises(HTTPException) as exc:
        request_feedback(context, provider)

    assert exc.value.status_code == 503
    provider.evaluate.assert_not_called()


@pytest.mark.parametrize(
    "allow_external,consent",
    [
        (False, False),
        (False, True),
        (True, False),
    ],
)
def test_external_consent_required(context, monkeypatch, allow_external, consent):
    monkeypatch.setattr(ai.settings, "ai_provider", "openai")
    monkeypatch.setattr(ai.settings, "ai_allow_external", allow_external)

    provider = Mock()

    with pytest.raises(HTTPException) as exc:
        request_feedback(context, provider, consent)

    assert exc.value.status_code == 403
    provider.evaluate.assert_not_called()


def test_external_consent_granted(context, monkeypatch):
    monkeypatch.setattr(ai.settings, "ai_provider", "openai")
    monkeypatch.setattr(ai.settings, "ai_allow_external", True)
    monkeypatch.setattr(ai.settings, "ai_model", "test-model")

    result = request_feedback(
        context,
        provider=ai.MockProvider(),
        consent=True,
    )

    assert result.status == "pending_review"
    assert result.provider == "openai"
    assert result.model_name == "test-model"


def test_ai_input_budget(context):
    context["evaluation"].response = "x" * 80001
    context["db"].commit()

    provider = Mock()

    with pytest.raises(HTTPException) as exc:
        request_feedback(context, provider)

    assert exc.value.status_code == 413
    provider.evaluate.assert_not_called()


def test_successful_ai_evaluation(context):
    result = request_feedback(context)

    assert result.id is not None
    assert result.status == "pending_review"
    assert result.provider == "mock"
    assert result.model_name == "mock-contract-v1"
    assert result.prompt_version == ai.PROMPT_VERSION
    assert result.requested_by == context["owner"].id
    assert result.evaluation_id == context["evaluation"].id
    assert result.feedback["score"] == context["evaluation"].score
    assert result.safe_metadata == {"mock": True}
    assert result.error_code is None

    result_id = result.id
    context["db"].expire_all()

    stored = context["db"].get(AIEvaluation, result_id)

    assert stored.status == "pending_review"
    assert stored.feedback is not None


def test_provider_failure_is_persisted(context):
    provider = Mock()
    provider.evaluate.side_effect = ai.ProviderError("provider_unavailable")

    result = request_feedback(context, provider)

    assert result.status == "failed"
    assert result.error_code == "provider_unavailable"
    assert result.feedback is None

    result_id = result.id
    context["db"].expire_all()

    stored = context["db"].get(AIEvaluation, result_id)

    assert stored.status == "failed"
    assert stored.error_code == "provider_unavailable"


def test_invalid_feedback_is_persisted_as_failure(context):
    provider = Mock()
    provider.evaluate.return_value = (
        {"score": 200},
        {},
    )

    result = request_feedback(context, provider)

    assert result.status == "failed"
    assert result.error_code == "invalid_provider_output"


def test_missing_ai_evaluation(context):
    with pytest.raises(HTTPException) as exc:
        ai.review_ai(
            context["db"],
            999999,
            context["reviewer"],
            "accepted",
            "Review complete",
        )

    assert exc.value.status_code == 404


def test_self_review_is_rejected(context):
    result = request_feedback(context)

    with pytest.raises(HTTPException) as exc:
        ai.review_ai(
            context["db"],
            result.id,
            context["owner"],
            "accepted",
            "Self review",
        )

    assert exc.value.status_code == 409
    assert result.status == "pending_review"


@pytest.mark.parametrize("decision", ["accepted", "rejected"])
def test_authorized_human_review(context, decision):
    result = request_feedback(context)

    reviewed = ai.review_ai(
        context["db"],
        result.id,
        context["reviewer"],
        decision,
        "Independent human review completed",
    )

    assert reviewed.status == decision
    assert reviewed.reviewed_by == context["reviewer"].id
    assert reviewed.review_note == ("Independent human review completed")
    assert reviewed.reviewed_at is not None

    reviewed_id = reviewed.id
    context["db"].expire_all()

    stored = context["db"].get(AIEvaluation, reviewed_id)

    assert stored.status == decision
    assert stored.reviewed_by == context["reviewer"].id


def test_duplicate_review_is_rejected(context):
    result = request_feedback(context)

    ai.review_ai(
        context["db"],
        result.id,
        context["reviewer"],
        "accepted",
        "First review",
    )

    with pytest.raises(HTTPException) as exc:
        ai.review_ai(
            context["db"],
            result.id,
            context["reviewer"],
            "rejected",
            "Second review",
        )

    assert exc.value.status_code == 409
    assert result.status == "accepted"
    assert result.review_note == "First review"


def test_failed_ai_evaluation_cannot_be_reviewed(context):
    provider = Mock()
    provider.evaluate.side_effect = ai.ProviderError("provider_timeout")

    result = request_feedback(context, provider)

    with pytest.raises(HTTPException) as exc:
        ai.review_ai(
            context["db"],
            result.id,
            context["reviewer"],
            "accepted",
            "Attempted review",
        )

    assert exc.value.status_code == 409
    assert result.status == "failed"


@pytest.mark.parametrize(
    "actor_name,expected_status",
    [
        ("viewer", 403),
        ("outsider", 404),
    ],
)
def test_unauthorized_ai_request(context, actor_name, expected_status):
    provider = Mock()

    with pytest.raises(HTTPException) as exc:
        ai.request_ai(
            context["db"],
            context["evaluation"].id,
            context[actor_name],
            False,
            provider,
        )

    assert exc.value.status_code == expected_status
    provider.evaluate.assert_not_called()


@pytest.mark.parametrize(
    "actor_name,expected_status",
    [
        ("viewer", 403),
        ("outsider", 404),
    ],
)
def test_unauthorized_ai_review(context, actor_name, expected_status):
    result = request_feedback(context)

    with pytest.raises(HTTPException) as exc:
        ai.review_ai(
            context["db"],
            result.id,
            context[actor_name],
            "accepted",
            "Unauthorized review",
        )

    assert exc.value.status_code == expected_status
    assert result.status == "pending_review"


def test_ai_never_overwrites_deterministic_score(context):
    original_score = context["evaluation"].score
    original_feedback = context["evaluation"].feedback
    evaluation_id = context["evaluation"].id

    provider = Mock()
    provider.evaluate.return_value = (
        ai.AIFeedback(
            score=25,
            summary="Advisory assessment",
            strengths=["Some understanding"],
            weaknesses=["Incomplete explanation"],
            uncertainty="Human review required",
        ),
        {},
    )

    result = request_feedback(context, provider)

    assert result.feedback["score"] == 25

    ai.review_ai(
        context["db"],
        result.id,
        context["reviewer"],
        "accepted",
        "Advisory feedback accepted",
    )

    context["db"].expire_all()

    original = context["db"].get(Evaluation, evaluation_id)

    assert original.score == original_score
    assert original.feedback == original_feedback


def test_multiple_ai_evaluations_preserve_history(context):
    first = request_feedback(context)
    second = request_feedback(context)

    assert first.id != second.id

    records = (
        context["db"]
        .scalars(select(AIEvaluation).where(AIEvaluation.evaluation_id == context["evaluation"].id))
        .all()
    )

    assert len(records) == 2


@pytest.mark.parametrize("test_status,executed", [("not_evaluated", False), ("passed", True)])
def test_ai_evidence_redacts_hidden_references_and_never_invents_execution(
    context, test_status, executed
):
    import json

    original = context["evaluation"]
    snapshot = {
        **original.task_snapshot,
        "expected_outcome": "PRIVATE-REFERENCE",
        "functional_assessment": {
            "test_cases": [
                {
                    "name": "hidden",
                    "visibility": "hidden",
                    "args": ["PRIVATE-INPUT"],
                    "expected": "PRIVATE-EXPECTED",
                }
            ]
        },
    }
    original.task_snapshot = snapshot
    original.test_results = [
        {
            "status": test_status,
            "visibility": "hidden",
            "args": ["PRIVATE-INPUT"],
            "expected": "PRIVATE-EXPECTED",
        }
    ]
    context["db"].commit()
    captured = []

    class Provider:
        def evaluate(self, payload):
            captured.append(payload)
            return ai.MockProvider().evaluate(payload)

    request_feedback(context, Provider())
    assert captured[0]["execution_evidence"]["executed"] is executed
    assert "PRIVATE-" not in json.dumps(captured[0])
