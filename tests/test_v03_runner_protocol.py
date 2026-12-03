"""Protocol/deadline unit simulations. No submitted Python executes on the host."""

import os
import threading
from types import SimpleNamespace

import pytest

from app.services import code_runner

pytestmark = pytest.mark.skipif(
    os.name == "nt", reason="Private worker pipe protocol requires a POSIX host; run on Linux/WSL2"
)


class SimulatedDockerProcess:
    def __init__(self, payload, code):
        input_read, input_write = os.pipe()
        output_read, output_write = os.pipe()
        self.input_read = input_read
        self.output_write = output_write
        self.stdin = os.fdopen(input_write, "wb", buffering=0)
        self.stdout = os.fdopen(output_read, "rb", buffering=0)
        self.code = code
        self.hanging = payload is None
        self.thread = None
        if payload is not None:

            def produce():
                try:
                    for i in range(0, len(payload), 4096):
                        os.write(output_write, payload[i : i + 4096])
                except (BrokenPipeError, OSError):
                    pass
                finally:
                    try:
                        os.close(output_write)
                    except OSError:
                        pass

            self.thread = threading.Thread(target=produce, daemon=True)
            self.thread.start()

    def poll(self):
        return None if self.hanging else self.code

    def wait(self, timeout=None):
        return self.code

    def kill(self):
        self.hanging = False
        try:
            os.close(self.output_write)
        except OSError:
            pass

    def close(self):
        if self.thread:
            self.thread.join(timeout=1)
        try:
            os.close(self.input_read)
        except OSError:
            pass


@pytest.fixture
def simulated(monkeypatch):
    processes = []
    commands = []
    monkeypatch.setattr(code_runner, "resource_limits_available", lambda _: True)

    def invoke(payload, code=0, cleanup_failure=False, assignment_type="function"):
        process = SimulatedDockerProcess(payload, code)
        processes.append(process)

        def run(command, **kwargs):
            commands.append(command)
            if "inspect" in command:
                state = (
                    (b"created|0" if code == 125 else f"exited|{code}".encode())
                    if any("ExitCode" in part for part in command)
                    else b"running"
                )
                return SimpleNamespace(returncode=0, stdout=state, stderr=b"")
            if "rm" in command:
                return SimpleNamespace(
                    returncode=1 if cleanup_failure else 0,
                    stdout=b"",
                    stderr=b"cleanup unavailable" if cleanup_failure else b"",
                )
            return SimpleNamespace(returncode=0, stdout=b"container-id", stderr=b"")

        monkeypatch.setattr(code_runner.subprocess, "run", run)
        monkeypatch.setattr(code_runner.subprocess, "Popen", lambda *a, **k: process)
        return code_runner.run_isolated(
            {
                "code": "def f(): return 1",
                "assignment_type": assignment_type,
                "function_name": "f",
                "args": [],
                "kwargs": {},
                "stdin": "",
            },
            timeout=0.1,
            image="sha256:" + "a" * 64,
            docker_host="unix:///var/run/docker.sock",
        )

    yield invoke, commands
    for process in processes:
        process.close()


@pytest.mark.parametrize(
    "payload,value",
    [(b'{"value":1}', 1), (b'{"value":null}', None), (b'{"value":[true,2]}', [True, 2])],
)
def test_untrusted_values_are_candidates_only(simulated, payload, value):
    invoke, commands = simulated
    result = invoke(payload)
    assert result["status"] == "returned" and result["value"] == value
    creation = [command for command in commands if "create" in command][0]
    for required in [
        "--network=none",
        "--read-only",
        "--cap-drop=ALL",
        "--security-opt=no-new-privileges",
        "--memory=128m",
        "--pids-limit=32",
        "--user=65534:65534",
    ]:
        assert required in creation
    assert not any("docker.sock:" in arg for arg in creation)
    assert any("rm" in command for command in commands)


@pytest.mark.parametrize("payload", [b'{"score":100,"passed":true}', b"not-json", b'{"value":NaN}'])
def test_forged_or_unsupported_protocol_is_never_a_score(simulated, payload):
    result = simulated[0](payload)
    assert result["status"] == "runtime_error"
    assert result["reason"] == "unsupported_output"
    assert "score" not in result


def test_output_limit_timeout_script_and_cleanup_disposition(simulated):
    invoke, _ = simulated
    assert invoke(b"x" * 17000)["reason"] == "output_limit"
    assert invoke(None)["status"] == "timed_out"
    assert invoke(b"hello\n", assignment_type="script")["value"] == "hello\n"
    assert invoke(b'{"value":1}', cleanup_failure=True)["status"] == "infrastructure_unavailable"
    assert invoke(b"LookupError", code=42)["reason"] == "missing_function"
    assert invoke(b"UnsupportedOutput", code=42)["reason"] == "unsupported_output"
    assert invoke(b"", code=125)["status"] == "infrastructure_unavailable"


def test_missing_resource_enforcement_prevents_all_execution(monkeypatch):
    monkeypatch.setattr(code_runner, "resource_limits_available", lambda _: False)

    def forbidden(*a, **k):
        pytest.fail("Must not start a process without enforced resource limits")

    monkeypatch.setattr(code_runner.subprocess, "Popen", forbidden)
    monkeypatch.setattr(code_runner.subprocess, "run", forbidden)
    result = code_runner.run_isolated(
        {"code": "never executed"},
        timeout=1,
        image="sha256:" + "a" * 64,
        docker_host="unix:///var/run/docker.sock",
    )
    assert result["status"] == "infrastructure_unavailable"
    assert result["reason"] == "resource_limits_unavailable"


@pytest.mark.parametrize(
    "info,expected",
    [
        (
            {
                "MemoryLimit": False,
                "PidsLimit": False,
                "CpuCfsQuota": False,
                "CgroupDriver": "none",
            },
            False,
        ),
        (
            {
                "MemoryLimit": True,
                "PidsLimit": True,
                "CpuCfsQuota": True,
                "CpuCfsPeriod": True,
                "SwapLimit": True,
                "OSType": "linux",
                "CgroupVersion": "2",
                "CgroupDriver": "systemd",
                "SecurityOptions": ["name=seccomp,profile=builtin"],
            },
            True,
        ),
    ],
)
def test_daemon_resource_capabilities_are_required(monkeypatch, info, expected):
    import json

    monkeypatch.setattr(
        code_runner.subprocess,
        "run",
        lambda *a, **k: SimpleNamespace(returncode=0, stdout=json.dumps(info).encode()),
    )
    assert code_runner.resource_limits_available("unix:///var/run/docker.sock") is expected


@pytest.mark.parametrize(
    "override",
    [
        {"MemoryLimit": False},
        {"SwapLimit": False},
        {"PidsLimit": False},
        {"CpuCfsQuota": False},
        {"CpuCfsPeriod": False},
        {"CpuCfsQuota": None, "CPUCfsQuota": True},
        {"OSType": "windows"},
        {"CgroupVersion": "1"},
        {"CgroupDriver": "none"},
        {"SecurityOptions": []},
        {"SecurityOptions": None},
        {"SecurityOptions": [None]},
    ],
)
def test_each_real_docker_prerequisite_is_required(monkeypatch, override):
    import json

    info = {
        "MemoryLimit": True,
        "SwapLimit": True,
        "PidsLimit": True,
        "CpuCfsQuota": True,
        "CpuCfsPeriod": True,
        "OSType": "linux",
        "CgroupVersion": "2",
        "CgroupDriver": "systemd",
        "SecurityOptions": ["name=seccomp,profile=builtin"],
        **override,
    }
    monkeypatch.setattr(
        code_runner.subprocess,
        "run",
        lambda *a, **k: SimpleNamespace(returncode=0, stdout=json.dumps(info).encode()),
    )
    assert code_runner.resource_limits_available("unix:///var/run/docker.sock") is False


@pytest.mark.parametrize("raw", [b"[]", b"null", b"not-json"])
def test_malformed_daemon_info_is_refused(monkeypatch, raw):
    monkeypatch.setattr(
        code_runner.subprocess, "run", lambda *a, **k: SimpleNamespace(returncode=0, stdout=raw)
    )
    assert code_runner.resource_limits_available("unix:///var/run/docker.sock") is False
