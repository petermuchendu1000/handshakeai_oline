# RB-08 · Provider outage

*Structure per `33` §13. Degradation matrix from `33` §13 RB-08. Verified against the repository on
16 October 2026.*

| | |
|---|---|
| Trigger | A provider status page, or adapter errors in Sentry / `/api/health/deep` |
| Severity | P1 if a commitment is at risk (pay, notices, appeals), otherwise P2 |
| Commitments at risk | Depends on the provider — see the matrix |
| Who | Founder |

**The rule for every row below:** show the honest state, never auto-decide against anyone, and let the
clocks keep running. A provider being down is never a reason to refuse someone, forfeit pay, or let a
notice lapse.

## 1. First five minutes

1. `curl -s https://app.pantheonsai.com/api/health/deep | jq` — which dependency is false.
2. The provider's own status page (Cloudflare, Supabase, Stripe, Wise, Resend, Didit, Better Stack).
3. Is a pay run due today? If yes, RB-01 is the priority runbook and this one is context.
4. Open an S-12 incident if anything user-visible is degraded (`platform.DeclareIncident`), and an S-07
   component state so people are not guessing.

## 2. Degradation matrix

| Provider down | What the system does | What you do |
|---|---|---|
| **Supabase** (database) | Nothing works; S-07/S-08 show it; pay runs wait | RB-01 step 5: if the day ends with the run unsent, it is `late` and compensation is automatic (C5, D-28). Do not pay out of band |
| **Resend** (email) | 22 queues and retries; in-app notifications are still issued for rights types (COM-2) | Confirm in-app notices exist and notice clocks started at issuance (`22` §10.2). RB-10 for the budget side |
| **Stripe / Wise** (payouts) | Attempts stay `submitting`/`unknown`; `pay.resolve_unknown_payouts` (`*/10`) resolves them later by our reference | Nothing by hand. Never re-create a transfer: Stripe replays the same idempotency key within 24 h, Wise dedupes on `customerTransactionId` (`17` §4.5) |
| **Didit** (identity) | E-06 shows the honest state; **no auto-rejection** (C8) | Confirm no application was declined for want of a check; human admission with reasons is the only path |
| **Better Stack** (monitoring) | Sentry's cron and uptime monitors are the second channel; the R2 static status page is the fallback writer (`26` §4.12 item 7) | Watch Sentry instead; do not switch the alerts off |
| **Cloudflare** | The app, the jobs Worker and R2 are all affected at once | Nothing to fail over to at MVP. Keep the incident updated; RB-06 only if data is lost, not for an outage |

## 3. Fix

1. Contain with the feature's kill switch if the degraded path is optional (`platform.SetFeatureFlag` to
   the safe state — `support.ai_answers`, `profile.cv_import_ai`, `comms.non_rights_email_enabled`).
   Never flag off a protection, and never a rights message (`33` §12.1).
2. Wait for the provider; our adapters retry. The jobs that catch up afterwards are
   `pay.resolve_unknown_payouts`, `pay.poll_payouts`, `comms.deliver_messages`,
   `comms.reconcile_provider_status` and `pay.ingest_provider_reports`. If their slots were missed,
   trigger them (RB-02 §3.2).
3. If the outage spans a deadline a commitment names, the breach is recorded and explained, not hidden.

## 4. Verification

- `/api/health/deep` all true.
- Backlogs drained: no `unknown` payout attempts, no queued rights messages past
  `comms.rights_email_alert_minutes` (60).
- No decision was taken against a person while the provider was unavailable (spot-check A-04/A-22 for
  declines and restrictions in the window).

## 5. Communication

- S-07 component state and S-12 incident for anything users can feel; L-20 for affected tenants.
- Say what is degraded in plain terms and what it means for the reader. Do not state a restoration time
  the provider has not given.

## 6. Record

- Incident record with the window and the affected components.
- Any commitment clock that breached during the window is recorded through its SLA clock; the Ledger
  views show it (C6).
- If the outage exposed a single point of failure worth paying to remove, add the paid-upgrade trigger
  to `docs/architecture/02_stack_and_services.md` rather than improvising.
