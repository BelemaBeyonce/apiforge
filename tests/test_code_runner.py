import subprocess
from unittest.mock import patch

from app.services.code_runner import MAX_OUTPUT, run_python


def mock_execution(stdout=b"", stderr=b"", returncode=0):
    def execute(command, **kwargs):
        kwargs["stdout"].write(stdout)
        kwargs["stderr"].write(stderr)
        return subprocess.CompletedProcess(
            command,
            returncode,
        )

    return execute


def test_successful_execution():
    with patch(
        "app.services.code_runner.subprocess.run",
        side_effect=mock_execution(stdout=b"Hello APIForge\n"),
    ):
        result = run_python("print('Hello APIForge')")

    assert result["passed"] is True
    assert result["stdout"] == "Hello APIForge\n"
    assert result["stderr"] == ""
    assert result["returncode"] == 0
    assert result["timed_out"] is False


def test_execution_failure():
    with patch(
        "app.services.code_runner.subprocess.run",
        side_effect=mock_execution(
            stderr=b"ZeroDivisionError",
            returncode=1,
        ),
    ):
        result = run_python("1 / 0")

    assert result["passed"] is False
    assert result["returncode"] == 1
    assert result["stderr"] == "ZeroDivisionError"
    assert result["timed_out"] is False


def test_submission_executes_only_once():
    with patch(
        "app.services.code_runner.subprocess.run",
        side_effect=mock_execution(stdout=b"Hello\n"),
    ) as mocked_run:
        result = run_python("print('Hello')")

    assert result["passed"] is True
    assert mocked_run.call_count == 1


def test_output_is_truncated():
    with patch(
        "app.services.code_runner.subprocess.run",
        side_effect=mock_execution(
            stdout=b"x" * (MAX_OUTPUT + 500),
            stderr=b"y" * (MAX_OUTPUT + 500),
        ),
    ):
        result = run_python("print('test')")

    assert len(result["stdout"]) == MAX_OUTPUT
    assert len(result["stderr"]) == MAX_OUTPUT


def test_invalid_utf8_output():
    with patch(
        "app.services.code_runner.subprocess.run",
        side_effect=mock_execution(stdout=b"\xff\xfe"),
    ):
        result = run_python("print('test')")

    assert result["passed"] is True
    assert result["stdout"] == "\ufffd\ufffd"


def test_execution_timeout():
    with patch(
        "app.services.code_runner.subprocess.run",
        side_effect=[
            subprocess.TimeoutExpired(
                cmd="docker",
                timeout=5,
            ),
            subprocess.CompletedProcess(
                ["docker", "rm"],
                0,
            ),
        ],
    ) as mocked_run:
        result = run_python("while True: pass")

    assert result["passed"] is False
    assert result["timed_out"] is True
    assert result["returncode"] is None
    assert result["stdout"] == ""
    assert result["stderr"] == "Execution exceeded the time limit"

    assert mocked_run.call_count == 2

    execution_command = mocked_run.call_args_list[0].args[0]
    cleanup_command = mocked_run.call_args_list[1].args[0]

    container_name = execution_command[execution_command.index("--name") + 1]

    assert cleanup_command == [
        "docker",
        "rm",
        "-f",
        container_name,
    ]


def test_docker_security_configuration():
    with patch(
        "app.services.code_runner.subprocess.run",
        side_effect=mock_execution(),
    ) as mocked_run:
        run_python("print('test')", timeout=10)

    command = mocked_run.call_args.args[0]

    assert command[:2] == ["docker", "run"]
    assert "--rm" in command
    assert "--read-only" in command
    assert command[command.index("--network") + 1] == "none"
    assert command[command.index("--cap-drop") + 1] == "ALL"
    assert command[command.index("--memory") + 1] == "128m"
    assert command[command.index("--memory-swap") + 1] == "128m"
    assert command[command.index("--cpus") + 1] == "0.5"
    assert command[command.index("--pids-limit") + 1] == "32"
    assert command[command.index("--user") + 1] == "65534:65534"
    assert "no-new-privileges" in command
    assert "python:3.12-slim" in command
    assert "-I" in command
    assert "-B" in command
    assert command[-1] == "print('test')"
    assert mocked_run.call_args.kwargs["timeout"] == 10
    assert mocked_run.call_args.kwargs["check"] is False
