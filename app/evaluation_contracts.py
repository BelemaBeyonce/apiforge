"""Bounded transport/configuration contracts shared with the private worker (no DB imports)."""

import json
import keyword
import math
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, JsonValue, model_validator


def bounded_json(value, depth=0):
    if depth > 12:
        raise ValueError("JSON nesting is limited to 12 levels")
    if isinstance(value, float) and not math.isfinite(value):
        raise ValueError("JSON numbers must be finite")
    if isinstance(value, dict):
        for item in value.values():
            bounded_json(item, depth + 1)
    elif isinstance(value, list):
        for item in value:
            bounded_json(item, depth + 1)
    if depth == 0 and len(json.dumps(value, allow_nan=False).encode()) > 16384:
        raise ValueError("JSON value exceeds 16 KiB")
    return value


class Contract(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class CaseInput(Contract):
    args: list[JsonValue] = Field(default_factory=list, max_length=20)
    kwargs: dict[str, JsonValue] = Field(default_factory=dict, max_length=20)
    stdin: str = Field(default="", max_length=8192)

    @model_validator(mode="after")
    def bounded(self):
        bounded_json(self.model_dump())
        return self


class TestCase(CaseInput):
    name: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=500)
    expected: JsonValue
    weight: int = Field(default=1, ge=1, le=100)
    visibility: Literal["public", "hidden"] = "public"


class Scoring(Contract):
    syntax: int = Field(default=20, ge=0, le=100)
    concepts: int = Field(default=20, ge=0, le=100)
    functional: int = Field(default=60, ge=1, le=100)

    @model_validator(mode="after")
    def total(self):
        if self.syntax + self.concepts + self.functional != 100:
            raise ValueError("Hybrid scoring weights must total 100")
        return self


class FunctionalConfig(Contract):
    version: Literal[1] = 1
    assignment_type: Literal["function", "script"] = "function"
    function_name: str = Field(default="", max_length=80)
    test_cases: list[TestCase] = Field(min_length=1, max_length=20)
    timeout_seconds: float = Field(default=2, ge=0.25, le=3)
    output_comparison: Literal["exact", "strip"] = "exact"
    scoring: Scoring = Field(default_factory=Scoring)

    @model_validator(mode="after")
    def valid_assignment(self):
        if self.assignment_type == "function" and (
            not self.function_name.isidentifier() or keyword.iskeyword(self.function_name)
        ):
            raise ValueError("A valid Python function name is required")
        if len({case.name for case in self.test_cases}) != len(self.test_cases):
            raise ValueError("Test names must be unique")
        for case in self.test_cases:
            if self.assignment_type == "script" and (
                case.args or case.kwargs or not isinstance(case.expected, str)
            ):
                raise ValueError("Script tests require string expected stdout and no arguments")
            if self.assignment_type == "function" and case.stdin:
                raise ValueError("Function tests use args/kwargs, not stdin")
        bounded_json(self.model_dump())
        return self


class RunnerJob(Contract):
    code: str = Field(min_length=1, max_length=50000)
    assignment_type: Literal["function", "script"]
    function_name: str = Field(default="", max_length=80)
    cases: list[CaseInput] = Field(min_length=1, max_length=20)
    timeout_seconds: float = Field(ge=0.25, le=3)

    @model_validator(mode="after")
    def bounded(self):
        if self.assignment_type == "function" and (
            not self.function_name.isidentifier() or keyword.iskeyword(self.function_name)
        ):
            raise ValueError("Invalid function name")
        return self


class RunnerResult(Contract):
    status: Literal["returned", "runtime_error", "timed_out", "infrastructure_unavailable"]
    value: JsonValue = None
    reason: str = Field(default="", max_length=80)
    duration_ms: int = Field(default=0, ge=0, le=30000)

    @model_validator(mode="after")
    def bounded(self):
        bounded_json(self.value)
        return self
