# Security boundaries

APIForge is a local portfolio MVP, not a hardened public multi-tenant service.

- Submitted responses remain inert strings. No `exec`, `eval`, subprocess execution, dynamic imports, or test runner is applied to submitted content.
- Exact/contains criteria are deterministic and intentionally limited. Keyword stuffing and nonfunctional code can score highly. Scores must not be presented as reliable hiring decisions or functional correctness results.
- JWT authentication, administrator/evaluator/viewer roles, ownership and explicit reader/editor grants protect data routes. Authentication has an in-memory per-peer rate limit; distributed quotas and broader abuse controls remain future work. Authorized readers receive reference rubrics and snapshots: confidential assessments require backend response redaction, not frontend hiding.
- Field limits bound accepted content, but parsing happens before validation. Configure a reverse proxy with body size limits, timeouts, TLS, and rate limits before accepting untrusted network traffic.
- Environment variables supply database credentials. `.env` is ignored, `.env.example` contains no usable password, containers run unprivileged, and request logs omit payloads and query strings. Use a secret manager in production. Do not put secrets into task text or submissions; these are stored in plaintext.
- Database errors and unexpected failures return sanitized messages. Protected operational monitoring should capture diagnostic categories without logging credentials or sensitive payloads.
- API deletion soft-archives tasks and retains evaluation history. Define retention, backup, restore, and audit policies before storing valuable data.
- Dependency versions are captured in lock files. Scan and update dependencies and base images before deployment. The CI PostgreSQL service uses passwordless trust only on its disposable runner; this must never be copied into a production database configuration.

## Future executable evaluation

Executing untrusted code requires an isolated worker service, not an endpoint calling Python locally. Use disposable sandboxes with strong isolation (such as microVMs), no application/database secrets, denied network egress, read-only images, unprivileged users, seccomp/capability restrictions, CPU/memory/process/file/time/output limits, and bounded queues. Handle malicious infinite loops and fork bombs; kill the entire sandbox on timeout. Separate test artifacts and scoring from the public API. Containers alone are not a sufficient security claim for hostile code.

Optional AI evaluation implements external consent, output-schema validation, bounded provider requests, model/prompt versioning and independent human review. Prompt injection and model quality remain risks; production use requires benchmark calibration and data minimization. Never interpolate task content into privileged instructions or give a judge execution tools by default.

## Frontend session boundary

The Vite frontend keeps JWTs only in memory and clears query data on logout/expiry/user
switch. Reload requires login. No backend token revocation endpoint exists for logout;
issued tokens remain usable until expiry or administrative token-version change.
Use HTTPS and same-origin API routing. UI permissions never replace server checks.
See frontend/README.md for CSP/proxy guidance and the known reference-answer exposure.
