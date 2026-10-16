# RB-12 · Pay integrity alarm

*Structure per `33` §13. Commands verified against the repository on 16 October 2026.*

| | |
|---|---|
| Trigger | AL-09: pay ledger unbalanced, statement re-derivation mismatch, or a blocking reconciliation exception (`17` §7). Also use it for a suspected duplicate payout |
| Severity | P1 |
| Commitments at risk | **C5** (paid in full, statement before money) and C6 (the Ledger's figures must re-derive) |
| Who | Founder plus the `finance_approver` — every money correction is two-person |

**Nothing is edited.** Statements are never edited; journal entries are never edited. Corrections are new
rows only (`17` §10.2 item 2, CLAUDE.md principle 2).

## 1. First five minutes

1. **Stop further sends:** `platform.SetFeatureFlag` → `pay.payouts_enabled` to its safe state
   (`false`). `SendPayRun` and `ExecutePayoutAttempt` then refuse with `PAY.PAYOUTS_PAUSED` and runs
   wait; late-pay compensation still applies (C5, `33` §12.1), so this is safe to do first.
2. Open the incident: `platform.OpenIntegrityIncident`.
3. Read the failing report: A-29 → `job_runs` for `pay.reconcile_ledger_integrity` (02:30),
   `pay.reconcile_subledger` (02:40), `pay.reconcile_work_log` (02:50), `pay.rederive_statements`
   (04:00). Each writes what it found; the alert names which one fired.
4. Scope it: how many practitioners, which runs, which currency.

## 2. Diagnosis

| Finding | Meaning |
|---|---|
| Journal entry does not balance per currency | PAY-I2/I3 violated — a posting bug. Which entry, which side |
| Subledger ≠ lines | A line or posting written without its counterpart |
| Statement does not re-derive to its `document_sha256` | PAY-I21: either the statement or the lines behind it changed. The statement is the promise; the lines are the evidence |
| Blocking reconciliation exception | A provider line we cannot match (`17` §7); it blocks approval of the next run by design |
| `duplicate_payout_suspected` | Two provider transfers for one item: blocking. Stop remaining sends on that provider account |

## 3. Fix

1. **Duplicate payout:** request the reversal from the provider and book the return when it lands.
   **Never deduct from the practitioner** without a fraud finding (`17` §10.2, the single C5 exception is
   a 25 fraud finding). Keep sends on that provider account stopped until the return is booked.
2. **Unmatched provider line:** `pay.IngestProviderReport` for the period, then
   `pay.ResolveReconciliationException` — `timing_difference` or `provider_claim_opened` where that is
   the truth (note required), `journal_correction_posted` where a correction is needed. A correction
   that moves money between practitioner and company accounts is two-person and carries a DR
   (`17` §7).
3. **Misposted journal entry** (not a pay line): `pay.ReverseJournalEntry` plus a fresh correct entry,
   both carrying the exception's DR (`17` §10.2 item 2).
4. **Wrong amount owed to a practitioner:** `pay.CreateAdjustment` (credit) — never an edit, never a
   clawback by another route. A decrease the practitioner did not agree to is not applied (C5).
5. **Statement mismatch:** do not re-render over it. Establish which side is wrong, correct the lines
   with adjustments, and publish a new statement; the old one stays as the record of what was promised.
6. Re-enable `pay.payouts_enabled` only when the reconciliation is clean — and on a pay day, remember
   RB-01: the run may now be late and compensation is automatic.

## 4. Verification

- `pay.reconcile_ledger_integrity` and `pay.rederive_statements` pass on their next run (trigger the
  slots by hand rather than waiting — RB-02 §3.2).
- No blocking reconciliation exception remains open on the affected provider accounts (approval of the
  next run is gated on this, `17` §3.5).
- The practitioner's own view (E-29/E-30) shows the correction and reads honestly.
- `pay.payouts_enabled` back on, and the next run approves without re-raising AL-09.

## 5. Communication

- S-12 incident while payouts are paused.
- Every affected practitioner is told what happened to their money, in the pay messages 22 owns — a
  correction they can see is the point of C5. Do not describe a correction as a goodwill gesture.
- Late money carries automatic late-pay compensation (C5, D-28); say so.

## 6. Record

- Each correction carries its own Decision Record; two-person where it moves money.
- `platform.ResolvePayRunIncident` / `ResolveIncident` at the end.
- Post-incident review within 5 business days, and a pgTAP or property test for the invariant that
  broke (PAY-I2, I3, I21 are named invariants — `33` §7.10).

## Missing tooling

None: `pay.reconcile_ledger_integrity`, `pay.reconcile_subledger`, `pay.reconcile_work_log` and
`pay.rederive_statements` are declared jobs (`modules/pay/src/jobs.ts`), and
`ResolveReconciliationException`, `ReverseJournalEntry`, `CreateAdjustment` and `RestoreForfeitedLines`
exist as commands (`modules/pay/src/commands/`).
