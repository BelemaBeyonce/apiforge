# Evaluation roadmap after v0.3

Implemented foundations include versioned modes and cases, confidential response projections,
rotating sessions, scoped access management, private worker transport and advisory AI/human
review. Their verification scope and outstanding execution blocker are recorded in
[V0.3_VERIFICATION.md](V0.3_VERIFICATION.md).

1. **Qualify controlled execution:** use an explicitly approved isolated Linux environment
   with enforced memory, PID and CPU limits; run the real adversarial integration suite and
   correct-versus-wrong browser workflow. Keep execution unavailable until qualification.
2. **Public sandbox architecture:** stronger isolation than shared-kernel Docker, independent
   security review, per-tenant quotas, queue isolation, abuse controls and incident response.
   Existing trusted-local execution must never become a public sandbox by changing a flag.
3. **Operational readiness:** HTTPS and secret rotation, PostgreSQL concurrency/load tests,
   backup/restore drills, distributed rate limits, monitoring and accessibility coverage.
4. **Judge quality lab:** curated human-labelled held-out examples, inter-rater agreement,
   false-positive/negative analysis, prompt-injection fixtures, cost/latency measurements and
   human escalation. Compare provider/prompt upgrades against the deterministic baseline.
5. **Evaluation orchestration:** asynchronous jobs, cancellation, idempotency keys, signed
   test bundles and durable retry policies while preserving immutable historical evidence.

AI feedback remains fallible and advisory; it does not establish correctness or replace the
original deterministic result. Paid-provider validation requires separate authorization.
