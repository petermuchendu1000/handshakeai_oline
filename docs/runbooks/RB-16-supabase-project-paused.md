# RB-16 · Staging or pre-launch production project paused (Supabase Free)

*Structure per `33` §13; ADR-0002. Verified against the repository on 16 October 2026.*

| | |
|---|---|
| Trigger | A health check failing with `db` false, and the Supabase dashboard showing the project **paused** |
| Severity | P2 for staging. P1 if it is the pre-launch production project |
| Commitments at risk | None while nobody depends on the project for money; everything if it is production with live users |
| Who | Founder (Supabase org access) |

Supabase Free pauses a project after **1 week of inactivity**, allows **2 active projects** and takes no
automatic backups (`02` row 5, §9 R1). Both free projects are staging and production; restore drills run
in a CI-local Supabase stack, not a third project (`35` R-130).

## 1. First five minutes

1. `curl -s https://app.pantheonsai.com/api/health/deep | jq` (or the staging host) — `db` false with
   everything else unreachable is the signature.
2. Supabase dashboard: is the project `paused`? If it is `active` and still failing, this is RB-08
   (provider outage) or RB-04.
3. Which project? Staging pausing is expected and acceptable. **Production pausing means the Pro upgrade
   was missed** — see §3.3.

## 2. Diagnosis

| Finding | Meaning |
|---|---|
| Staging paused after a quiet week | Expected (ADR-0002 item 5: "staging may pause and is restored by hand") |
| Production paused | A process failure: production must be on Pro before anyone depends on it for money (`02` row 5: Pro at the first signed SOW or before the first pay run; K9, OI-4) |
| Paused twice in a month | The upgrade trigger has arrived in practice; stop restoring and upgrade |

## 3. Fix

1. **Restore from the Supabase dashboard** (project → Restore). There is no CLI step and no keep-alive
   automation by decision (ADR-0002 item 5).
2. **Do not add a keep-alive pinger.** `02` §9 R1 records the reasoning: Supabase's Terms reserve the
   right to apply usage caps and throttling, and a keep-alive is an attempt to defeat a stated plan
   limit. This is a decided point, not a preference.
3. **If it was production:** upgrade to Pro ($25/month) now, record the paid-upgrade trigger in
   `docs/architecture/02_stack_and_services.md`, and note that Pro does not pause and adds daily backups
   — which does not replace our own backups (`33` §10).
4. After restore, let the dispatcher catch up and check the schedules that were missed while it was down
   (RB-02 §3.4).

## 4. Verification

- `/api/health/deep` all true for that environment.
- Migrations still at the expected version: `pnpm exec supabase db push --db-url <url> --yes` reports
  nothing to apply (a paused project loses no data, but verify rather than assume).
- The dispatcher's tick resumed and the commitment-critical schedules have `succeeded` runs again
  (A-29).
- For staging: the preview/e2e flow works again (`33` §4.1).

## 5. Communication

- Staging: none needed; note it in the ops log so the frequency is visible.
- Production: S-12 incident with the window, and `work_log_credit` on the incident if practitioners lost
  focused time (D-35) — their time is paid either way (C1, C9).

## 6. Record

- Ops log entry with the date and which project.
- If the Pro upgrade was triggered, record it in `02` (the paid-upgrade trigger table) with the date and
  the reason, per CLAUDE.md's rule that every paid-upgrade trigger is recorded.

## Missing tooling

None — restoring is a dashboard action by design. There is deliberately no automation to build here.
