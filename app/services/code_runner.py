import subprocess
import tempfile
import uuid

IMAGE = "python:3.12-slim"
MAX_OUTPUT = 10_000


def run_python(code: str, timeout: int = 5) -> dict:
    """
    Run Python code in a restricted Docker container.

    Development prototype only. Do not expose this runner
    to untrusted public submissions yet.
    """
    container_name = f"apiforge-{uuid.uuid4().hex}"
    command = [
        "docker",
        "run",
        "--rm",
        "--name",
        container_name,
        "--network",
        "none",
        "--read-only",
        "--cap-drop",
        "ALL",
        "--security-opt",
        "no-new-privileges",
        "--memory",
        "128m",
        "--memory-swap",
        "128m",
        "--cpus",
        "0.5",
        "--pids-limit",
        "32",
        "--user",
        "65534:65534",
        IMAGE,
        "python",
        "-I",
        "-B",
        "-c",
        code,
    ]

    try:
        with (
            tempfile.TemporaryFile(mode="w+b") as stdout_file,
            tempfile.TemporaryFile(mode="w+b") as stderr_file,
        ):
            result = subprocess.run(
                command,
                stdout=stdout_file,
                stderr=stderr_file,
                timeout=timeout,
                check=False,
            )

            stdout_file.seek(0)
            stderr_file.seek(0)

            stdout = stdout_file.read(MAX_OUTPUT).decode("utf-8", errors="replace")
            stderr = stderr_file.read(MAX_OUTPUT).decode("utf-8", errors="replace")

        return {
            "passed": result.returncode == 0,
            "stdout": stdout,
            "stderr": stderr,
            "returncode": result.returncode,
            "timed_out": False,
        }
    except subprocess.TimeoutExpired:
        subprocess.run(
            ["docker", "rm", "-f", container_name],
            capture_output=True,
            timeout=10,
            check=False,
        )

        return {
            "passed": False,
            "stdout": "",
            "stderr": "Execution exceeded the time limit",
            "returncode": None,
            "timed_out": True,
        }


# The legacy run_python helper above is retained for compatibility with prototype
# callers/tests. HTTP evaluation uses ONLY the separate worker + this bounded path.
HARNESS = r"""
import contextlib, io, json, sys
request = json.loads(sys.stdin.read())
try:
    if request["assignment_type"] == "script":
        sys.stdin = io.StringIO(request["stdin"])
        exec(compile(request["code"], "<submission>", "exec"), {"__name__": "__main__"})
    else:
        namespace = {"__name__": "__submission__"}
        with contextlib.redirect_stdout(io.StringIO()):
            exec(compile(request["code"], "<submission>", "exec"), namespace)
            function = namespace.get(request["function_name"])
            if not callable(function):
                raise LookupError("missing_function")
            value = function(*request["args"], **request["kwargs"])
        packet = json.dumps({"value": value}, allow_nan=False)
        sys.stdout.write(packet)
except BaseException as error:
    sys.stderr.write(type(error).__name__)
    sys.exit(42)
"""


def run_isolated(request: dict, *, timeout: float, image: str, docker_host: str) -> dict:
    """Private Linux worker only. All container bytes remain untrusted return data."""
    import json
    import re
    import selectors
    import time

    from app.evaluation_contracts import bounded_json

    if not re.fullmatch(r"sha256:[a-f0-9]{64}", image) or not docker_host.startswith("unix:///"):
        return {"status": "infrastructure_unavailable", "reason": "invalid_worker_configuration"}
    name = f"apiforge-controlled-{uuid.uuid4().hex}"
    docker = ["docker", "--host", docker_host]
    command = docker + [
        "create",
        "--name",
        name,
        "-i",
        "--pull=never",
        "--network=none",
        "--read-only",
        "--cap-drop=ALL",
        "--security-opt=no-new-privileges",
        "--memory=128m",
        "--memory-swap=128m",
        "--cpus=0.5",
        "--pids-limit=32",
        "--user=65534:65534",
        "--ulimit",
        "fsize=16384:16384",
        "--ulimit",
        "nofile=64:64",
        "--tmpfs",
        "/tmp:rw,noexec,nosuid,size=1m,mode=1777",
        "--env",
        "HTTP_PROXY=",
        "--env",
        "HTTPS_PROXY=",
        "--env",
        "ALL_PROXY=",
        "--env",
        "NO_PROXY=",
        image,
        "python",
        "-I",
        "-B",
        "-c",
        HARNESS,
    ]
    started = time.monotonic()
    process = None
    created = False
    running_since = None
    next_inspection = 0.0
    result = {"status": "infrastructure_unavailable", "reason": "worker_unavailable"}
    try:
        creation = subprocess.run(
            command, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=10, check=False
        )
        if creation.returncode:
            raise OSError("Container creation failed")
        created = True
        started = time.monotonic()
        process = subprocess.Popen(
            docker + ["start", "-ai", name],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
        )
        process.stdin.write(json.dumps(request, allow_nan=False).encode())
        process.stdin.close()
        output = bytearray()
        with selectors.DefaultSelector() as selector:
            selector.register(process.stdout, selectors.EVENT_READ)
            while True:
                now = time.monotonic()
                if running_since is None and now >= next_inspection:
                    state = subprocess.run(
                        docker + ["inspect", "--format", "{{.State.Status}}", name],
                        stdout=subprocess.PIPE,
                        stderr=subprocess.PIPE,
                        timeout=2,
                        check=False,
                    )
                    if state.returncode == 0 and state.stdout.strip() in {b"running", b"exited"}:
                        running_since = now
                    next_inspection = now + 0.1
                if running_since is not None and now - running_since > timeout:
                    result = {"status": "timed_out", "reason": "time_limit"}
                    break
                if running_since is None and now - started > 5:
                    result = {
                        "status": "infrastructure_unavailable",
                        "reason": "container_startup_timeout",
                    }
                    break
                if not selector.select(timeout=0.05):
                    continue
                chunk = process.stdout.read1(4096)
                if not chunk:
                    code = process.wait(timeout=1)
                    if code == 0:
                        if request["assignment_type"] == "script":
                            value = output.decode("utf-8", errors="strict")
                        else:
                            packet = json.loads(output)
                            if not isinstance(packet, dict) or set(packet) != {"value"}:
                                raise ValueError("Invalid output protocol")
                            value = packet["value"]
                            bounded_json(value)
                        result = {"status": "returned", "value": value, "reason": "returned"}
                    elif code in (125, 126, 127):
                        result = {
                            "status": "infrastructure_unavailable",
                            "reason": "container_unavailable",
                        }
                    else:
                        reason = (
                            "missing_function"
                            if bytes(output) == b"LookupError"
                            else "runtime_error"
                        )
                        result = {"status": "runtime_error", "reason": reason}
                    break
                output.extend(chunk)
                if len(output) > 16384:
                    result = {"status": "runtime_error", "reason": "output_limit"}
                    break
    except (ValueError, RecursionError):
        result = {"status": "runtime_error", "reason": "unsupported_output"}
    except (OSError, subprocess.SubprocessError):
        result = {"status": "infrastructure_unavailable", "reason": "worker_protocol_error"}
    finally:
        if process is not None:
            if process.poll() is None:
                process.kill()
                process.wait(timeout=2)
            process.stdout.close()
            if not process.stdin.closed:
                process.stdin.close()
        try:
            cleanup = subprocess.run(
                docker + ["rm", "-f", name],
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                timeout=5,
                check=False,
            )
            if cleanup.returncode or (not created and process is not None):
                result = {"status": "infrastructure_unavailable", "reason": "cleanup_failed"}
        except (OSError, subprocess.SubprocessError):
            result = {"status": "infrastructure_unavailable", "reason": "cleanup_failed"}
    result["duration_ms"] = round((time.monotonic() - started) * 1000)
    return result
