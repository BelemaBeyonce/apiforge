"""Read-only host prerequisite check. Never runs candidate code or changes Docker."""

import json
import subprocess
import sys

from app.services.code_runner import resource_limits_supported

HOST = "unix:///var/run/docker.sock"
FIELDS = (
    "ServerVersion",
    "OSType",
    "CgroupVersion",
    "CgroupDriver",
    "MemoryLimit",
    "SwapLimit",
    "PidsLimit",
    "CpuCfsQuota",
    "CpuCfsPeriod",
    "SecurityOptions",
    "Warnings",
)


def check():
    try:
        result = subprocess.run(
            ["docker", "--host", HOST, "info", "--format", "{{json .}}"],
            capture_output=True,
            timeout=5,
            check=True,
        )
        info = json.loads(result.stdout)
        if not isinstance(info, dict):
            raise ValueError("Invalid Docker info")
        ready = resource_limits_supported(info)
        # Do not print full Docker configuration, credentials or inherited environment.
        print(json.dumps({**{key: info.get(key) for key in FIELDS}, "accepted": ready}, indent=2))
    except subprocess.TimeoutExpired:
        print("Controlled execution unavailable: Docker metadata query timed out after 5 seconds.")
        return 1
    except subprocess.CalledProcessError as error:
        print(
            f"Controlled execution unavailable: Docker metadata command exited {error.returncode}."
        )
        return 1
    except ValueError:
        print("Controlled execution unavailable: Docker metadata is not a valid info object.")
        return 1
    except OSError as error:
        print(
            f"Controlled execution unavailable: Docker metadata client unavailable ({type(error).__name__})."
        )
        return 1
    if not ready:
        print("REFUSED: enforced cgroup v2 memory/swap/CPU/PID limits and seccomp are required.")
        return 1
    print("Prerequisites available; real resource enforcement still requires acceptance tests.")
    return 0


if __name__ == "__main__":
    sys.exit(check())
