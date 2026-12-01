import asyncio
import json
from uuid import UUID

import pytest

from app.config import settings
from app.middleware import RequestLimits


@pytest.fixture(autouse=True)
def request_limit(monkeypatch):
    monkeypatch.setattr(settings, "max_request_bytes", 1024)


def execute_middleware(
    headers=None,
    messages=None,
    scope_type="http",
    timeout=False,
    extra_receive=False,
):
    sent = []
    received = []
    called = []

    scope = {
        "type": scope_type,
        "method": "POST",
        "path": "/test",
        "headers": headers or [],
    }

    queue = list(
        messages
        if messages is not None
        else [
            {
                "type": "http.request",
                "body": b"",
                "more_body": False,
            }
        ]
    )

    async def receive():
        if timeout:
            raise TimeoutError

        if queue:
            return queue.pop(0)

        return {"type": "http.disconnect"}

    async def send(message):
        sent.append(message)

    async def downstream(scope, receive, send):
        called.append(scope["type"])

        if scope["type"] != "http":
            return

        while True:
            message = await receive()
            received.append(message)

            if not message.get("more_body", False):
                break

        if extra_receive:
            received.append(await receive())

        await send(
            {
                "type": "http.response.start",
                "status": 200,
                "headers": [],
            }
        )

        await send(
            {
                "type": "http.response.body",
                "body": b"OK",
            }
        )

    middleware = RequestLimits(downstream)

    asyncio.run(middleware(scope, receive, send))

    return sent, received, called


def assert_rejection(sent, called, status, message):
    assert called == []
    assert sent[0]["status"] == status

    body = json.loads(sent[1]["body"])
    error = body["error"]

    assert error["code"] == "request_limit"
    assert error["message"] == message
    assert error["details"] == []

    request_id = error["request_id"]
    UUID(request_id)

    headers = dict(sent[0]["headers"])

    assert headers[b"x-request-id"].decode() == request_id


@pytest.mark.parametrize(
    "scope_type",
    ["websocket", "lifespan"],
)
def test_non_http_scope_passes_through(scope_type):
    sent, received, called = execute_middleware(scope_type=scope_type)

    assert called == [scope_type]
    assert sent == []
    assert received == []


@pytest.mark.parametrize(
    "length",
    [b"invalid", b"-1", b"1.5", b""],
)
def test_invalid_content_length(length):
    sent, _, called = execute_middleware(headers=[(b"content-length", length)])

    assert_rejection(sent, called, 400, "Invalid Content-Length")


def test_declared_body_exceeds_limit():
    sent, _, called = execute_middleware(headers=[(b"content-length", b"1025")])

    assert_rejection(
        sent,
        called,
        413,
        "Request body exceeds configured limit",
    )


def test_body_at_exact_limit():
    body = b"x" * 1024

    sent, received, called = execute_middleware(
        headers=[(b"content-length", b"1024")],
        messages=[
            {
                "type": "http.request",
                "body": body,
                "more_body": False,
            }
        ],
    )

    assert called == ["http"]
    assert sent[0]["status"] == 200
    assert received[0]["body"] == body


def test_actual_body_exceeds_limit():
    sent, _, called = execute_middleware(
        messages=[
            {
                "type": "http.request",
                "body": b"x" * 1025,
                "more_body": False,
            }
        ]
    )

    assert_rejection(
        sent,
        called,
        413,
        "Request body exceeds configured limit",
    )


def test_underreported_content_length():
    sent, _, called = execute_middleware(
        headers=[(b"content-length", b"10")],
        messages=[
            {
                "type": "http.request",
                "body": b"x" * 1025,
                "more_body": False,
            }
        ],
    )

    assert_rejection(
        sent,
        called,
        413,
        "Request body exceeds configured limit",
    )


def test_chunked_body_exceeds_limit():
    sent, _, called = execute_middleware(
        messages=[
            {
                "type": "http.request",
                "body": b"a" * 600,
                "more_body": True,
            },
            {
                "type": "http.request",
                "body": b"b" * 500,
                "more_body": False,
            },
        ]
    )

    assert_rejection(
        sent,
        called,
        413,
        "Request body exceeds configured limit",
    )


def test_valid_chunked_body_replayed():
    messages = [
        {
            "type": "http.request",
            "body": b"Hello ",
            "more_body": True,
        },
        {
            "type": "http.request",
            "body": b"World",
            "more_body": False,
        },
    ]

    sent, received, called = execute_middleware(messages=messages)

    assert called == ["http"]
    assert sent[0]["status"] == 200
    assert received == messages

    assert b"".join(message["body"] for message in received) == b"Hello World"


def test_client_disconnect():
    sent, received, called = execute_middleware(messages=[{"type": "http.disconnect"}])

    assert sent == []
    assert received == []
    assert called == []


def test_client_disconnect_during_upload():
    sent, received, called = execute_middleware(
        messages=[
            {
                "type": "http.request",
                "body": b"partial",
                "more_body": True,
            },
            {"type": "http.disconnect"},
        ]
    )

    assert sent == []
    assert received == []
    assert called == []


def test_request_body_timeout():
    sent, _, called = execute_middleware(timeout=True)

    assert_rejection(sent, called, 408, "Request body timed out")


def test_receive_after_buffer_is_consumed():
    sent, received, called = execute_middleware(extra_receive=True)

    assert called == ["http"]
    assert sent[0]["status"] == 200
    assert received[-1] == {"type": "http.disconnect"}


def test_empty_body_allowed():
    sent, received, called = execute_middleware()

    assert called == ["http"]
    assert sent[0]["status"] == 200
    assert received[0]["body"] == b""


def test_rejected_requests_have_unique_ids():
    first, _, _ = execute_middleware(headers=[(b"content-length", b"-1")])

    second, _, _ = execute_middleware(headers=[(b"content-length", b"-1")])

    first_id = json.loads(first[1]["body"])["error"]["request_id"]

    second_id = json.loads(second[1]["body"])["error"]["request_id"]

    assert first_id != second_id
