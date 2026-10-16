# RB-05 · Decision Record chain verification mismatch

*Structure per `33` §13. Commands verified against the repository on 16 October 2026.*

| | |
|---|---|
| Trigger | AL-08: `standing.chain.verification_failed`, or a day still unsealed at 01:00 |
| Severity | P1, always. Treat as a possible SEV-1/SEV-2 security or data incident (`30` §12.1, `33` §9.2) |
| Commitments at risk | C4 and C6 (the DR chain is what makes published decisions provably unaltered); SLO-12 (day sealed by 01:00 UTC, anchored within 24 h) has a zero error budget |
| Who | Founder |

**Never "repair" a Decision Record** (`18` §10.1). The chain is append-only; a mismatch is evidence, and
rewriting it destroys the evidence. CLAUDE.md principle 2 applies without exception.

## 1. First five minutes

1. A-29 Platform tab → `job_runs` for `standing.verify_chain` (02:30 daily, `*/…` full pass Sundays
   03:30) and `standing.seal_chain_day` (00:15): which job failed, and with what error.
2. Identify the **day** and the **first mismatching row**: `standing.verify_chain` reports the day whose
   recomputed root does not match the stored root (`18` §7).
3. Freeze nothing automatically, but stop any work that would write more DRs for that day if you can do
   so without blocking a commitment (you usually cannot and should not — keep going).
4. Open the incident immediately: `platform.OpenIntegrityIncident` (`modules/platform/src/commands/status.ts`).

## 2. Diagnosis

Compare three independent copies of the truth:

| Source | What it gives you |
|---|---|
| The **external anchors** for that day (`18` §7, two timestamping services) | What root existed at anchoring time — this is the authority |
| The latest **backup manifests** in R2 (`manifest.json` carries the last sealed DR day and its root hash, `33` §10.2) | What root existed at each nightly dump |
| The live database | What the chain says now |

- Live root ≠ anchor root ≠ manifest root → a row was changed after sealing. **Security incident**:
  follow `30` §12.3 (containment, evidence, breach assessment) in parallel with this runbook.
- Live root = manifest root ≠ anchor root → the anchor or the anchoring code is wrong, not the data.
- Day unsealed at 01:00 with no mismatch → a scheduling failure, not an integrity failure: RB-02, then
  re-run `standing.seal_chain_day` for that slot.

## 3. Fix

1. **Scheduling failure:** run the missed slot through `platform.TriggerJobManually`
   (`standing.seal_chain_day`, then `standing.verify_chain`) — see RB-02 §3.2.
2. **Genuine mismatch:** do not touch the rows. Record a **finding** describing the day, the first
   mismatching row, the three roots and the evidence you used. The missing or mismatching chain days are
   recorded as a finding and published in the Ledger audit trail per `18`; the external anchors prove
   what roots existed (`33` §10.4 item 2).
3. If a row really was altered, scope the exposure: which decisions, which practitioners, which labs.
   `30`'s breach assessment decides notification; `platform.RecordBreachAssessment` records it.
4. Re-verify from the last good day forward so the finding states exactly which days are affected.

## 4. Verification

- `standing.verify_chain` passes for every day **after** the affected one, and the current day seals and
  anchors on schedule.
- The finding is visible where C6 requires it (Ledger audit trail), with the day and the roots.
- H3 green again (it only pings when `standing.verify_chain` succeeded within its grace, and that job
  succeeds only if yesterday is sealed and anchored, `31` X-13).

## 5. Communication

- S-12 incident; `30` §12.3 for the security track. If personal data was exposed rather than lost,
  `30`'s breach assessment and its notice timings apply.
- C15/C16 breach notice hours are **not published** (`25` §— lists `C15.breach_notice_hours` and
  `C16.lab_breach_notice_hours` as pending Legal, D-84). Do not promise a window: see
  `docs/founder_decisions_needed.md`.
- Affected tenants are told through `platform.tenant_incident_notice` / L-20.

## 6. Record

- The finding itself, published per `18`.
- A Decision Record for any staff action taken on the back of it (never one that edits the chain).
- Post-incident review within 5 business days (zero-budget SLO-12 miss).

## Missing tooling

- ~~`standing.anchor_chain_day` has no registered flow~~ — **wired.** The flow
  (`modules/standing/src/flows/chain-anchoring.ts`) is bound in `apps/web/src/server/job-dispatch.ts`
  through `apps/web/src/server/standing-runtime.ts`, so the job runs and the anchor comparison in §2 has
  something to compare against. Two properties to know when reading a failed run:
  - the anchors are bound **only in staging and production** (`standing-runtime.ts`): everywhere else
    both answer `provider_not_configured`, the day stays `anchor_failed`, and the next run retries. A
    local or CI database therefore has sealed days with no receipts, which is not a mismatch.
  - a run that fails may still have anchored most of its days: each day gets its own transaction, and the
    run's `error_code` is the first step that refused. The `output_summary` names `anchored`, `failed`
    and `unrecorded`, so read it before concluding nothing anchored.
