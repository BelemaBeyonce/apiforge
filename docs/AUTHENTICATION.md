# Browser sessions and authorization — v0.3

The JSON login contract remains email/password -> access_token/token_type/expires_in.
Access tokens for new browser sessions last at most five minutes and remain in memory.
A random refresh credential lives in a SameSite=Strict HttpOnly cookie (Secure in
production, `__Host-` prefix, no Domain, Path=/). Development explicitly allows a
non-Secure localhost cookie. No long-lived authentication token goes into localStorage.

Session families and SHA-256 hashes of high-entropy refresh values are persisted. Each
refresh atomically claims one unused credential and rotates it, without extending the
absolute 1–30 day family lifetime (default seven days). Expired, disabled, version-changed
or revoked sessions are rejected. New JWTs carry the family ID, so logout immediately
invalidates their API access. Role changes retain existing token-version invalidation.

POST /auth/refresh and /auth/logout require a double-submit CSRF header/cookie that also
matches the family hash. Origin is checked against the same-origin URL and explicit
session origins. Login rejects foreign browser origins. Cookies/auth responses are
no-store. Production requires HTTPS origins and explicit JWT secret/PostgreSQL settings.

The Vite SPA uses a same-origin API proxy. On reload it rotates the cookie, obtains a
short access token, calls /auth/me, then opens protected routes. A single in-flight refresh
is shared in each page; login, refresh and logout use one operation queue and Web Locks
serialize browser tabs when available. A successful browser account switch revokes its
previous family and notifies other tabs; authoritative profile restoration clears caches
if the identity/role changes. A two-second
rotation race returns 409 with **no credentials** and no cookie clearing; a client retries
with the winning shared cookie. Reuse after that window revokes the entire family.
An old credential never obtains fresh credentials in the race window.

Logout cancels queries, clears bearer/cache state and broadcasts a non-sensitive logout
event to other tabs; the backend revokes the family and expires cookies. Refresh results
from a prior client authentication generation are discarded. Network failure during
logout cannot guarantee remote revocation and is explicitly reported to the user.

Use same-origin reverse proxying for this frontend; separate-origin credentialed SPA
hosting is not supported by the shipped client. CORS stays explicitly allowlisted and
must not be changed to wildcard. Configure SESSION_ORIGINS for the actual HTTPS frontend
behind a reverse proxy. Do not put service/provider keys in VITE_ variables.

## Migration and operations

Migrate before starting v0.3. Existing v0.2 bearer tokens have no family ID and retain
compatibility until expiry or token-version invalidation. Logout cannot retroactively
revoke those legacy tokens. Rotate the production JWT signing key during an authorized
upgrade if all legacy tokens must be invalidated. No real credentials are changed by tests.

Downgrade removes ephemeral refresh records and requires users to sign in again; rotate
the JWT signing key when rolling back to old code that does not check session IDs. The
migration refuses silent removal of v0.3 assessment configuration/unscored evaluation data.
Back up databases and review rollback requirements before production changes.

Expired session families/credentials require a scheduled retention/cleanup policy for
production. Authentication throttling is process-local and based on the direct peer;
a distributed limiter and trusted proxy configuration remain operational prerequisites
for scale. Password reset, profile editing and MFA are not implemented.

## Data access

Roles remain admin/evaluator/viewer. Owners/admins and evaluator editor grantees manage
assessment content. Only owners/admins manage grants or search eligible active accounts.
Viewer editor grants do not confer writing/management privileges. Effective can_edit and
can_manage_access flags are returned for UI guidance; the server enforces every action.

Non-managers receive no private expected outcome, reference rubric, hidden case inputs/
outputs/descriptions or sensitive historical snapshots. Other authors' source submissions
are withheld. Legacy AI/provider/review text is withheld where it could quote protected
answers. Current visibility and permissions apply to historical and archived data too.
Participants' public challenge descriptions/examples remain visible. The existing viewer
role is read-only; a distinct submit-without-manage permission is future product work.
