# RB-07 · Retention or file deletion lagging

*Structure per `33` §13. Commands verified against the repository on 16 October 2026.*

| | |
|---|---|
| Trigger | AL-16: retention lag over limit, or a file deletion pending > 24 h |
| Severity | P2 |
| Commitments at risk | C15 and C16 (data is deleted when it is due); SLO-13 (due deletions executed within `platform.retention_max_lag_days`, 7 — `33` §9.1 PLT-18) has a zero error budget |
| Who | Founder |

**Never delete by hand outside the executor.** Deletion runs as role `app_retention`, and every manual
action gets a receipt (`26` §4.7). A row deleted by any other actor is both an audit gap and, for a
ledger, a SEV-1 event (`30` §4.9).

## 1. First five minutes

1. A-29 Platform tab → `job_runs` for `platform.execute_retention` (nightly, 02:17 in `31` §9.5's
   window): is it failing, skipped, or not running at all?
2. If it is not running at all, this is RB-02 — the dispatcher or the schedule, not retention.
3. Read the executor's error. The common ones are a **legal hold** blocking a deletion, a foreign key
   from a row that should have gone first, and a storage object whose delete call failed.
4. Check pending file deletions: `platform.files` rows with `deleted_at` set whose objects are still
   present (the backup copy removes them in the same nightly run, `33` §10.1).

## 2. Diagnosis

| Finding | Meaning |
|---|---|
| Legal hold on the object (`platform.legal_holds`, `object` scope, `35` R-122) | Correct behaviour: the hold wins. Record why the deletion is deferred; it is not a lag to "fix" |
| Executor error on one policy | One retention category is broken; the rest may still be executing — fix forward |
| Executor never completes | Retention deletes across every module's tables, so it must run as a flow outside one transaction (`apps/web/src/server/job-dispatch.ts`); a long single transaction is the symptom of it being run the wrong way |
| Storage delete failed, database row gone | Object orphaned: quarantine, never auto-delete (`33` §10.4 item 4) |

## 3. Fix

1. Legal hold: no action except recording. Confirm the hold is still justified with whoever placed it.
2. Executor bug: fix forward through the normal pipeline, then run the missed slot via
   `platform.TriggerJobManually` → `platform.execute_retention` (RB-02 §3.2).
3. Orphaned objects: list them and quarantine. There is no implemented reconciliation job yet (see
   **Missing tooling**), so do it from the console with the bucket listing and `platform.files`, and
   record what you found in the incident.
4. A deletion that must happen now (a data-subject erasure already overdue) still goes through the
   executor, not by hand: schedule the policy row and run the executor.

## 4. Verification

- `platform.execute_retention` has a `succeeded` run and the backlog count is falling.
- Lag back under `platform.retention_max_lag_days` (7).
- Each executed deletion wrote its receipt (`26` §4.7); the receipt count matches the deletions.
- Pending file deletions older than 24 h: none.

## 5. Communication

- Normally none: this is an internal lag. It becomes user-facing if a person's erasure request is
  overdue — then tell them, and record the delay.
- A lab whose tenant content should have been deleted is told through L-20 if the delay is material.

## 6. Record

- Deletion receipts are the record (`26` §4.7) — append-only, never edited.
- A deferred deletion caused by a legal hold is recorded with the hold's reference.
- An SLO-13 miss is a P1 incident with a post-incident review within 5 business days (`33` §9.1), even
  though the alert itself is P2.

## Missing tooling

- `platform.reconcile_files` (the job `33` §10.4 item 4 names for finding storage objects without a
  `files` row) exists only in the generated manifest, not as an implemented job.
- `platform.mirror_deletion_receipt`, the consumer that mirrors each receipt to the R2 deletion-replay
  log, is also manifest-only; until it runs, deletions are **not** replayable after a restore (see
  RB-06 Missing tooling). C15/C16 depend on it.
