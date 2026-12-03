"""Exercise the acceptance runner's failure modes without executing submissions."""

import json
from pathlib import Path
from types import SimpleNamespace

import pytest

from examples import check_execution_host

pytest_plugins = ["pytester"]
ROOT = Path(__file__).resolve().parents[1]


@pytest.mark.parametrize(
    "source,extra,exitcode",
    [
        ("def test_required(): pass", [], 0),
        ("import pytest\ndef test_required(): pytest.skip('unsupported')", [], 1),
        ("import pytest\ndef test_required(): pytest.xfail('pending')", [], 1),
        ("import pytest\n@pytest.mark.xfail\ndef test_required(): pass", [], 1),
        ("def test_other(): pass", [], 4),
        ("def test_required(): pass", ["-k", "other"], 4),
        ("def test_required(): pass", ["--collect-only"], 1),
        (
            "import pytest\n@pytest.fixture\ndef resource(): pytest.skip('missing limits')\n"
            "def test_required(resource): pass",
            [],
            1,
        ),
        (
            "import pytest\n@pytest.fixture\ndef resource():\n    yield\n    assert False\n"
            "def test_required(resource): pass",
            [],
            1,
        ),
    ],
    ids=[
        "pass",
        "skip",
        "xfail",
        "xpass",
        "missing",
        "deselected",
        "not-run",
        "setup-skip",
        "cleanup-failed",
    ],
)
def test_required_gate_rejects_incomplete_or_nonpassing_cases(pytester, source, extra, exitcode):
    pytester.makepyfile(acceptance_gate=(ROOT / "integration/acceptance_gate.py").read_text())
    (pytester.path / "controlled_cases.json").write_text(json.dumps(["test_required"]))
    directory = pytester.path / "integration"
    directory.mkdir()
    (directory / "test_controlled_execution.py").write_text(source)
    result = pytester.runpytest_subprocess(
        "-p",
        "acceptance_gate",
        "--require-controlled-acceptance",
        "integration/test_controlled_execution.py",
        "-q",
        *extra,
    )
    assert result.ret == exitcode


@pytest.mark.parametrize("supported", [True, False])
def test_readonly_prerequisite_check(monkeypatch, supported, capsys):
    info = {
        "OSType": "linux",
        "CgroupVersion": "2",
        "CgroupDriver": "systemd",
        "MemoryLimit": supported,
        "PidsLimit": supported,
        "CpuCfsQuota": supported,
        "SwapLimit": supported,
        "PrivateUnreportedValue": "do-not-print",
    }
    monkeypatch.setattr(
        check_execution_host.subprocess,
        "run",
        lambda *a, **k: SimpleNamespace(stdout=json.dumps(info)),
    )
    monkeypatch.setattr(check_execution_host, "resource_limits_available", lambda host: supported)
    assert check_execution_host.check() == (0 if supported else 1)
    assert "do-not-print" not in capsys.readouterr().out


def test_unreachable_daemon_is_refused(monkeypatch):
    def unavailable(*args, **kwargs):
        raise OSError("socket unavailable")

    monkeypatch.setattr(check_execution_host.subprocess, "run", unavailable)
    assert check_execution_host.check() == 1


def test_timed_out_metadata_query_is_refused_and_identified(monkeypatch, capsys):
    def unavailable(*args, **kwargs):
        raise check_execution_host.subprocess.TimeoutExpired("docker info", timeout=5)

    monkeypatch.setattr(check_execution_host.subprocess, "run", unavailable)
    assert check_execution_host.check() == 1
    assert "timed out after 5 seconds" in capsys.readouterr().out
