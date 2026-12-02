import type { Task, FunctionalConfig } from "../../types/models";
import { Badge } from "../../components/shared";
export function ConfigurationSummary({ task }: { task: Task }) {
  const mode =
    task.evaluation_mode || (task.language === "python" && task.python_assessment ? "static" : "text");
  const functional = task.functional_assessment as FunctionalConfig | null;
  return (
    <>
      <h3>Evaluation requirements</h3>
      <div className="row wrap">
        <Badge>{mode}</Badge>
        {functional && <Badge>Controlled local execution</Badge>}
      </div>
      <p className="muted">
        {mode === "text"
          ? "Weighted reference checks inspect submitted text."
          : mode === "static"
            ? "Syntax and programming concepts are analyzed without running your code."
            : "Functional tests run only when an administrator enables a controlled local worker."}
      </p>
      {task.python_assessment && (
        <dl>
          <dt>Assignment</dt>
          <dd>{task.python_assessment.assignment_type}</dd>
          <dt>Syntax check</dt>
          <dd>
            {task.python_assessment.syntax_check ? "Enabled" : "Disabled"}
          </dd>
          <dt>Concepts</dt>
          <dd>
            {task.python_assessment.required_concepts
              ?.map((c) => c.replaceAll("_", " "))
              .join(", ") || "No required concepts"}
          </dd>
        </dl>
      )}
      {functional && (
        <>
          <dl>
            <dt>Assignment</dt>
            <dd>{functional.assignment_type}</dd>
            {functional.function_name && (
              <>
                <dt>Function</dt>
                <dd className="mono">{functional.function_name}</dd>
              </>
            )}
            <dt>Time limit</dt>
            <dd>
              {functional.timeout_seconds} seconds per case, plus bounded
              startup allowance
            </dd>
            <dt>Scoring</dt>
            <dd>
              {mode === "hybrid"
                ? `Syntax ${functional.scoring?.syntax}% · Concepts ${functional.scoring?.concepts}% · Functional ${functional.scoring?.functional}%`
                : "100% functional test correctness"}
            </dd>
            {!task.confidential_fields_redacted && (
              <>
                <dt>Hidden cases</dt>
                <dd>
                  {
                    functional.test_cases.filter(
                      (test) => test.visibility === "hidden",
                    ).length
                  }
                </dd>
              </>
            )}
          </dl>
          <h3>Public examples</h3>
          {functional.test_cases
            .filter((test) => test.visibility === "public")
            .map((test) => (
              <article className="rubric-display" key={test.name}>
                <strong>{test.name}</strong>
                <p className="muted">{test.description}</p>
                <div className="comparison-grid">
                  <div>
                    <small>Input</small>
                    <pre>
                      {functional.assignment_type === "script"
                        ? test.stdin
                        : JSON.stringify(
                            { args: test.args, kwargs: test.kwargs },
                            null,
                            2,
                          )}
                    </pre>
                  </div>
                  <div>
                    <small>Expected output</small>
                    <pre>{JSON.stringify(test.expected, null, 2)}</pre>
                  </div>
                </div>
              </article>
            ))}
        </>
      )}
    </>
  );
}
