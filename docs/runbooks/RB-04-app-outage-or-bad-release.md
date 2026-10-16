# RB-04 · App outage, error spike, bad release

*Structure per `33` §13. Commands verified against the repository on 16 October 2026.*

| | |
|---|---|
| Trigger | AL-04 (U2 deep health failing 3 consecutive checks, or U1/U3 down), AL-05 (5xx > 2% over 10 min, or > 0.5% over 1 h), AL-19 (new production Sentry issue; P1 on `/api/jobs/pay.*` or `standing.*`) |
| Severity | P1 (AL-04, AL-05 fast path), P2/P3 otherwise |
| Commitments at risk | C9 (Work log: lost focused time), C5 if a pay run is in flight, SLO-01 to SLO-06 |
| Who | Founder |

## 1. First five minutes

1. Is it us or a provider? Cloudflare status, Supabase status (`33` §8.8). If a provider is down, go to
   RB-08 — rolling back our code will not help.
2. `curl -s https://app.pantheonsai.com/api/health` → the `release` field tells you which SHA is
   serving. `curl -s https://app.pantheonsai.com/api/health/deep | jq` tells you which dependency is
   false (`db`, `auth`, `storage`, `relay`, `dispatcher`).
3. Better Stack U1/U2/U3 and Sentry release health: did the error rate start at a deploy?
4. Is a pay run or Ledger freeze in flight? If yes, RB-01 takes priority and the deploy freeze window
   applies (`33` §11.2).

## 2. Diagnosis

| Finding | Meaning |
|---|---|
| Errors start exactly at a release | Bad release → roll back (§3.1) |
| `db` false, everything else true | Database or Hyperdrive: Supabase status, connection limits (RB-08) |
| One route failing | Contain with its kill switch or release flag before rolling back everything |
| `/api/jobs/pay.*` or `standing.*` in the Sentry issue | P1 regardless of volume (AL-19) — money and Standing |
| 5xx only on the marketing host (U1) | Marketing is a separate surface; SLO-02, lower blast radius |

## 3. Fix

1. **Contain with a flag if one fits.** `platform.SetFeatureFlag` from A-29 to the flag's safe state
   (`pay.payouts_enabled`, `iam.signups_enabled`, `support.ai_answers`, `profile.cv_import_ai`,
   `comms.non_rights_email_enabled` — `33` §12.1). A flag switches a feature off, never a protection
   off; rights messages are never behind a flag.
2. **Roll back the code** when a release caused it:
   ```sh
   cd apps/web  && pnpm exec wrangler rollback <PREV_WEB_VERSION>  -y --message "rollback <sha7>"
   cd apps/jobs && pnpm exec wrangler rollback <PREV_JOBS_VERSION> -y --message "rollback <sha7>"
   ```
   The production deploy job records both previous version IDs and does exactly this on a failed sync
   or smoke (`.github/workflows/deploy-production.yml`, step "Roll back both Workers"). Code rollback is
   always safe because migrations are expand-only until contract (DV6).
3. **Never roll back the schema.** A bad migration gets a forward-fix migration through the normal
   pipeline; the pre-migration dump in `db/predeploy/<sha>/` exists for inspection and, in the worst
   case, RB-06 (`33` §11.4).
4. **Wrong data written?** Correct it through module commands with a Decision Record if consequential;
   ledger rows are corrected only by new rows (`corrects_id`, `reverses_dr_id`), never updated
   (`33` §11.4, CLAUDE.md principle 2).

## 4. Verification

- `/api/health` serves the expected release; `/api/health/deep` all true.
- U1, U2, U3 green; 5xx rate back under 0.5%/h (SLO-06).
- Sentry: no new issues on the rolled-back release; release health stable for 30 minutes (`33` §11.2
  step 5).

## 5. Communication

- User-visible P1 opens one S-12 incident: `platform.DeclareIncident`, then
  `platform.PostIncidentUpdate` as it moves, `platform.ResolveIncident` at the end. Name components and
  say what it means for the person reading.
- If the workspace was affected, mark the incident `work_log_credit` (D-35) so focused time lost to our
  outage is credited — C1 and C9 require that time be paid.
- Lab-visible? L-20 incident status for affected tenants.
- Status page fallback on R2 if Better Stack itself is down (`26` §4.12 item 7).

## 6. Record

- Release record and tag reflect the rollback (`33` §11.5); the release state becomes `rolled_back`.
- Post-incident review; add the test that would have caught it (`33` §14 and §7.12 for flakes).
- Any data correction carries its own DR.

## Missing tooling

None. `wrangler rollback`, `platform.SetFeatureFlag`, `platform.DeclareIncident`,
`platform.PostIncidentUpdate` and `platform.ResolveIncident` all exist
(`modules/platform/src/commands/status.ts`, `config.ts`).
