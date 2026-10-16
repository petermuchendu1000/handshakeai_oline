# Runbooks

Operational runbooks required by `docs/architecture/33_observability_testing_devops.md` §13
("Runbooks live in `docs/runbooks/RB-NN-<slug>.md`; every alert in §9.3 links to one") and by
`91_fast_track_plan.md` §4 (the five runbooks the Founding Beta needs).

Each file follows §13's structure: trigger, impact and commitments at risk, first five minutes,
diagnosis, fix, verification, communication, post-incident record. The four `RB-FT*` beta runbooks
are procedures rather than incident responses, so their "first five minutes" is a preconditions
check and their "fix" is the numbered procedure.

**Rules for anyone editing these files.** Every command here was verified against `package.json`,
`tooling/ops/`, `.github/workflows/` or module code at the date in each file's header. Where `33`
assumes a command that does not exist, the runbook says so under **Missing tooling** and gives the
path that does exist. Where a threshold, SLA or notice period is not published in the architecture
documents, the runbook says "not published; see `docs/founder_decisions_needed.md`" instead of
naming a number.

## Alert → runbook (`33` §9.3)

| Alert | Condition (short) | Runbook |
|---|---|---|
| AL-01 | Pay-day heartbeat H2 missed | [RB-01](RB-01-manual-pay-run.md) |
| AL-02 | Dispatcher heartbeat H1 missed | [RB-02](RB-02-jobs-down-or-late.md) |
| AL-03 | Composite critical-schedules heartbeat H3 missed | [RB-02](RB-02-jobs-down-or-late.md) |
| AL-04 | Deep health failing; U1/U3 down | [RB-04](RB-04-app-outage-or-bad-release.md) |
| AL-05 | 5xx rate over threshold | [RB-04](RB-04-app-outage-or-bad-release.md) |
| AL-06 | Critical consumer dead-lettered | [RB-03](RB-03-dead-letters-and-relay-lag.md) |
| AL-07 | Other consumer dead-lettered; relay lag > 300 s | [RB-03](RB-03-dead-letters-and-relay-lag.md) |
| AL-08 | DR chain verification failed or day unsealed | [RB-05](RB-05-dr-chain-mismatch.md) |
| AL-09 | Pay ledger unbalanced; statement mismatch | [RB-12](RB-12-pay-integrity-alarm.md) |
| AL-10 | Rights message not sent within 60 min | [RB-10](RB-10-email-budget-or-rights-delay.md) |
| AL-11 | Enforcement control test failed in production | [RB-11](RB-11-enforcement-control-failing.md) |
| AL-12 | Clock sweep gap > 15 min | [RB-02](RB-02-jobs-down-or-late.md) |
| AL-13 | No verified backup in 27 h; drill failed or overdue | [RB-06](RB-06-restore-from-backup.md) |
| AL-14 | Resend daily sends ≥ 70; rights mail deferred | [RB-10](RB-10-email-budget-or-rights-delay.md) |
| AL-15 | Free-tier quota ≥ 70% | `33` §15 (no runbook) |
| AL-16 | Retention lag; file deletion pending > 24 h | [RB-07](RB-07-retention-or-file-deletion-lagging.md) |
| AL-17 | Break-glass use; webhook flood; gitleaks on `main` | [RB-09](RB-09-secret-leak-or-rotation.md), [RB-13](RB-13-break-glass-database-access.md), `30` §12 |
| AL-18 | Maintenance overrunning into a pay run | [RB-01](RB-01-manual-pay-run.md) |
| AL-19 | New production Sentry issue | [RB-04](RB-04-app-outage-or-bad-release.md) |
| AL-20 | Timed-out job runs | [RB-02](RB-02-jobs-down-or-late.md) |
| AL-21 | `main` pushed without a green PR | `33` §5.4 (no runbook) |

## SLOs that name a runbook

| SLO | Runbook |
|---|---|
| SLO-10 Pay runs sent on the published date (zero budget, C5) | [RB-01](RB-01-manual-pay-run.md) |
| SLO-12 DR chain sealed and anchored | [RB-05](RB-05-dr-chain-mismatch.md) |
| SLO-15 Backups verified ≤ 26 h; monthly drill within 8 h RTO | [RB-06](RB-06-restore-from-backup.md) |
| SLO-13 Retention within `platform.retention_max_lag_days` | [RB-07](RB-07-retention-or-file-deletion-lagging.md) |
| SLO-09 Rights messages within `comms.rights_email_alert_minutes` | [RB-10](RB-10-email-budget-or-rights-delay.md) |

## Full index

| ID | Runbook | Kind |
|---|---|---|
| RB-01 | [Manual pay run](RB-01-manual-pay-run.md) | incident + beta procedure |
| RB-02 | [Jobs down or a critical job late](RB-02-jobs-down-or-late.md) | incident |
| RB-03 | [Dead letters and relay lag](RB-03-dead-letters-and-relay-lag.md) | incident |
| RB-04 | [App outage, error spike, bad release](RB-04-app-outage-or-bad-release.md) | incident |
| RB-05 | [DR chain verification mismatch](RB-05-dr-chain-mismatch.md) | incident |
| RB-06 | [Restore from backup](RB-06-restore-from-backup.md) | incident |
| RB-07 | [Retention or file deletion lagging](RB-07-retention-or-file-deletion-lagging.md) | incident |
| RB-08 | [Provider outage](RB-08-provider-outage.md) | incident |
| RB-09 | [Secret leak or rotation](RB-09-secret-leak-or-rotation.md) | incident |
| RB-10 | [Email budget or rights-message delay](RB-10-email-budget-or-rights-delay.md) | incident |
| RB-11 | [Enforcement control failing in production](RB-11-enforcement-control-failing.md) | incident |
| RB-12 | [Pay integrity alarm](RB-12-pay-integrity-alarm.md) | incident |
| RB-13 | [Break-glass database access](RB-13-break-glass-database-access.md) | procedure |
| RB-14 | [Signing-key rotation or compromise](RB-14-signing-key-rotation.md) | procedure |
| RB-15 | [Wise funding blocked by SCA](RB-15-wise-funding-sca.md) | procedure |
| RB-16 | [Supabase project paused](RB-16-supabase-project-paused.md) | procedure |
| RB-17 | [Deploy without GitHub Actions](RB-17-deploy-without-actions.md) | procedure |
| RB-FT1 | [Lab onboarding (beta)](RB-FT1-lab-onboarding.md) | beta procedure |
| RB-FT2 | [Delivery (beta)](RB-FT2-delivery.md) | beta procedure |
| RB-FT3 | [Ending notice (beta)](RB-FT3-ending-notice.md) | beta procedure |
| RB-FT4 | [Restriction and appeal (beta)](RB-FT4-restriction-and-appeal.md) | beta procedure |

## The one job-call recipe every runbook uses

`POST /api/jobs/<job>` is the only door into module job code (`26` §4.4 step 4). Calling it by hand:

```sh
export JOBS_BASE_URL=https://app.pantheonsai.com
export JOB_TOKEN_SECRET='…'   # Doppler prd, founder only
node tooling/ops/src/job-call.ts --job <job.name> --issuer jobs \
  --secret-env JOB_TOKEN_SECRET --run-id <job_runs id>
```

Two preconditions, both enforced in `apps/web/app/api/jobs/[...job]/route.ts`:

1. **A `platform.job_runs` row must already exist** for `--run-id`, be `running` and name that job —
   for an `issuer jobs` token. Create it with `platform.TriggerJobManually` from A-29's Platform tab
   (staff `jobs:write`, `26` §4.4 item 6); the dispatcher's door executes it on its next tick, and the
   call above is only needed when the dispatcher itself is down.
   For `issuer ci` and `issuer backup` the door opens the row itself, keyed `<issuer>:<--run-id>`
   (ADR-0041): those callers are workflows that cannot create one, and their run id is a GitHub run id,
   not a `job_runs` id. One **successful** run per `--run-id` (PLT-6): re-posting a run id that already
   succeeded answers `409 PLATFORM.CONFLICT`, so use a fresh `--run-id` for a fresh attempt.
   A `--method GET` query endpoint (`platform.deploy_guard`, `ops.list_enforcement_tests`) has no run
   row at all and writes nothing; it answers with the query's own JSON.
2. **Issuer scope:** `jobs` (`JOB_TOKEN_SECRET`) may call any registered job; `ci`
   (`CI_JOB_TOKEN_SECRET`) only `content.preflight`, `ops.list_enforcement_tests`,
   `ops.record_enforcement_tests`, `platform.release_preflight`, `platform.release_sync`,
   `platform.deploy_guard`, `platform.record_restore_drill`; `backup` only
   `platform.issue_backup_urls` (`modules/platform/src/domain/job-token.ts`).

Tokens live at most 300 s (`MAX_TTL_SECONDS`). `pnpm --filter @pantheons/ops-scripts job-call --`
runs the same script.
