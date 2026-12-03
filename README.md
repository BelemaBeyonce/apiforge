# APIForge — Python Backend & AI Evaluation Lab

**v0.3.0** · Build. Assess. Evaluate. Improve.

A full-stack portfolio project for Python backend engineering, AI evaluation and API
security. Design assessments, submit responses in Monaco, inspect versioned evaluation
history, compare scores, request optional AI advice and record independent human reviews.

Text and static Python evaluation work without Docker or paid credentials. Functional and
hybrid Python evaluation use a **disabled-by-default, private controlled-local worker**.
The worker refuses daemons without enforceable resource controls. This is not a public
untrusted-code sandbox or a claim of production readiness.

## Features

- FastAPI/Pydantic REST API, SQLAlchemy, SQLite development and PostgreSQL compatibility.
- Alembic migrations preserve existing users, grants, assessments, scores, snapshots and AI records.
- JWT roles/ownership plus rotating HttpOnly refresh sessions, CSRF checks and logout revocation.
- Server-side redaction of private answers, hidden tests, other authors' source and historical data.
- Text rubrics, Python syntax/concepts, versioned function/script cases and hybrid scoring.
- Infrastructure failures are unscored (`score: null`), distinct from learner failure.
- React/strict TypeScript/Vite frontend, TanStack Query, RHF/Zod, Monaco, Recharts and owned Radix/shadcn-style UI primitives.
- Searchable assessment access management, effective permission flags, archival and comparisons.
- Optional redacted AI advice with bounded provider calls, explicit consent, version tracking and a different authorized human reviewer.
- Structured errors/logs, request limits, OpenAPI, real-backend Playwright tests and separate backend/frontend CI.

## Windows Git Bash quick start

Existing checkout: [update, back up, migrate and demonstrate v0.3](docs/UPGRADE_V0.3_WINDOWS.md).
Hosted results: [actual GitHub verification](docs/V0.3_GITHUB_VERIFICATION.md).

Use the v0.3 feature checkout (`feat/v0.3-evaluation-engine`). Python 3.12 is the reference
runtime; Python 3.14 is supported by regression verification. Your existing Python 3.14
installation can create a separate environment without replacing an old `.venv`:

```bash
cd /path/to/apiforge
py -3.14 -m venv .venv-v03
source .venv-v03/Scripts/activate
python -m pip install -r requirements-dev.lock
python -m pip install --no-deps -e .
# Preserve an existing .env and database. Copy only on a fresh checkout:
test -f .env || cp .env.example .env
# Stop old app processes and back up your existing database before migrating.
alembic upgrade head
# Fresh database only; enter your own email/password (12+ characters):
python -m app.bootstrap
uvicorn app.main:app --host 127.0.0.1 --port 8010 --reload --no-access-log
```

If an administrator already exists, sign in with it; do not run bootstrap again.
For stable development signing, generate your own `JWT_SECRET` once in ignored `.env`;
never commit its value. Production requires an explicit secret.

In a second Git Bash terminal:

```bash
cd /path/to/apiforge/frontend
npm ci
# Node.js 24 recommended.
test -f .env.local || cp .env.example .env.local
npm run dev
```

Open http://localhost:5173. API docs: http://127.0.0.1:8010/docs.
Registration creates viewers; administrators assign evaluator roles. Use a same-origin
frontend proxy for persistent sessions. No Docker is needed for normal text/static use.

On Linux/macOS, use `python3.12 -m venv .venv-v03` and
`source .venv-v03/bin/activate`, then the same install/migrate/start commands. Functional
workers require a Linux host (for Windows use a suitable WSL2/Linux test environment).

## Architecture

```mermaid
flowchart LR
    UI[React SPA / Monaco] --> API[FastAPI routes / auth / redaction]
    API --> Services[Task and evaluation services]
    Services --> Text[Text / Python static checks]
    Services --> DB[(SQLAlchemy / SQLite or PostgreSQL)]
    Services --> Worker[Private authenticated local worker]
    Worker --> Containers[Constrained disposable Python containers]
    Services --> AI[Optional advisory provider]
    AI --> Review[Independent human review]
```

The API does not execute submissions or mount a Docker socket. Expected test answers stay
outside submitted-code containers; trusted API logic compares candidate outputs. Every
write captures the assessment revision; historical evaluations remain immutable. Deletes
soft-archive tasks. Updates require `expected_revision`, archives require numeric `If-Match`.

| Source | Responsibility |
|---|---|
| `app/api`, `app/schemas.py` | Versioned routes, validated writes, separate read projections |
| `app/services/presentation.py` | Central confidentiality decisions, including historical records |
| `app/services/tasks.py`, `controlled_evaluation.py` | Authorization, persistence and trusted scoring |
| `app/services/sessions.py`, `app/security.py` | Refresh families, CSRF, JWT and role/version checks |
| `app/runner.py`, `app/services/code_runner.py` | Separate private worker, capability gate and bounded container lifecycle |
| `app/services/ai.py` | Redacted evidence, provider budgets and advisory-only structured feedback |
| `migrations/` | Explicit SQLite/PostgreSQL schema evolution |
| `frontend/` | Feature-oriented SPA, generated API types, browser integration tests |
| `tests/`, `integration/` | Non-execution regressions and explicitly gated real Docker acceptance |

## Tests

On native Windows, use `pytest tests -q`; POSIX worker pipe simulations are platform-specific. The complete >=90% coverage gate runs on Linux (no execution/Docker is needed for that unit gate).

```bash
# Venv active, from repository root. No execution/Docker required:
pytest tests --cov=app --cov-report=term-missing --cov-fail-under=90
ruff check .
ruff format --check .
# Run only on a qualified isolated test daemon; unsupported resource controls are refused:
RUN_CONTROLLED_TESTS=1 pytest tests integration --cov=app --cov-report=term-missing --cov-fail-under=90
# Schema checks use your configured migrated database (read-only drift inspection):
alembic check
# Dependency audit:
pip-audit -r requirements.lock
```

```bash
cd frontend
npm run typecheck
npm run lint
npm test
npm run build
npx playwright install chromium
E2E_PRODUCTION=1 npm run test:e2e:standard
```

Stop development servers first: E2E owns 5173/8010 and optionally 8012, refuses existing
listeners and migrates temporary SQLite databases. It generates synthetic credentials;
no developer database or paid provider is used. The standard browser project runs without Docker;
see [functional testing](docs/FUNCTIONAL_EVALUATION.md) for explicit secure opt-in.

CI retains >=90% coverage, Python 3.12/3.14 regression, PostgreSQL preservation/drift/API
checks, Docker build, frontend type/lint/unit/build/browser checks and dependency audits.
These checks are independent jobs so controlled-host failure cannot suppress ordinary verification. Functional execution still requires the strict dedicated acceptance job. See [CI failure investigation and local repair](docs/CI_FAILURE_INVESTIGATION.md). A hosted run is only claimed when actually observed. See [v0.3 verification](docs/V0.3_VERIFICATION.md).

## Optional demonstration data

```bash
# Existing administrator required. Use your actual email, not a shipped credential:
read -r -p 'Administrator email: ' DEMO_ADMIN_EMAIL
export DEMO_ADMIN_EMAIL
python -m examples.seed_v03
```

This explicitly creates ten synthetic assessments and six real static evaluation records,
idempotently. It refuses production. Functional configurations do not acquire fabricated
scores when execution is unavailable. An explicit `--evaluate-functional` option requires
a qualified enabled local worker; it evaluates three synthetic even-filtering submissions.

## Documentation and limits

- [Implementation/audit](docs/V0.3_IMPLEMENTATION.md)
- [API contracts](docs/API.md) · [live schema snapshot](docs/openapi.json)
- [Database/migrations](docs/DATABASE.md) · [authentication](docs/AUTHENTICATION.md)
- [Evaluation engines and local worker](docs/FUNCTIONAL_EVALUATION.md)
- [Controlled acceptance review](docs/V0.3_ACCEPTANCE_REVIEW.md) · [Windows Docker Desktop tests](docs/WINDOWS_FUNCTIONAL_TESTING.md)
- [Execution threat model](docs/EXECUTION_THREAT_MODEL.md) · [security](SECURITY.md)
- [Frontend setup, architecture and demo](frontend/README.md)
- [Verification and infrastructure blockers](docs/V0.3_VERIFICATION.md)

Static scores do not establish functional correctness. Functional tests establish behavior
only for configured cases, not general correctness or algorithm quality. Docker alone is
not sufficient isolation for hostile public submissions. Paid external AI has not been
called without authorization; AI remains fallible and advisory. Loaded dashboard metrics
are explicitly scoped, not global analytics. Stronger isolation, distributed quotas,
operational review and broader accessibility testing remain prerequisites for public use.

## Docker / PostgreSQL

The existing `Dockerfile` runs the API as an unprivileged user and does not include a Docker
socket mount. `API_PORT=8010 docker compose up --build -d api` uses a persistent SQLite named volume and
migrates before startup; never use volume removal to upgrade user data. The existing
PostgreSQL profile requires your own POSTGRES_PASSWORD. Local development with the frontend
uses backend port 8010; use the appropriate host-port override when running containers.
Configure HTTPS, secrets, explicit session origins and PostgreSQL before production. The
private functional worker is not enabled by Compose and is rejected in production settings.
