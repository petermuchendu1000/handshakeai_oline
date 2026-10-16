# RB-17 · Deploy without GitHub Actions

*Structure per `33` §13; `30` §3.4 ("emergency manual deploy runbook"). Verified against
`.github/workflows/deploy-production.yml` and `package.json` on 16 October 2026.*

| | |
|---|---|
| Trigger | GitHub Actions minutes exhausted (spending limit $0, `33` §5.5) or GitHub down, while a fix must ship |
| Severity | P2 on its own; it exists to serve a P1 |
| Commitments at risk | The gates this bypasses are what protect C3, C5 and C6 — the deploy freeze windows exist so a release cannot meet a pay run or a Ledger freeze mid-flight |
| Who | Founder, from the founder's machine (the approver is the local Doppler identity) |

**First ask whether you can wait.** The ordinary path keeps an artefact that was tested on `main`, a
pre-migration dump, a release-sync preflight and an automatic rollback. Doing this by hand gives up the
tested artefact. Prefer raising the Actions spending limit (`33` §5.5: at 95% of minutes the founder
raises the limit) over deploying by hand.

## 1. First five minutes

1. Confirm Actions is really unavailable (GitHub status; the Actions tab; the minutes balance).
2. Confirm the SHA: it must be on `main` and must have a green `main.yml` run if one exists.
   `git merge-base --is-ancestor <sha> origin/main` is the provenance check the workflow runs.
3. Check the freeze windows by hand (`33` §11.2): a pay run inside
   `pay.prepare_deadline_hours`/`platform.deploy_freeze_before_pay_hours` (default 12) of its send, a
   running `LedgerFreezeWorkflow` or publication day, an open maintenance window, an open `critical`
   incident the deploy does not name. **If any applies, do not deploy.**
4. Load the production secrets: `doppler setup` against the `prd` config with the founder's identity
   (hardware-key 2FA).

## 2. The steps, in the order the workflow does them

```sh
SHA=<full 40-char commit sha>
export JOBS_BASE_URL=https://app.pantheonsai.com

# 1. Gates, by hand (see Missing tooling): provenance, green main.yml for the SHA,
#    migration classification, and the deploy guard.
git merge-base --is-ancestor "$SHA" origin/main
git checkout "$SHA"
pnpm install --frozen-lockfile
pnpm run db:lint --classify          # every new migration must classify as expand (33 §6.2)
pnpm run check                       # lint, typecheck, unit tests — the PR gate, locally

# 2. Pre-migration backup (the same script backup.yml runs).
export DOPPLER_TOKEN=<backup service token>
# doppler-env.sh writes to $GITHUB_ENV; outside Actions export these yourself from Doppler `backup`:
#   BACKUP_READER_DATABASE_URL BACKUP_AGE_RECIPIENTS BACKUP_AGE_DRILL_IDENTITY
#   R2_BACKUP_ACCESS_KEY_ID R2_BACKUP_SECRET_ACCESS_KEY R2_ENDPOINT
export PG_BIN=$(tooling/ops/sh/pg-client.sh 17)
BACKUP_MODE=predeploy RELEASE_SHA="$SHA" tooling/ops/sh/backup.sh

# 3. Migrations as `migrator` (password in Doppler `prd`).
pnpm exec supabase db push --db-url "$MIGRATOR_DATABASE_URL" --yes

# 4. Build locally and deploy both Workers with their secrets (ADR-0031: secrets ride the deploy).
pnpm run build
export DOPPLER_TOKEN=<prd service token or the founder's session>
tooling/ops/sh/worker-secrets.sh tooling/ops/worker-secrets/web.txt  /tmp/web-secrets.json
tooling/ops/sh/worker-secrets.sh tooling/ops/worker-secrets/jobs.txt /tmp/jobs-secrets.json
(cd apps/web  && pnpm exec opennextjs-cloudflare deploy \
   --var "RELEASE_SHA:${SHA:0:7}" --secrets-file /tmp/web-secrets.json --message "release ${SHA:0:7}")
(cd apps/jobs && pnpm exec wrangler deploy \
   --var "RELEASE_SHA:${SHA:0:7}" --secrets-file /tmp/jobs-secrets.json --message "release ${SHA:0:7}")
rm -f /tmp/web-secrets.json /tmp/jobs-secrets.json

# 5. Release sync (ADR-0032). Needs release-manifest.json from the build.
node tooling/ops/src/job-call.ts --job platform.release_sync --issuer ci \
  --secret-env CI_JOB_TOKEN_SECRET --base-url "$JOBS_BASE_URL" --body-file release-manifest.json
```

Before step 4, write down the versions now serving, so a rollback has a target:

```sh
for app in web jobs; do (cd "apps/$app" && pnpm exec wrangler deployments status --json \
  | jq -r '.versions | max_by(.percentage) | .version_id'); done
```

## 3. If it goes wrong

- Sync or smoke fails → `wrangler rollback <previous version id>` for both Workers (RB-04 §3.2). The
  syncs are upserts that never delete, so the previous version keeps working with what was applied
  (`33` §11.3).
- A migration fails → production keeps the old code; forward-fix only, never a schema rollback
  (`33` §11.4). The pre-deploy dump from step 2 exists for inspection and, worst case, RB-06.

## 4. Verification

```sh
curl -s "$JOBS_BASE_URL/api/health" | jq -r .release    # must equal ${SHA:0:7}
curl -sf "$JOBS_BASE_URL/api/health/deep" | jq
```

- Both checks pass; U1/U2/U3 green; Sentry release health watched for 30 minutes (`33` §11.2 step 5).
- The dispatcher ticks and no schedule reports `not_in_release` (`33` §11.3).
- `release-manifest.json` applied: the sync's response lists the steps it ran.

## 5. Communication

- Tell nobody nothing extra if it is clean — but record that a manual deploy happened, because the
  normal evidence trail (workflow run, artefact, tag) is thinner.
- If it served a P1, the S-12 incident carries the deploy note.

## 6. Record

- **Record the run as a GitHub release afterwards** (`33` §13 RB-17), once GitHub is reachable:
  ```sh
  tag="rel-$(date -u +%Y-%m-%d)-${SHA:0:7}"
  git tag "$tag" "$SHA" && git push origin "refs/tags/$tag"
  gh release create "$tag" --target "$SHA" --generate-notes --title "$tag"
  ```
  (This repository's working agreement forbids an agent running git commands; the founder runs these.)
- Sentry release and deploy record (`@sentry/cli releases new / set-commits / finalize`,
  `deploys new --env production`) as `deploy-production.yml`'s release job does.
- Note in the ops log which gates were checked by hand and which were skipped. A manual deploy without
  that note is indistinguishable from an ungated one.

## Missing tooling

- `33` §13 RB-17 says `pnpm ops:deploy --sha <sha> --env production` "runs the same gate script as
  §5.4". **`ops:deploy` is not a script in any `package.json`, and there is no gate script**: §5.4's
  gates are inline steps inside `.github/workflows/deploy-production.yml` (approver check against the
  `RELEASE_APPROVERS` repository variable, provenance, green-run and artefact check through `gh`,
  migration classification, deploy guard). Step 1 above is those gates done by hand; the
  `RELEASE_APPROVERS` check cannot be reproduced locally at all, so the "approver is the local Doppler
  identity" in `33` §13 is an assertion, not an enforced gate.
- The workflow's local build is **not** the artefact `main.yml` tested. There is no production
  `deploy` script in `apps/web` or `apps/jobs` either (only `deploy:staging`), so the production
  commands above are taken from the workflow verbatim.
- **Deploy guard:** fixed (ADR-0041). `apps/web/app/api/jobs/[...job]/route.ts` now exports `GET` for
  the query endpoints of `26` §7, and `platform.deploy_guard` is implemented, so the workflow's call
  works and so does the same call by hand:

  ```sh
  export CI_JOB_TOKEN_SECRET=<from Doppler prd>
  node tooling/ops/src/job-call.ts --job platform.deploy_guard --issuer ci --method GET \
    --base-url https://app.pantheonsai.com [--query incident=INC-ABC123]
  ```

  It exits 1 on anything but a 2xx; any `windows[]` entry with `"blocking": true` means **do not
  deploy**, and an entry with `"unavailable": true` is a fact the guard could not read, which blocks on
  purpose. Still check A-16/A-29 by eye as in step 1.3 if you want a second opinion.
