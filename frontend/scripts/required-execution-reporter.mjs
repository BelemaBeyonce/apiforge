import { log } from "node:console";

// Dedicated acceptance reporter: a skipped/xfail/missing browser case cannot be green.
const requiredTitle =
  "controlled functional assessment distinguishes correct and incorrect code and protects hidden cases";
export default class RequiredExecutionReporter {
  required = new Set();
  passed = new Set();
  invalid = false;
  onBegin(_config, suite) {
    const tests = suite.allTests();
    this.invalid = tests.length !== 1 || tests[0]?.title !== requiredTitle;
    this.required = new Set(tests.map((test) => test.id));
  }
  onTestEnd(test, result) {
    if (result.status === "passed" && test.expectedStatus === "passed") {
      this.passed.add(test.id);
    } else {
      this.invalid = true;
    }
  }
  onError() {
    this.invalid = true;
  }
  async onEnd(result) {
    const accepted =
      result.status === "passed" &&
      !this.invalid &&
      this.required.size === 1 &&
      [...this.required].every((id) => this.passed.has(id));
    log(
      accepted
        ? "Controlled browser acceptance: PASSED"
        : "Controlled browser acceptance: REFUSED",
    );
    return { status: accepted ? "passed" : "failed" };
  }
}
