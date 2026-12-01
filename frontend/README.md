# APIForge frontend

A React workspace for the existing authenticated FastAPI assessment API. Build. Assess.
Evaluate. Improve. Implementation lives on `feat/frontend`; nothing is merged or deployed
by frontend tooling.

## Stack and structure

React 19, strict TypeScript, Vite 7, Tailwind 4, owned shadcn-style Radix primitives,
Lucide, React Router, TanStack Query, React Hook Form/Zod, locally bundled Monaco,
Recharts, Vitest/Testing Library and Playwright. npm lockfile captures compatible versions.
Node 24 and Python 3.12+ are recommended.

- `src/app`: routes and guarded application shell.
- `src/features`: authentication, dashboard, assessments, evaluations, AI review, administration.
- `src/components`: owned UI primitives, shared errors, pagination, result presentation.
- `src/services/api.ts`: centralized fetch, bearer headers, AbortSignal, error envelope.
- `src/types`: generated current OpenAPI contract plus explicitly audited untyped routes.
- `src/lib/preferences.tsx`: non-sensitive local theme/font preferences.
- `src/tests`, `e2e`: isolated frontend tests and real backend/browser workflows.
- `scripts/e2e_backend.py`: disposable database, migrations and synthetic integration users.

## Run locally (Linux / Windows Git Bash)

From the repository root (keep your existing `.env` and database if already configured):

```bash
python -m venv .venv
# Linux:
source .venv/bin/activate
# Windows Git Bash instead:
# source .venv/Scripts/activate
python -m pip install -r requirements-dev.lock
python -m pip install --no-deps -e .
# Only if you do not already have .env:
cp .env.example .env
alembic upgrade head
python -m app.bootstrap
# Enter your own email and a strong password at the prompts.
uvicorn app.main:app --host 127.0.0.1 --port 8010 --reload --no-access-log
```

Use a second terminal:

```bash
cd frontend
npm ci
cp .env.example .env.local
npm run dev
```

Open http://localhost:5173. Sign in with the administrator you bootstrapped. Public
registration creates **viewers**; assign evaluator roles in People & permissions.
Create an assessment in the UI, or seed existing samples from the root after setting
`DEMO_ADMIN_EMAIL` to your actual administrator email: `python -m examples.seed`.
Never bootstrap a second administrator; use authenticated user administration.

`VITE_API_BASE=/api/v1` is public browser config; `API_PROXY_TARGET` configures the
Vite server's backend upstream, default http://127.0.0.1:8010. No VITE_ value is secret.
The Vite development/preview proxy routes `/api`, `/docs`, `/redoc`, `/openapi.json`;
no backend CORS changes are needed. For a separate production origin, configure explicit
HTTPS CORS origins in FastAPI; never use wildcard origins.

## How to demonstrate

1. Sign in as admin. Open the real-data overview; point out its bounded data scope.
2. Create a task with categories/weighted criteria. Edit it and observe its revision.
3. Open Evaluate, enter text/Python in Monaco, submit and inspect actual feedback.
4. For Python static evaluation, enable syntax + functions/return concepts. Valid syntax
   and detected AST concepts are evidence, not a functional correctness guarantee.
5. Submit another response, open history, select two and compare rubric/engine/score.
6. Request optional AI feedback. Consent is unchecked; external transmission requires
   operator configuration plus explicit consent. Disabled AI returns an honest 503.
7. Grant another evaluator editor access by their actual user ID. Sign in as that user
   to accept/reject the first user's pending AI result with a human review note.
8. Archive the task and show retained historical snapshots. Show viewer read-only controls
   and an inaccessible user's 404 to explain backend access enforcement.

To demonstrate a synthetic AI integration locally, set `AI_ENABLED=true`, `AI_PROVIDER=mock`,
`AI_ALLOW_EXTERNAL=false` in your backend environment and restart. The UI labels it as
synthetic; no semantic model or external service is called. Real AI uses backend secrets,
never frontend variables. Never describe mock output as model quality evidence.

## Tests and build

```bash
cd frontend
npm run typecheck
npm run lint
npm test
npm run build
npx playwright install chromium
# Python must resolve to the environment with backend dependencies.
npm run test:e2e
# Test the built frontend instead of Vite dev:
E2E_PRODUCTION=1 npm run test:e2e
npm run preview -- --port 5173
```

If Python is not on PATH, set `APIFORGE_PYTHON` to its executable. Linux example:
`APIFORGE_PYTHON=../.venv/bin/python npm run test:e2e` (the command runs from repo root,
so prefer an absolute path). Windows Git Bash: activate the root `.venv` first so `python`
resolves correctly, then run npm commands. On Linux, Playwright may require browser system
libraries; `npx playwright install --with-deps chromium` installs them on supported hosts.

E2E always starts its own backend on 8010 and frontend on 5173 and refuses existing servers.
Stop your local servers first. It sets the database URL before application imports, migrates
an OS temporary SQLite database, generates a random JWT secret and random test password,
and creates synthetic users. It never reads/writes your configured development database.
No production AI is called. Trace artifacts may contain synthetic credentials; keep them
short lived and never run this suite with production accounts.

Backend regression commands (repository root):

```bash
pytest --cov=app --cov-report=term-missing --cov-fail-under=90
ruff check .
ruff format --check .
```

Frontend CI is `.github/workflows/frontend.yml`. Existing backend CI and its coverage
threshold are preserved. Actual local results and caveats: `docs/FRONTEND_VERIFICATION.md`.

## Production preparation

`npm run build` creates `frontend/dist`. Serve it with an SPA fallback and same-origin API
reverse proxy; `nginx.conf` is a reviewed starting template, not an executed deployment.
Update its filesystem root/upstream and add TLS, host restrictions, operational monitoring
and rate limits for your environment. Vite's preview server is only for local validation.
Monaco and fonts are bundled locally, with no editor CDN dependency. Monaco is a large,
lazy-loaded browser asset; budget caching/compression for it. Recharts loads with overview.
The Nginx template adds a self-only application CSP with inline styles for Monaco/Recharts;
Swagger documentation is proxied separately because its assets use upstream CDNs.

## Security and known limitations

- JWT lives only in module memory, never localStorage, sessionStorage or cookies. Reload
  signs out. Logout clears queries and bearer state; tokens remain valid on the backend
  until expiry or administrative token-version revocation. No refresh, password reset,
  server logout or profile-update API exists. An HttpOnly session BFF is future work.
- Query caches are cleared and in-flight queries canceled on logout, user switch and 401.
  An expiry timer also clears the session. Client role checks only guide UI; FastAPI owns
  authorization. Viewer write controls are hidden; shared evaluator writes can be denied.
- **Backend security limitation:** TaskRead and evaluation snapshots expose reference
  answers to authorized readers. Workspace omission is not confidentiality. Do not deploy
  for secret-answer exams without redacted backend schemas. No backend rewrite was made.
- No global history, AI queue, search, category filter, metrics, grant-list or effective
  permission endpoint. History/AI use explicit task/evaluation selectors. Search/categories
  filter only the loaded page. Dashboard reads at most 100 tasks × 100 evaluations with
  concurrency 5 and labels truncation. User/AI pages lack totals and may have an empty final
  page. Access management uses known user IDs; grant lists are not fabricated.
- Supported evaluation is inert text matching or Python syntax/AST checks. Experimental
  Docker execution services are not exposed by a public route; no Run Code button exists.
- AI scores remain advisory. Separate authorized requester/reviewer actors are required;
  backend 409 handles races/self-review. Failed provider requests have no invented score.
- All errors retain actual status, safe message, validation paths and request ID. Network
  failures have a fallback. No unsafe HTML rendering or client logging of tokens/submissions.
- New deployments still need real provider acceptance testing, PostgreSQL operational
  validation, broader browser/screen-reader review and production security review.

See `../docs/FRONTEND_INTEGRATION.md` for endpoint mapping and audit decisions.
