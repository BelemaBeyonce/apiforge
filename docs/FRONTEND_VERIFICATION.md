> Historical v0.2 baseline record. Current v0.3 contracts/results are documented in API.md, AUTHENTICATION.md and V0.3_VERIFICATION.md.

# Frontend delivery verification

Executed locally on 2026-12-01 from backend baseline `87640c1`, branch `feat/frontend`.
Environment: Python 3.12.14, Node 24.22.3, npm 11.19.1; Vitest 5.1.2;
Playwright 1.65.1 / Chromium. Counts below are actual executed results, not CI predictions.

## Final checks

| Command / verification | Executed result |
|---|---|
| `npm ci` | Successful clean lockfile installation |
| `npm run typecheck` | Passed strict TypeScript check |
| `npm run lint` | Passed ESLint 10, zero warnings permitted |
| `npm test` | 30 passed across 2 files; 3.31 seconds |
| `npm run build` | Passed; Vite production bundle generated in 13.19 seconds |
| `E2E_PRODUCTION=1 npm run test:e2e` | 6 passed in 25.1 seconds, real FastAPI and built frontend |
| `npm audit --json` | 0 known vulnerabilities, including dev dependencies |
| `pytest --cov=app --cov-report=term --cov-fail-under=90` | 272 passed in 22.57 seconds; 95.85% coverage; 2 warnings |
| `ruff check .` | Passed including new Python integration harness |
| `ruff format --check .` | Passed, 54 files already formatted |
| Generated frontend OpenAPI snapshot vs `app.openapi()` | Identical parsed schema |
| `git diff --exit-code -- app migrations tests .github/workflows/ci.yml` | No backend implementation, migration, test or backend CI changes |
| `git diff --check` | Passed |

Vite reports large-chunk warnings: initial JS about 720 kB / 226 kB gzip, overview about
463 kB / 133 kB gzip, lazy Monaco about 2.84 MB / 736 kB gzip. Build succeeds; these remain
performance budgets to improve, not silently suppressed warnings. Fonts and editor are
self-hosted. Tests reported no browser page errors during the five integration workflows.

The backend warnings are inherited: Starlette's HTTPX TestClient deprecation and a runpy
warning in the bootstrap entrypoint test. Neither was hidden or changed by frontend work.
No PostgreSQL server, Docker image, Nginx configuration, external LLM provider or deployed
GitHub Actions run was executed in this frontend delivery. Existing backend CI retains
those PostgreSQL/Docker jobs. The frontend CI commands were reproduced locally, but a
workflow file alone is not evidence of a hosted run.

## Real-backend acceptance scenarios

1. Public registration, protected-route redirect, viewer navigation, mobile sidebar,
   no horizontal overflow at 390px, and deliberate memory-only session loss on reload.
2. Assessment creation, full replacement/revision increment, access grant, Monaco response
   submission, actual 100/0 score feedback, history selection/comparison, synthetic AI
   request with consent initially unchecked, separate reviewer acceptance, admin role/
   deactivation changes, archival, retained evaluation history.
3. Python static configuration, syntax and function/return concept feedback, unsaved
   navigation dialog, keyboard panel resizing, response reset, AI request with explicit
   consent and independent reviewer rejection.
4. Concurrent API update while form is open: UI receives real 409, reloads current revision;
   actual 422 envelope and inaccessible task 404; another account cannot see task in library.
5. Viewer with an explicit editor grant still cannot submit (real API 403), has no UI
   edit/evaluate controls, and cannot list users (real API 403).
6. Axe WCAG 2 A/AA and WCAG 2.1 AA tags on landing, login, registration, dark overview and
   light overview: no detected violations. These automated representative checks are not
   a claim of complete WCAG certification or full screen-reader/browser coverage.

The test harness forces a temporary SQLite URL, generates test secrets, runs real Alembic
migrations and requires `/ready` before browsers start. It refuses to reuse existing servers.
No developer database was present in the fresh workspace; none was created or altered by
these integration checks. Every backend unit/API test uses its own temporary fixture DB.

## Implementation phases and files

| Phase | Delivered components / principal files | Validation evidence |
|---|---|---|
| Audit | `docs/FRONTEND_INTEGRATION.md`, `src/types/openapi.json`, generated `api.d.ts` | Baseline inspected, current schema compared, backend baseline suite executed |
| Foundation | package/lock/configs, `src/services/api.ts`, `src/lib`, `components/ui`, styles | Clean install, strict typecheck, lint, API error/cancellation/validation tests |
| Authentication | `features/auth`, `components/layout`, `app/router.tsx` | Login/register/logout, cache clearing, protected/role navigation, 401 tests and E2E |
| Dashboard/tasks | `features/dashboard`, `features/assessments` | Real scoped records; Zod/rubric tests; UI CRUD, permission and conflict E2E |
| Workspace | `features/evaluations/editor.tsx`, `Workspace.tsx` | Real locally bundled Monaco, static submissions, feedback/reset/unsaved/resize E2E |
| History/AI | `History.tsx`, `Result.tsx`, `features/ai-reviews` | Comparison, snapshots, consent, independent acceptance/rejection and archival E2E |
| Admin/settings | `features/administration`, `pages/Settings.tsx` | Actual role/deactivation writes, read-only checks; theme and profile UI |
| Integration | `src/tests`, `e2e`, `scripts/e2e_backend.py` | 30 frontend tests, 6 real-backend E2E, automated accessibility and browser error checks |
| Docs/CI | frontend README, root docs/security corrections, frontend workflow, Nginx template | Local CI command reproduction, format/whitespace checks; template not deployed |

Failures were resolved locally before the successful final run: workspace-owned npm cache,
compatible package peer versions, maintained test runner upgrade, current Monaco module
paths, established textarea input path for consistent assistive technology, precise user
row selection, and non-color-only inline links. Early failed runs are not counted as passes.

## Remaining boundaries

Frontend implements the supported API. Backend limitations remain explicit: readable
reference answers, no global metrics/history/AI queue or grant-list/effective-permission
endpoint, no refresh/logout/profile modification API, no public functional execution API.
Dashboard and client-only filters disclose data scope. AI remains advisory; mock integration
is synthetic and real provider testing remains pending. Production security, broader
accessibility, performance and operational validation remain necessary before public use.

No push, merge or external deployment is included. The user's build brief explicitly says
“Do not push changes without explicit approval.” The completed local branch is available
for review before that approval.
