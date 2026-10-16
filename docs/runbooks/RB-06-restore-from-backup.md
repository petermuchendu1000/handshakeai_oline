# RB-06 · Restore from backup

*Structure per `33` §13; the data steps are `34` §5.2 and the order is `33` §10.4 (R-130). Commands
verified against the repository on 16 October 2026.*

| | |
|---|---|
| Trigger | Data loss or corruption; AL-13 (no verified backup in 27 h, or restore drill failed/overdue > 35 days) means the *ability* to do this is broken — fix that first |
| Severity | P1 |
| Commitments at risk | C5 (money), C15 and C16 (erased data must not come back), C6 (Ledger reproducibility); SLO-15 (RPO 24 h, RTO 8 h) has a zero error budget |
| Who | Founder, with the offline `age` key (quarterly drill proves it works, `33` §10.3) |

**Accepted loss:** RPO is 24 h. Decisions taken after the dump are gone along with their Decision
Records; PITR is a paid trigger (ADR-0002). Staff re-record each affected decision as a **new** DR
citing the incident (`33` §10.4 item 2).

## 1. First five minutes

1. Decide whether this is a restore at all. A bad migration is usually a forward fix (RB-04 §3.3); a
   deleted table or a corrupt ledger is a restore.
2. `platform.ScheduleMaintenanceWindow` + `platform.StartMaintenanceWindow` for app, labs and ops
   (S-08); turn the dispatcher off; set `pay.payouts_enabled` to its safe state (`false`) with
   `platform.SetFeatureFlag`. **Money stays off until §3.6 passes.**
3. Open the incident: `platform.DeclareIncident` (S-12).
4. Choose the restore point: the newest `db/daily/YYYY/MM/DD/` with a `manifest.json`, or a
   `db/predeploy/<sha>/` dump if the damage came from a migration.

## 2. Diagnosis — is the backup good?

Read the chosen `manifest.json` from R2 before relying on it: file names and SHA-256 of each encrypted
file, row counts of every append-only table, `max(recorded_at)` per ledger, the last sealed DR day and
its root hash, the migration version, the production release SHA (`33` §10.2).

```sh
# credentials: Doppler `backup` (R2_BACKUP_*, R2_ENDPOINT, BACKUP_AGE_* )
aws --endpoint-url "$R2_ENDPOINT" s3 ls --recursive s3://pantheons-backups/db/daily/ | grep manifest.json
aws --endpoint-url "$R2_ENDPOINT" s3 cp s3://pantheons-backups/<prefix>/manifest.json .
```

## 3. Fix — the restore, in this order (R-130)

1. **Fetch and decrypt.** For each file in the manifest: copy it, check its SHA-256 against the
   manifest, then `age --decrypt -i <identity> <file> | zstd -d -c > <file without .zst.age>`. Use the
   founder's offline key; the drill key in Doppler `backup` is for the automated drill
   (`tooling/ops/sh/restore-drill.sh` steps 1–2 are the same sequence).
2. **Restore roles, then data** into the target Supabase project, with insert triggers disabled so
   stored hashes are not rewritten:
   ```sh
   psql "$TARGET_DATABASE_URL" -X -q -f roles.sql
   PGOPTIONS='-c session_replication_role=replica' pg_restore --dbname="$TARGET_DATABASE_URL" \
     --clean --if-exists --no-comments db.dump
   ```
3. **Apply newer migrations:** `pnpm exec supabase db push --db-url "$MIGRATOR_DATABASE_URL" --yes`
   (role `migrator`, password in Doppler `prd`).
4. **Repoint and redeploy** if the project changed: Hyperdrive binding and Worker secrets, then deploy
   the **same release SHA** the manifest names (RB-17 if Actions is unavailable).
5. **Erasure is re-applied before anything reopens.** Replay every `deletion-replay/` entry whose
   `executed_at` is after the dump's snapshot, as role `app_retention`, then run
   `platform.execute_retention` once with `as_of = now` (C15, C16; `34` §5.2 item 2). See
   **Missing tooling** — the replay function and the log's writer are not implemented yet, so state in
   the incident exactly what was and was not replayed.
6. **Money.** Keep `pay.payouts_enabled` off until every provider transfer since the dump time is
   matched: `pay.IngestProviderReport` and `ReconcileProviderAccount` for the gap (`17` §4); unmatched
   provider lines become reconciliation exceptions resolved by finance with a DR. **Never re-send a pay
   run whose attempts might exist at a provider** (Stripe idempotency keys expire after 24 h; Wise
   dedupes on `customerTransactionId`) — `33` §10.4 item 1.
7. **Inbound gaps.** Replay provider webhooks for the gap from the providers' event APIs, re-fetch Didit
   results by vendor reference, and find storage objects without `platform.files` rows (quarantine them;
   never auto-delete) — `33` §10.4 item 4.
8. **Queues and Workflows.** Terminate Workflow instances created after the dump time before the
   dispatcher goes back on; an unknown event ID in a queued message is a no-op by design (`33` §10.4
   item 5).
9. **Integrity checks** before reopening: the chain verification over every day (last root must equal
   the manifest), the pay journal balanced per currency, statements re-derive on a sample, frozen Ledger
   quarters re-hash. `tooling/ops/sh/restore-drill.sh` plus `tooling/ops/drill-checks.tsv` run exactly
   these; run it against the restored copy rather than inventing new SQL.
10. **Reopen:** dispatcher on, `pay.payouts_enabled` on only after §3.6 is clean, maintenance window
    completed (`platform.CompleteMaintenanceWindow`).

## 4. Verification

- Row counts match the manifest for every append-only table.
- `standing.verify_chain` passes; last day root equals the manifest root.
- `pay.reconcile_ledger_integrity` and `pay.rederive_statements` pass (RB-12 if not).
- `ledger.verify_frozen_snapshots` passes.
- `/api/health/deep` all true; three staff read pages render.
- Elapsed time from download to app boot recorded — the RTO measurement (SLO-15 target 8 h).
- Storage objects: a sample decrypts and matches `platform.files.sha256` (the quarterly drill's check).

## 5. Communication

- S-12 incident with the exact time window of lost work; notices through 22 to practitioners and labs
  whose actions in the window were lost; L-20 incident status for affected tenants; `30`'s breach
  assessment if personal data was exposed rather than lost (`33` §10.4 item 6).
- Disclosure wording about erased data surviving in encrypted backups until they age out is owned by
  `34` and rendered from the backup-age parameters (E-49, S-14, L-20). Do not write new wording here;
  the legal period is D-08, still open — see `docs/founder_decisions_needed.md`.

## 6. Record

- Every re-recorded decision is a **new** Decision Record citing the incident, with the evidence that
  survived outside the database (Resend's 30-day log, provider records) — `33` §10.4 item 2.
- Reconciliation exceptions resolved with a DR each.
- The restore itself: `platform.record_restore_drill` is for drills; a real restore is recorded in the
  incident and the ops log. Post-incident review within 5 business days.

## Missing tooling

- `33` §10.2 "Minutes fallback" says the founder "runs `pnpm ops:backup` locally". **`ops:backup` is not
  a script in any `package.json`.** What exists is `tooling/ops/sh/backup.sh`, run with the Doppler
  `backup` environment:
  ```sh
  export DOPPLER_TOKEN=<backup service token>
  tooling/ops/sh/doppler-env.sh BACKUP_READER_DATABASE_URL BACKUP_AGE_RECIPIENTS \
    BACKUP_AGE_DRILL_IDENTITY R2_BACKUP_ACCESS_KEY_ID R2_BACKUP_SECRET_ACCESS_KEY R2_ENDPOINT
  export PG_BIN=$(tooling/ops/sh/pg-client.sh 17) BACKUP_MODE=nightly
  tooling/ops/sh/backup.sh
  ```
  (`doppler-env.sh` writes to `$GITHUB_ENV`, so outside Actions export the variables yourself.)
  The backup workflow can also be dispatched by hand: `.github/workflows/backup.yml`
  (`workflow_dispatch`, inputs `mode` and `sha`).
- **The deletion-replay log has no writer.** `platform.mirror_deletion_receipt` (the 26 consumer that
  writes one JSON line per deletion receipt) exists only in the generated manifest, and
  `platform.replay_deletion_entry(jsonb)` does not exist in the schema — `restore-drill.sh` fails the
  `platform.drill.deletion_replay_applied` check explicitly when entries exist without that function,
  and passes with "0 entries" today. Step 3.5 therefore cannot be carried out as written; until both are
  built, a restore must state that erasure could not be replayed, and C15/C16 depend on it.
- `platform.reconcile_files` (cited by `33` §10.4 item 4 for storage objects without `files` rows)
  exists only in the generated manifest, not as an implemented job.
