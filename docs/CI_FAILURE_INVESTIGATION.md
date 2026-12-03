# v0.3 CI failure investigation and local repair

Date: 3 December 2026. Branch: `feat/v0.3-evaluation-engine`.
Working baseline: `8ff7b76d994f0b4e122210fc58d23b67ab86c87a`.
Reported failure revision: `f542fd9c4467ed604171474ad9d69824ae8f4f14`.
This repair is local only: no additional push, merge, deployment or v0.4 work was authorized.

## Complete log evidence

Completed logs were retrieved again with GitHub CLI, including attempt 1 of the older
backend run (the default view now shows its successful rerun):

```bash
gh run view 47070489883 --attempt 1 --repo BelemaBeyonce/apiforge --log
gh run view 47071860222 --repo BelemaBeyonce/apiforge --log
gh run view 47071860200 --repo BelemaBeyonce/apiforge --log
gh run view 47071860201 --repo BelemaBeyonce/apiforge --log
```

| Evidence | Observed result |
|---|---|
| [Earlier backend attempt 1](https://github.com/BelemaBeyonce/apiforge/actions/runs/47070489883/attempts/1) | 3.14 capability assertion failed; 3.12 passed 378 tests |
| [Reported backend run](https://github.com/BelemaBeyonce/apiforge/actions/runs/47071860222) | 3.12 `check_execution_host` failed before tests; 3.14 passed 378 tests |
| [Reported frontend run](https://github.com/BelemaBeyonce/apiforge/actions/runs/47071860200) | Eight browser cases passed; cross-tab logout cookie assertion failed |
| [Same-revision dedicated acceptance](https://github.com/BelemaBeyonce/apiforge/actions/runs/47071860201) | All 17 cases and controlled browser workflow passed on Ubuntu 24.04 |

The later published baseline 8ff7b76 already contains the runner pin and logout-test
synchronization fix. Its [backend](https://github.com/BelemaBeyonce/apiforge/actions/runs/47072849368),
[frontend](https://github.com/BelemaBeyonce/apiforge/actions/runs/47072849470), and
[controlled acceptance](https://github.com/BelemaBeyonce/apiforge/actions/runs/47072849489)
completed successfully. Those are historical results, not runs of this unpublished repair.

## Backend findings: metadata availability, not a demonstrated Python defect

The failing command is `docker --host unix:///var/run/docker.sock info --format '{{json .}}'`.
It is **daemon metadata inspection**, not `docker image inspect` and not execution of a
learner program. In the f542fd9 log, the step begins at 09:01:48.949 UTC and prints the
failure at 09:01:53.990 UTC, approximately 5.04 seconds later. The command has a five-second
timeout. In the older 3.14 run, the assertion follows approximately 2.05 seconds after
starting a helper with a two-second timeout.

The original f542fd9 exception handler grouped timeout, nonzero CLI exit, OS/socket errors
and invalid JSON under the same message. The complete log contains that generic line and
exit code 1, with no additional underlying traceback; this is not merely a truncated UI excerpt. **The exact exception and underlying daemon
stall cannot be proven retrospectively from that generic output.** The durations and
unchanged successful reruns support a transient metadata/deadline failure; they do not
prove that memory/PID/CPU support was absent. Local delayed-metadata reproductions confirm
that those deadlines produce refusal without running candidate code.

Other observations constrain the diagnosis:

- Docker was available earlier in each job: service initialization obtained daemon/client
  API version **1.54**, pulled/started PostgreSQL, and waited for its health check. That does
  not guarantee every later Docker query completes promptly. No API-version incompatibility
  error is present in the failed step.
- The learner Python image pull follows the failing info command and was never reached in
  those failed jobs. A missing learner image is therefore not the cause of that command's
  failure. Dedicated acceptance separately pulls and resolves its immutable image, and the
  worker still checks image availability before advertising readiness.
- `ubuntu-latest` resolved to Ubuntu **26.04**. The 3.12 jobs used runner image build
  **20261122.9**; the 3.14 jobs used **20261129.15** in both sampled runs. Each image/Python
  combination appears in both a success and a failure across those runs. No deterministic
  regression in one Python version or image build is established. Jobs execute on different
  VMs with different startup/load timing; changing Python also changes the VM assignment.
- The successful hosted snapshots advertise cgroup v2, systemd, memory/swap/PID/CPU limits
  and builtin seccomp. Failed metadata inspection returned no usable capability snapshot.
  The managed local daemon's rootless/cgroup limitation is a separate, independently
  observed issue and is **not assumed to explain these hosted failures**.
- The previous diagnostic checker queried Docker twice, once with a five-second timeout
  and again through the worker's two-second helper. Those snapshots could disagree or the
  second request could time out. It now validates one snapshot with the exact same shared
  strict predicate used by the worker. The worker still queries the daemon afresh at its
  execution boundary. No resource check is bypassed and no timeout is increased.

The new diagnostics distinguish timeout, nonzero Docker exit, invalid metadata and client
OS errors without dumping credentials, full Docker configuration or arbitrary stderr.
Tests cover invalid JSON/null/list responses, failed commands, timeouts, true/false real
capability fields and exactly one diagnostic metadata query. No retry loop was added.

## Frontend findings and artifact limitation

Exact failed test: `restored sessions coordinate refresh across tabs and revoke on sign-out`,
original `e2e/workflows.spec.ts:438`. Its immediate cookie assertion expected false but
received true. Login and earlier restoration/navigation assertions completed. The controlled
functional browser case also passed in that same frontend run. This is not evidence of a
functional worker availability failure, missing database tables or failed backend startup.

The GitHub artifact `frontend-test-diagnostics` (ID **15701139776**, approximately 1.52 MB)
exists and is not expired. GitHub's authenticated artifact API returns a valid 302. The
workspace proxy rejects CONNECT to the redirected Azure Blob host with **HTTP 403**.
This is a proxy-layer download blocker, not an expired artifact or a demonstrated GitHub
account permission problem. Original CI screenshots/trace **could not be inspected**; no
claim is made that they were downloaded. No proxy bypass or additional credentials were used.

To inspect the actual failure mechanism, an isolated f542fd9 worktree was used with a
500 ms logout-request delay. It reproduced the identical assertion. Its local screenshot
shows the login screen while the cookie is still present; the trace records successful
login/refresh/profile requests and a pending logout when the assertion fires. These are
local reproductions, explicitly not the original CI artifact.

The UI intentionally clears local session state/broadcasts sign-out immediately; its
server operation is asynchronous and serialized. Navigating to `/login` therefore does
not prove that the server response has arrived or Set-Cookie has been processed. The
8ff7b76 helper already waits for logout HTTP 204/response completion and actual cookie
removal. It keeps the deterministic delay and additionally asserts rejection of the old
bearer and the old refresh credential with valid CSRF. That stronger test is retained.

A fresh fixed trace was inspected: login, refresh and profile requests return 200 before
logout; logout returns 204; subsequent old-refresh and old-bearer requests return 401.
The focused fixed test passed, and all eight standard browser cases passed. Temporary
SQLite databases, generated synthetic credentials, independent browser contexts and one
Playwright worker are retained. No developer database or paid provider is used. No blanket
timeout increase, test removal or assertion weakening was necessary.

Local reproduction evidence is retained outside Git in
`/workspace/artifacts/ci-investigation-8ff7b76/`, including both traces, failure screenshots
and a credential-free authentication response summary. The temporary worktree was removed.

## CI architecture repair

All jobs remain required verification; none uses `continue-on-error` or depends on a
successful controlled-host preflight before it can collect ordinary results.

| Workflow/job | Scope | Controlled Docker dependency |
|---|---|---|
| Backend `test` matrix, Python 3.12/3.14 | All tests in `tests/`, Ruff and >=90% coverage | None; mocked runner/protocol/security regressions remain included |
| Backend `postgres` matrix, Python 3.12/3.14 | Preservation, constraints, upgrade/drift/API demo and compatible downgrade/re-upgrade | PostgreSQL service only; no learner execution/resource gate |
| Backend `security` | Runtime dependency audit | None |
| Backend `docker` | Build the same API image once (fixed Python 3.12 Dockerfile) | Image-build daemon only; no controlled-execution capabilities needed |
| Frontend ordinary job, project `chromium` | Type/lint/unit/reporter/build/audit plus eight real-API browser cases | None; no worker, image pull or execution opt-in |
| Dedicated `Required controlled execution cases` | Host preflight, image resolution, strict 17-case manifest, security regressions and controlled browser project | Mandatory isolated compatible daemon; missing capabilities fail |

`controlled-chromium` owns exactly `controlled.spec.ts`. `chromium` owns every other
browser test. `playwright test --list` enumerates all **nine** existing tests across the
two projects. No case was deleted. `npm run test:e2e:standard` selects only the ordinary
project; the existing `test:e2e` still selects all projects for opt-in full local runs.
The dedicated workflow explicitly selects the controlled project and keeps its required
reporter. Its manifest/plugin still fails missing, deselected, skipped, xfail/xpass or
incomplete cases. Functional execution may only be declared verified after this job's
17 cases **and** its controlled browser case pass for the revision being reported.

The API/worker keep all memory, swap, CPU, PID, network, read-only filesystem, privilege,
confidentiality and session boundaries. The API gains no socket or host-code fallback.
Branch owners should require each new independent job and the unchanged dedicated check
in protection rules after an approved publication; no remote rules were changed here.

## Actual local verification for this repair

| Check | Actual result |
|---|---|
| Python 3.12 full non-execution suite | **366 passed**, 2 warnings; **94.77%** coverage |
| Python 3.14 full non-execution suite | **366 passed**, 2 warnings; **94.50%** coverage; separate coverage data file |
| Focused host/worker/protocol checks | **49 passed** |
| Frontend unit tests | **38 passed**, 3 files |
| Required browser reporter regressions | **8 passed** |
| TypeScript, ESLint and production build | Passed |
| Standard browser project, real FastAPI/production frontend | **8 passed**, zero skips, 42.8 seconds |
| Focused restored-session fixed trace | **1 passed**, 8.6 seconds; logout 204, old refresh/bearer 401 inspected |
| Historical logout reproduction | Expected failure reproduced under delayed logout; not counted as a regression pass |
| PostgreSQL 16 verification | Passed under Python 3.12 and 3.14, each in a disposable database/container |
| Python and npm dependency audits | No known vulnerabilities reported |
| All workflow files | Actionlint 1.7.7 passed; shellcheck executable absent so its optional integration was disabled |
| Docker API image build and trusted import smoke | Passed; image `sha256:471c22fce819a421c9975c040a1b0948033ab16fe2bce443a7c7d01dedafcffc`, API 0.3.0, non-root uid 999 |
| Strict local execution command | Exit 1: **17 setup errors**, zero skips; resource enforcement unavailable; no candidate execution |
| Controlled browser skip-negative check | Exit 1 and REFUSED when deliberately run without opt-in; a skip cannot satisfy acceptance |

The two Python warnings remain the upstream TestClient/HTTPX deprecation and bootstrap
runpy warning. Vite emits existing dependency/chunk advisories but builds successfully.
The first local audit command hit the read-only home cache; rerunning with a writable
workspace cache succeeded without changing dependencies or audit policy.

Verification used only synthetic data. Old task-owned API image/build caches were removed
to make room; no source, environments, live containers or user data volumes were removed.
The Docker build used the existing public-CA BuildKit secret without disabling TLS.
The image smoke runs trusted import code, not a learner submission or an execution proof.

## Limits and next verification gate

New workflow behavior has **not** run on GitHub because an additional push is not authorized.
The latest hosted 17-case success is historical baseline 8ff7b76, not a claim for this repair.
The local rootless daemon reports cgroup driver none and false resource-enforcement fields,
so a real local controlled pass cannot safely be obtained. Its correct outcome is refusal.
After explicit approval to publish, require all separated jobs and the strict controlled
job on a fresh compatible Ubuntu 24.04 runner. Do not accept ordinary green jobs as a
substitute, and do not disable the strict job if that runner cannot qualify.

Original failed GitHub artifacts still need review from a client/network allowed to fetch
them, or an attached download. Underlying transient daemon telemetry was not retained in
the original jobs, so its exact scheduling/kernel/service cause cannot be reconstructed.
Finite synthetic acceptance is not production-grade sandbox certification.


## Files modified in the local repair

- `.github/workflows/ci.yml`: independent unit/API, PostgreSQL, audit and image-build jobs.
- `.github/workflows/frontend.yml`: ordinary browser project without execution infrastructure.
- `.github/workflows/controlled-execution.yml`: explicitly select the mandatory controlled project.
- `app/services/code_runner.py`: extract the identical strict capability predicate; keep the worker's fresh read/fail-closed guard.
- `examples/check_execution_host.py`: one diagnostic snapshot and specific safe failure categories.
- `tests/test_execution_acceptance_gate.py`: real capability fixture, one-query assertion, malformed/failed-command diagnostics.
- `frontend/playwright.config.ts`: disjoint standard/controlled projects covering all nine cases.
- `frontend/package.json`: add the standard browser command; no dependency version changes.
- `README.md`, `frontend/README.md`: standard checks and mandatory controlled verification distinction.
- `docs/WINDOWS_FUNCTIONAL_TESTING.md`: explicit controlled-project command.
- `docs/V0.3_VERIFICATION.md`: link this unpublished repair's current evidence.
- `docs/CI_FAILURE_INVESTIGATION.md`: this full investigation, results and limitations.

The earlier logout test fix in `frontend/e2e/workflows.spec.ts` is already present in baseline
8ff7b76 and was reverified, not reimplemented or removed by this repair.
