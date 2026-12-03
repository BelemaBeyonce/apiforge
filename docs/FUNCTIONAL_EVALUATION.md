# Evaluation engines — v0.3

## Modes and compatibility

`evaluation_mode`: `text`, `static`, `functional`, `hybrid`. A legacy null mode retains
v0.2 inference: Python with python_assessment uses static evaluation, otherwise text.
Existing persisted scores/snapshots are never recalculated. Static-only scores retain the
original 40-point syntax / 60-point concepts normalization. Invalid syntax now labels
concept checks “not evaluated” rather than claiming a missing concept.

Functional configuration is versioned JSON (`version: 1`) in tasks; each evaluation stores
its immutable snapshot, actual test results, score breakdown and engine version. This is
an experimental controlled-local capability, not a public untrusted sandbox.

## Contract

```json
{
  "evaluation_mode": "functional",
  "functional_assessment": {
    "version": 1,
    "assignment_type": "function",
    "function_name": "filter_even",
    "timeout_seconds": 2,
    "output_comparison": "exact",
    "scoring": {"syntax":20,"concepts":20,"functional":60},
    "test_cases": [
      {"name":"Mixed integers","args":[[1,2,3,4,5,6]],"kwargs":{},
       "expected":[2,4,6],"weight":1,"visibility":"public"}
    ]
  }
}
```

Use the normal task title, description, language, difficulty and private expected_outcome
fields too. Text/static legacy rubrics remain accepted. Explicit Python modes can use
empty criteria/categories because those text rules do not determine their score.

Functions accept up to 20 positional arguments and 20 keyword arguments per case, return
finite JSON-compatible values, and have valid non-keyword Python names. JSON depth <=12,
individual/configuration budgets <=16 KiB; 1–20 uniquely named cases; weights 1–100.
Null, booleans, numbers, strings, arrays and string-keyed objects are supported; unsafe
deserialization is never used. Booleans are not treated as numbers during comparison.

Scripts instead use `stdin` and string `expected` stdout, with no args/kwargs. `exact`
compares full output, `strip` ignores surrounding whitespace. Function mode compares
JSON values. No student-provided passed flag or score is authoritative.

## Scoring and states

Functional-only: `100 * passed_test_weight / total_test_weight`, rounded to two decimals.
Hybrid: configured syntax/concept/functional percentages must total 100; functional >0.
Defaults 20/20/60. Positive concept weight requires required concepts; positive syntax
weight requires syntax checking. Contributions and raw scores are returned separately.

- returned values are compared by trusted API logic against expected values OUTSIDE workers;
- public tests show authorized expected/actual values; hidden cases are redacted server-side;
- invalid syntax prevents dependent execution/concept analysis and produces no earned points;
- missing function, runtime error, unsupported output and timeout are distinct reasons;
- infrastructure/startup/transport/cleanup failures produce status infrastructure_unavailable
  and **score null**, never a misleading learner zero. Partial results do not turn an
  incomplete evaluation into a reliable overall score.

A completed evaluation means processing finished, not that the submission passed.
Passing finitely many cases does not establish general correctness or algorithm quality.

## Controlled worker

Normal Windows/macOS/Linux development does not require Docker or the worker. Functional
buttons remain unavailable unless backend capability reporting confirms an enabled,
ready private worker and the signed-in account is an administrator. Evaluators/viewers
cannot invoke experimental execution even when granted assessment editor access.

The worker requires a **Linux execution host**, a private Unix Docker socket, enforced cgroup memory/PID/CPU controls and seccomp, a locally
pulled Python 3.12 image resolved to its immutable image ID, and generated service token.
For Windows use a dedicated WSL2/Linux development environment with Docker available;
the native Windows selector implementation is not a supported worker host. There is no
host-Python fallback. Public execution and production enablement are rejected.

On an isolated Linux/WSL2 synthetic test machine, from the repository root with the project
venv active, these commands launch both services with a fresh in-memory worker credential:

```bash
python -c 'from app.services.code_runner import resource_limits_available; assert resource_limits_available("unix:///var/run/docker.sock"), "Qualified Docker resource controls required"'
docker pull python:3.12-slim
export RUNNER_IMAGE="$(docker image inspect python:3.12-slim --format '{{.Id}}')"
export RUNNER_TOKEN="$(python -c 'import secrets; print(secrets.token_urlsafe(48))')"
export RUNNER_TRUSTED_LOCAL=true
export FUNCTIONAL_ENABLED=true
export FUNCTIONAL_TRUSTED_LOCAL=true
# Standard local Docker endpoint; use the managed endpoint when appropriate.
export RUNNER_DOCKER_HOST=unix:///var/run/docker.sock
python -m uvicorn app.runner:app --host 127.0.0.1 --port 8012 --no-access-log &
worker_pid=$!
trap 'kill "$worker_pid" 2>/dev/null || true' EXIT INT TERM
python -m uvicorn app.main:app --host 127.0.0.1 --port 8010 --no-access-log
```

Use your normal migrated development database, administrator and frontend at 5173; do not
run this on a public or sensitive shared host. The API authenticates private loopback worker
requests but has no Docker socket mount. The worker receives source and inputs, never
expected answers, database credentials or provider keys. Source is executed only inside
a disposable constrained container. The API owns score comparison and persistence.

Containers use non-root, network none, read-only root, dropped capabilities,
no-new-privileges, 128 MiB memory/no additional swap, 0.5 CPU, 32 PIDs, bounded file handles,
1 MiB temporary storage, output <=16 KiB, execution <=3 seconds plus bounded creation/
startup/cleanup allowances. Input/output pipes are serviced without blocking deadline
checks. Job concurrency <=2; total worker budget is bounded; API execution <=5/user/minute.
New containers must be acknowledged before start. Cleanup uncertainty quarantines the
worker. Stop it, inspect/remove only its `apiforge-controlled-*` containers on the dedicated
test daemon, investigate, then restart. Never blindly remove unrelated containers.

The prototype helpers remain for compatibility but are not routed; the HTTP path uses
only the new bounded worker protocol. Harness output is untrusted candidate return data,
not trusted execution attestation. See [threat model](EXECUTION_THREAT_MODEL.md).

## Reproducible acceptance

Windows users must run the worker/tests inside integrated WSL 2, not native Git Bash:
[exact Docker Desktop requirements and commands](WINDOWS_FUNCTIONAL_TESTING.md).
Use `python -m examples.check_execution_host` before enabling execution.

The required CI/local acceptance command is:

```bash
RUN_CONTROLLED_TESTS=1 python -m pytest -p integration.acceptance_gate \
  --require-controlled-acceptance integration/test_controlled_execution.py -ra
```

It requires all 17 registered cases and rejects skips, xfails and missing/incomplete cases.
The ordinary opt-in command below remains useful for diagnostics, but does not substitute
for the required acceptance command. See [acceptance review](V0.3_ACCEPTANCE_REVIEW.md).

```bash
docker pull python:3.12-slim
RUN_CONTROLLED_TESTS=1 pytest tests integration --cov=app --cov-report=term-missing --cov-fail-under=90
# Full frontend/real API/private-worker workflow:
cd frontend
export RUNNER_IMAGE="$(docker image inspect python:3.12-slim --format '{{.Id}}')"
npm ci
npm run build
npx playwright install chromium
RUN_CONTROLLED_TESTS=1 E2E_PRODUCTION=1 npm run test:e2e
```

Activate the root Python venv first (or set APIFORGE_PYTHON to an absolute executable).
Browser tests create isolated databases and generated synthetic secrets. Stop development
servers on 5173, 8010 and 8012 first. Direct Docker integration is deliberately opt-in;
default tests run without executing code. CI explicitly opts into synthetic execution.

The five even-filtering cases are the mixed positive list, negatives/zero, empty list,
all odd, all even from the build brief. The acceptance target is 5/5 (100%) for the correct comprehension and loop
implementations, versus 2/5 (40%) for returning the input unchanged. These targets are not
a secure execution pass claim on this host. Results must come from qualified actual runs,
not inserted scores; see V0.3_VERIFICATION.md for the outstanding environment blocker.
