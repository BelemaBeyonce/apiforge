"""Explicit pytest plugin: every registered execution acceptance case must pass."""

import json
from pathlib import Path

import pytest

MANIFEST = Path(__file__).with_name("controlled_cases.json")
PREFIX = "integration/test_controlled_execution.py::"


def pytest_addoption(parser):
    parser.addoption(
        "--require-controlled-acceptance",
        action="store_true",
        help="Fail if any registered controlled execution case is missing, skipped or xfailed",
    )


def pytest_configure(config):
    if config.getoption("--require-controlled-acceptance"):
        config.pluginmanager.register(RequiredCases(), "apiforge-required-cases")


class RequiredCases:
    def __init__(self):
        names = json.loads(MANIFEST.read_text())
        if not names or len(names) != len(set(names)):
            raise pytest.UsageError(
                "Controlled acceptance manifest is empty or has duplicate cases"
            )
        self.required = {PREFIX + name for name in names}
        self.reports = {}

    def pytest_collection_finish(self, session):
        actual = {item.nodeid for item in session.items if item.nodeid.startswith(PREFIX)}
        if actual != self.required:
            raise pytest.UsageError(
                "Controlled acceptance collection differs from the required manifest. "
                f"Missing: {sorted(self.required - actual)}; extra: {sorted(actual - self.required)}"
            )

    def pytest_runtest_logreport(self, report):
        if report.nodeid in self.required:
            self.reports.setdefault(report.nodeid, []).append(report)

    def incomplete(self):
        return sorted(
            node
            for node in self.required
            if {report.when for report in self.reports.get(node, [])}
            != {"setup", "call", "teardown"}
            or any(
                report.outcome != "passed" or hasattr(report, "wasxfail")
                for report in self.reports.get(node, [])
            )
        )

    def pytest_sessionfinish(self, session, exitstatus):
        if self.incomplete() and exitstatus == pytest.ExitCode.OK:
            session.exitstatus = pytest.ExitCode.TESTS_FAILED

    def pytest_terminal_summary(self, terminalreporter):
        missing = self.incomplete()
        terminalreporter.section("Required controlled execution acceptance")
        if missing:
            terminalreporter.write_line(f"NOT ACCEPTED: {len(missing)} required cases did not pass")
            for node in missing:
                terminalreporter.write_line(node)
        else:
            terminalreporter.write_line(f"ACCEPTED: all {len(self.required)} required cases passed")
