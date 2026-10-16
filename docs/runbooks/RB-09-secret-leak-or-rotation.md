# RB-09 · Secret leak or rotation

*Structure per `33` §13; ADR-0010 (Doppler is the source of truth), ADR-0031 (no config syncs; a secret
change takes effect on the next deploy). Verified against the repository on 16 October 2026.*

| | |
|---|---|
| Trigger | AL-17 (break-glass `service_role` use, invalid-signature webhook flood, **gitleaks finding on `main`**), a vendor notice, or a scheduled rotation |
| Severity | P1 for a leak |
| Commitments at risk | C15 (security of personal data), C16 (tenant segregation); a leaked payout credential puts C5 at risk |
| Who | Founder (Doppler `prd` is readable only by the founder and per-workflow service tokens, `30` §4.9) |

**Order matters: revoke at the provider first.** Rotating in Doppler while the old value still works at
the vendor leaves the attacker's copy live.

## 1. First five minutes

1. Identify the secret and its blast radius. The authoritative list of which Worker reads which secret
   is `tooling/ops/worker-secrets/web.txt` and `jobs.txt` (least-privilege allow-lists, `30` §6.2).
2. **Revoke or roll at the provider** (Cloudflare token, Supabase key, Stripe restricted key, Wise
   token, Resend key, Doppler service token…).
3. Open the incident: `platform.DeclareIncident`; a leak is also a `30` §12 security incident — record
   the assessment with `platform.RecordBreachAssessment` if personal data could have been reached.
4. If the finding is a gitleaks hit on `main`, assume the secret is public: the Git history is world-
   readable to anyone who cloned it.

## 2. Diagnosis

```sh
# what the scanner found, and whether it is still in history
tooling/ops/sh/gitleaks.sh origin/main          # the commits a PR adds
tooling/ops/sh/gitleaks.sh origin/main --full   # the whole history
```

- Vendor logs tell you whether the leaked credential was used, and from where.
- `platform.audit_log` / A-29 Access log tab shows break-glass use (`ACCESS/db_break_glass` DR, RB-13).
- A webhook flood with invalid signatures means the **endpoint** is being probed, not necessarily that
  the secret leaked — check whether any request verified.

## 3. Fix

1. **Rotate in Doppler** (the config that owns it: `prd`, `preview`, `backup`).
2. **Push the new value to the Workers.** There are no Doppler config syncs (ADR-0031): secrets reach
   the Workers only through a deploy. Dispatch `deploy-production.yml` with the **current** SHA — its
   deploy job runs `tooling/ops/sh/worker-secrets.sh` for `web.txt` and `jobs.txt` and passes
   `--secrets-file` to `opennextjs-cloudflare deploy` / `wrangler deploy`, so the version and its
   secrets go live together. RB-17 if Actions is unavailable.
3. **Job-token secrets need a dual-accept window.** `JOB_TOKEN_SECRET`, `CI_JOB_TOKEN_SECRET` and
   `BACKUP_JOB_TOKEN_SECRET` are verified on every `/api/jobs/*` call
   (`modules/platform/src/domain/job-token.ts`); rotating one in a single step rejects in-flight runs.
   Deploy a release that accepts both old and new, then a second that drops the old (`33` §13 RB-09).
4. **Database roles:** `backup_reader` (Doppler `backup`), `migrator` (Doppler `prd`/`preview`) and
   `app_server` passwords are rotated at Supabase and then in Doppler, in that order.
5. **Purge from Git history only after rotation** — a purge rewrites history and invalidates clones, and
   it does nothing about a credential that still works.
6. **Signing keys are not this runbook:** use RB-14.

## 4. Verification

- The old credential fails at the provider (try it).
- `/api/health/deep` all true after the deploy; `/api/health` serves the expected release.
- A job call with the new `JOB_TOKEN_SECRET` succeeds and one with the old fails (dual-accept window
  closed).
- `tooling/ops/sh/gitleaks.sh origin/main --full` clean, or the remaining hits are known test fixtures.
- Nightly backup's next run succeeds with the rotated `backup_reader` password (H4 green).

## 5. Communication

- S-12 incident; `30` §12.3 for containment, evidence and the breach assessment.
- Tenant security contacts are told through `platform.tenant_incident_notice` / L-20 when tenant data
  could have been reached.
- Notice windows: `C15.breach_notice_hours` and `C16.lab_breach_notice_hours` are **not published**
  (pending Legal, D-84) — see `docs/founder_decisions_needed.md`. Never improvise a window; a signed DPA
  may be shorter than anything we would say here.

## 6. Record

- Decision Record for any staff action with consequences (`ACCESS/*` family for access actions).
- `platform.RecordSecurityFinding` / `UpdateSecurityFinding` for the finding, and
  `platform.AcceptSecurityRisk` only if a residual risk is deliberately accepted.
- Doppler keeps secret versions (`33` §10.1: no export — an exported secrets file is itself a
  liability).
- Post-incident review; add the scanner rule or the allow-list entry that would have caught it.

## Missing tooling

`33` §5.1 assigns the full-history scan to a `weekly.yml` workflow; `.github/workflows/` holds only
`pr.yml`, `main.yml`, `deploy-production.yml`, `backup.yml` and `restore-drill.yml`, so run
`tooling/ops/sh/gitleaks.sh origin/main --full` by hand until that workflow exists.
