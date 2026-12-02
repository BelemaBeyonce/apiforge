"""Explicit synthetic Docker acceptance; excluded from default pytest testpaths."""

import os
import subprocess

import pytest

from app.evaluation_contracts import RunnerResult
from app.services import controlled_evaluation as service
from app.services.code_runner import resource_limits_available, run_isolated

pytestmark = pytest.mark.skipif(
    os.environ.get("RUN_CONTROLLED_TESTS") != "1",
    reason="Requires explicit isolated Docker testing opt-in",
)


@pytest.fixture(scope="module")
def image():
    if not resource_limits_available("unix:///var/run/docker.sock"):
        pytest.skip("Docker does not enforce memory/PID/CPU cgroup limits; execution is forbidden")
    return subprocess.check_output(
        [
            "docker",
            "--host",
            "unix:///var/run/docker.sock",
            "image",
            "inspect",
            "python:3.12-slim",
            "--format",
            "{{.Id}}",
        ],
        text=True,
    ).strip()


def execute(code, image, args=None, assignment_type="function", stdin=""):
    return run_isolated(
        {
            "code": code,
            "assignment_type": assignment_type,
            "function_name": "filter_even",
            "args": args or [],
            "kwargs": {},
            "stdin": stdin,
        },
        timeout=0.75,
        image=image,
        docker_host="unix:///var/run/docker.sock",
    )


@pytest.mark.parametrize(
    "code,expected_passes",
    [
        ("def filter_even(numbers):\n    return [n for n in numbers if n % 2 == 0]", 5),
        (
            "def filter_even(numbers):\n    result = []\n    for n in numbers:\n        if n % 2 == 0:\n            result.append(n)\n    return result",
            5,
        ),
        ("def filter_even(numbers):\n    return numbers", 2),
    ],
)
def test_actual_even_filtering(monkeypatch, image, code, expected_passes):
    pairs = [
        ([1, 2, 3, 4, 5, 6], [2, 4, 6]),
        ([-4, -3, 0, 7, 8], [-4, 0, 8]),
        ([], []),
        ([1, 3, 5], []),
        ([2, 4, 6], [2, 4, 6]),
    ]
    config = {
        "function_name": "filter_even",
        "test_cases": [
            {"name": str(i), "args": [args], "expected": expected}
            for i, (args, expected) in enumerate(pairs)
        ],
    }

    def transport(source, config):
        return [RunnerResult(**execute(source, image, case.args)) for case in config.test_cases]

    monkeypatch.setattr(service, "worker_results", transport)
    score, _, results, breakdown, status = service.evaluate_controlled(code, config, None, False)
    assert status == "completed"
    assert breakdown["tests_passed"] == expected_passes
    assert sum(r["status"] == "passed" for r in results) == expected_passes
    assert score == expected_passes / 5 * 100


@pytest.mark.parametrize(
    "code,status,reason",
    [
        ("def absent(): return 1", "runtime_error", "missing_function"),
        (
            "def filter_even(x): raise RuntimeError('private input')",
            "runtime_error",
            "runtime_error",
        ),
        ("def filter_even(x):\n    while True: pass", "timed_out", "time_limit"),
        ("def filter_even(x): return {1,2}", "runtime_error", "unsupported_output"),
    ],
)
def test_adverse_programs(image, code, status, reason):
    result = execute(code, image, [[1]])
    assert result["status"] == status, result
    assert result["reason"] == reason
    assert "private input" not in str(result)


def test_output_limit_and_no_network(image):
    output = execute("while True: print('x' * 4096)", image, assignment_type="script")
    assert output["reason"] == "output_limit"
    network = execute(
        "import socket\nsocket.create_connection(('1.1.1.1', 443), timeout=.2)",
        image,
        assignment_type="script",
    )
    assert network["status"] == "runtime_error"
    assert "1.1.1.1" not in str(network)


def test_script_stdin(image):
    result = execute("print(input().upper())", image, assignment_type="script", stdin="hello\n")
    assert result["status"] == "returned"
    assert result["value"] == "HELLO\n"


def test_no_orphaned_containers():
    names = subprocess.check_output(
        [
            "docker",
            "--host",
            "unix:///var/run/docker.sock",
            "ps",
            "-a",
            "--filter",
            "name=apiforge-controlled-",
            "--format",
            "{{.Names}}",
        ],
        text=True,
    )
    assert not names.strip(), names


def test_large_submission_input_is_written_without_blocking_deadlines(image):
    result = execute("#" + "x" * 45000 + "\ndef filter_even(x): return x", image, [[2, 4]])
    assert result["status"] == "returned", result
    assert result["value"] == [2, 4]


def test_host_files_and_worker_credentials_are_not_mounted(image, tmp_path):
    secret_file = tmp_path / "host-only.txt"
    secret_file.write_text("SYNTHETIC-HOST-SECRET")
    result = execute(f"def filter_even(x): return open({str(secret_file)!r}).read()", image, [[]])
    assert result["status"] == "runtime_error"
    assert "SYNTHETIC-HOST-SECRET" not in str(result)


def test_memory_exhaustion_and_process_creation_are_bounded(image):
    memory = execute("x = bytearray(512 * 1024 * 1024)", image, assignment_type="script")
    assert memory["status"] in {"runtime_error", "timed_out"}
    processes = execute(
        "import os,time\nfor _ in range(100):\n    try: os.fork()\n    except OSError: break\ntime.sleep(10)",
        image,
        assignment_type="script",
    )
    assert processes["status"] == "timed_out", processes
