# Windows Docker Desktop: controlled functional acceptance

This is for synthetic trusted-local tests, not public untrusted execution. Passing these
tests does not certify Docker as a production-grade sandbox. Keep execution disabled in
production and do not expose the worker or Docker daemon on a network.

## Required Windows and Docker setup

- A currently supported Windows 11 installation (or another Windows version explicitly
  supported by your installed Docker Desktop release), administrator access for installation,
  hardware virtualization/SLAT enabled in firmware, and enough disk space for Linux images.
  Use at least 8 GB RAM; 16 GB is recommended for Docker, the frontend and browser tests.
- Updated WSL 2 (Docker Desktop requires WSL 2.1.5 or newer; use the latest supported WSL).
  Use a WSL 2 Ubuntu 24.04 distribution. WSL 1 is not compatible with this worker.
- Current Docker Desktop using the **WSL 2 engine** and **Linux containers**. Under
  Settings → Resources → WSL Integration, enable your Ubuntu distribution. Start Docker
  Desktop and wait until its engine is ready. Do not install a second `dockerd` in Ubuntu.
- A local Unix Docker socket accessible inside that Ubuntu distribution at
  `/var/run/docker.sock`, cgroup **v2**, driver `systemd` or `cgroupfs`, enforceable memory,
  swap, PID, CPU quota/period limits, and Docker's default seccomp profile.
- Python 3.12+ (3.12 and 3.14 are regression-tested), a project virtual environment,
  Node.js 24 and Git **inside WSL**. A Windows `py`/`.venv/Scripts` environment cannot be
  reused as a Linux `.venv/bin` environment.

Use PowerShell for the initial Windows steps (installation may require elevation/reboot):

```powershell
wsl --version
wsl --update
wsl --set-default-version 2
# Only if you do not already have a suitable distribution:
wsl --install -d Ubuntu-24.04
wsl --list --verbose
wsl -d Ubuntu-24.04
```

The rest of this guide runs **in the Ubuntu WSL terminal**, not native Windows Git Bash.
The private worker depends on Unix sockets, nonblocking POSIX pipes and selectors. Native
Windows Git Bash remains suitable for the non-execution application setup in README.md.

## Project and prerequisite checks

Use your existing v0.3 checkout or copy the delivered source into WSL. This verification
branch has not been pushed by the assistant; do not assume it is already downloadable
from GitHub. After its publication is explicitly approved, the equivalent clone is:

```bash
git clone --branch feat/v0.3-evaluation-engine https://github.com/BelemaBeyonce/apiforge.git
cd apiforge
```

Prefer a directory in the Linux filesystem, such as `~/projects/apiforge`. For an existing
checkout, inspect `git status` and preserve edits, `.env`, databases and old environments.
Install Python/venv support using Ubuntu's package manager if absent. Then:

```bash
python3 --version
node --version
docker version
docker --host=unix:///var/run/docker.sock info --format 'os={{.OSType}} cgroup={{.CgroupVersion}} driver={{.CgroupDriver}} memory={{.MemoryLimit}} swap={{.SwapLimit}} pids={{.PidsLimit}} cpuQuota={{.CPUCfsQuota}} cpuPeriod={{.CPUCfsPeriod}}'
python3 -m venv .venv-acceptance
source .venv-acceptance/bin/activate
python -m pip install -r requirements-dev.lock
python -m pip install --no-deps -e .
python -m examples.check_execution_host
```

The Docker Go-template fields above use `CPUCfsQuota`/`CPUCfsPeriod`; the JSON API uses
`CpuCfsQuota`/`CpuCfsPeriod`. APIForge checks the JSON spelling. Both must report true,
along with memory/swap/PID support. The Python checker exits **1** if any prerequisite is
missing. Docker merely accepting `--memory` or `--pids-limit` does not prove enforcement.

If refused, stop: confirm WSL 2, Linux-container mode, the correct integrated distribution
and socket, then update/restart WSL/Docker Desktop through their normal UI after saving
work. Read Docker's reported warnings. Do not chmod/remount cgroups, disable seccomp,
enable the unauthenticated TCP daemon (2375), install a privileged replacement daemon,
change limits, or remove fail-closed checks to obtain a green result. A rootless daemon
needs proper systemd/cgroup delegation from its environment; a read-only undelegated
managed environment cannot repair that from application code.

## Mandatory integration acceptance (no development database touched)

```bash
docker --host=unix:///var/run/docker.sock pull python:3.12-slim
export RUNNER_IMAGE="$(docker --host=unix:///var/run/docker.sock image inspect python:3.12-slim --format '{{.Id}}')"
export RUN_CONTROLLED_TESTS=1
python -m pytest -p integration.acceptance_gate --require-controlled-acceptance \
  integration/test_controlled_execution.py -ra --junitxml=/tmp/apiforge-execution.xml
```

Expected qualified-host result: **17 required cases passed, zero skips/xfails**. These retain
all 12 original execution cases plus cleanup, and add cgroup, CPU-throttling, privilege and
syntax checks. This is an expected target, not a result observed in the managed workspace.
Missing capability, missing image, missing/deselected case, skip, xfail, failed cleanup or
incomplete run makes acceptance fail. The tests send only synthetic code into disposable
containers and do not connect to a developer database or paid AI service.

Also preserve the full non-execution regression/coverage gate:

```bash
python -m pytest tests --cov=app --cov-report=term-missing --cov-fail-under=90
```

## Controlled browser acceptance

Stop your own development servers on 5173, 8010 and 8012 first; the test harness refuses
to reuse them. It owns temporary SQLite databases, generated synthetic credentials, a
loopback API and a separate loopback worker. Keep the activated WSL Python environment.

```bash
export APIFORGE_PYTHON="$(command -v python)"
export RUN_CONTROLLED_TESTS=1
# RUNNER_IMAGE remains the immutable ID resolved above.
cd frontend
npm ci
npm run typecheck
npm run lint
npm test
npm run test:acceptance-gate
npm run build
npx playwright install --with-deps chromium
E2E_PRODUCTION=1 npx playwright test --project=controlled-chromium e2e/controlled.spec.ts --forbid-only \
  --reporter=list,./scripts/required-execution-reporter.mjs
```

Expected qualified-host target: the controlled browser case actually runs and passes,
showing correct=100% and valid-but-wrong=40%, then checking viewer redaction. The required
reporter fails skipped, missing, expected-failure or unexecuted cases; ordinary Playwright's
successful exit alone would not establish this. Use no paid provider keys.

To run all browser regressions on a qualified host, use
`RUN_CONTROLLED_TESTS=1 E2E_PRODUCTION=1 npm run test:e2e` as an additional check. Use the
required reporter only with the single controlled case, since it requires exactly that case.
Unset `RUN_CONTROLLED_TESTS` afterwards for normal development.

## Manual functional evaluation

See [FUNCTIONAL_EVALUATION.md](FUNCTIONAL_EVALUATION.md) for the two-terminal worker/API
commands, random worker credential generation and admin-only opt-in. Keep ports bound to
127.0.0.1, backend 8010/frontend 5173, production execution disabled, and expected answers
outside the candidate container. Inspect failures as infrastructure failures, not learner
zeros. Do not enable functional evaluation until host qualification succeeds.
