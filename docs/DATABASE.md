# APIForge v0.3 data and migrations

SQLAlchemy portable JSON and ordinary relational keys support SQLite development and
PostgreSQL. Migrations are explicit; starting the API does not create tables. UTC datetimes
are aware in PostgreSQL; SQLite stores UTC values without timezone markers.

```mermaid
erDiagram
    USERS ||--o{ TASKS : owns
    USERS ||--o{ TASK_ACCESS : receives
    TASKS ||--o{ TASK_ACCESS : grants
    TASKS ||--o{ EVALUATIONS : retains
    USERS ||--o{ EVALUATIONS : authors
    EVALUATIONS ||--o{ AI_EVALUATIONS : advises
    USERS ||--o{ SESSION_FAMILIES : authenticates
    SESSION_FAMILIES ||--o{ REFRESH_CREDENTIALS : rotates
```

| Table | Important fields / invariants |
|---|---|
| users | unique normalized email, Argon2 hash, admin/evaluator/viewer constraint, active flag, token_version |
| tasks | owner, soft archive, content, private references, categories/criteria JSON, revision>=1, difficulty, timestamps |
| task_access | unique task/user pair, reader/editor constraint, user/task indexes and foreign keys |
| evaluations | immutable response/score/feedback/snapshot/engine, author, status, created_at; task FK RESTRICT |
| ai_evaluations | separate advisory feedback/provider/model/prompt metadata and human review; no score overwrite |
| bootstrap_state | singleton operator bootstrap guard |
| session_families | UUID, user FK/index, token version>=1, CSRF hash length64, expiry index, revoked/created fields |
| refresh_credentials | SHA-256 hash PK length64, family FK/index, used_at for atomic one-time rotation; family delete cascades |

v0.3 adds nullable evaluation_mode and functional_assessment JSON to tasks. A DB check
restricts non-null modes to text/static/functional/hybrid. Null mode preserves prior
inference. Functional config version 1 holds validated cases and scoring settings. JSON
contents/size/depth/finite values are validated at application boundaries; direct DB writers
must preserve these invariants. Expected answers are never sent to execution containers.

Evaluations gain test_results JSON and score_breakdown JSON, both non-null with empty
legacy defaults. Score becomes nullable specifically for infrastructure-unavailable results;
existing numeric scores remain unchanged. API projections redact stored private information
without altering snapshots, user records or retained history. Submitted source is not a
public reference answer: non-managers can see only their own source.

## Upgrade / rollback

```bash
# Stop old app writers and back up the database first.
alembic upgrade head
alembic current
alembic check
```

`0003_v03` follows `5beb88141925`. It does not delete/recreate user databases or recalculate
history. SQLite batch changes run through the existing transactional migration environment,
which restores/enforces foreign keys and checks referential integrity. PostgreSQL uses
transactional DDL. Roundtrip/data-preservation tests exercise both backends on disposable data.

Downgrade to v0.2 is supported only when no v0.3 mode/configuration or null-score evaluation
would be silently discarded. It fails early with an explanatory error otherwise. Never
manually delete real assessment/history data to bypass this guard. Export, back up and plan
an explicit transformation/retention policy. Downgrade removes ephemeral refresh credentials,
requiring reauthentication; rotate the JWT signing key when rolling back old session-unaware
code. Destructive base downgrades belong only in disposable migration tests.

Production needs backup/restore drills, encrypted connections/storage as appropriate,
session retention cleanup and audited data-lifecycle policies. SQLite is for local development,
not a guarantee of concurrent writer behavior identical to PostgreSQL.
