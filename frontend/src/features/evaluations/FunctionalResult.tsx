import type { Evaluation } from "../../types/models";
import { Badge } from "../../components/shared";
type TestResult = {
  name?: string;
  status: string;
  visibility: string;
  weight: number;
  expected?: unknown;
  actual?: unknown;
  duration_ms?: number | null;
  reason?: string;
};
type Breakdown = {
  weights?: Record<string, number>;
  scores?: Record<string, number | null>;
  contributions?: Record<string, number | null>;
  tests_passed?: number;
  tests_total?: number;
};
export function FunctionalResult({ evaluation }: { evaluation: Evaluation }) {
  const tests = evaluation.test_results as TestResult[];
  const breakdown = evaluation.score_breakdown as Breakdown;
  if (!tests?.length) return null;
  return (
    <section className="panel padded">
      <h2>Functional evaluation evidence</h2>
      <p className="muted">
        {breakdown.tests_passed} of {breakdown.tests_total} tests passed.
        Completed evaluation does not necessarily mean a correct solution.
      </p>
      {evaluation.score === null && (
        <p role="alert" className="notice">
          Execution infrastructure was unavailable. No learner score was
          assigned.
        </p>
      )}
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Component</th>
              <th>Raw score</th>
              <th>Weight</th>
              <th>Contribution</th>
            </tr>
          </thead>
          <tbody>
            {Object.entries(breakdown.weights || {}).map(([key, weight]) => (
              <tr key={key}>
                <td>{key}</td>
                <td>{breakdown.scores?.[key] ?? "Not evaluated"}</td>
                <td>{weight}%</td>
                <td>{breakdown.contributions?.[key] ?? "Not evaluated"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {tests.map((test, index) => (
        <article className="rubric-display" key={index}>
          <div className="row between wrap">
            <strong>{test.name || `Hidden test ${index + 1}`}</strong>
            <Badge>{test.status.replaceAll("_", " ")}</Badge>
          </div>
          <p className="muted">
            Weight {test.weight}
            {test.visibility === "public" &&
            test.duration_ms !== null &&
            test.duration_ms !== undefined
              ? ` · ${test.duration_ms} ms`
              : ""}
          </p>
          {test.visibility === "public" &&
            test.status !== "not_evaluated" &&
            test.status !== "infrastructure_unavailable" && (
              <div className="comparison-grid">
                <div>
                  <small>Expected</small>
                  <pre>{JSON.stringify(test.expected, null, 2)}</pre>
                </div>
                <div>
                  <small>Actual</small>
                  <pre>{JSON.stringify(test.actual, null, 2)}</pre>
                </div>
              </div>
            )}
          {test.reason && test.visibility === "public" && (
            <p className="muted">{test.reason.replaceAll("_", " ")}</p>
          )}
        </article>
      ))}
    </section>
  );
}
