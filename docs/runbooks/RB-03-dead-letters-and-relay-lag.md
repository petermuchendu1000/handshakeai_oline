# RB-03 · Dead letters and relay lag

*Structure per `33` §13. Commands verified against the repository on 16 October 2026.*

| | |
|---|---|
| Trigger | AL-06 (critical consumer dead-lettered: `pay.*`, `standing.*`, `comms.notify` for C2/C4/C5), AL-07 (other consumer dead-lettered, or relay lag > 300 s) |
| Severity | P1 (AL-06), P2 (AL-07) |
| Commitments at risk | C2, C4, C5 when the dead consumer is a notice or pay consumer; SLO-07 (events processed within 15 min, zero dead letters for critical consumers) |
| Who | Founder |

## 1. First five minutes

1. A-01 platform tile: relay lag and dead-letter count. `/api/health/deep` reports `relay`
   (lag under `platform.relay_lag_alert_seconds`) (`33` §8.6).
2. A-29 Platform tab → dead letters: which consumer, which event IDs, which error code, how many
   attempts.
3. Sentry: filter by the correlation ID on the failing receipt to get the stack and the input.
4. If the dead consumer is a rights-notice consumer (C2/C4/C5), treat the practitioner-facing effect
   first: check 22's delivery state for the affected messages and whether the notice clocks started
   (`22` §10.2). An in-app notification is always created for rights types even when email fails
   (`22` §—, COM-2) — confirm it exists.

## 2. Diagnosis

| Finding | Meaning |
|---|---|
| One consumer `dead`, others fine | A bug in that handler; the event is intact and replayable |
| Many consumers failing | Usually the relay or the database, not the handlers — check `/api/health/deep` and Supabase status (RB-08) |
| Relay lag high, no dead letters | Backlog: H1 is withheld while lag is over threshold (`33` §8.7), so AL-02 may fire too → RB-02 |
| `unknown_event` skips in the log | Expected after a restore: `DeliverEvent` treats an unknown event ID as a no-op (`33` §10.4 item 5, ADR-0028) |

## 3. Fix

1. **Fix forward.** Never edit the event or the receipt. Ship the handler fix through the normal
   pipeline (a one-line fix still goes through `pr.yml` → `main.yml` → `deploy-production.yml`); a
   kill switch is the only legitimate shortcut (`33` §11.4).
2. **Replay** once the fix is live, by consumer and time range:
   `platform.RequestEventReplay` from A-29 (`26` §4.1 step 9) — it accepts `eventIds` (≤ 500) or a
   `consumer`, and only `dead` or `failing` receipts may be replayed; the pending row is re-inserted so
   the relay picks the event up again.
3. **Confirm receipts** move to `processed` in A-29. A consumer still marked `dead` is not re-enabled by
   the replay alone — re-check the tile after the relay's next pass.
4. **Rights notices:** if a C2/C4/C5 message was never sent, the clock still runs from issuance
   (`22` §10.2). Follow RB-10 for the delivery side and record the delay; do not re-issue the decision.

## 4. Verification

- Dead-letter count back to zero for critical consumers (SLO-07 allows none).
- Relay lag p99 under `platform.relay_lag_alert_seconds`; `/api/health/deep` `relay` true.
- The business effect actually happened: the pay line, the Standing event, the notification exists —
  not just a `processed` receipt.

## 5. Communication

- User-visible delay in a notice or payment → S-12 incident (`platform.DeclareIncident`), with the time
  window and what it means for the people affected.
- Tenant data affected → L-20 incident status for that lab (`33` §13 RB-04, `26` §4.12).

## 6. Record

- The replay is audited by `RequestEventReplay`.
- If a commitment-backed message was late, that is an SLO-09 miss: P1 incident and a post-incident
  review within 5 business days (`33` §9.1).
- Add the regression test with the handler fix (`33` §14).

## Missing tooling

None: `platform.RequestEventReplay` and `platform.MarkConsumerDead` are implemented
(`modules/platform/src/commands/ops-tooling.ts`).
