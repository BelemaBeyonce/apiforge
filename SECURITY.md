# Security boundaries — APIForge v0.3

This is a production-minded portfolio project, **not** a hardened public code execution
service. Controls are implemented and tested within their stated scope; limitations remain.

## Execution

- Text/static evaluation does not execute source. Functional execution is OFF by default,
  rejected in production, restricted to explicitly configured local administrator testing,
  and performed by a separate private authenticated worker. No host execution fallback.
- The public API container has no Docker socket mount. Containers receive no database,
  application/JWT or provider credentials and no hidden expected answers. They are non-root,
  network-disabled, read-only, capability-dropped and no-new-privileges with bounded resource,
  output, temporary-storage and deadline settings.
- **Flags are not evidence of enforcement.** The worker requires daemon-reported memory,
  PID, CPU cgroup support and seccomp, and refuses unsupported daemons before starting code.
  Rootless Docker with cgroup driver none is not qualified. Cleanup uncertainty quarantines
  the worker. Stop/reconcile its owned resources before recovery.
- All container bytes are untrusted candidate outputs. The API compares values and computes
  scores. Student passed/score flags are never authoritative. Same-interpreter Python harness
  observation cannot be tamper-proof; Docker alone is not a sufficient public sandbox.
- Real functional acceptance requires a qualified isolated Linux daemon. Passing semantic
  examples without resource enforcement does not qualify execution security. See the current
  blocker and exact executed checks in docs/V0.3_VERIFICATION.md.

[Threat model](docs/EXECUTION_THREAT_MODEL.md) documents boundaries, attacks, cleanup,
resource assumptions and public-execution prerequisites. Do not expose the worker publicly
or run hostile code on a sensitive shared host. Stronger VM/microVM isolation, dedicated
credential-free workers/daemon, durable bounded queues, egress enforcement, reconciliation,
security review and explicit approval remain required before public execution.

## Authentication and access

- JWTs use fixed algorithm/issuer/audience/expiry and database-checked active role/token version.
  New browser JWTs also bind to revocable refresh families. Refresh credentials are high-entropy,
  hashed at rest, rotated atomically, expiry-bound and replay-detected. HttpOnly cookies are
  Secure/__Host-prefixed in production, SameSite Strict; localhost development is explicit.
- CSRF double-submit tokens match server-side family hashes; browser origins are checked.
  Role/activation changes invalidate prior sessions. Logout revokes the family and clears
  client bearer/query state. Legacy v0.2 bearer compatibility and rollback caveats are explained
  in docs/AUTHENTICATION.md; old tokens without session IDs expire/version-revoke normally.
- Browser storage persists only non-sensitive theme/editor preferences, never long-lived tokens
  or source. Same-origin proxying is required by the shipped session client. Network failure
  cannot guarantee logout revocation and is reported rather than silently claimed successful.
- Backend ownership/role/grants enforce access. Viewer editor grants never confer writing.
  Only owners/admins search eligible accounts or manage grants; private answers/cases/snapshots
  and other authors' source are withheld from non-managers across all read endpoints.
- No distinct submit-without-manage learner permission, password reset, MFA or profile editing
  is provided. Do not imply the viewer role can submit assessments.

## AI, data and operations

External AI requires both operator opt-in/key configuration and explicit per-request consent.
No paid credentials are required for normal use or CI. Private references/hidden cases are
omitted; explicit actual-execution evidence prevents pretending static checks executed code.
Model inputs are untrusted, without tools or privileged actions; prompt injection and model
quality remain risks. Outputs are bounded/schema-validated, advisory-only and reviewed by a
different authorized human. Real-provider behavior requires separately authorized verification.

Submissions/reference data are stored in plaintext; never put production secrets or private
personal data into assessments. Logs/errors omit tokens, cookies, raw submissions, SQL and
internal paths. API body limits and process-local throttles are not distributed abuse control.
Production needs HTTPS, explicit origins, secret management, edge limits/timeouts, distributed
quotas, session retention/cleanup, dependency/image patching, monitoring and backup policies.
`.env`, keys, local DBs, environments and generated test/build artifacts are ignored. CI's
passwordless PostgreSQL service is disposable-runner-only and must never become production
configuration. Dependency audits report known advisories at execution time, not proof of safety.


Controlled execution acceptance uses a dedicated Linux CI job that rejects missing,
skipped, expected-failure or incomplete cases; it is not satisfied by ordinary pytest or
Playwright skips. See [acceptance review](docs/V0.3_ACCEPTANCE_REVIEW.md) and
[Windows Docker Desktop prerequisites](docs/WINDOWS_FUNCTIONAL_TESTING.md). Passing finite
acceptance tests does not establish production-grade sandbox security.
