# RB-10 · Email budget or rights-message delay

*Structure per `33` §13. Parameters and job names verified against the repository on 16 October 2026.*

| | |
|---|---|
| Trigger | AL-10 (a rights message not sent within `comms.rights_email_alert_minutes`, 60 — `22` §7), AL-14 (Resend daily sends ≥ 70, or rights mail deferred by the daily cap) |
| Severity | P1 (AL-10), P2 (AL-14) |
| Commitments at risk | **C2, C4, C5** — the notice, review and pay messages. SLO-09 (rights messages within 60 min) has a zero error budget |
| Who | Founder |

**Rights messages are never behind a flag and never deferred by the budget** (COM-2, `33` §12.1). If the
budget is squeezing them, the budget is the thing to change, not the message.

## 1. First five minutes

1. A-29 → `job_runs` for `comms.rights_delivery_watch` (`*/10`), `comms.deliver_messages` (`* * * * *`)
   and `comms.budget_monitor` (`*/15`). If `comms.deliver_messages` is not running, this is RB-02.
2. The AL-10 alert carries the message reference. Check the message's delivery state in 22 and whether
   the **in-app notification exists** — `Notify` always creates it for rights types even when email
   fails or is deferred.
3. Confirm the **notice clock started at issuance**, not at delivery (`22` §10.2). A late email does not
   move a deadline; it is a delivery breach to record, not a reason to re-issue the decision.
4. Resend dashboard: today's send count and any provider-side block (domain, bounce rate).

## 2. Diagnosis

| Finding | Meaning |
|---|---|
| Resend accepted it; no delivery | Provider-side; see the Resend log and the reconciliation job `comms.reconcile_provider_status` (hourly) |
| Deferred by the daily cap | The budget row hit `comms.resend_daily_limit` (100) minus the `comms.resend_daily_reserve` (30) kept for `p0`/`p1` (`22` §7) |
| Sends ≥ 70 (AL-14) | 70% of the daily limit — `comms.budget_alert_bps` (7000) |
| Whole day's budget consumed by sign-in mail | The budget counts sign-in emails and inbound support mail as well as our sends (`35` R-150) |
| Rights message queued behind non-rights mail | Non-rights mail should be deferred first; see §3.1 |

## 3. Fix

1. **Defer non-rights mail**: `platform.SetFeatureFlag` → `comms.non_rights_email_enabled` to its safe
   state (`false`). Non-rights emails are deferred; rights messages are unaffected (`33` §12.1).
2. **Get the rights message out**: run the slot of `comms.deliver_messages` by hand if the dispatcher
   missed it (RB-02 §3.2). Do not re-create the message; re-sending is the queue's job and the
   deduplication lives there.
3. **Raise the ceiling** when the cap is the real constraint: the Resend Pro upgrade trigger is
   published in `02` row 9 — any day over 80 sends, a month over 2,400, or sign-in emails over 50/day
   for three days. After the upgrade, raise `comms.resend_daily_limit` to the Pro value with
   `platform.SetConfigParameter`; nothing else changes (`22` §7).
4. **Inbound MX failing** is a known gap in the service inventory (`docs/working_agreement.md`: Resend
   receiving MX failing). If the delay is inbound support mail, say so rather than chasing the outbound
   path.

## 4. Verification

- The rights message is `sent` and its reference appears in 22's delivery state; AL-10 clears.
- `comms.rights_delivery_watch` finds nothing outstanding on its next pass.
- Daily sends back under the alert threshold, with the `p0`/`p1` reserve intact.
- The notice clock for the affected decision is unchanged — it must still run from issuance.

## 5. Communication

- A late rights message is a zero-budget SLO-09 miss: open an S-12 incident and record it. Tell the
  person affected, in the message itself where the template allows, that the notice period runs from the
  date on the notice.
- Never claim a commitment is being honoured on time when it was not (`competitor_research/Positioning
  and messaging playbook.md`: no commitment is stated as live until it is).

## 6. Record

- The incident, with the message reference and the minutes late.
- Post-incident review within 5 business days (zero-budget SLO).
- Any parameter change (`comms.resend_daily_limit`) is audited by `SetConfigParameter`; a commitment
  parameter would additionally need the A-27 path (`25` §3.11) — the Resend limits are **operational**
  parameters in `platform.config_parameters`, not commitment parameters.

## Missing tooling

- `platform.check_quota_usage` — the job AL-15 and `02` row 9 rely on for the 70% quota alert — exists
  only in the generated manifest, not as an implemented job. Until it is built, the Resend ceiling has to
  be watched in the Resend dashboard and by `comms.budget_monitor`.
- `modules/comms` has no `flags.ts`: `comms.non_rights_email_enabled` is declared in the generated
  manifest only, so step 3.1 depends on the flag row existing in `platform.feature_flags`. Check A-29's
  flags list before relying on it; if it is absent, defer non-rights mail by pausing the non-rights
  schedules (`comms.send_digests`, `comms.run_scheduled_notifications`) with
  `platform.SetScheduleEnabled` instead, and never pause `comms.deliver_messages`.
