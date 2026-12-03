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
def image(request):
    if not resource_limits_available("unix:///var/run/docker.sock"):
        message = "Docker does not enforce memory/PID/CPU cgroup limits; execution is forbidden"
        if request.config.getoption("--require-controlled-acceptance", default=False):
            pytest.fail(message)
        pytest.skip(message)
    if os.environ.get("RUNNER_IMAGE"):
        return os.environ["RUNNER_IMAGE"]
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


def execute(code, image, args=None, assignment_type="function", stdin="", timeout=0.75):
    return run_isolated(
        {
            "code": code,
            "assignment_type": assignment_type,
            "function_name": "filter_even",
            "args": args or [],
            "kwargs": {},
            "stdin": stdin,
        },
        timeout=timeout,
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
    ids=["comprehension-correct", "loop-correct", "identity-incorrect"],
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
    assert breakdown["scores"]["syntax"] == 100
    if expected_passes < 5:
        assert score < 100 and breakdown["scores"]["functional"] < 100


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
    ids=["missing-function", "runtime-error", "infinite-loop", "unsupported-output"],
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
    interfaces = execute(
        "def filter_even(x):\n    import os\n    return os.listdir('/sys/class/net')",
        image,
        [[]],
    )
    assert interfaces["status"] == "returned", interfaces
    assert interfaces["value"] == ["lo"]
    assert "1.1.1.1" not in str(network)


def test_script_stdin(image):
    result = execute("print(input().upper())", image, assignment_type="script", stdin="hello\n")
    assert result["status"] == "returned"
    assert result["value"] == "HELLO\n"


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
    # A timeout alone does not prove the memory limit: this must fail before returning.
    memory = execute("x = bytearray(512 * 1024 * 1024)", image, assignment_type="script", timeout=3)
    assert memory["status"] == "runtime_error", memory
    # Bounded sequential children, not an exponential fork bomb. Observe EAGAIN before 40.
    processes = execute(
        """def filter_even(x):
    import subprocess
    children = []
    limited = False
    try:
        for _ in range(40):
            try:
                children.append(subprocess.Popen(['sleep', '5']))
            except BlockingIOError:
                limited = True
                break
        return {'spawned': len(children), 'limited': limited}
    finally:
        for child in children:
            child.terminate()
        for child in children:
            child.wait()
""",
        image,
        [[]],
        timeout=3,
    )
    assert processes["status"] == "returned", processes
    assert processes["value"]["limited"] is True
    assert 1 <= processes["value"]["spawned"] <= 31


def test_cgroup_limits_are_visible_inside_the_actual_container(image):
    result = execute(
        """def filter_even(x):
    from pathlib import Path
    return {name: Path('/sys/fs/cgroup', name).read_text().strip()
            for name in ['memory.max', 'memory.swap.max', 'pids.max', 'cpu.max']}
""",
        image,
        [[]],
    )
    assert result["status"] == "returned", result
    assert result["value"]["memory.max"] == str(128 * 1024 * 1024)
    assert result["value"]["memory.swap.max"] == "0"
    assert result["value"]["pids.max"] == "32"
    quota, period = result["value"]["cpu.max"].split()
    assert quota != "max" and int(quota) / int(period) == 0.5


def test_readonly_root_nonroot_and_no_privilege_escalation(image):
    result = execute(
        """def filter_even(x):
    import os
    from pathlib import Path
    try:
        Path('/apiforge-must-not-write').write_text('forbidden')
        readonly = False
    except OSError:
        readonly = True
    Path('/tmp/allowed').write_text('temporary')
    status = dict(line.split(':', 1) for line in Path('/proc/self/status').read_text().splitlines())
    return {'uid': os.geteuid(), 'readonly': readonly,
            'nnp': status['NoNewPrivs'].strip(), 'caps': status['CapEff'].strip(),
            'seccomp': status['Seccomp'].strip(), 'worker_token': os.environ.get('RUNNER_TOKEN'),
            'socket': Path('/var/run/docker.sock').exists()}
""",
        image,
        [[]],
    )
    assert result["status"] == "returned", result
    assert result["value"] == {
        "uid": 65534,
        "readonly": True,
        "nnp": "1",
        "caps": "0000000000000000",
        "seccomp": "2",
        "worker_token": None,
        "socket": False,
    }


def test_syntax_errors_are_zero_and_never_sent_to_worker(monkeypatch, image):
    def forbidden(*args):
        pytest.fail("Invalid syntax must not reach the worker")

    monkeypatch.setattr(service, "worker_results", forbidden)
    score, feedback, cases, breakdown, status = service.evaluate_controlled(
        "def filter_even(:",
        {
            "function_name": "filter_even",
            "test_cases": [{"name": "syntax", "args": [[2]], "expected": [2]}],
        },
        None,
        False,
    )
    assert status == "completed" and score == 0
    assert feedback[0]["reason"] == "syntax_error"
    assert cases[0]["status"] == "not_evaluated"
    assert breakdown["scores"]["functional"] == 0


def test_cpu_work_is_throttled(image):
    result = execute(
        """def filter_even(x):
    import time
    from pathlib import Path
    def throttled():
        stats = dict(line.split() for line in Path('/sys/fs/cgroup/cpu.stat').read_text().splitlines())
        return int(stats['nr_throttled'])
    before = throttled()
    deadline = time.monotonic() + 1.1
    while time.monotonic() < deadline:
        pass
    return throttled() > before
""",
        image,
        [[]],
        timeout=3,
    )
    assert result["status"] == "returned", result
    assert result["value"] is True


def test_no_orphaned_containers(image):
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
