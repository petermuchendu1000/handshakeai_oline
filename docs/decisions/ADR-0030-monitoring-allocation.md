# ADR-0030: Monitoring allocation on free plans

- **Status:** Proposed (8 Oct 2026). Becomes Accepted when the founder signs off and the spike confirms heartbeat periods on Better Stack Free.
- **Deciders:** Founder (architecture), with Claude
- **Related:** `02_stack_and_services.md` rows 15, 17, trap 12; `26_platform.md` §4.4, §8, Q-26-16; `31_audit_ledger_events_jobs.md` §9.4, X-13, X-25; `33_observability_testing_devops.md` §8.7, §15, OBS-C3; `35_integration_resolutions.md` R-138, R-150; ADR-0020

## Context

Better Stack Free gives 10 monitors and heartbeats. 26 used all ten; 17, 24 and 25 asked for more; heartbeat names did not match 18's jobs.

## Decision

1. **Uptime:** U1 `pantheonsai.com` (keyword), U2 `app.pantheonsai.com/api/health/deep` (keyword, 1 min, two regions), U3 `labs.pantheonsai.com/api/health`.
2. **Heartbeats:** H1 dispatcher (withheld when relay lag exceeds the threshold); H2 pay day (`pay.prepare_deadline_check`); H3 composite `platform.check_critical_schedules`, pinged every 5 minutes only if every `is_commitment_critical` schedule's latest due slot succeeded within its `graceSeconds` and no critical consumer is dead (covers clock sweep, chain seal/anchor/verify, retention, pay jobs, control probes, restore drill); H4 nightly backup.
3. **Three slots spare.** Non-critical probes record their outcome in `job_runs` and alert through A-01 and 22.
4. **Second channel:** Sentry's free cron monitor watches the dispatcher; its uptime monitor watches U2's target.
5. 26 uses 18's job names (`standing.seal_chain_day`, `standing.anchor_chain_day`, `standing.verify_chain`).
6. **Paid trigger:** an 11th monitor, or phone paging for a lab 24×7 SLA → Better Stack responder licence; fallback vendor OpenStatus if Better Stack's free plan becomes non-commercial.

## Consequences

**Positive**
- Every commitment-critical job pages when silent, within the free plan, with room to grow.

**Negative**
- H3 aggregates many jobs; A-01/A-29 must show which one broke it.

## Alternatives considered

- **One heartbeat per critical job.** Rejected: needs about 15 slots.
