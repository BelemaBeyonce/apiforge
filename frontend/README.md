# APIForge v0.3 frontend

React 19, strict TypeScript, Vite 7, Tailwind 4, owned Radix/shadcn-style UI primitives,
Lucide, TanStack Query, React Router, RHF/Zod, Monaco and Recharts. npm lockfile is committed;
Node 24 is recommended. No backend/provider secrets belong in VITE_ variables.

## Run on Windows Git Bash

From the root checkout (preserve existing `.env`, `.venv` and SQLite data):

```bash
py -3.14 -m venv .venv-v03
source .venv-v03/Scripts/activate
python -m pip install -r requirements-dev.lock
python -m pip install --no-deps -e .
test -f .env || cp .env.example .env
# Stop old writers and back up the existing DB before upgrading.
alembic upgrade head
# Fresh database only; enter your own credentials:
python -m app.bootstrap
uvicorn app.main:app --host 127.0.0.1 --port 8010 --reload --no-access-log
```

Existing administrator? Skip bootstrap and use it. Public registration creates viewers.
Python 3.12 is the reference CI/runtime; Python 3.14 is also regression-tested. Linux/macOS
use `python3.12 -m venv .venv-v03` and `source .venv-v03/bin/activate` instead.

Second terminal:

```bash
cd /path/to/apiforge/frontend
npm ci
test -f .env.local || cp .env.example .env.local
npm run dev
```

Open http://localhost:5173. Default API proxy upstream is http://127.0.0.1:8010.
Use VITE_API_BASE=/api/v1 and same-origin routing for sessions. Vite development/preview
also proxies /docs, /redoc and /openapi.json. Separate-origin cookie SPA hosting is not
supported by this client; do not weaken CORS to work around it.

## Architecture

- `src/app`, `components/layout`: routes, permission-aware shell, desktop/mobile navigation.
- `features/auth`, `services/api.ts`: memory bearer, HttpOnly-cookie restoration, shared refresh,
  origin/CSRF-compatible requests, expiry/error handling, logout/cache/tab invalidation.
- `features/assessments`: modes, normalized language, rubric/categories, JSON case builder,
  private configuration summaries, optimistic revision checks and searchable access assignment.
- `features/evaluations`: locally bundled Monaco/workers, unsaved/reset/fullscreen/resize,
  actual feedback, functional breakdown, retained history and comparisons.
- `features/ai-reviews`: consent, real advisory status, provider/quality details and independent review.
- `features/dashboard`, `administration`, `pages`: scoped real metrics, accounts and preferences.
- `types`: generated current OpenAPI plus explicitly audited dictionary-route contracts.
- `src/tests`, `e2e`, `scripts/e2e_backend.py`: isolated tests and real backend/database/browser flows.

## Demonstrate the product

1. Sign in as admin. Create a text or Python static assessment, or explicitly seed synthetic
   practice data with `python -m examples.seed_v03` after setting DEMO_ADMIN_EMAIL.
2. Use the mode selector; language is normalized. Static checks do not establish logic correctness.
3. Build functional cases with names, args/kwargs or stdin, expected values, weights and visibility;
   reorder cases or choose a JSON template. Invalid JSON and schema fields get validation feedback.
4. Functional configuration can be prepared even when execution is disabled. No execution action
   is shown without an enabled/ready capability. Ordinary roles cannot enable experimental runs.
5. On a qualified explicitly enabled Linux local worker, submit correct/incorrect even-filtering
   code and inspect 100% vs 40%, not fabricated scores. See ../docs/FUNCTIONAL_EVALUATION.md.
6. Compare history, inspect original revisions and archive while retaining results. Non-managers
   cannot retrieve private references, hidden inputs/outputs or other authors' source.
7. Search accounts by email and grant/revoke access as owner/admin. Viewer grants remain read-only.
8. Reload to demonstrate secure session restoration, then sign out across tabs. Optional AI
   remains clearly advisory; external transmission requires consent, and a different reviewer
   must accept/reject it. A development mock is explicitly synthetic, not semantic model evidence.

## Checks and production build

```bash
npm run typecheck
npm run lint
npm test
npm run build
npx playwright install chromium
E2E_PRODUCTION=1 npm run test:e2e:standard
npm audit
```

Activate the root venv before E2E or set APIFORGE_PYTHON to an absolute executable. Tests
own 5173/8010 and optionally 8012; they refuse existing servers, generate synthetic secrets
and migrate temporary databases. No developer DB or paid model is touched. Playwright may
need supported Linux system libraries (`npx playwright install --with-deps chromium`).
The standard `chromium` project runs all eight non-execution browser cases without Docker.
The `controlled-chromium` project owns the single controlled case. Both are listed by
`npm run test:e2e -- --list`; no case is removed. Local controlled runs need explicit opt-in
and a qualified host. CI always requires the separate strict 17-case and controlled-browser
acceptance job to declare execution verified; a standard green run is insufficient.
See [CI investigation](../docs/CI_FAILURE_INVESTIGATION.md).
```bash
export RUNNER_IMAGE="$(docker image inspect python:3.12-slim --format '{{.Id}}')"
RUN_CONTROLLED_TESTS=1 E2E_PRODUCTION=1 npm run test:e2e
```

To regenerate types, run `python -m examples.export_openapi` from the root, then
`npm run generate:types` here. Do not invent API fields. Serve `dist/` with an SPA fallback,
HTTPS and same-origin API reverse proxying. `nginx.conf` is an un-deployed starting template;
Vite preview is local QA, not production hosting. Fonts/Monaco are self-hosted. Large lazy
Monaco and app chunks still need performance budgeting/compression/cache policy.

## Security and limitations

No unsafe HTML rendering, persistent authentication token storage or submission logging.
CSRF cookie/header is non-secret and tied to the server family hash; refresh credentials
are HttpOnly. Logout cannot guarantee remote revocation if networking fails. Legacy bearer
migration, session retention, production origin settings and rollback are in
../docs/AUTHENTICATION.md. UI permissions guide behavior; FastAPI enforces all access.

Search/category filters and overview metrics disclose loaded scope; they are not global
analytics. User/AI legacy pages lack totals. Static scores remain syntax/concept evidence.
Functional execution is not public sandboxing and the current Cloud daemon may be blocked
by missing cgroup enforcement. AI is fallible, requires human judgment, and real external
provider verification is pending explicit authorization. No dedicated learner submission
role, password reset or profile editing is invented. Automated accessibility checks cover
representative pages, not full WCAG certification.

Actual results/blockers: ../docs/V0.3_VERIFICATION.md. Independent frontend/backend workflows
remain in .github/workflows; local success alone does not establish a hosted Actions result.
