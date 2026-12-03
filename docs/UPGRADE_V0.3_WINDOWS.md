# Update an existing Windows checkout to APIForge v0.3

The feature branch is `feat/v0.3-evaluation-engine`. Do not merge it into main to try it.
Keep your existing `.env`, database and environments. Stop your own API/worker/frontend
processes before upgrading. If `git status` shows edits, commit or safely save them first;
do not use reset/clean/force to discard work. Back up the actual configured database before
migrations. The `backups/` directory is ignored by Git and Docker; store an additional
private backup outside the checkout.

## Windows Git Bash: update and install

Replace the first path with your existing repository folder:

```bash
cd /c/Users/YOUR_WINDOWS_USERNAME/path/to/apiforge
git status --short
git remote get-url origin
# Expected remote: https://github.com/BelemaBeyonce/apiforge.git
git fetch origin
git switch feat/v0.3-evaluation-engine
git pull --ff-only origin feat/v0.3-evaluation-engine
git log -1 --oneline

# Use a project-local Windows environment; leave old environments intact.
# Create this once only if it does not already exist:
test -d .venv-v03 || py -3.14 -m venv .venv-v03
source .venv-v03/Scripts/activate
python -m pip install -r requirements-dev.lock
python -m pip install --no-deps -e .
# Preserve an existing file; only create one for a fresh setup:
test -f .env || cp .env.example .env
```

`git switch` automatically creates the local branch from `origin` if needed and unambiguous.
If `pull --ff-only` reports divergence, stop and inspect the local commits rather than
force-pushing or discarding them. Python 3.12 is also supported (`py -3.12 -m venv ...`).
This does not require deleting a Python 3.14 installation or an old `.venv`.

## Database backup: SQLite

Read DATABASE_URL in your private `.env` and any overriding shell environment first. The
following command backs up the default **host** `apiforge.db`; change `source` if your
configured SQLite file is elsewhere. It refuses to create a new empty source database.
SQLite's backup API also handles WAL content, unlike copying only the main live file.

```bash
mkdir -p backups
python - <<'PY'
from datetime import datetime
from pathlib import Path
import sqlite3
source = Path("apiforge.db").resolve()
assert source.is_file(), "Set source to your existing configured SQLite database"
target = Path("backups") / ("apiforge-" + datetime.now().strftime("%Y%m%d-%H%M%S") + ".sqlite3")
reader = sqlite3.connect(source.as_uri() + "?mode=ro", uri=True)
writer = sqlite3.connect(target)
try:
    reader.backup(writer)
    assert writer.execute("PRAGMA integrity_check").fetchone() == ("ok",)
finally:
    writer.close()
    reader.close()
print("Verified backup:", target.resolve())
PY
```

For the Docker Compose SQLite named volume, the host `apiforge.db` is a different file.
With the API container available, make a backup inside its mounted data directory, then
copy the snapshot out (run from Git Bash with Docker Desktop's CLI available):

```bash
mkdir -p backups
docker compose exec -T api python -c 'import sqlite3; s=sqlite3.connect("file:/data/apiforge.db?mode=ro",uri=True); d=sqlite3.connect("/data/apiforge-backup.db"); s.backup(d); d.close(); s.close()'
MSYS_NO_PATHCONV=1 docker compose cp api:/data/apiforge-backup.db "backups/apiforge-docker-$(date +%Y%m%d-%H%M%S).sqlite3"
```

Stop writes before the upgrade, preserve the named volume, and **never** use
`docker compose down -v` to upgrade. Handle all backups as private data.

## Database backup: PostgreSQL alternative

Use a compatible installed PostgreSQL client. Set the correct host, port, database and
username; `-W` prompts privately rather than placing a password in commands or history:

```bash
mkdir -p backups
pg_dump --host=127.0.0.1 --port=5432 --username=apiforge -W \
  --format=custom --file="backups/apiforge-$(date +%Y%m%d-%H%M%S).dump" apiforge
```

Check the exit status and confirm the dump with `pg_restore --list PATH_TO_DUMP`.
Do not pass a SQLAlchemy `postgresql+psycopg://` URL to pg_dump. Use your existing configured
database; this upgrade does not migrate SQLite data into PostgreSQL automatically.

## Migrate, check and start the backend

After verifying a backup, with the Windows venv active and the intended DATABASE_URL set:

```bash
alembic current
alembic upgrade head
alembic check
# Existing administrator: sign in with it; do not bootstrap again.
# On a fresh database only, create an administrator interactively:
# python -m app.bootstrap
uvicorn app.main:app --host 127.0.0.1 --port 8010 --reload --no-access-log
```

For a containerized database/API, run migration commands in that API container so they
use its configuration; the Compose API startup already runs `alembic upgrade head`.
Database migrations preserve old evaluations/scores and add nullable functional fields
and session tables. New sessions require sign-in. Do not run destructive downgrade/reset
commands as an upgrade procedure; v0.3 data can block downgrade deliberately. Restore a
verified backup into a separate database if rollback is needed and review signing-key
rotation/session invalidation in AUTHENTICATION.md before reverting application versions.

## Start and demonstrate the frontend

Second Git Bash terminal:

```bash
cd /c/Users/YOUR_WINDOWS_USERNAME/path/to/apiforge/frontend
node --version
# Node.js 24 recommended.
npm ci
test -f .env.local || cp .env.example .env.local
npm run dev
```

Open http://localhost:5173 and sign in with your administrator. API docs are at
http://127.0.0.1:8010/docs. Keep the same-origin Vite proxy and existing private JWT secret;
never put service credentials in frontend VITE_ variables.

Without Docker, exercise text/static assessment creation, evaluation, history/comparison,
reload restoration, access management and archival. To load synthetic examples, in an
activated backend terminal from the repository root:

```bash
read -r -p 'Existing administrator email: ' DEMO_ADMIN_EMAIL
export DEMO_ADMIN_EMAIL
python -m examples.seed_v03
```

Functional controls stay unavailable unless a qualified worker is ready and the account
is an administrator. A static 100% score is not functional correctness.

## Docker Desktop and actual functional evaluation

Install/update Docker Desktop, select Linux containers and the WSL 2 engine, update WSL
and enable Ubuntu 24.04 integration. Hardware virtualization must be enabled. The daemon
must report cgroup v2, memory/swap/PID/CPU enforcement and seccomp. Do not enable TCP 2375,
public worker access, privileged containers or a security bypass.

**Run functional worker/tests inside Ubuntu WSL, not native Windows Git Bash.** Unix sockets
and POSIX pipe selectors are required. Create a separate Linux venv; do not reuse the
Windows `.venv-v03/Scripts` environment. Full prerequisite, test and browser commands are
in [WINDOWS_FUNCTIONAL_TESTING.md](WINDOWS_FUNCTIONAL_TESTING.md). Run its read-only checker
and mandatory 17-case suite first. Use [FUNCTIONAL_EVALUATION.md](FUNCTIONAL_EVALUATION.md)
to launch the private worker/API pair with a fresh in-memory service credential.

In the frontend, create a Python **functional** assessment named `filter_even`, with the
five even-filtering cases below (function name field: `filter_even`; each args value wraps
the input list once). Make the first two public and the last three hidden, all weight 1:

| Input list | Expected return |
|---|---|
| `[1,2,3,4,5,6]` | `[2,4,6]` |
| `[-4,-3,0,7,8]` | `[-4,0,8]` |
| `[]` | `[]` |
| `[1,3,5]` | `[]` |
| `[2,4,6]` | `[2,4,6]` |

Correct comprehension or loop: 5/5, 100%. `return numbers`: 2/5, 40% despite valid syntax.
`def filter_even(:`: syntax failure, 0%, dependent tests not evaluated. The published
controlled browser test verifies the first two scores and viewer redaction using the real
API/worker; the required integration suite additionally verifies the loop and syntax case.

Inspect score breakdowns and historical results, reload to test session restoration, then
grant a viewer reader access and sign in as that viewer. References, hidden case details
and other authors' source must be absent. Viewer/evaluator accounts cannot invoke the
experimental worker. No paid AI key is needed. Passing these cases does not certify a
production-grade sandbox or general correctness on all inputs.
