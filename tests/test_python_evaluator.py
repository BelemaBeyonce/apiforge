import pytest

from app.services.concept_checker import check_concepts
from app.services.python_evaluator import evaluate_python
from app.services.syntax_checker import check_syntax


def test_valid_python_syntax():
    result = check_syntax("x = 10\nprint(x)")

    assert result["passed"] is True
    assert result["error_type"] is None
    assert result["message"] == "Valid Python syntax"
    assert result["line"] is None
    assert result["column"] is None


def test_invalid_python_syntax():
    result = check_syntax("def broken(")

    assert result["passed"] is False
    assert result["error_type"] == "SyntaxError"
    assert result["message"]
    assert result["line"] == 1
    assert result["column"] is not None


def test_indentation_error():
    result = check_syntax("if True:\nprint('hello')")

    assert result["passed"] is False
    assert result["error_type"] == "IndentationError"


@pytest.mark.parametrize(
    "concept,code",
    [
        ("variables", "x = 10"),
        ("conditionals", "if True:\n    pass"),
        ("for_loops", "for i in range(5):\n    pass"),
        ("while_loops", "while False:\n    pass"),
        ("functions", "def greet():\n    pass"),
        ("classes", "class Student:\n    pass"),
        ("try_except", "try:\n    pass\nexcept Exception:\n    pass"),
        ("list_comprehensions", "[x for x in range(5)]"),
        ("dict_comprehensions", "{x: x for x in range(5)}"),
        ("set_comprehensions", "{x for x in range(5)}"),
        ("imports", "import math"),
        ("return_statements", "def add():\n    return 2"),
        ("with_statements", "with open('file.txt') as f:\n    pass"),
    ],
)
def test_supported_concepts(concept, code):
    result = check_concepts(code, [concept])

    assert result["passed"] is True
    assert result["results"][concept] is True


def test_missing_concepts():
    result = check_concepts(
        "x = 10",
        ["variables", "functions", "for_loops"],
    )

    assert result["passed"] is False
    assert result["results"] == {
        "variables": True,
        "functions": False,
        "for_loops": False,
    }


def test_invalid_syntax_in_concept_checker():
    result = check_concepts("def broken(", ["functions"])

    assert result["passed"] is False
    assert "SyntaxError" in result["error"]
    assert result["results"] == {}


def test_unsupported_concept():
    with pytest.raises(ValueError, match="Unsupported concept"):
        check_concepts("x = 10", ["unknown_concept"])


def test_empty_concept_requirements():
    result = check_concepts("x = 10", [])

    assert result["passed"] is True
    assert result["results"] == {}


def test_comments_do_not_count_as_concepts():
    result = check_concepts(
        "# def example():\n# for i in range(5):",
        ["functions", "for_loops"],
    )

    assert result["passed"] is False
    assert result["results"] == {
        "functions": False,
        "for_loops": False,
    }


def test_python_evaluation_full_score():
    code = "def add(a, b):\n    return a + b"

    config = {
        "syntax_check": True,
        "required_concepts": [
            "functions",
            "return_statements",
        ],
    }

    score, feedback = evaluate_python(code, config)

    assert score == 100
    assert len(feedback) == 3
    assert all(item["passed"] for item in feedback)


def test_python_evaluation_partial_score():
    score, feedback = evaluate_python(
        "x = 10",
        {
            "syntax_check": True,
            "required_concepts": ["variables", "functions"],
        },
    )

    assert score == 70
    assert feedback[0]["passed"] is True
    assert feedback[1]["passed"] is True
    assert feedback[2]["passed"] is False
    assert feedback[2]["reason"] == "concept_missing"


def test_python_evaluation_invalid_syntax():
    score, feedback = evaluate_python(
        "def broken(",
        {
            "syntax_check": True,
            "required_concepts": ["functions"],
        },
    )

    assert score == 0
    assert len(feedback) == 2
    assert all(not item["passed"] for item in feedback)
    assert feedback[0]["reason"] == "syntax_error"


def test_python_evaluation_syntax_only():
    score, feedback = evaluate_python("x = 10", {})

    assert score == 100
    assert len(feedback) == 1
    assert feedback[0]["category"] == "syntax"


def test_python_evaluation_concepts_only():
    score, feedback = evaluate_python(
        "x = 10",
        {
            "syntax_check": False,
            "required_concepts": ["variables", "functions"],
        },
    )

    assert score == 50
    assert len(feedback) == 2
    assert all(item["category"] == "concepts" for item in feedback)


def test_python_evaluation_no_enabled_checks():
    score, feedback = evaluate_python(
        "x = 10",
        {
            "syntax_check": False,
            "required_concepts": [],
        },
    )

    assert score == 0.0
    assert feedback == []


def test_python_evaluation_deterministic():
    code = "x = 10"
    config = {
        "syntax_check": True,
        "required_concepts": ["variables"],
    }

    assert evaluate_python(code, config) == evaluate_python(code, config)


def test_static_evaluation_does_not_execute_code(tmp_path):
    target = tmp_path / "must-not-exist.txt"

    code = f"from pathlib import Path\nPath({str(target)!r}).touch()"

    score, feedback = evaluate_python(
        code,
        {
            "syntax_check": True,
            "required_concepts": ["imports"],
        },
    )

    assert score == 100
    assert all(item["passed"] for item in feedback)
    assert not target.exists()
