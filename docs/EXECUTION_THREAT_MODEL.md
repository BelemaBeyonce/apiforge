# Functional execution threat model

## Scope and release gate

Untrusted Python can read its process, alter builtins, forge stdout, fork, loop, allocate
memory and exploit the interpreter/kernel. Docker alone is NOT a production sandbox.
Functional execution must default OFF, reject production enablement and be unavailable to
ordinary accounts. An operator may opt into controlled local synthetic/trusted testing.
No hidden expected result, rubric answer, DB credential, provider secret or Docker socket
belongs in a submitted-code container. Nothing falls back to host Python execution.

## Trust boundaries

| Boundary | Threat | Required control / remaining limitation |
|---|---|---|
| Browser → API | malformed/oversized cases, privilege escalation | Pydantic bounded finite JSON; existing JWT/ownership; numeric revisions; request limits |
| API → worker | SSRF, unauthorized jobs, overload | fixed operator URL; private loopback/network; shared service credential; timeout; bounded response/concurrency/rate |
| Worker → Docker | daemon compromise, host-secret inheritance | separate OS service; no daemon/socket in API container; fixed image; no user flags/mounts/env; dedicated daemon recommended |
| Container → host | kernel escape, resource exhaustion | non-root; no network; read-only; cap-drop ALL; no-new-privileges; memory/swap/CPU/PID/time/output/temp/file limits; unprivileged host |
| Student → harness | fake passed/score metadata, monkeypatching | treat ALL container bytes as untrusted returned data; expected values and score computation outside; bounded typed protocol; no success assertions trusted |
| Stored results → participants | hidden cases, references, paths, stack traces | centralized role/ownership redaction, generic hidden feedback, safe infrastructure categories |
| AI provider | data leakage, prompt injection, false execution claim | explicit consent; omit all secrets/hidden references; describe actual evidence; no model tools; schema/time/token bounds |

## Specific attacks and required tests

Correct/incorrect returns must be compared outside the execution boundary; bool/int and
null/missing must be distinguished. Syntax failure prevents dependent analysis/execution.
Missing function, exception and non-JSON result are separate outcomes. Infinity/NaN,
excessive depth or output must be rejected. A fake JSON object with passed/score is merely
a return value and must not override scoring. Each test gets a fresh container; input is
visible to that invocation, but hidden expected outputs are never transmitted.

Wall-clock deadlines include startup/cleanup; kill/remove the entire named container,
including child processes. Cleanup failure is infrastructure failure and quarantines the
worker rather than declaring student failure. Output must be bounded DURING capture,
not merely truncated after filling host files. No public port or Docker socket mount.

No general-purpose Python harness in the SAME interpreter can be a tamper-proof observer
of hostile Python. A program can choose arbitrary returned bytes; those bytes are evidence
of output behavior, not proof of a specific algorithm or honest execution trace. Covert
channels/timing and runtime exploits remain risks. Hidden inputs are not secrets from the
executing program. Staff must not put private data into cases.

## Public-execution prerequisites (not authorized or delivered by opt-in local tests)

Independent security review, stronger VM/microVM isolation, dedicated credential-free
workers/daemon, egress enforcement, signed immutable images and patching, durable bounded
queues, distributed quotas, cancellation/reconciliation and orphan reaper, audit/alerting,
secret minimization, tenant-separated storage and incident procedures, hostile benchmark
and escape testing. Public enablement requires separate explicit approval and infrastructure.


## Observed resource-enforcement failure and mandatory gate

The current managed rootless daemon reports CgroupVersion=2, CgroupDriver=none,
MemoryLimit=false, PidsLimit=false and CPUCfsQuota=false. A 512 MiB test allocation
succeeded with --memory=128m, proving those flags were not enforcing the requested
boundary. Earlier semantic Docker examples are NOT secure-execution acceptance evidence.

The final worker and capability endpoint now fail closed unless the daemon reports
memory/PID/CPU cgroup support and seccomp. There is no environment bypass flag. CI asserts
that prerequisite before opting into real execution. Local blocked execution cases are
reported as unavailable/skipped, not silently counted as passes. No privileged daemon,
additional capability or public execution infrastructure was enabled to bypass this limit.
A qualified isolated Linux daemon with delegated cgroups is required to complete the secure
acceptance suite. Routine non-execution app, protocol and fail-closed tests remain runnable.
