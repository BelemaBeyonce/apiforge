import json

import httpx
import pytest
from pydantic import SecretStr, ValidationError

from app.services import ai


@pytest.fixture
def feedback():
    return {
        "score": 85,
        "summary": "Good understanding of the task.",
        "strengths": ["Clear explanation"],
        "weaknesses": ["Needs more detail"],
        "uncertainty": "Human review required",
    }


@pytest.fixture
def payload():
    return {
        "task": {"title": "Python assessment"},
        "response": "Python is a programming language.",
        "deterministic_score": 80,
        "deterministic_feedback": [],
    }


@pytest.fixture(autouse=True)
def configure_provider(monkeypatch):
    monkeypatch.setattr(ai.settings, "ai_api_key", SecretStr("test-key"))
    monkeypatch.setattr(ai.settings, "ai_base_url", "https://example.test/v1")
    monkeypatch.setattr(ai.settings, "ai_model", "test-model")
    monkeypatch.setattr(ai.settings, "ai_timeout_seconds", 5)
    monkeypatch.setattr(ai.settings, "ai_retries", 0)
    monkeypatch.setattr(ai.time, "sleep", lambda seconds: None)


def provider_response(feedback, usage=None):
    return {
        "choices": [
            {
                "message": {
                    "content": json.dumps(feedback),
                },
            },
        ],
        "usage": usage if usage is not None else {},
    }


def evaluate(handler, payload):
    transport = httpx.MockTransport(handler)

    with httpx.Client(transport=transport) as client:
        return ai.OpenAIProvider(client).evaluate(payload)


def test_valid_ai_feedback(feedback):
    result = ai.AIFeedback.model_validate(feedback)

    assert result.score == 85
    assert result.strengths == ["Clear explanation"]


@pytest.mark.parametrize(
    "changes",
    [
        {"score": -1},
        {"score": 101},
        {"score": float("nan")},
        {"summary": ""},
        {"summary": "x" * 2001},
        {"strengths": ["x"] * 11},
        {"weaknesses": ["x" * 1001]},
        {"uncertainty": ""},
        {"uncertainty": "x" * 1001},
        {"unexpected_field": True},
    ],
)
def test_invalid_ai_feedback(feedback, changes):
    feedback.update(changes)

    with pytest.raises(ValidationError):
        ai.AIFeedback.model_validate(feedback)


def test_mock_provider(payload):
    feedback, metadata = ai.MockProvider().evaluate(payload)

    assert feedback.score == 80
    assert metadata == {"mock": True}
    assert "Synthetic" in feedback.summary


@pytest.mark.parametrize(
    "name,expected_type",
    [
        ("mock", ai.MockProvider),
        ("openai", ai.OpenAIProvider),
    ],
)
def test_provider_selection(monkeypatch, name, expected_type):
    monkeypatch.setattr(ai.settings, "ai_provider", name)

    assert isinstance(ai.get_provider(), expected_type)


def test_openai_success(feedback, payload):
    def handler(request):
        assert request.method == "POST"
        assert str(request.url) == ("https://example.test/v1/chat/completions")
        assert request.headers["Authorization"] == "Bearer test-key"

        body = json.loads(request.content)

        assert body["model"] == "test-model"
        assert body["temperature"] == 0
        assert body["messages"][0]["content"] == ai.SYSTEM_PROMPT
        assert json.loads(body["messages"][1]["content"]) == payload
        assert body["response_format"]["type"] == "json_schema"

        return httpx.Response(
            200,
            json=provider_response(
                feedback,
                {
                    "prompt_tokens": 100,
                    "completion_tokens": 50,
                    "total_tokens": 150,
                },
            ),
        )

    result, metadata = evaluate(handler, payload)

    assert result.score == 85
    assert metadata["attempts"] == 1
    assert metadata["usage"]["total_tokens"] == 150
    assert metadata["latency_ms"] >= 0


@pytest.mark.parametrize(
    "status,expected_error",
    [
        (400, "provider_rejected_request"),
        (401, "provider_rejected_request"),
        (403, "provider_rejected_request"),
        (429, "provider_unavailable"),
        (500, "provider_unavailable"),
        (503, "provider_unavailable"),
    ],
)
def test_provider_http_errors(payload, status, expected_error):
    def handler(request):
        return httpx.Response(status)

    with pytest.raises(ai.ProviderError) as exc:
        evaluate(handler, payload)

    assert exc.value.code == expected_error


@pytest.mark.parametrize(
    "exception,expected_error",
    [
        (httpx.ReadTimeout, "provider_timeout"),
        (httpx.ConnectError, "provider_unavailable"),
    ],
)
def test_provider_network_errors(payload, exception, expected_error):
    def handler(request):
        raise exception("Simulated network failure", request=request)

    with pytest.raises(ai.ProviderError) as exc:
        evaluate(handler, payload)

    assert exc.value.code == expected_error


def test_provider_retry_success(monkeypatch, feedback, payload):
    monkeypatch.setattr(ai.settings, "ai_retries", 1)

    attempts = []

    def handler(request):
        attempts.append(request)

        if len(attempts) == 1:
            return httpx.Response(429)

        return httpx.Response(
            200,
            json=provider_response(feedback),
        )

    result, metadata = evaluate(handler, payload)

    assert result.score == 85
    assert metadata["attempts"] == 2
    assert len(attempts) == 2


def test_provider_retry_exhausted(monkeypatch, payload):
    monkeypatch.setattr(ai.settings, "ai_retries", 2)

    attempts = []

    def handler(request):
        attempts.append(request)
        return httpx.Response(503)

    with pytest.raises(ai.ProviderError) as exc:
        evaluate(handler, payload)

    assert exc.value.code == "provider_unavailable"
    assert len(attempts) == 3


def test_rejected_request_is_not_retried(monkeypatch, payload):
    monkeypatch.setattr(ai.settings, "ai_retries", 2)

    attempts = []

    def handler(request):
        attempts.append(request)
        return httpx.Response(401)

    with pytest.raises(ai.ProviderError) as exc:
        evaluate(handler, payload)

    assert exc.value.code == "provider_rejected_request"
    assert len(attempts) == 1


@pytest.mark.parametrize(
    "body",
    [
        b"not-json",
        b"{}",
        b'{"choices": []}',
        b'{"choices": [{"message": {"content": "invalid"}}]}',
    ],
)
def test_invalid_provider_output(payload, body):
    def handler(request):
        return httpx.Response(200, content=body)

    with pytest.raises(ai.ProviderError) as exc:
        evaluate(handler, payload)

    assert exc.value.code == "invalid_provider_output"


def test_invalid_provider_feedback(feedback, payload):
    feedback["score"] = 150

    def handler(request):
        return httpx.Response(
            200,
            json=provider_response(feedback),
        )

    with pytest.raises(ai.ProviderError) as exc:
        evaluate(handler, payload)

    assert exc.value.code == "invalid_provider_output"


def test_provider_output_limit(payload):
    def handler(request):
        return httpx.Response(200, content=b"x" * 65537)

    with pytest.raises(ai.ProviderError) as exc:
        evaluate(handler, payload)

    assert exc.value.code == "provider_output_limit"


def test_provider_metadata_filtering(feedback, payload):
    def handler(request):
        return httpx.Response(
            200,
            json=provider_response(
                feedback,
                {
                    "prompt_tokens": 100,
                    "completion_tokens": -5,
                    "total_tokens": 10000001,
                    "private_data": "must not be retained",
                },
            ),
        )

    _, metadata = evaluate(handler, payload)

    assert metadata["usage"] == {"prompt_tokens": 100}


def test_provider_invalid_usage_metadata(feedback, payload):
    def handler(request):
        return httpx.Response(
            200,
            json=provider_response(feedback, usage="invalid"),
        )

    _, metadata = evaluate(handler, payload)

    assert metadata["usage"] == {}
