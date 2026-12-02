import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { useForm } from "react-hook-form";
import { FunctionalBuilder } from "../features/assessments/FunctionalBuilder";
import {
  blankFunctional,
  blankTask,
  functionalSchema,
  taskSchema,
  type TaskFormValues,
} from "../features/assessments/schema";
import { FunctionalResult } from "../features/evaluations/FunctionalResult";
import { ConfigurationSummary } from "../features/assessments/ConfigurationSummary";
import { Score } from "../components/shared";
import type { Evaluation, Task } from "../types/models";
function Builder() {
  const form = useForm<TaskFormValues>({
    defaultValues: {
      ...blankTask,
      evaluation_mode: "functional",
      functional_assessment: structuredClone(blankFunctional),
    },
  });
  return (
    <form>
      <FunctionalBuilder form={form} hybrid={false} />
    </form>
  );
}
describe("v0.3 functional configuration and display", () => {
  it("normalizes language while validating the chosen evaluation mode", () => {
    const config = { ...structuredClone(blankFunctional), function_name: "f" };
    const parsed = taskSchema.parse({
      ...blankTask,
      title: "A task",
      description: "A challenge",
      expected_outcome: "Private reference",
      language: "  Python  ",
      evaluation_mode: "functional",
      criteria: [],
      categories: [],
      functional_assessment: config,
    });
    expect(parsed.language).toBe("python");
    expect(
      taskSchema.safeParse({ ...parsed, functional_assessment: null }).success,
    ).toBe(false);
  });
  it("rejects non-finite, oversized and invalid scoring configuration", () => {
    const config = { ...structuredClone(blankFunctional), function_name: "f" };
    expect(
      functionalSchema.safeParse({
        ...config,
        scoring: { syntax: 20, concepts: 20, functional: 20 },
      }).success,
    ).toBe(false);
    expect(
      functionalSchema.safeParse({
        ...config,
        test_cases: [{ ...config.test_cases[0], expected: Infinity }],
      }).success,
    ).toBe(false);
    expect(
      functionalSchema.safeParse({
        ...config,
        test_cases: [{ ...config.test_cases[0], expected: "x".repeat(17000) }],
      }).success,
    ).toBe(false);
  });
  it("offers JSON validation and preserves test identity when reordering", async () => {
    render(<Builder />);
    const user = userEvent.setup();
    const args = screen.getByLabelText("Positional arguments (JSON array)", {
      exact: true,
    });
    fireEvent.change(args, { target: { value: "{}" } });
    expect(screen.getByRole("alert")).toHaveTextContent("Use a JSON array.");
    fireEvent.change(args, { target: { value: "[[1,2]]" } });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Add test case" }));
    expect(screen.getAllByLabelText("Test name", { exact: true })).toHaveLength(
      2,
    );
    await user.click(
      screen.getAllByRole("button", { name: "Move earlier" })[1],
    );
    expect(
      screen.getAllByLabelText("Test name", { exact: true })[0],
    ).toHaveValue("Test 2");
    await user.click(screen.getAllByRole("button", { name: "Remove test" })[0]);
    expect(screen.getAllByLabelText("Test name", { exact: true })).toHaveLength(
      1,
    );
    expect(
      screen.getByLabelText("Positional arguments (JSON array)", {
        exact: true,
      }),
    ).toHaveValue("[[1,2]]");
  });
  it("does not turn infrastructure failure into a zero score", () => {
    render(
      <>
        <Score value={null} />
        <FunctionalResult
          evaluation={
            {
              score: null,
              submission_redacted: false,
              test_results: [
                {
                  visibility: "hidden",
                  status: "infrastructure_unavailable",
                  weight: 1,
                },
              ],
              score_breakdown: {
                tests_passed: 0,
                tests_total: 1,
                weights: { functional: 100 },
                scores: { functional: null },
                contributions: { functional: null },
              },
              id: 1,
              task_id: 1,
              response: "def f(): pass",
              author_id: 1,
              status: "infrastructure_unavailable",
              feedback: [],
              task_snapshot: {},
              engine_version: "python-controlled-v1",
              created_at: "2026-12-02T12:00:00Z",
            } as Evaluation
          }
        />
      </>,
    );
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    expect(
      screen.getByText(
        "Execution infrastructure was unavailable. No learner score was assigned.",
      ),
    ).toBeVisible();
    expect(screen.queryByText("0/100")).not.toBeInTheDocument();
  });
  it("shows public examples without presenting hidden test material", () => {
    const config = {
      ...blankFunctional,
      function_name: "f",
      test_cases: [
        {
          ...blankFunctional.test_cases[0],
          name: "Public example",
          args: [1],
          expected: 2,
        },
        {
          ...blankFunctional.test_cases[0],
          name: "SECRET-CASE",
          args: ["SECRET-INPUT"],
          expected: "SECRET-OUTPUT",
          visibility: "hidden",
        },
      ],
    };
    render(
      <ConfigurationSummary
        task={
          {
            evaluation_mode: "functional",
            python_assessment: null,
            functional_assessment: config,
            confidential_fields_redacted: true,
          } as unknown as Task
        }
      />,
    );
    expect(screen.getByText("Public example")).toBeVisible();
    expect(screen.queryByText(/SECRET/)).not.toBeInTheDocument();
    expect(screen.queryByText("Hidden cases")).not.toBeInTheDocument();
  });
});
