from datetime import datetime
from typing import Literal

import regex
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.evaluation_contracts import FunctionalConfig


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Criterion(StrictModel):
    name: str = Field(min_length=1, max_length=120)
    kind: Literal["exact", "contains", "regex"]
    reference: str = Field(min_length=1, max_length=10000)
    weight: int = Field(default=1, ge=1, le=100)
    case_sensitive: bool = True
    category: str = Field(default="general", min_length=1, max_length=80)

    @model_validator(mode="after")
    def bounded_regex(self):
        if self.kind == "regex":
            if len(self.reference) > 512 or self.reference.count("(") > 20:
                raise ValueError("Regex limited to 512 characters and 20 groups")
            if any(int(n) > 1000 for n in regex.findall(r"\d+", self.reference)):
                raise ValueError("Regex numeric bounds are limited to 1000")
            try:
                regex.compile(self.reference)
            except regex.error:
                raise ValueError("Invalid regex") from None
        return self


class RubricCategory(StrictModel):
    name: str = Field(min_length=1, max_length=80)
    weight: int = Field(default=1, ge=1, le=100)


class PythonAssessmentConfig(StrictModel):
    assignment_type: Literal["script", "function", "class", "concept"] = "script"

    required_concepts: list[str] = Field(default_factory=list, max_length=30)

    syntax_check: bool = True

    @field_validator("required_concepts")
    @classmethod
    def validate_concepts(cls, concepts):
        from app.services.concept_checker import CONCEPT_NODES

        unsupported = set(concepts) - set(CONCEPT_NODES)

        if unsupported:
            raise ValueError(f"Unsupported Python concepts: {sorted(unsupported)}")

        if len(concepts) != len(set(concepts)):
            raise ValueError("Required concepts must be unique")

        return concepts


class TaskInput(StrictModel):
    title: str = Field(min_length=1, max_length=200)
    description: str = Field(min_length=1, max_length=20000)
    language: str = Field(min_length=1, max_length=40, pattern=r"^[a-z0-9+#.-]+$")
    difficulty: Literal["easy", "medium", "hard"]
    expected_outcome: str = Field(min_length=1, max_length=20000)
    criteria: list[Criterion] = Field(default_factory=list, max_length=50)
    categories: list[RubricCategory] = Field(
        default_factory=lambda: [RubricCategory(name="general")], max_length=10
    )
    python_assessment: PythonAssessmentConfig | None = None
    evaluation_mode: Literal["text", "static", "functional", "hybrid"] | None = None
    functional_assessment: FunctionalConfig | None = None

    @field_validator("language", mode="before")
    @classmethod
    def normalize_language(cls, value):
        return value.strip().lower() if isinstance(value, str) else value

    @model_validator(mode="after")
    def valid_mode(self):
        mode = self.evaluation_mode or (
            "static" if self.language == "python" and self.python_assessment else "text"
        )
        if mode != "text" and self.language != "python":
            raise ValueError("Python evaluation modes require python language")
        if mode in {"static", "hybrid"} and self.python_assessment is None:
            raise ValueError("Static/hybrid evaluation requires Python configuration")
        if mode in {"functional", "hybrid"} and self.functional_assessment is None:
            raise ValueError("Functional/hybrid evaluation requires test cases")
        if mode not in {"functional", "hybrid"} and self.functional_assessment is not None:
            raise ValueError("Test cases require functional or hybrid mode")
        if mode == "hybrid":
            weights = self.functional_assessment.scoring
            if weights.syntax and not self.python_assessment.syntax_check:
                raise ValueError("Syntax scoring requires syntax validation")
            if weights.concepts and not self.python_assessment.required_concepts:
                raise ValueError("Concept scoring requires at least one required concept")
        return self

    @model_validator(mode="after")
    def valid_categories(self):
        if self.evaluation_mode in {"static", "functional", "hybrid"} and not self.criteria:
            self.categories = []
            return self
        if not self.criteria or not self.categories:
            raise ValueError("Text/static rubrics require at least one criterion and category")
        names = {category.name for category in self.categories}
        if len(names) != len(self.categories):
            raise ValueError("Category names must be unique")
        if names != {criterion.category for criterion in self.criteria}:
            raise ValueError(
                "Each category must be used; every criterion must reference a category"
            )
        return self

    @field_validator("criteria")
    @classmethod
    def unique_names(cls, criteria):
        if len({c.name for c in criteria}) != len(criteria):
            raise ValueError("Criterion names must be unique")
        return criteria


class TaskUpdate(TaskInput):
    expected_revision: int = Field(ge=1)


class TaskRead(StrictModel):
    # Read projections deliberately do not run write-only rubric completeness rules.
    model_config = ConfigDict(from_attributes=True)
    title: str
    description: str
    language: str
    difficulty: Literal["easy", "medium", "hard"]
    criteria: list[Criterion]
    categories: list[RubricCategory]
    python_assessment: PythonAssessmentConfig | None
    evaluation_mode: Literal["text", "static", "functional", "hybrid"] | None
    functional_assessment: dict | None
    expected_outcome: str | None
    can_edit: bool = False
    can_manage_access: bool = False
    confidential_fields_redacted: bool = False
    id: int
    revision: int
    owner_id: int | None
    archived_at: datetime | None
    created_at: datetime
    updated_at: datetime


class Submission(StrictModel):
    response: str = Field(min_length=1, max_length=50000)


class Feedback(BaseModel):
    criterion: str
    passed: bool
    earned_weight: int
    possible_weight: int
    message: str
    category: str = "general"
    contribution: float | None = None
    reason: str | None = None


class EvaluationRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    task_id: int
    response: str | None
    submission_redacted: bool = False
    author_id: int | None
    status: str
    score: float | None
    test_results: list[dict] = Field(default_factory=list)
    score_breakdown: dict = Field(default_factory=dict)
    feedback: list[Feedback]
    task_snapshot: dict
    engine_version: str
    created_at: datetime


class TaskPage(BaseModel):
    items: list[TaskRead]
    total: int
    limit: int
    offset: int


class EvaluationPage(BaseModel):
    items: list[EvaluationRead]
    total: int
    limit: int
    offset: int


class ErrorDetail(BaseModel):
    location: list[str | int]
    message: str
    type: str


class ErrorBody(BaseModel):
    code: str
    message: str
    details: list[ErrorDetail]
    request_id: str | None


class ErrorResponse(BaseModel):
    error: ErrorBody
