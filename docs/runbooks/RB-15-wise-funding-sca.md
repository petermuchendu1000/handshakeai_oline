# RB-15 · Wise funding blocked by strong customer authentication

*Structure per `33` §13; the fallback is defined in `17` §4.5. Verified against the repository on
16 October 2026.*

| | |
|---|---|
| Trigger | The Wise adapter cannot fund a batch by API because strong customer authentication (SCA) is required on our profile; transfers sit `in_transit`/unfunded |
| Severity | P1 on a pay day (C5 at risk), otherwise P2 |
| Commitments at risk | C5 — the run must go out on its published date |
| Who | Founder (Wise access, hardware key or TOTP, `30` §4.9), with `finance_preparer` for the funding record |

This is the one runbook where a vendor UI is used on purpose. It funds a batch **the system already
created**; it never creates a payment. Out-of-band payouts remain unsupported (`35` R-118).

## 1. First five minutes

1. A-16: which run, which provider account, which items are affected, and the amount required.
2. Confirm the transfers exist at Wise and are keyed by `customerTransactionId` — that key is what makes
   funding safe to retry and prevents a duplicate (`17` §4.5).
3. Check how long is left on the pay date. If the date will pass, say so in the incident now; late-pay
   compensation is automatic (C5, D-28) and RB-01 step 5 applies.

## 2. Diagnosis

| Finding | Meaning |
|---|---|
| Adapter error naming SCA / 2FA on the funding call | This runbook: fund the batch group in the Wise UI |
| Balance short, no SCA error | Not this runbook: `funding_shortfall` — transfer money to the Wise balance and record it (§3.4). `pay.fund_check` (12:00 daily) warns a day ahead |
| Transfers `bounced_back`, `funds_refunded` or `cancelled` | Failed/returned, not a funding problem: `pay.poll_payouts` and `pay.resolve_unknown_payouts` will classify them |
| No transfers at Wise at all | The send never happened → RB-01 |

## 3. Fix

1. In the **Wise UI**, complete SCA and fund the batch group the adapter created. Do not create new
   transfers or a new batch; the existing `customerTransactionId` values are what the system will match.
2. Let the system observe the result: Wise webhooks map to `pay.ApplyPayoutResult`, and
   `pay.poll_payouts` (`*/15`) covers a missed webhook. Do not mark anything paid by hand.
3. If an attempt is in an unknown state, `pay.resolve_unknown_payouts` (`*/10`) resolves it by our
   reference; trigger the slot by hand if the dispatcher is behind (RB-02 §3.2).
4. **Record the funding** in 17: `pay.RecordFunding` from A-16 (`finance_preparer`; provider account,
   amount, bank reference) — it posts the funding journal entry (`17` §8). The money is not recorded
   because it left the bank; it is recorded because someone states the reference.

## 4. Verification

- Every affected item's attempt reaches `paid` (or an honest `failed`/`returned`).
- `pay.ReconcilePayRun` can settle the run: every attempt matched to a provider report line.
- The funding entry exists and the provider account reconciles (`pay.ingest_provider_reports`, 03:15;
  `GetReconciliationStatus` on A-16).
- No `duplicate_payout_suspected` exception — if there is one, stop and go to RB-12.

## 5. Communication

- Only if the pay date slipped: S-12 incident and the automatic late-pay compensation, described as
  automatic.
- Nothing about SCA needs to reach practitioners; what reaches them is the statement and, if late, the
  compensation.

## 6. Record

- `RecordFunding` writes the journal entry and its audit trail; the bank reference is the evidence.
- If the date slipped, `pay.ClassifyLateIncident` (A-16) classifies it and the compensation accrues
  (`pay.detect_late_pay`, `pay.accrue_late_credit_daily`).
- Add the SCA step to the pay-day checklist while Wise is a live rail, so the next run is not a surprise.

## Missing tooling

- The Wise rail is not live yet: `docs/founder_decisions_needed.md` §1a lists the Wise Business
  `api_token`, `profile_id` and `public_key_pem` as still needed, and the pay module runs on a fake rail
  until `PAY_RAILS=live`. Rehearse this runbook when the credentials exist (`91` F6 names an RB-01
  rehearsal; add this one to it).
- Wise's SCA steps for balance statements and funding are manual by design — there is nothing to
  automate here, and `17` §4.5 says so.
