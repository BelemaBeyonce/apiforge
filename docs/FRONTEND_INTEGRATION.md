> Historical v0.2 baseline record. Current v0.3 contracts/results are documented in API.md, AUTHENTICATION.md and V0.3_VERIFICATION.md.

# Frontend integration audit

Baseline `87640c1736a311f16ebd2801a02a8691f9f3ef4c`, branch `feat/frontend`.
Vite/React/strict TypeScript in frontend; backend implementation unchanged.

| Interface | API (/api/v1 prefix) | Contract |
|---|---|---|
| Session | POST /auth/register, /auth/login; GET /auth/me | JSON email/password; registration creates viewer; login returns JWT and expires_in; me is authoritative |
| Library | GET /tasks | items,total,limit,offset; language,difficulty,include_archived filters |
| Assessment | POST /tasks; GET/PUT/DELETE /tasks/{id} | complete TaskInput; PUT expected_revision; DELETE numeric If-Match; archive retains history |
| Permissions | PUT/DELETE /tasks/{id}/access/{user_id} | owner/admin; reader/editor; no list endpoint |
| Submission/history | POST/GET /tasks/{id}/evaluations | {response}; writers submit; page response |
| Results | GET /evaluations/{id}; GET /evaluations/{id}/compare/{other_id} | immutable snapshot, feedback, score, engine; delta right minus left |
| AI | POST/GET /evaluations/{id}/ai | consent_to_external; writer requests; disabled 503; listing items/limit/offset, NO total |
| Review | POST /ai-evaluations/{id}/review | decision accepted/rejected,note; different authorized writer; pending only |
| Admin | GET /users; PUT /users/{id} | admin; plain array pagination; role/is_active; revokes tokens; self-demotion prohibited |
| Availability | GET /health,/live,/ready | public; readiness checks migration head |

TaskInput: title,description,language,difficulty,expected_outcome,criteria,categories,
nullable python_assessment. Each category must be used; criteria names unique;
criterion kind exact/contains/regex, reference, weight 1–100, case_sensitive, category.
Python config: assignment_type script/function/class/concept, syntax_check, required_concepts.
Supported concepts come from concept_checker.CONCEPT_NODES. Python configuration uses
static syntax/concept scoring instead of the text rubric; assignment type is metadata.

Errors: {error:{code,message,details:[{location,message,type}],request_id}}.
Client retains status/request ID and displays validation paths. Non-JSON network/proxy
errors get a safe fallback. Requests support AbortSignal.

## Limitations and security decisions

- JWT is memory-only, never localStorage/sessionStorage/cookies. Reload requires sign-in.
  Logout clears query cache and memory, but backend tokens remain valid until expiry or
  token-version revocation. No refresh/reset/logout endpoint. An HttpOnly BFF is future work.
- Backend enforces all authorization. Viewer write controls hidden. Shared evaluators can
  attempt writes with backend checking access; no effective-permission or grant-list API.
- TaskRead and snapshots expose expected outcomes/reference answers to authorized readers.
  Workspace omits references, but frontend hiding provides NO confidentiality. Confidential
  exams require backend redacted response schemas before deployment.
- No global evaluation/AI queue, aggregate, text-search or category-filter API. Search and
  category filter operate on the loaded page. Dashboard scope is first 100 accessible tasks
  and first 100 evaluations per task and is explicitly labelled.
- External AI consent starts unchecked. Entire snapshot/submission can be sent. Provider is
  operator configured. Returned mock feedback is labelled synthetic, never semantic AI.
- Experimental Docker runner has no public route; no functional Run Code button.
- Existing backend README/API/SECURITY contain stale MVP claims. This audit and current
  source/OpenAPI supersede those claims; frontend delivery corrects the root overview.

## Implementation sequence

Audit/types → foundation → auth → dashboard/tasks → editor/results → history/AI →
admin/settings → real-backend integration and regression tests → docs/CI. No push/merge.
