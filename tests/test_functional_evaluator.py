from unittest.mock import patch

import pytest

from app.services.functional_evaluator import (
    evaluate_function_tests,
    evaluate_script,
    evaluate_script_tests,
)


def execution(stdout="", stderr="", passed=True):
    return {
        "passed": passed,
        "stdout": stdout,
        "stderr": stderr,
        "returncode": 0 if passed else 1,
        "timed_out": False,
    }


def test_script_correct_output():
    with patch(
        "app.services.functional_evaluator.run_python",
        return_value=execution(stdout="Hello\n"),
    ):
        result = evaluate_script("print('Hello')", "Hello")

    assert result["passed"] is True
    assert result["score"] == 100
    assert result["actual"] == "Hello"
    assert result["expected"] == "Hello"


def test_script_incorrect_output():
    with patch(
        "app.services.functional_evaluator.run_python",
        return_value=execution(stdout="Wrong"),
    ):
        result = evaluate_script("print('Wrong')", "Correct")

    assert result["passed"] is False
    assert result["score"] == 0
    assert result["actual"] == "Wrong"


def test_script_execution_failure():
    with patch(
        "app.services.functional_evaluator.run_python",
        return_value=execution(
            stderr="ZeroDivisionError",
            passed=False,
        ),
    ):
        result = evaluate_script("1 / 0", "0")

    assert result["passed"] is False
    assert result["score"] == 0
    assert result["message"] == "Program execution failed"
    assert result["execution"]["stderr"] == "ZeroDivisionError"


def test_script_ignores_surrounding_whitespace():
    with patch(
        "app.services.functional_evaluator.run_python",
        return_value=execution(stdout="  Hello\n"),
    ):
        result = evaluate_script("print('Hello')", " Hello ")

    assert result["passed"] is True
    assert result["score"] == 100


def test_script_tests_empty_cases():
    with pytest.raises(ValueError, match="At least one test case"):
        evaluate_script_tests("print('Hello')", [])


def test_script_tests_partial_score():
    cases = [
        {"name": "Correct output", "expected_output": "Hello"},
        {"name": "Incorrect output", "expected_output": "World"},
    ]

    with patch(
        "app.services.functional_evaluator.run_python",
        return_value=execution(stdout="Hello\n"),
    ) as mocked_run:
        result = evaluate_script_tests("print('Hello')", cases)

    assert result["score"] == 50.0
    assert result["passed_tests"] == 1
    assert result["total_tests"] == 2
    assert result["results"][0]["passed"] is True
    assert result["results"][1]["passed"] is False
    assert mocked_run.call_count == 1


def test_script_tests_execution_failure():
    cases = [
        {"name": "Output check", "expected_output": "Hello"},
    ]

    with patch(
        "app.services.functional_evaluator.run_python",
        return_value=execution(
            stdout="Hello",
            stderr="RuntimeError",
            passed=False,
        ),
    ):
        result = evaluate_script_tests("print('Hello')", cases)

    assert result["score"] == 0
    assert result["passed_tests"] == 0


def test_invalid_function_name():
    with pytest.raises(ValueError, match="Invalid function name"):
        evaluate_function_tests(
            "def add(): pass",
            "invalid-name",
            [{"name": "Test", "expected": 1}],
        )


def test_function_tests_empty_cases():
    with pytest.raises(ValueError, match="At least one test case"):
        evaluate_function_tests("def add(): pass", "add", [])


def test_function_tests_full_score():
    cases = [
        {"name": "Positive", "args": [2, 3], "expected": 5},
        {"name": "Negative", "args": [-2, -3], "expected": -5},
        {"name": "Zero", "args": [0, 0], "expected": 0},
    ]

    with patch(
        "app.services.functional_evaluator.run_python",
        side_effect=[
            execution(stdout="5"),
            execution(stdout="-5"),
            execution(stdout="0"),
        ],
    ) as mocked_run:
        result = evaluate_function_tests(
            "def add(a, b): return a + b",
            "add",
            cases,
        )

    assert result["score"] == 100.0
    assert result["passed_tests"] == 3
    assert result["total_tests"] == 3
    assert mocked_run.call_count == 3
    assert all(item["passed"] for item in result["results"])


def test_function_tests_partial_score():
    cases = [
        {"name": "Positive", "args": [2, 3], "expected": 5},
        {"name": "Negative", "args": [-2, -3], "expected": -5},
        {"name": "Zero", "args": [0, 0], "expected": 0},
    ]

    with patch(
        "app.services.functional_evaluator.run_python",
        side_effect=[
            execution(stdout="-1"),
            execution(stdout="1"),
            execution(stdout="0"),
        ],
    ):
        result = evaluate_function_tests(
            "def add(a, b): return a - b",
            "add",
            cases,
        )

    assert result["score"] == 33.33
    assert result["passed_tests"] == 1
    assert result["total_tests"] == 3


def test_function_execution_failure():
    cases = [
        {"name": "Runtime error", "args": [], "expected": 10},
    ]

    with patch(
        "app.services.functional_evaluator.run_python",
        return_value=execution(
            stderr="ZeroDivisionError",
            passed=False,
        ),
    ):
        result = evaluate_function_tests(
            "def calculate(): return 1 / 0",
            "calculate",
            cases,
        )

    assert result["score"] == 0
    assert result["results"][0]["passed"] is False
    assert result["results"][0]["actual"] is None
    assert result["results"][0]["error"] == "ZeroDivisionError"


def test_function_invalid_json_output():
    cases = [
        {"name": "Invalid output", "expected": 10},
    ]

    with patch(
        "app.services.functional_evaluator.run_python",
        return_value=execution(stdout="Not valid JSON"),
    ):
        result = evaluate_function_tests(
            "def calculate(): return 10",
            "calculate",
            cases,
        )

    assert result["score"] == 0
    assert result["results"][0]["actual"] is None
    assert result["results"][0]["passed"] is False


@pytest.mark.parametrize(
    "stdout,expected",
    [
        ('"Hello"', "Hello"),
        ("[1, 2, 3]", [1, 2, 3]),
        ('{"name": "Student"}', {"name": "Student"}),
        ("true", True),
        ("null", None),
        ("3.14", 3.14),
    ],
)
def test_function_return_types(stdout, expected):
    with patch(
        "app.services.functional_evaluator.run_python",
        return_value=execution(stdout=stdout),
    ):
        result = evaluate_function_tests(
            "def example(): pass",
            "example",
            [{"name": "Return type", "expected": expected}],
        )

    assert result["score"] == 100
    assert result["results"][0]["actual"] == expected
    assert result["results"][0]["passed"] is True
