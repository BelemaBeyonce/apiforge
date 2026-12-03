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
class UnsupportedOutput(Exception): pass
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
        try:
            packet = json.dumps({"value": value}, allow_nan=False)
        except (ValueError, TypeError, RecursionError):
            raise UnsupportedOutput()
        sys.stdout.write(packet)
except BaseException as error:
    sys.stderr.write(type(error).__name__)
    sys.exit(42)
"""


def resource_limits_supported(data) -> bool:
    """Validate one Docker info snapshot; missing/malformed fields always fail closed."""
    try:
        if not isinstance(data, dict):
            return False
        security = data.get("SecurityOptions")
        return (
            data.get("OSType") == "linux"
            and data.get("CgroupVersion") == "2"
            and data.get("CgroupDriver") in {"systemd", "cgroupfs"}
            and all(
                data.get(name) is True
                for name in ("MemoryLimit", "SwapLimit", "PidsLimit", "CpuCfsQuota", "CpuCfsPeriod")
            )
            and isinstance(security, list)
            and any(
                isinstance(option, str) and option.split(",", 1)[0] == "name=seccomp"
                for option in security
            )
        )
    except (TypeError, ValueError):
        return False


def resource_limits_available(docker_host: str) -> bool:
    """Flags are not enforcement: rootless daemons without cgroup delegation must fail closed."""
    import json

    try:
        info = subprocess.run(
            ["docker", "--host", docker_host, "info", "--format", "{{json .}}"],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            timeout=2,
            check=False,
        )
        if info.returncode:
            return False
        return resource_limits_supported(json.loads(info.stdout))
    except (OSError, ValueError, TypeError, subprocess.SubprocessError):
        return False


def run_isolated(request: dict, *, timeout: float, image: str, docker_host: str) -> dict:
    """Private Linux worker only. All container bytes remain untrusted return data."""
    import json
    import os
    import re
    import selectors
    import time

    from app.evaluation_contracts import bounded_json

    if not re.fullmatch(r"sha256:[a-f0-9]{64}", image) or not docker_host.startswith("unix:///"):
        return {"status": "infrastructure_unavailable", "reason": "invalid_worker_configuration"}
    if not resource_limits_available(docker_host):
        return {
            "status": "infrastructure_unavailable",
            "reason": "resource_limits_unavailable",
            "duration_ms": 0,
        }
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
        payload = json.dumps(request, allow_nan=False).encode()
        written = 0
        os.set_blocking(process.stdin.fileno(), False)
        output = bytearray()
        with selectors.DefaultSelector() as selector:
            selector.register(process.stdout, selectors.EVENT_READ)
            selector.register(process.stdin, selectors.EVENT_WRITE)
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
                events = selector.select(timeout=0.05)
                for key, _ in events:
                    if key.fileobj is process.stdin:
                        try:
                            written += os.write(
                                process.stdin.fileno(), payload[written : written + 4096]
                            )
                        except BlockingIOError:
                            continue
                        if written == len(payload):
                            selector.unregister(process.stdin)
                            process.stdin.close()
                if not any(key.fileobj is process.stdout for key, _ in events):
                    continue
                chunk = os.read(process.stdout.fileno(), 4096)
                if not chunk:
                    code = process.wait(timeout=1)
                    disposition = subprocess.run(
                        docker
                        + ["inspect", "--format", "{{.State.Status}}|{{.State.ExitCode}}", name],
                        stdout=subprocess.PIPE,
                        stderr=subprocess.PIPE,
                        timeout=2,
                        check=False,
                    )
                    if (
                        disposition.returncode
                        or disposition.stdout.strip() != f"exited|{code}".encode()
                    ):
                        result = {
                            "status": "infrastructure_unavailable",
                            "reason": "container_state_unknown",
                        }
                        break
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
                    elif (
                        code in (125, 126, 127) or running_since is None or written != len(payload)
                    ):
                        result = {
                            "status": "infrastructure_unavailable",
                            "reason": "container_unavailable",
                        }
                    else:
                        reason = (
                            "missing_function"
                            if bytes(output) == b"LookupError"
                            else "unsupported_output"
                            if bytes(output) == b"UnsupportedOutput"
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
            try:
                if process.poll() is None:
                    try:
                        process.kill()
                    except ProcessLookupError:
                        pass
                process.wait(timeout=2)
            except subprocess.SubprocessError:
                result = {
                    "status": "infrastructure_unavailable",
                    "reason": "client_shutdown_failed",
                }
            finally:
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
