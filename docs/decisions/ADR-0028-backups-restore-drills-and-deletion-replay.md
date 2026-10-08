# ADR-0028: Backups, restore drills and deletion replay (supersedes ADR-0002 decision 4)

- **Status:** Proposed (8 Oct 2026). Becomes Accepted when the founder signs off (including the drill key) and the spike verifies R2 bucket lock and the `backup_reader` role. **Supersedes decision 4 of ADR-0002**; ADR-0002's other decisions stand.
- **Deciders:** Founder (architecture), with Claude; Legal for the disclosure period (D-08)
- **Related:** ADR-0002; `33_observability_testing_devops.md` §10, RB-06, OBS-C5 to OBS-C7, OBS-C16; `34_data_lifecycle_analytics.md` §5, X-11, X-21; `30_security_privacy_compliance.md` §6.6, TB8; `26_platform.md` §2.2 `deletion_receipts`; `35_integration_resolutions.md` R-121, R-130; ADR-0007, ADR-0016, ADR-0017

## Context

ADR-0002 backs up Postgres with a nightly `pg_dump` run "by the jobs Worker or GitHub Actions" and tests restores "into a scratch project". Workers cannot run `pg_dump`; Supabase Free allows two projects, both in use; Storage objects (evidence, statements, tax forms) were in no backup; and a restore would bring back data erased after the dump because deletion receipts live in the database being replaced.

## Decision

1. **Runner and time.** GitHub Actions `backup.yml` at 03:17 UTC (after retention and chain verification) and before every production migration (`db/predeploy/<sha>/`, 30 days). It is not a `platform.schedules` job; it sends Better Stack heartbeat H4 only after verification.
2. **Database.** `pg_dump -Fc` of the whole database plus a role dump, as `backup_reader` through the session pooler; a manifest records file hashes, row counts of append-only tables, the last sealed DR day root and the release SHA.
3. **Storage.** Incremental per-object copies of the non-rebuildable buckets `evidence`, `statements`, `tax-forms`, `record-documents`, `certificates`, `diligence`, `cv-documents`; objects deleted at source are removed from the copy in the same run. Tenant content, deliveries, screening media and regenerable exports are not backed up.
4. **Encryption and location.** `age` to two recipients: the founder's offline identity and a drill key in Doppler `backup` (its readers can already read the live database; application-encrypted columns stay ciphertext because KEKs are escrowed only to the offline identity). R2 `pantheons-backups/` with a 30-day bucket lock [verify]. 30 daily + 12 monthly copies (`platform.backup_daily_copies`, `platform.backup_monthly_copies`).
5. **Deletion replay log.** After every deletion receipt commits, consumer `platform.mirror_deletion_receipt` writes one JSON line (receipt id, target, erase function, pseudonymous ids or object keys, `executed_at`) to `pantheons-backups/deletion-replay/YYYY/MM/DD/`, kept 400 days (category `deletion_replay`).
6. **Restore (RB-06).** Restore the dump into a fresh project with traffic on the maintenance page → replay every log entry with `executed_at` after the dump time as `app_retention` → run retention once → verify the DR chain, pay journal and frozen Ledger snapshots → resume the relay (unknown event ids are no-ops) → switch traffic. Payouts are reconciled from provider reports, never re-sent.
7. **Drills.** Monthly unattended drill into a local Supabase stack inside the runner, replay included (a drill without replay fails); quarterly founder drill with the offline identity; results recorded by `platform.record_restore_drill`; no successful drill in 35 days breaks the critical-schedules heartbeat.
8. **Ownership.** `34` owns what is backed up, ages, erasure semantics and disclosure; `33` owns runner, credentials, encryption mechanics, verification, drills and RB-06.
9. **Disclosure.** E-49, S-14 and L-20 certificates state that erased data can remain in encrypted backups until they age out (rendered from the parameters) and is re-deleted on any restore; Legal confirms the period (D-08).

## Consequences

**Positive**
- Irreplaceable files are recoverable; erasure survives a restore (C15, C16); drills run without the founder.
- Fits R2's free 10 GB while the database is below about 350 MB.

**Negative**
- Backups depend on GitHub Actions minutes (alert at 70%; local `pnpm ops:backup` fallback).
- The drill key is a second decryption path, accepted because its readers already have database access.

## Alternatives considered

- **Supabase Pro backups only.** Rejected: on-platform, 7 days, no Storage objects.
- **Mirror with weekly sync of deletions.** Rejected in favour of same-run deletion plus the replay log, which also covers database restores.
