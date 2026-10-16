# RB-01 · Manual pay run

*Structure per `33` §13. Commands verified against the repository on 16 October 2026.*

| | |
|---|---|
| Trigger | AL-01 (pay-day heartbeat H2 missed), AL-18 (maintenance overrunning into a pay run), or a run not `sent` by mid-morning of pay day |
| Severity | P1 (`33` §9.2) |
| Commitments at risk | **C5** (statement before money, paid in full, on the published date); SLO-10 has a zero error budget (`33` §9.1) |
| Who | Founder, plus the second eligible human needed for approval (`ops.signoff_min_distinct_people` = 2, `35` R-087) |

**The promise, worded the same everywhere** (`33` §13 RB-01): "If the pay run fails, the founder runs
it by hand the same day (RB-01) whenever the database is available; if it is not, the run is late and
late-pay compensation applies automatically (C5, D-28)."

## 0. Know before you start

- **No out-of-band payouts.** Paying from the Stripe or Wise dashboard instead of the pay run is not a
  supported path at MVP (`33` §17 Q-1, `35` R-118). RB-15 is the only vendor-UI step, and it funds a
  batch the system created.
- Today the pay module still runs on a **fake rail**: nothing leaves a bank account until the provider
  credentials exist and `PAY_RAILS=live` is set (`docs/founder_decisions_needed.md` §1a). On the fake
  rail, "sent" means the ledger and statements are correct, not that money moved.

## 1. First five minutes

1. Open **A-16** (pay runs): run status, `inputs_sha256`, blocking exceptions, funding requirement
   (`17` §3.5). `GET /status/pay-runs.json` is the same data without a session (`33` §8.6).
2. Check the kill switch: `pay.payouts_enabled` must not be in its safe state (`false` refuses
   `SendPayRun` and `ExecutePayoutAttempt` with `PAY.PAYOUTS_PAUSED`, `33` §12.1). Flip it back with
   `platform.SetFeatureFlag` from A-29 only when you know why it was off.
3. If a maintenance window is overrunning (AL-18): `platform.CancelMaintenanceWindow` or
   `platform.CompleteMaintenanceWindow` (A-29/S-08) so the run is not blocked.
4. Open the incident record now, not later: `platform.OpenPayRunIncident` (S-12).

## 2. Diagnosis

| Symptom | Where to look |
|---|---|
| Run stuck in `draft` | A-16 exception list; `17` §3.5 — every **blocking** exception must be resolved before `MarkPayRunReady` |
| Run `ready` but not `approved` | `ApprovePayRun` needs a `finance_approver` who is **not** `ready_by` and an unchanged `inputs_sha256` (`17` §3.5) |
| Run `approved` but not `sending`/`sent` | The send is a PayRunWorkflow step at `send_not_before_at`; look for the workflow in Cloudflare and for `job_runs` of `pay.execute_due_attempts` on A-29 |
| Attempts created, nothing settling | `pay.poll_payouts` (`*/15`), `pay.resolve_unknown_payouts` (`*/10`) — see RB-02 to run a missed slot |
| Heartbeat missed but run fine | H2 is pinged by `pay.prepare_deadline_check` (hourly) only when every run due today is `sent`; a missed H2 with a `sent` run is a dispatcher problem → RB-02 |

## 3. Fix

1. **Blocking exception** (funding shortfall, Work log mismatch, hold inside SLA): resolve through 17's
   commands with the two required people — `pay.ResolveRunException`, then `pay.MarkPayRunReady`
   (`finance_preparer`), then `pay.ApprovePayRun` (`finance_approver` ≠ preparer). Approval publishes the
   statements and writes DR `PAY-RUN/approve`; money never moves before the statement (C5).
2. **Send the run**: `pay.SendPayRun` for the run (A-16). One `payout_attempts` row per item is committed
   before any provider call, and a partial unique index makes a second attempt for the same item
   impossible — re-running the send cannot double-pay (`17` §3.5, §4.5).
3. **Dispatcher or jobs Worker down** (the send happened but nothing progresses): follow RB-02, then run
   the missed slots of `pay.execute_due_attempts` and `pay.poll_payouts` by hand with the job-call recipe
   in `docs/runbooks/README.md`.
4. **Web Worker broken**: `wrangler rollback` both Workers (RB-04 §3), then repeat from step 2.
5. **Database down past the end of the pay day**: stop. The run becomes `late`; `pay.detect_late_pay`
   (hourly) classifies the incident and `pay.accrue_late_credit_daily` accrues compensation
   automatically when it completes (C5, D-28). Keep the S-12 incident open with the title "pay run
   late". Do not pay from a provider dashboard (§0).

## 4. Verification

- A-16 shows the run `sent` (then `settled` once every attempt is matched by `pay.ReconcilePayRun`).
- Heartbeat H2 green in Better Stack on the next hourly `pay.prepare_deadline_check`.
- Statements exist for every included item and re-derive: `pay.rederive_statements` (04:00) passes, or
  run its slot by hand.
- No new AL-09 (pay integrity) — if there is one, go to RB-12.

## 5. Communication

- S-12 incident updates through `platform.PostIncidentUpdate` while the run is late or being run by hand.
- Practitioner-facing wording comes from 22's templates; rights messages (C5 pay notices) are never
  behind a flag (`33` §12.1, COM-2). Do not hand-write a pay notice.
- Late pay: the compensation is automatic and must be described as automatic, never as a goodwill
  payment.

## 6. Record

- `platform.ResolvePayRunIncident` when the run is `sent` and reconciled.
- Every step that changed money or the run's state already wrote its own Decision Record
  (`PAY-RUN/approve`, exception resolutions). Nothing here is corrected in place: ledger mistakes are
  fixed by correction rows only (`33` §11.4, `17` §10.2).
- Post-incident review within 5 business days for a zero-budget SLO miss (`33` §9.1).

## Missing tooling

`33` §13 RB-01 step 3 says to run `pnpm ops:job pay.send_pay_run --run run_… --env production`.
**Neither part of that exists:**

- `ops:job` is not a script in any `package.json`. The tool that exists is
  `node tooling/ops/src/job-call.ts` (see `docs/runbooks/README.md`); it has no `--run` or `--env`
  flag — it takes `--job`, `--issuer`, `--secret-env`, `--base-url`, `--run-id`.
- There is **no `pay.send_pay_run` job**. `modules/pay/src/jobs.ts` declares 25 pay jobs and this is not
  one of them; sending is the `pay.SendPayRun` *command* (a PayRunWorkflow step), and
  `POST /api/jobs/<job>` refuses an undeclared job with `not_declared`
  (`apps/web/src/server/job-dispatch.ts`).

So the by-hand path is step 2 above (the command, through A-16), not a job call. If a job-shaped
entry point for the send is wanted, it needs building, and `33` §13 should be corrected either way.
