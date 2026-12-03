import test from "node:test";
import assert from "node:assert/strict";
import Reporter from "./required-execution-reporter.mjs";
const item = {
  id: "required",
  title:
    "controlled functional assessment distinguishes correct and incorrect code and protects hidden cases",
  expectedStatus: "passed",
};
for (const scenario of [
  "passed",
  "skipped",
  "failed",
  "expected-failure",
  "missing",
  "extra",
  "not-run",
  "error",
]) {
  test(`controlled browser gate: ${scenario}`, async () => {
    const reporter = new Reporter();
    const tests =
      scenario === "missing"
        ? []
        : scenario === "extra"
          ? [item, { ...item, id: "extra" }]
          : [item];
    reporter.onBegin({}, { allTests: () => tests });
    if (scenario === "error") reporter.onError(new Error("runner failed"));
    if (tests.length && scenario !== "not-run") {
      reporter.onTestEnd(
        {
          ...item,
          expectedStatus: scenario === "expected-failure" ? "failed" : "passed",
        },
        {
          status: ["skipped", "failed"].includes(scenario)
            ? scenario
            : "passed",
        },
      );
    }
    const result = await reporter.onEnd({ status: "passed" });
    assert.equal(result.status, scenario === "passed" ? "passed" : "failed");
  });
}
