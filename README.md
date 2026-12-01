# APIForge — Python Backend & AI Evaluation Lab

A full-stack technical assessment workspace with React/TypeScript and a Python 3.12+ backend portfolio project for backend engineering, AI engineering, and code evaluation interviews. Create coding tasks, define a reference rubric, submit inert text responses, and inspect reproducible weighted scores and persisted feedback.

APIForge evaluates inert text using weighted reference criteria or Python syntax/AST
concept checks. It does not establish functional correctness and the HTTP API never
executes submissions. Optional AI feedback stays advisory and requires independent human
review. Experimental Docker execution services are development prototypes, not public API routes.

## Full-stack workspace

The Vite/React frontend lives in [frontend/](frontend/README.md). It includes a public
landing page, memory-only JWT sessions, role-aware navigation, real-data overview,
assessment/rubric management, Monaco evaluation workspace, snapshots/history/comparison,
AI consent and independent human review, user administration and display preferences.

Start the existing backend using the instructions below, using port **8010** for the
frontend's default development proxy. Run `python -m app.bootstrap` once after migrations
to create your own first administrator. In a second terminal:

```bash
cd frontend
npm ci
npm run dev
```

Open http://localhost:5173 and sign in. Public registration creates viewers. Read the
[full setup and interview demo](frontend/README.md), [audited API mapping](docs/FRONTEND_INTEGRATION.md),
and [executed frontend verification](docs/FRONTEND_VERIFICATION.md). Frontend work is on
`feat/frontend`; it has not been pushed, merged or externally deployed by this delivery.


## Features

- Versioned FastAPI REST API with create, read, replace, and delete task operations.
- Pydantic validation, bounded pagination, exact language/difficulty filters, consistent errors, request IDs.
- Weighted exact/contains rules, configurable case sensitivity, per-criterion feedback, scores from 0–100.
- SQLAlchemy persistence with SQLite locally and PostgreSQL via Psycopg; Alembic owns schema changes.
- Immutable evaluation snapshots capture rubric, task content, revision, and engine version.
- JSON application logs exclude submissions, query strings, credentials, and raw validation input.
- Interactive Swagger UI, ReDoc, sample tasks, repeatable API demo, automated tests, Docker, and GitHub Actions.

## Local quick start

Run from this repository root with Python 3.12 or newer:

```bash
python -m venv .venv
source .venv/bin/activate
# Windows PowerShell: .venv\Scripts\Activate.ps1
python -m pip install -r requirements-dev.lock
python -m pip install --no-deps -e .
cp .env.example .env
alembic upgrade head
python -m app.bootstrap
# Optional samples: set DEMO_ADMIN_EMAIL to your bootstrapped administrator email.
# export DEMO_ADMIN_EMAIL='your-admin-email'
# python -m examples.seed
uvicorn app.main:app --host 127.0.0.1 --port 8010 --reload --no-access-log
```

Visit [Swagger UI](http://127.0.0.1:8010/docs), [ReDoc](http://127.0.0.1:8010/redoc), or [health](http://127.0.0.1:8010/api/v1/health). The OpenAPI schema is at `/openapi.json`. Reload is for development. Migrations are explicit; starting the app does not silently create tables. Do not run multiple concurrent migration processes.

The dependency lock files capture the versions used for this delivery; `pyproject.toml` defines supported ranges. Re-resolve and audit dependencies deliberately before a public deployment. Runtime dependencies are in `requirements.lock`; HTTPX and Pytest are development tools.

## Architecture

```mermaid
flowchart LR
    HTTP[HTTP / Swagger] --> API[Routes and Pydantic validation]
    API --> Service[Task business service]
    Service --> Engine[Deterministic evaluator]
    Service --> ORM[SQLAlchemy models and session]
    ORM --> DB[(SQLite / PostgreSQL)]
    Alembic[Alembic migrations] --> DB
```

| Component | Responsibility |
|---|---|
| `app/main.py` | App assembly, error envelopes, request IDs, completion logs |
| `app/api/routes.py` | HTTP routing, pagination and query filters |
| `app/schemas.py` | Input limits, criterion definitions, response schemas |
| `app/services/tasks.py` | Task writes, evaluation orchestration, snapshots and transactions |
| `app/services/evaluator.py` | Pure deterministic scoring with no execution or external calls |
| `app/models.py`, `app/database.py` | Persistence, request-scoped sessions, foreign key enforcement |
| `app/config.py`, `app/logging.py` | Environment settings and JSON application logging |
| `migrations/` | Explicit, reversible schema history |
| `tests/` | Unit, API and migration tests on isolated temporary databases |
| `examples/` | Sample tasks, idempotent seed command, repeatable demo |

A request receives its own database session. Services commit each write transaction; session teardown closes and rolls back uncommitted work after failure. Lists use ascending IDs for deterministic ordering. Task replacement increments a revision; prior evaluation snapshots stay unchanged. Task deletion soft-archives the assessment and retains evaluations. Replacements require expected_revision and archival requires a numeric If-Match header; stale revisions return 409. JWT roles, ownership and explicit reader/editor grants determine access.

## API at a glance

All data endpoints use `/api/v1`. Data routes require Bearer JWT authentication. See the current [complete endpoint mapping](docs/FRONTEND_INTEGRATION.md), including authentication, access, users and AI.

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/health` | Database connectivity/readiness |
| POST | `/tasks` | Create task (201) |
| GET | `/tasks` | List/filter tasks with `limit`, `offset`, `language`, `difficulty` |
| GET | `/tasks/{id}` | Read task |
| PUT | `/tasks/{id}` | Replace all editable fields with `expected_revision` |
| DELETE | `/tasks/{id}` | Soft archive; numeric `If-Match` revision required (204) |
| POST | `/tasks/{id}/evaluations` | Evaluate a text response (201) |
| GET | `/tasks/{id}/evaluations` | Paginated task history |
| GET | `/evaluations/{id}` | Read evaluation and historical rubric |

See [complete API examples](docs/API.md), [database schema](docs/DATABASE.md), and [security boundaries](SECURITY.md).

## Tests and quality checks

```bash
pytest --cov=app --cov-report=term-missing --cov-fail-under=90
ruff check .
ruff format --check .
alembic check
python -m examples.demo --in-process
```

The demo uses your configured, migrated database, creates a temporary task, checks scores and validation, and deletes that task afterward. To exercise a running HTTP server instead:

```bash
python -m examples.demo --url http://127.0.0.1:8000
```

Tests cover normal CRUD, filters, empty pages, Unicode case folding, score rounding, inert malicious-looking input, invalid payloads, unknown fields, missing resources, sanitized failures, snapshot retention, cascade deletion, and migration upgrade/downgrade/schema drift. See [executed verification results](docs/VERIFICATION.md). CI runs the suite, lint/format checks, PostgreSQL migration and API integration, and an image build. A workflow file does not imply a hosted GitHub run has occurred.

## Docker

```bash
docker compose up --build -d api
curl http://127.0.0.1:8000/api/v1/health
docker compose exec api python -m examples.seed
docker compose logs api
docker compose down
```

SQLite persists in a named volume; `down` preserves it. The container runs as an unprivileged user. Host binding defaults to loopback. The single-service Compose command migrates before starting; for a multi-replica deployment use a separate migration job.

For the PostgreSQL profile, set your own password (no default password is shipped):

```bash
read -s -p 'PostgreSQL password: ' POSTGRES_PASSWORD; echo
export POSTGRES_PASSWORD
docker compose --profile postgres up --build -d api-postgres
curl http://127.0.0.1:8001/api/v1/health
```

Set `POSTGRES_API_PORT=8011` if port 8001 is occupied. The default PostgreSQL username/database are `apiforge`. If you customize them, set `POSTGRES_DATABASE_URL=postgresql+psycopg://YOUR_USER@postgres:5432/YOUR_DB`. The password comes from `PGPASSWORD` inside the API container. For an externally managed database, set `DATABASE_URL=postgresql+psycopg://USER:PASSWORD@HOST:5432/DB` in your local environment and run migrations before starting Uvicorn. URL-encode credentials; require TLS using provider-specific connection parameters. Never commit `.env`.


