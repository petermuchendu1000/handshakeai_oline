# RB-02 · Jobs down or a critical job late

*Structure per `33` §13. Commands verified against the repository on 16 October 2026.*

| | |
|---|---|
| Trigger | AL-02 (dispatcher heartbeat H1 missed, > 3 min), AL-03 (composite heartbeat H3 missed), AL-12 (clock sweep gap > 15 min), AL-20 (timed-out job runs) |
| Severity | P1 (AL-02, AL-03, AL-12), P2 (AL-20) |
| Commitments at risk | Every clock-backed promise: C2 notice clocks, C4 appeal SLA, C5 pay dates (`33` §9.3). SLO-11 (clock sweeps) and SLO-07 (event delivery) |
| Who | Founder |

Everything scheduled in Pantheons happens because the jobs Worker's one `* * * * *` Cron Trigger calls
`POST /api/dispatch` (`26` §4.4, ADR-0020). If that stops, nothing else fires.

## 1. First five minutes

1. `curl -s https://app.pantheonsai.com/api/health/deep | jq` — the `dispatcher` boolean is false when
   the last tick is older than 3 minutes (`33` §8.6).
2. Cloudflare dashboard → Workers → `pantheons-jobs`: last deploy, errors, CPU, cron invocations.
   `GET /health` on `pantheons-jobs` returns the last cron tick and last relay pass.
3. A-29 Platform tab → `job_runs`: which job is late, and whether runs are `failed`, `timed_out` or
   absent altogether. A-01's platform tile shows relay lag and dead letters.
4. AL-03 names the broken schedule in the alert text (A-01 and A-29 show which schedule failed H3's
   check, `33` §8.7).

## 2. Diagnosis

| Finding | Meaning |
|---|---|
| No cron invocations at all | The jobs Worker is not running or not deployed — a release problem (RB-04) |
| Ticks happening, individual job `failed` | Module-level failure; read the Sentry issue by correlation ID |
| Run `skipped` with reason `not_in_release` | The schedule names a job the running release does not register, usually after a rollback (`33` §11.3) — deploy the release that has it, do not edit the schedule |
| Refused with `workflow_flow_missing` | The job is declared `kind: 'workflow'` but no flow is registered in the composition root (`apps/web/src/server/job-dispatch.ts`). No job is in that state today; a new one appears here the moment a `kind: 'workflow'` declaration lands without its flow. It is **not** runnable by hand either: the module owner must register the flow |
| `timed_out` runs (AL-20) | `platform.sweep_stuck_job_runs` marked them; look for a long transaction or a provider timeout inside one |
| H1 withheld deliberately | The dispatcher heartbeat is withheld when relay lag is over threshold (`33` §8.7) — the real problem is the relay → RB-03 |

## 3. Fix

1. **A release broke it:** `wrangler rollback` the jobs Worker to the previous version
   (`cd apps/jobs && pnpm exec wrangler rollback <previous version id> -y`). The deploy job records both
   Workers' previous version IDs, so the pair is known (`33` §11.4).
2. **Run a missed slot** (never by editing data):
   - A-29 Platform tab → `platform.TriggerJobManually` with the job name, the slot instant for a job
     with slot semantics, and a reason. The slot key is the idempotency key, so a manual pay-run kick
     cannot double-pay (`26` §4.4 item 6).
   - If the dispatcher is down and cannot pick the run up, execute it through the door with the run id
     the command returned:
     ```sh
     node tooling/ops/src/job-call.ts --job platform.sweep_clocks --issuer jobs \
       --secret-env JOB_TOKEN_SECRET --run-id <runId> --base-url https://app.pantheonsai.com
     ```
3. **Clocks first** (AL-12): run `platform.sweep_clocks` by hand as above, so at-risk and breach events
   are not later than they have to be. It is commitment-critical and runs `*/5` normally.
4. **Then the commitment-critical schedules H3 watches** (`33` §8.7), in this order if several are late:
   `platform.sweep_clocks`, `standing.seal_chain_day`, `standing.anchor_chain_day`,
   `standing.verify_chain`, `pay.close_cycle`, `pay.prepare_deadline_check`,
   `pay.resolve_unknown_payouts`, `pay.detect_late_pay`, `pay.enforce_hold_limits`,
   `platform.execute_retention`, `ops.run_control_probes`, `comms.deliver_messages`,
   `comms.rights_delivery_watch`.
5. **Pay day:** if a pay run is involved at all, switch to RB-01 — it has priority over everything else
   here.

## 4. Verification

- `/api/health/deep` `dispatcher` true; H1 green within one grace period (3 min).
- H3 green within 10 min (it pings only when every `is_commitment_critical` schedule's latest due slot
  succeeded and no critical consumer is `dead`).
- A-29: the late job has a `succeeded` run; no new `timed_out` rows.
- Clock-driven work that should have happened has happened: check A-24 (appeals due) and A-16 (pay) for
  anything whose deadline passed during the gap.

## 5. Communication

- User-visible? If practitioners saw stale deadlines or missing notices, open an S-12 incident
  (`platform.DeclareIncident`) with components and a "what it means for you" line.
- A missed clock that breached a published SLA is recorded and explained, never silenced
  (`18` §—, `33` §9.1): the breach shows in the SLA clock and the Ledger views.
- Workspace affected? Mark the incident `work_log_credit` so time is credited (D-35, `33` §13 RB-04).

## 6. Record

- The manual trigger is audited by `TriggerJobManually` (`config_change` audit entry with your reason).
- No Decision Record is needed for running a job; any commitment effect (a late notice, a breached
  clock) is recorded by the module that owns it.
- If a release caused it, note the rollback in the release record (`33` §11.5) and add the regression
  test before the next deploy (`33` §14).

## Missing tooling

- `33` §13 RB-02 says `pnpm ops:job <job> --slot <instant>`. **`ops:job` is not a script in any
  `package.json`,** and `tooling/ops/src/job-call.ts` has no `--slot` flag: the slot is chosen in
  `platform.TriggerJobManually` (which owns slot idempotency), and the job-call tool only executes an
  existing run. Step 2 above is the path that exists.
- ~~Two commitment-critical jobs are declared `kind: 'workflow'` with no flow registered~~ — **wired.**
  `staffing.issue_ending_notices` and `standing.anchor_chain_day` now resolve to flows
  (`modules/staffing/src/flows/ending-notices.ts`, `modules/standing/src/flows/chain-anchoring.ts`), so
  both run and both can be run by hand with `job-call.ts`. Vetting still has no runtime, so if a
  `kind: 'workflow'` job appears for it, this bullet comes back.
- **A flow's run can fail with most of its work done.** Both flows isolate per item: each notice and each
  chain day gets its own transaction, and the run's `error_code` is the FIRST step that refused, not the
  only one that happened. Read `output_summary` on A-29 before re-running — a blocked ending notice
  (`partially_blocked` batch) is a human's job to retry on A-10, not a late job.
- `platform.check_quota_usage` (cited by AL-15 and §8.8) exists only in the generated manifest, not as
  an implemented job.
