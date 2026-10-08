# 36 · Infrastructure setup plan

*Cross-cutting plan · 8 October 2026 · Status: **proposed, awaiting founder approval; nothing in §4 has been executed** · Owner: founder (approval and execution), with Claude · Reads with: `02_stack_and_services.md` (§1, §4, §6.4, §7), `33_observability_testing_devops.md` (§4, §5, §8.7, §10), `30_security_privacy_compliance.md` (§4.5, §4.6, §6.2), `34_data_lifecycle_analytics.md` (§2.4, §2.5, §5), `26_platform.md` (§4.3, §4.4), `10_identity_access.md` (§4.1), `22_communications.md` (§2.2, §4.8), ADR-0007, ADR-0008, ADR-0016, ADR-0028, ADR-0030, ADR-0031, `docs/working_agreement.md`*

**What this document is.** For every external service the platform depends on: the exact state found on 8 October 2026 (read-only API calls, about 19:20–19:45 UTC), the exact target state the architecture documents require (with the section that requires it), and the exact API calls that take one to the other, in execution order, each marked **reversible** or **not reversible**. The founder approves it; the calls are then run as written. The CI/CD workflows that depend on this state are in `.github/workflows/` (`pr.yml`, `main.yml`, `deploy-production.yml`, `backup.yml`, `restore-drill.yml`) and the scripts in `tooling/ops/`.

**What it is not.** It does not decide anything the architecture documents leave to the founder; those items are listed in §2 and block the steps that depend on them.

Contents: 1 Conventions · 2 Decisions needed before execution · 3 Contracts decided while building CI · 4 Service by service (current, target, calls) · 5 Execution order · 6 Conflicts found and requests to other documents

---

## 1. Conventions

- **Secrets appear only as environment-variable names** (`$RESEND_API_KEY`). Values are read from the environment or from Doppler at execution time and are never printed, logged or committed. Where a call *returns* a secret (a new API key, a Turnstile secret, a Doppler service token), the step says where it goes; it is piped straight into Doppler (`doppler secrets set NAME --silent` from stdin, or the Doppler API) and never echoed.
- **Authentication headers** used below:
  - Cloudflare: `X-Auth-Email: $CLOUDFLARE_EMAIL`, `X-Auth-Key: $CLOUDFLARE_GLOBAL_API_KEY` (the global key works for every call; space calls ≥ 1 s apart, the API rate-limits bursts with error 971). Base `https://api.cloudflare.com/client/v4`. `$CF_ACCOUNT` = `$CLOUDFLARE_ACCOUNT_ID`, `$CF_ZONE` = the zone id of `pantheonsai.com` (`aa90701ce8db2faca485b16b55a3b354`; an identifier, not a secret).
  - Supabase Management API: `Authorization: Bearer $SUPABASE_ACCESS_TOKEN`, base `https://api.supabase.com`, `$REF` = `$SUPABASE_PROJECT_REF`.
  - Resend: `Authorization: Bearer $RESEND_API_KEY`, base `https://api.resend.com`.
  - PostHog (EU): `Authorization: Bearer $POSTHOG_PERSONAL_API_KEY`, base `https://eu.posthog.com`, project `298862`.
  - Better Stack Uptime: `Authorization: Bearer $BETTERSTACK_API_TOKEN`, base `https://uptime.betterstack.com/api/v2`.
  - Doppler: HTTP basic auth with `$DOPPLER_TOKEN` as user, base `https://api.doppler.com`.
  - Sentry (EU): `Authorization: Bearer $SENTRY_USER_TOKEN` (not yet provided, §2 item 6), base `https://de.sentry.io/api/0`.
  - GitHub: `gh` with an admin token on `petermuchendu1000/handshakeai_oline`.
- **Reversible** means a later API call restores the previous state exactly (the undo is given). **Not reversible** means data, a key or an identity is destroyed or a property is fixed at creation (for example an R2 location hint); those steps need the founder's explicit go.
- Step IDs (`CF-3`, `SB-5`, …) are referenced by the execution order in §5.
- `[verify]` marks a value the vendor documentation does not settle; the step says how to check before or during execution.

---

## 2. Decisions needed before execution

These block the steps named. Everything else in §5 can run as soon as the plan is approved.

| # | Decision | Why it is open | Blocks | Recommendation |
|---|---|---|---|---|
| 1 | **Production Supabase project and its region.** Only one project exists (`pantheonsai`, `eu-west-1`), used as staging (working agreement). `02` §7 step 5 wants `pantheons-staging` and `pantheons-prod` in `us-east-1` **[assumption]** | The docs' region is an assumption tied to D-02 (US entity); the entity is now a UK Ltd (ADR-0015) and the existing project is in the EU | SB-14, production half of DP-3, BS-3/BS-4 go-live, backup and drill against production | Create `pantheons-prod` in `eu-west-1` (same region as staging, Resend `eu-west-1`, PostHog EU), when the first real user's data is near (`33` §19 step 9). Until then, point Doppler `backup` at staging so the backup and drill pipeline is proven (DP-4 note) |
| 2 | **R2 location hint for `pantheons-backups`** (fixed at creation, not reversible) | `34` §2.5 says ENAM **[assumption]**, derived from the `us-east-1` assumption that item 1 revisits | CF-4 | `weur` if item 1 is EU; `enam` if production goes to `us-east-1` |
| 3 | **Apex `pantheonsai.com` today serves a Next.js site from Fly.io** (A `66.241.125.64`, AAAA `2a09:8280:1::1a8:f8ce:0`, proxied); Better Stack already monitors it | Not described in any architecture document. The production Worker `pantheons-web` takes the apex as a custom domain (`02` §3.1), which needs these records removed | CF-12 (production cut-over only) | Keep until the production deploy; CF-12 records the values so the cut-over is reversible |
| 4 | **Zoho Mail for the apex MX** (`02` §1 row 11, §3.1, §7 step 3) | Needs a Zoho account created by the founder; values come from Zoho | CF-10 (apex MX, SPF and DKIM for human mailboxes) | Create the Zoho Forever Free organisation for `pantheonsai.com`; until then the apex has no MX (as today) |
| 5 | **Cloudflare account is shared** with another project (`nostrel`: R2 bucket `nostrel-kyc`, Zero Trust team `nostrel.cloudflareaccess.com`) | Access applications for Pantheons would live in the `nostrel` team; R2 tokens and the 10 GB free R2 allowance are shared | CF-11 (Access), R2 budget (`02` §6.4) | Accept for now (no cost); record that the R2 7 GB alert counts both projects. A separate Cloudflare account later moves the zone, Workers and buckets |
| 6 | **Sentry API access.** The org token is CI-scoped (`org:ci`): organisation, team and project endpoints return 403 | Projects cannot be created or read with it | SE-1 to SE-4 | Founder creates a user auth token with `project:write`, `org:read` (Settings → Personal Tokens) and exports it as `SENTRY_USER_TOKEN` for the run, or creates the two projects in the UI |
| 7 | **Staging legacy JWT secret rotation.** `GET /v1/projects/{ref}/postgrest` returns the project's legacy `jwt_secret`; it appeared in this session's tool output during the inspection (not written to the repository or any file) | Staging only, no real data, but the secret signs `anon`/`service_role` JWTs | SB-11 | Rotate as part of the planned move to asymmetric signing keys and disabling legacy keys (ADR-0016 item 4, `30` §4.6 item 2) |
| 8 | **Better Stack U2 interval.** `33` §8.7 wants U2 every 1 minute from 2 regions; the existing free monitor runs every 3 minutes | Free-plan minimum interval not confirmed **[verify]** | BS-3 | Create with `check_frequency: 60`; if refused, 180 and record the difference in `33` §8.7 |
| 9 | **Founder's GitHub handle** for `RELEASE_APPROVERS` and `CODEOWNERS` | Not stated; the repository owner is `petermuchendu1000` | GH-2 | Use `petermuchendu1000` unless the founder names another account |
| 10 | **Staff e-mail addresses allowed through Cloudflare Access** on staging and previews (`33` §4.1) | Not listed in the documents | CF-11 | Founder supplies the list as `$ACCESS_ALLOWED_EMAILS` (comma-separated) |

---

## 3. Contracts decided while building CI

The workflows needed a few interfaces the documents name but do not specify. Each is written down here so the owning module implements the same thing; each is `[decided in build]` and open to change by the owner.

| Contract | Decision | Where it lives | Owner to adopt |
|---|---|---|---|
| Job token encoding (`26` §4.4 step 4: "HMAC over job name, run ID and expiry") | `v1.<b64url(JSON{job, run_id, iss, iat, exp})>.<b64url(HMAC-SHA256(secret, "v1." + payloadB64))>`; `iss` is `jobs`, `ci` or `backup` and selects the secret (`JOB_TOKEN_SECRET`, `CI_JOB_TOKEN_SECRET`, `BACKUP_JOB_TOKEN_SECRET`); lifetime ≤ 300 s; ±30 s clock skew; secrets ≥ 32 characters. Sent as `Authorization: Bearer <token>` with `x-run-id`. WebCrypto only, so the same code verifies in the Worker | `tooling/ops/src/job-token.ts` (`mintJobToken`, `verifyJobToken`, exported as `@pantheons/ops/job-token`, 5 tests) | 26 (`/api/jobs` handler) |
| `platform.issue_backup_urls` request and response (`26` §8, `30` §4.6 item 3) | Request `{"file_ids": [uuid, …]}` (≤ 500); response `{"urls": [{"file_id", "bucket", "url"}]}` | `tooling/ops/sh/backup.sh` step 5 | 26 |
| Backup manifest facts (`33` §10.2 "Integrity") | Row counts of every readable table are taken by the script inside the dump's snapshot; ledger facts (max `recorded_at` per ledger, last sealed DR day and root) come from an optional SQL function `platform.backup_manifest_facts() returns jsonb` when it exists | `backup.sh` step 1 | 26, 18 |
| Restore-drill domain checks (`33` §10.3) | SQL functions returning boolean, run on the restored copy when present, otherwise the check reports `skipped` and the drill `incomplete`: `standing.drill_verify_chain()`, `pay.drill_journal_balanced()`, `pay.drill_statements_rederive_sample(numeric)`, `ledger.drill_verify_frozen_snapshots()`; deletion replay through `platform.replay_deletion_entry(jsonb)` run as `app_retention` | `tooling/ops/drill-checks.tsv`, `restore-drill.sh` | 18, 17, 20, 26 |
| Drill result body for `platform.record_restore_drill` | `{format, run_id, restore_point, backup_release_sha, started_at, finished_at, elapsed_seconds, deletion_replay_entries, status: passed|failed|incomplete, tests: [{id, status, detail}]}` with the test IDs of `33` §10.3 | `restore-drill.sh` | 26 |
| Enforcement results file | The test reporter writes `.enforcement/results.json`; `main.yml` posts it to `ops.record_enforcement_tests` | `main.yml` job `report` | 25, `tooling/release` |
| Release manifest file | The build writes `release-manifest.json` at the repository root (script `release:manifest`); CI posts it to `platform.release_preflight` and `platform.release_sync` | `main.yml`, `deploy-production.yml` | ADR-0032 owners |
| Worker secrets | Selected per Worker from the Doppler config by an allow-list (`tooling/ops/worker-secrets/web.txt`, `jobs.txt`) and shipped with the version through `wrangler deploy --secrets-file` (Wrangler 4.149), so code and secrets switch together | `tooling/ops/sh/worker-secrets.sh` | — |
| Login-role passwords | Never in migrations. Migrations create `migrator`, `backup_reader` and `app_server` (`30` §4.5) as `NOLOGIN` with their grants; SB-9 turns on `LOGIN` with a password from Doppler | SB-9 | 26 (migrations) |

---

## 4. Service by service

### 4.1 Cloudflare (DNS, R2, Turnstile, Workers, Access)

**Current state**

| Item | Found |
|---|---|
| Account | "Mitasafi89@gmail.com's Account"; workers.dev subdomain `mitasafi89`; shared with project `nostrel` (§2 item 5) |
| Zone `pantheonsai.com` | Active, Free plan, nameservers `lauryn.ns.cloudflare.com`, `maciej.ns.cloudflare.com`; SSL mode `strict`; Always Use HTTPS on; minimum TLS 1.2; Universal certificate (`pantheonsai.com`, `*.pantheonsai.com`) active plus four edge certificates for the staging custom domains |
| DNS records (10) | `A pantheonsai.com 66.241.125.64` (proxied) · `AAAA pantheonsai.com 2a09:8280:1::1a8:f8ce:0` (proxied) · `CNAME www → pantheonsai.com` (proxied) · `CNAME send → send.forge.rmta.net` (Resend) · `CNAME rsend → rsend-euw1.forge.rmta.net` (Resend) · `TXT resend._domainkey` (Resend DKIM) · `AAAA staging`, `staging-app`, `staging-labs`, `staging-ops` → `100::` (proxied; Worker custom domains). **No MX, no SPF TXT on the apex, no DMARC, no `status` record** |
| Workers | `pantheons-web-staging`, `pantheons-jobs-staging` (deployed 8 Oct 2026 by the app build, release `cf86dd1`); custom domains `staging.`, `staging-app.`, `staging-labs.`, `staging-ops.pantheonsai.com` → `pantheons-web-staging`. Staging and `pantheons-web-staging.mitasafi89.workers.dev` answer publicly (no Access) with `X-Robots-Tag: noindex, nofollow` |
| R2 buckets | `nostrel-kyc` (not ours), `pantheons-web-staging-opennext-cache` (OpenNext incremental cache, created by the staging deploy) |
| Turnstile widgets | None |
| Hyperdrive, Queues, KV | None |
| Zero Trust | Organisation exists (team domain `nostrel.cloudflareaccess.com`); no Pantheons applications |

**Target state**

| Item | Target | Source |
|---|---|---|
| R2 `pantheons-backups` | Private; location per §2 item 2; lock rules (30 days) on `db/`, `storage/`, `deletion-replay/`; lifecycle: `db/daily/` 31 days, `db/predeploy/` 31 days, `db/monthly/` 366 days, `deletion-replay/` 400 days, `repo/` 90 days, `config/` 366 days; `outbox/` kept (no rule) | `33` §10.1–§10.2, `34` §5, ADR-0028, `02` §7 step 2 |
| R2 `pantheons-artifacts` | Private; SBOMs under `sbom/<sha>.cdx.json` | `33` §5.7 |
| R2 `public-assets` | Bucket in the catalogue (owner 23, public read); public exposure (custom domain) decided by 23 when the first asset ships | ADR-0007 item 3, `34` §2.4 |
| R2 `pantheons-web-opennext-cache` | Production incremental cache named in `apps/web/wrangler.jsonc` | ADR-0001, `30` §5.2 "Cache" |
| R2 S3 credentials | One token limited to `pantheons-backups` (object read and write; R2 has no write-only token) → Doppler `backup`; one limited to `pantheons-artifacts` → Doppler `prd` | `33` §10.2 "Token scope", `30` §6.2 |
| Deploy tokens | `CLOUDFLARE_API_TOKEN` per environment in Doppler `preview` and `prd`: Workers Scripts Edit, Workers R2 Storage Bucket Item Write on that environment's cache bucket, Zone Workers Routes Edit and DNS Edit on `pantheonsai.com` (custom domains), Account Settings Read. Cloudflare cannot scope a token to one Worker script, so the two tokens differ only in their cache bucket **[verify custom-domain permissions in the first deploy]** | `33` §4.3 item 4 |
| DNS-export token | `CLOUDFLARE_DNS_EXPORT_TOKEN`: Zone DNS Read on `pantheonsai.com` → Doppler `backup` | `33` §10.1 "Cloudflare DNS zone" |
| Turnstile | Widget `pantheons-production` (managed mode, hostname `pantheonsai.com`, which covers its subdomains) → `TURNSTILE_SITE_KEY`/`TURNSTILE_SECRET_KEY` in Doppler `prd`; widget `pantheons-staging` (managed, hostnames `staging.pantheonsai.com`, `staging-app.pantheonsai.com`, `staging-labs.pantheonsai.com`, `staging-ops.pantheonsai.com`, `mitasafi89.workers.dev`) → Doppler `preview`. Supabase's own CAPTCHA stays off: the server verifies the token before `signInWithOtp` (`10` §4.1 step 1) | `02` row 14, `10` §4.1, §7 |
| DNS for email | Resend sending domain `mail.pantheonsai.com` (records from RS-3), inbound domain `in.pantheonsai.com` MX → Resend (RS-4); `_dmarc.pantheonsai.com` `p=none`, then `p=quarantine` after a clean week; apex MX/SPF/DKIM for Zoho (§2 item 4) | `02` §3.1 "Hosts", §7 steps 3 and 6 |
| `status.pantheonsai.com` | CNAME to the Better Stack status page | `02` §3.1 |
| Access | Staging hosts and preview URLs behind Access (staff and named reviewers), with a service token for CI | `33` §4.1, `02` §7 step 12 |
| Apex | At production go-live: `pantheonsai.com`, `app.`, `labs.`, `ops.` → Worker `pantheons-web` custom domains; `ops.` behind Access | `02` §3.1, `33` §4.1 |

**Calls**

| ID | Call | Body (secrets as names) | Reversible |
|---|---|---|---|
| CF-1 | `GET /user/tokens/permission_groups` | — (read the ids of: *Workers R2 Storage Bucket Item Write*, *Workers Scripts Write*, *Workers Routes Write*, *DNS Write*, *DNS Read*, *Account Settings Read*) | Read-only |
| CF-2 | `POST /accounts/$CF_ACCOUNT/r2/buckets` (× 3) | `{"name":"pantheons-artifacts"}`; `{"name":"public-assets"}`; `{"name":"pantheons-web-opennext-cache"}` (no location hint: catalogue data, re-creatable) | Yes: `DELETE /accounts/$CF_ACCOUNT/r2/buckets/<name>` while empty |
| CF-3 | — | Founder confirms §2 item 2 | — |
| CF-4 | `POST /accounts/$CF_ACCOUNT/r2/buckets` | `{"name":"pantheons-backups","locationHint":"weur"}` (or `"enam"`) | **Location not reversible**; bucket deletable while empty |
| CF-5 | `PUT /accounts/$CF_ACCOUNT/r2/buckets/pantheons-backups/lifecycle` | `{"rules":[{"id":"db-daily-31d","enabled":true,"conditions":{"prefix":"db/daily/"},"deleteObjectsTransition":{"condition":{"type":"Age","maxAge":2678400}}},{"id":"db-predeploy-31d","enabled":true,"conditions":{"prefix":"db/predeploy/"},"deleteObjectsTransition":{"condition":{"type":"Age","maxAge":2678400}}},{"id":"db-monthly-366d","enabled":true,"conditions":{"prefix":"db/monthly/"},"deleteObjectsTransition":{"condition":{"type":"Age","maxAge":31622400}}},{"id":"deletion-replay-400d","enabled":true,"conditions":{"prefix":"deletion-replay/"},"deleteObjectsTransition":{"condition":{"type":"Age","maxAge":34560000}}},{"id":"repo-90d","enabled":true,"conditions":{"prefix":"repo/"},"deleteObjectsTransition":{"condition":{"type":"Age","maxAge":7776000}}},{"id":"config-366d","enabled":true,"conditions":{"prefix":"config/"},"deleteObjectsTransition":{"condition":{"type":"Age","maxAge":31622400}}}]}` (body shape as Wrangler 4.149 sends it) | Yes: `PUT` with `{"rules":[]}` |
| CF-6 | `PUT /accounts/$CF_ACCOUNT/r2/buckets/pantheons-backups/lock` | `{"rules":[{"id":"db-30d","enabled":true,"prefix":"db/","condition":{"type":"Age","maxAgeSeconds":2592000}},{"id":"storage-30d","enabled":true,"prefix":"storage/","condition":{"type":"Age","maxAgeSeconds":2592000}},{"id":"deletion-replay-30d","enabled":true,"prefix":"deletion-replay/","condition":{"type":"Age","maxAgeSeconds":2592000}}]}`. Lock rules win over lifecycle rules and over `backup.sh`'s nightly removal of copies of deleted files: such removals wait until the object is 30 days old and are retried every night (`pending_deletes` in the manifest) | Yes for the rules (`PUT` with fewer rules); objects already written stay locked for their 30 days |
| CF-7 | `POST /user/tokens` (× 3) | (a) `{"name":"pantheons-r2-backups","policies":[{"effect":"allow","resources":{"com.cloudflare.edge.r2.bucket.${CF_ACCOUNT}_default_pantheons-backups":"*"},"permission_groups":[{"id":"<Workers R2 Storage Bucket Item Write>"}]}]}` → Doppler `backup`: `R2_BACKUP_ACCESS_KEY_ID` = response `id`, `R2_BACKUP_SECRET_ACCESS_KEY` = SHA-256 hex of response `value`, `R2_ENDPOINT` = `https://$CF_ACCOUNT.r2.cloudflarestorage.com`, `R2_BACKUP_BUCKET` = `pantheons-backups`. (b) Same for `pantheons-artifacts` → Doppler `prd`: `R2_ARTIFACTS_ACCESS_KEY_ID`, `R2_ARTIFACTS_SECRET_ACCESS_KEY`, `R2_ENDPOINT`. (c) `{"name":"pantheons-dns-export","policies":[{"effect":"allow","resources":{"com.cloudflare.api.account.zone.$CF_ZONE":"*"},"permission_groups":[{"id":"<DNS Read>"}]}]}` → Doppler `backup`: `CLOUDFLARE_DNS_EXPORT_TOKEN` = `value`, `CLOUDFLARE_ZONE_ID` = `$CF_ZONE` | Yes: `DELETE /user/tokens/<id>` |
| CF-8 | `POST /user/tokens` (× 2) | `{"name":"pantheons-deploy-preview","policies":[{"effect":"allow","resources":{"com.cloudflare.api.account.$CF_ACCOUNT":"*"},"permission_groups":[{"id":"<Workers Scripts Write>"},{"id":"<Account Settings Read>"}]},{"effect":"allow","resources":{"com.cloudflare.edge.r2.bucket.${CF_ACCOUNT}_default_pantheons-web-staging-opennext-cache":"*"},"permission_groups":[{"id":"<Workers R2 Storage Bucket Item Write>"}]},{"effect":"allow","resources":{"com.cloudflare.api.account.zone.$CF_ZONE":"*"},"permission_groups":[{"id":"<Workers Routes Write>"},{"id":"<DNS Write>"}]}]}` → Doppler `preview` `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`; the same with `pantheons-web-opennext-cache` and name `pantheons-deploy-prd` → Doppler `prd` | Yes: `DELETE /user/tokens/<id>` |
| CF-9 | `POST /accounts/$CF_ACCOUNT/challenges/widgets` (× 2) | `{"name":"pantheons-production","mode":"managed","domains":["pantheonsai.com"]}` → `sitekey` to Doppler `prd` `TURNSTILE_SITE_KEY`, `secret` to `TURNSTILE_SECRET_KEY`; `{"name":"pantheons-staging","mode":"managed","domains":["staging.pantheonsai.com","staging-app.pantheonsai.com","staging-labs.pantheonsai.com","staging-ops.pantheonsai.com","mitasafi89.workers.dev"]}` → Doppler `preview` | Yes: `DELETE /accounts/$CF_ACCOUNT/challenges/widgets/<sitekey>` |
| CF-10 | `POST /zones/$CF_ZONE/dns_records` | After RS-3/RS-4: every record Resend returns for `mail.pantheonsai.com` (type, name, value, priority exactly as returned, `"proxied":false`, `"ttl":1`), and `{"type":"MX","name":"in.pantheonsai.com","content":"inbound-smtp.eu-west-1.amazonaws.com","priority":10,"ttl":1}` (value as RS-4 returns it); `{"type":"TXT","name":"_dmarc.pantheonsai.com","content":"\"v=DMARC1; p=none\"","ttl":1}`. After a clean week: `PATCH` the DMARC record to `p=quarantine` (`02` §7 step 6). After §2 item 4: Zoho's MX, SPF and DKIM records for the apex. After BS-5: `{"type":"CNAME","name":"status.pantheonsai.com","content":"statuspage.betteruptime.com","proxied":false}` **[verify the CNAME target shown by Better Stack for the page]** | Yes: `DELETE /zones/$CF_ZONE/dns_records/<id>` |
| CF-11 | `POST /accounts/$CF_ACCOUNT/access/apps`; `POST /accounts/$CF_ACCOUNT/access/service_tokens` | App `{"name":"Pantheons staging and previews","type":"self_hosted","domain":"staging.pantheonsai.com","self_hosted_domains":["staging.pantheonsai.com","staging-app.pantheonsai.com","staging-labs.pantheonsai.com","staging-ops.pantheonsai.com","pantheons-web-staging.mitasafi89.workers.dev","*-pantheons-web-staging.mitasafi89.workers.dev"],"session_duration":"24h","policies":[{"name":"staff","decision":"allow","include":[{"email":{"email":"<each of $ACCESS_ALLOWED_EMAILS>"}}]},{"name":"ci","decision":"non_identity","include":[{"service_token":{"token_id":"<from the service token call>"}}]}]}`; service token `{"name":"pantheons-ci-staging","duration":"8760h"}` → Doppler `preview` `CF_ACCESS_CLIENT_ID`, `CF_ACCESS_CLIENT_SECRET` (used by `main.yml` smoke and release sync). The jobs Worker reaches the web Worker by service binding and is not affected. Workers preview URLs may additionally need "Access on workers.dev / preview URLs" enabled in each Worker's settings **[verify in the dashboard]** | Yes: `DELETE` the app and the token |
| CF-12 | Production cut-over only (after §2 items 1 and 3): `DELETE /zones/$CF_ZONE/dns_records/<id>` for the apex `A 66.241.125.64` and `AAAA 2a09:8280:1::1a8:f8ce:0` and the `www` CNAME, then the first `deploy-production.yml` run creates the custom domains from `apps/web/wrangler.jsonc` (production routes still to be added there by the web app owner) | Yes: re-create the three records with the values listed here |

### 4.2 Resend

**Current state**

| Item | Found |
|---|---|
| Domains | `pantheonsai.com` (id `beac6590-52c2-4539-874b-e272f8296bf5`, region `eu-west-1`, status `partially_failed`, sending enabled, **receiving enabled**, open and click tracking off); `invest254.com` (status `not_started`, receiving off; not part of this project) |
| Records of `pantheonsai.com` | DKIM `TXT resend._domainkey` **verified**; SPF `CNAME send → send.forge.rmta.net` **verified**; SPF `CNAME rsend → rsend-euw1.forge.rmta.net` **verified**; Receiving `MX @ → inbound-smtp.eu-west-1.amazonaws.com` priority 10 **failed** (no MX exists on the apex) |
| Free-plan domain limit | Up to 3 verified domains (Resend "Account quotas and limits") |

**Why the MX fails and what the documents want instead.** Receiving was switched on for the apex, so Resend asks for an apex MX. The documents reserve the apex MX for human mailboxes (Zoho, `02` §1 row 11, §3.1) and put Resend on two subdomains: sending from `mail.pantheonsai.com` and receiving on `in.pantheonsai.com` (`02` §3.1; `22` §2.2 and §4.8 route `r-<token>@in.pantheonsai.com` and `support@in.pantheonsai.com`). Resend itself recommends a subdomain when the apex has, or will have, another mail service (Resend docs, "Custom Receiving Domains"). Adding the apex MX would send all `@pantheonsai.com` mail to Resend and break the Zoho plan, so the fix is to stop receiving on the apex and receive on `in.`.

**Target state**

| Item | Target | Source |
|---|---|---|
| `mail.pantheonsai.com` | Sending only, region `eu-west-1`, open and click tracking off, DKIM + SPF verified | `02` §3.1, §7 step 6 |
| `in.pantheonsai.com` | Receiving only (sending disabled), MX verified | `02` §3.1, `22` §2.2, ADR-0021 |
| Apex `pantheonsai.com` domain | Receiving disabled now (status becomes verified); deleted once the app sends only from `mail.` (keeps the free plan at 2 verified domains) | `02` §3.1 |
| API keys | `RESEND_API_KEY` (app: send and read received mail) per environment; `RESEND_SMTP_API_KEY` (sending only, domain `mail.`) for Supabase custom SMTP | `30` §6.2, `02` §7 step 5 |
| Webhooks | Delivery events → `/api/webhooks/resend`; `email.received` → `/api/webhooks/resend-inbound`; signing secret `RESEND_WEBHOOK_SECRET` | `22` §4.3, §4.8, §8; `30` §6.2 |

**Calls**

| ID | Call | Body | Reversible |
|---|---|---|---|
| RS-1 | `PATCH /domains/beac6590-52c2-4539-874b-e272f8296bf5` | `{"capabilities":{"sending":"enabled","receiving":"disabled"}}` (stops the failing MX requirement; sending is unaffected) | Yes: `PATCH` with `"receiving":"enabled"` |
| RS-2 | `GET /domains/beac6590-52c2-4539-874b-e272f8296bf5` | — (expect `status: verified`) | Read-only |
| RS-3 | `POST /domains` | `{"name":"mail.pantheonsai.com","region":"eu-west-1","capabilities":{"sending":"enabled","receiving":"disabled"},"open_tracking":false,"click_tracking":false}` → copy the returned `records` into CF-10 | Yes: `DELETE /domains/<id>` |
| RS-4 | `POST /domains` | `{"name":"in.pantheonsai.com","region":"eu-west-1","capabilities":{"sending":"disabled","receiving":"enabled"}}` → MX for CF-10 | Yes: `DELETE /domains/<id>` |
| RS-5 | `POST /domains/<mail id>/verify`, `POST /domains/<in id>/verify` | — (after CF-10; poll `GET /domains/<id>` until `verified`) | Read-mostly |
| RS-6 | `POST /api-keys` (× 3) | `{"name":"supabase-smtp-staging","permission":"sending_access","domain_id":"<mail id>"}` → Doppler `preview` `RESEND_SMTP_API_KEY`; `{"name":"app-staging","permission":"full_access"}` → Doppler `preview` `RESEND_API_KEY`; `{"name":"app-production","permission":"full_access"}` → Doppler `prd` `RESEND_API_KEY` (full access is needed to read received mail, `22` §4.8; Resend has no receive-only permission **[verify]**) | Yes: `DELETE /api-keys/<id>` |
| RS-7 | Later, when the endpoints exist (`22`): `POST /webhooks` (per environment) | `{"endpoint":"https://staging-app.pantheonsai.com/api/webhooks/resend","events":["email.sent","email.delivered","email.delivery_delayed","email.bounced","email.complained"]}` and `{"endpoint":"https://staging-app.pantheonsai.com/api/webhooks/resend-inbound","events":["email.received"]}` → signing secret to Doppler `RESEND_WEBHOOK_SECRET`. Staging endpoints sit behind Access (CF-11): add a bypass Access application for `/api/webhooks/*` on the staging hosts, since webhooks authenticate by signature (`30` §3.4.6) | Yes: `DELETE /webhooks/<id>` |
| RS-8 | After the app sends from `mail.` in production: `DELETE /domains/beac6590-52c2-4539-874b-e272f8296bf5`, then CF-10 deletes the apex `send`, `rsend` and `resend._domainkey` records | — | **Not reversible** for the DKIM key (a re-added domain gets a new key); the domain itself can be re-added |

### 4.3 Supabase

**Current state** (project `pantheonsai`, ref `$SUPABASE_PROJECT_REF`, `eu-west-1`, Postgres 17.11, `ACTIVE_HEALTHY`, created 8 Oct 2026 13:45 UTC; the only project in the organisation; used as staging)

| Area | Found (non-secret fields only) |
|---|---|
| Data API (PostgREST) | `db_schema = "public,graphql_public"`, `max_rows = 1000`, `db_extra_search_path = "public, extensions"` |
| API keys | Legacy `anon` and `service_role` (JWT, enabled); new keys: publishable `default`, secret `default` |
| Database | Schemas: `auth`, `extensions`, `graphql`, `graphql_public`, `public`, `realtime`, `storage`, `vault`. No `supabase_migrations` schema (no migration pushed yet). No `app_server`, `migrator` or `backup_reader` role |
| Pooler | Supavisor host `aws-0-eu-west-1.pooler.supabase.com` (transaction mode 6543; session mode is port 5432 on the same host) |
| Storage | No buckets; file size limit 50 MB; S3 protocol enabled |
| Auth: providers | Email on; phone off; anonymous off; Google off; `mailer_autoconfirm` off; `disable_signup` false; `mailer_allow_unverified_email_sign_ins` false |
| Auth: URLs | `site_url = http://localhost:3000`; `uri_allow_list` empty |
| Auth: OTP | `mailer_otp_exp = 3600`; `mailer_otp_length = 8`; `mailer_secure_email_change_enabled = true` |
| Auth: JWT and sessions | `jwt_exp = 3600`; refresh-token rotation on; `sessions_timebox = 0`; `sessions_inactivity_timeout = 0`; single session per user off |
| Auth: MFA | TOTP enrol and verify on; phone MFA off; WebAuthn off; `mfa_max_enrolled_factors = 10` |
| Auth: SMTP | Not configured (`smtp_host`, `smtp_port`, `smtp_user`, `smtp_admin_email`, `smtp_sender_name` null): Supabase's built-in mailer, limited to `rate_limit_email_sent = 2` per hour |
| Auth: hooks | All off (custom access token, send email, send SMS, MFA and password verification attempts, before/after user created) |
| Auth: CAPTCHA | Off (`hcaptcha` provider preset, no secret) |
| Auth: rate limits | `rate_limit_otp = 30`, `rate_limit_verify = 30`, `rate_limit_anonymous_users = 30`, `rate_limit_sms_sent = 30` |
| Auth: templates | Supabase defaults; the magic-link template carries the link, not the 6-digit code |

**Target state**

| Area | Target | Source |
|---|---|---|
| Data API | No exposed schema | ADR-0016 item 1, `30` §4.6 guard 1, `02` §3.1 |
| Admin keys | Two per-purpose secret keys, `auth_admin` → `SUPABASE_AUTH_ADMIN_KEY`, `storage_admin` → `SUPABASE_STORAGE_ADMIN_KEY`; publishable key → `SUPABASE_PUBLISHABLE_KEY`; legacy JWT keys disabled once nothing uses them | ADR-0016 item 4, `30` §4.6 guard 2 |
| Login roles | `app_server`, `migrator`, `backup_reader` with `LOGIN` and passwords held only in Doppler (`MIGRATOR_DATABASE_URL` in `preview`/`prd`, `BACKUP_READER_DATABASE_URL` in `backup`, the Hyperdrive config for `app_server`) | `30` §4.5, `35` R-073 |
| Auth: providers | Email OTP and link on; phone off (I-10-11 `iam.phone_not_auth_factor`); anonymous off; Google OAuth on when the founder supplies the OAuth client (not in this plan) | `10` §4.1, I-10-11, `02` row 6 |
| Auth: URLs (staging) | `site_url = https://staging.pantheonsai.com`; allow-list: the four staging hosts and the preview wildcard | `33` §4.2 "Auth redirects" (the Worker is `pantheons-web-staging`, §6 item 2) |
| Auth: OTP | `mailer_otp_exp = 900` (`iam.otp_ttl_seconds`), 6-digit code (`mailer_otp_length = 6`) | `10` §4.1 steps 5–6, `35` R-084 |
| Auth: JWT | `jwt_exp = 600` (`iam.jwt_ttl_seconds`) | `10` §4.3 item 2, `30` §14 |
| Auth: MFA | TOTP on; phone MFA off | `10` §4.2, `30` §4.11 |
| Auth: email | Custom SMTP through Resend now (sender `no-reply@mail.pantheonsai.com`); the Send Email Hook replaces it once `/api/webhooks/supabase-auth/send-email` exists, which makes Supabase stop using SMTP for auth mail | `02` §7 step 5, trap 4; `10` §4.1 step 5; `22` §4.7 |
| Auth: hooks | Custom access token hook `pg-functions://postgres/iam/custom_access_token_hook` once 10's migration ships the function | `10` §2.2 (`iam.custom_access_token_hook`), §8 |
| Auth: CAPTCHA | Off at Supabase (Turnstile is verified by `RequestSignIn` before `signInWithOtp`) | `10` §4.1 step 1 |
| Production project | Second project, same settings with production hosts | `02` §4, §7 step 5; §2 item 1 |

**Calls**

| ID | Call | Body | Reversible |
|---|---|---|---|
| SB-1 | `PATCH /v1/projects/$REF/postgrest` | `{"db_schema":"","db_extra_search_path":""}` — the API equivalent of turning "Enable Data API" off **[verify that an empty value is accepted; otherwise turn the Data API off in the dashboard, Integrations → Data API]** | Yes: `PATCH` with `{"db_schema":"public,graphql_public","db_extra_search_path":"public, extensions"}` |
| SB-2 | `POST /v1/projects/$REF/api-keys?reveal=true` (× 2) | `{"type":"secret","name":"auth_admin","description":"AuthAdminPort only (ADR-0016)"}` → Doppler `preview` `SUPABASE_AUTH_ADMIN_KEY`; `{"type":"secret","name":"storage_admin","description":"StorageAdminPort only (ADR-0016)"}` → `SUPABASE_STORAGE_ADMIN_KEY` | Yes: `DELETE /v1/projects/$REF/api-keys/<id>` |
| SB-3 | `GET /v1/projects/$REF/api-keys?reveal=true` | — → the publishable `default` key to Doppler `preview` `SUPABASE_PUBLISHABLE_KEY`; `SUPABASE_URL` = `https://$REF.supabase.co` | Read-only |
| SB-4 | `PATCH /v1/projects/$REF/config/auth` | `{"site_url":"https://staging.pantheonsai.com","uri_allow_list":"https://staging.pantheonsai.com/**,https://staging-app.pantheonsai.com/**,https://staging-labs.pantheonsai.com/**,https://staging-ops.pantheonsai.com/**,https://pantheons-web-staging.mitasafi89.workers.dev/**,https://*-pantheons-web-staging.mitasafi89.workers.dev/**","external_email_enabled":true,"external_phone_enabled":false,"external_anonymous_users_enabled":false,"mailer_autoconfirm":false,"mailer_otp_exp":900,"mailer_otp_length":6,"jwt_exp":600,"mfa_totp_enroll_enabled":true,"mfa_totp_verify_enabled":true,"mfa_phone_enroll_enabled":false,"mfa_phone_verify_enabled":false,"security_captcha_enabled":false}` | Yes: `PATCH` back to the values in "Current state" |
| SB-5 | `PATCH /v1/projects/$REF/config/auth` (after RS-5 verifies `mail.`) | `{"smtp_host":"smtp.resend.com","smtp_port":"465","smtp_user":"resend","smtp_pass":"$RESEND_SMTP_API_KEY","smtp_admin_email":"no-reply@mail.pantheonsai.com","smtp_sender_name":"Pantheons AI","smtp_max_frequency":60,"rate_limit_email_sent":30}`. `rate_limit_email_sent = 30` per hour is Supabase's starting value with custom SMTP (`02` trap 4); Resend Free's 100 per day is the binding limit (`02` row 9) | Yes: `PATCH` with the SMTP fields `null` (returns to the built-in mailer) |
| SB-6 | — | Founder confirms §2 item 7 | — |
| SB-7 | `GET /v1/projects/$REF/config/auth/signing-keys/legacy`, `POST /v1/projects/$REF/config/auth/signing-keys/legacy` | — (imports the current JWT secret as the `in_use` legacy signing key) | Yes until SB-11 |
| SB-8 | `POST /v1/projects/$REF/config/auth/signing-keys` | `{"algorithm":"ES256","status":"standby"}` (schema checked against the Management API OpenAPI document, 8 Oct 2026) | Yes: `DELETE` while in standby |
| SB-9 | `POST /v1/projects/$REF/database/query` (after the migrations that create the three roles have reached staging through `main.yml`) | `{"query":"alter role migrator with login password '<MIGRATOR_PASSWORD>'; alter role backup_reader with login password '<BACKUP_READER_PASSWORD>'; alter role app_server with login password '<APP_SERVER_PASSWORD>';"}` built with `jq --arg` from freshly generated values (`openssl rand -base64 32`), never echoed; then Doppler `preview` `MIGRATOR_DATABASE_URL` = `postgresql://migrator.$REF:<pw>@aws-0-eu-west-1.pooler.supabase.com:5432/postgres` (session mode, IPv4, `02` R15); Doppler `backup` `BACKUP_READER_DATABASE_URL` likewise for `backup_reader` (§2 item 1 note) | Yes: `alter role … nologin` |
| SB-10 | `PATCH /v1/projects/$REF/config/auth/signing-keys/<new id>` | `{"status":"in_use"}` (rotates signing to ES256; the legacy key becomes `previously_used`, so tokens it signed stay valid until they expire, `jwt_exp` 600 s) | Yes: set the legacy key back to `in_use` |
| SB-11 | `PATCH /v1/projects/$REF/config/auth/signing-keys/<legacy id>` `{"status":"revoked"}`; `PUT /v1/projects/$REF/api-keys/legacy?enabled=false` | Only when no running code uses the `anon`/`service_role` JWT keys (the apps use the publishable and per-purpose secret keys) | **Not reversible** for the revoked legacy secret (that is the point); legacy keys can be re-enabled with `enabled=true` |
| SB-12 | Later: `PATCH /v1/projects/$REF/config/auth` | `{"hook_custom_access_token_enabled":true,"hook_custom_access_token_uri":"pg-functions://postgres/iam/custom_access_token_hook"}` once the function and its grant to `supabase_auth_admin` are migrated (`10` §2.2) | Yes: `"hook_custom_access_token_enabled":false` |
| SB-13 | Later: `PATCH /v1/projects/$REF/config/auth` | `{"hook_send_email_enabled":true,"hook_send_email_uri":"https://staging-app.pantheonsai.com/api/webhooks/supabase-auth/send-email","hook_send_email_secrets":"v1,whsec_<SUPABASE_AUTH_HOOK_SECRET>"}` once the handler is deployed (`10` §4.1 step 5); the hook path must be exempt from Access (RS-7 bypass app) | Yes: `"hook_send_email_enabled":false` (falls back to SMTP from SB-5) |
| SB-14 | After §2 item 1: `POST /v1/projects` | `{"name":"pantheons-prod","organization_slug":"<from GET /v1/organizations>","region":"eu-west-1","plan":"free","db_pass":"$PROD_DB_PASSWORD"}` (`db_pass` generated and stored in Doppler `prd` as `PROD_DB_PASSWORD`, used only for break-glass, ADR-0016 item 6), then SB-1 to SB-5 and SB-9 to SB-13 against it with production hosts (`site_url https://app.pantheonsai.com`; allow-list `https://pantheonsai.com/**`, `https://app.pantheonsai.com/**`, `https://labs.pantheonsai.com/**`, `https://ops.pantheonsai.com/**`) and Doppler `prd` | Deletable, but **region not reversible** |
| SB-15 | Optional: `PATCH /v1/projects/$REF` | `{"name":"pantheons-staging"}` (`02` §7 step 5 naming) | Yes |

Storage buckets (ADR-0007 catalogue) are created by 26's migrations, not by this plan; none exist yet.

### 4.4 PostHog (EU Cloud, project 298862)

**Current state:** organisation "PantheonsAI", one project "Default project", EU region (`eu.posthog.com`), timezone UTC, `app_urls` empty. `anonymize_ips = true`; **`autocapture_opt_out = false` (autocapture on)**; `session_recording_opt_in = false` (replay off; retention preset 30 d); `heatmaps_opt_in = true`; `capture_console_log_opt_in = true`; `capture_performance_opt_in = true`; `autocapture_web_vitals_opt_in = true`; `capture_dead_clicks = false`; `surveys_opt_in = null`; `inject_web_apps = false`.

**Target state** (ADR-0008 item 1; `02` §1 row 16, §7 step 8; `34` §7.4 refusal list; C9): replay off; autocapture off; no pointer, heatmap, dead-click, console or network-timing capture; surveys off; IPs anonymised; project named for the product; no PostHog feature flags (ADR-0029).

| ID | Call | Body | Reversible |
|---|---|---|---|
| PH-1 | `PATCH /api/projects/298862/` | `{"name":"Pantheons AI","autocapture_opt_out":true,"session_recording_opt_in":false,"heatmaps_opt_in":false,"capture_dead_clicks":false,"capture_console_log_opt_in":false,"capture_performance_opt_in":false,"autocapture_web_vitals_opt_in":false,"surveys_opt_in":false,"anonymize_ips":true}` | Yes: `PATCH` with the "Current state" values |
| PH-2 | `GET /api/projects/298862/` | — (confirm the values) | Read-only |

The project API key (`phc_…`) is public by design; it goes to Doppler `preview` and `prd` as `POSTHOG_PROJECT_API_KEY`. The app's SDK init must also set these off client-side (`34` §7, `30` §13 "No spyware"); this project setting is the server-side backstop.

### 4.5 Better Stack (Uptime)

**Current state:** one monitor, id `5041720`: type `status` (HTTP 2xx), URL `https://pantheonsai.com/` (today the Fly.io site, §2 item 3), every 180 s from `eu`, `us`, `as`, `au`, e-mail alerts on, up. No heartbeats, status pages, escalation policies or monitor groups.

**Target state** (`33` §8.7, ADR-0030, `02` §1 row 17, §6.4): U1–U3 uptime monitors and H1–H4 heartbeats, three slots spare; a status page on `status.pantheonsai.com` (S-12). Monitors for hosts that do not serve the platform yet are created **paused** so they cannot page.

| ID | Call | Body | Reversible |
|---|---|---|---|
| BS-1 | `PATCH /monitors/5041720` | `{"pronounceable_name":"U1 pantheonsai.com","paused":true}` until the production marketing site is the Worker; at cut-over: `{"monitor_type":"keyword","required_keyword":"<fixed footer string>","check_frequency":180,"paused":false}` (the footer string is chosen with the marketing footer, `33` §8.7 U1) | Yes |
| BS-2 | `POST /heartbeats` (× 4) | `{"name":"H1 dispatcher","period":60,"grace":180,"email":true,"paused":true}`; `{"name":"H2 pay day","period":86400,"grace":3600,"email":true,"paused":true}`; `{"name":"H3 critical schedules","period":300,"grace":600,"email":true,"paused":true}`; `{"name":"H4 nightly backup","period":86400,"grace":10800,"email":true,"paused":true}` → each heartbeat's `url` to Doppler: H1 `BETTERSTACK_HEARTBEAT_URL_H1` (`prd`, jobs Worker), H2/H3 (`prd`, web Worker), H4 (`backup`). Unpause H4 after the first green `backup.yml`, H1–H3 at production go-live **[verify heartbeat periods on the free plan, `33` §17 Q-6]** | Yes: `DELETE /heartbeats/<id>` |
| BS-3 | `POST /monitors` | `{"pronounceable_name":"U2 app health deep","url":"https://app.pantheonsai.com/api/health/deep","monitor_type":"keyword","required_keyword":"\"ok\":true","check_frequency":60,"regions":["eu","us"],"request_timeout":15,"email":true,"paused":true}` (§2 item 8) | Yes: `DELETE /monitors/<id>` |
| BS-4 | `POST /monitors` | `{"pronounceable_name":"U3 labs health","url":"https://labs.pantheonsai.com/api/health","monitor_type":"status","check_frequency":180,"email":true,"paused":true}` | Yes |
| BS-5 | `POST /status-pages` | `{"company_name":"Pantheons AI","company_url":"https://pantheonsai.com","subdomain":"pantheonsai","custom_domain":"status.pantheonsai.com","timezone":"UTC"}`; then add U1–U3 as resources (`POST /status-pages/<id>/resources` with `{"resource_id":<monitor id>,"resource_type":"Monitor","public_name":"…"}`). Copy for the page follows S-12 and the lexicon; no availability figure is stated until measured (CLAUDE.md principle 5) | Yes: `DELETE /status-pages/<id>` |

### 4.6 Doppler

**Current state:** workplace "pantheonsai"; the session token is a personal token; one project, `example-project` (Doppler's sample). No `pantheons` project, no service tokens.

**Target state** (`02` §7 step 4, row 19; ADR-0031; `33` §4.1, §4.3; `30` §6.2): project `pantheons` with configs `dev`, `ci`, `preview`, `prd`, `backup`; one read-only service token per GitHub workflow family (`DOPPLER_TOKEN_PREVIEW`, `DOPPLER_TOKEN_PRD`, `DOPPLER_TOKEN_BACKUP`); zero config syncs.

| ID | Call | Body | Reversible |
|---|---|---|---|
| DP-1 | `POST /v3/projects` | `{"name":"pantheons","description":"Pantheons AI (ADR-0031)"}` (Doppler creates environments `dev`, `stg`, `prd` with root configs of the same names) | Yes: `DELETE /v3/projects/project` `{"project":"pantheons"}` (**deletes every secret in it**) |
| DP-2 | `PUT /v3/environments/environment?project=pantheons&environment=stg`; `POST /v3/environments?project=pantheons` (× 2) | `{"name":"Preview","slug":"preview"}`; `{"name":"CI","slug":"ci"}`; `{"name":"Backup","slug":"backup"}` → configs `dev`, `ci`, `preview`, `prd`, `backup` **[verify the free plan's environment count; fallback: branch configs `prd_backup`, `dev_ci` and the workflows' config names updated]** | Yes: rename back / `DELETE /v3/environments/environment` |
| DP-3 | `POST /v3/configs/config/secrets` per config | `{"project":"pantheons","config":"<config>","secrets":{…}}` with the names below; values come from the steps that create them (CF-7…CF-11, RS-6, SB-2/3/9, BS-2, SE-3) or are generated locally (`openssl rand -base64 48` for peppers and token secrets, 32 random bytes base64 for each KEK, `age-keygen` for age identities). Generated values are written to Doppler through stdin and never printed | Yes: secrets are versioned in Doppler; a deleted secret can be re-set |
| DP-4 | `POST /v3/configs/config/tokens` (× 3) | `{"project":"pantheons","config":"preview","name":"github-actions-preview","access":"read"}` → GitHub secret `DOPPLER_TOKEN_PREVIEW`; same for `prd` → `DOPPLER_TOKEN_PRD`, `backup` → `DOPPLER_TOKEN_BACKUP` | Yes: `DELETE /v3/configs/config/tokens/token` |

Secret names per config (from `30` §6.2, the allow-lists in `tooling/ops/worker-secrets/`, and the workflows):

| Config | Secrets |
|---|---|
| `dev` | `ADAPTER_MODE=fake` (local fakes need no provider keys, `33` §3.1); developers add sandbox keys only when they opt in |
| `ci` | Empty at MVP (CI runs fakes; `33` §4.1) |
| `preview` (staging and PR previews) | CI: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `MIGRATOR_DATABASE_URL`, `CI_JOB_TOKEN_SECRET`, `CF_ACCESS_CLIENT_ID`, `CF_ACCESS_CLIENT_SECRET`. Web Worker: `JOB_TOKEN_SECRET`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_AUTH_ADMIN_KEY`, `SUPABASE_STORAGE_ADMIN_KEY`, `SUPABASE_AUTH_HOOK_SECRET`, `IAM_HASH_PEPPER`, `PROFILE_HASH_PEPPER`, `STAFFING_HASH_PEPPER`, `ANALYTICS_ID_PEPPER`, `KEK_PII_V1`, `KEK_SECRETS_V1`, `FILES_AGE_IDENTITY_V1`, `RESEND_API_KEY`, `RESEND_SMTP_API_KEY` (used once by SB-5), `RESEND_WEBHOOK_SECRET`, `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`, `SENTRY_DSN`, `POSTHOG_PROJECT_API_KEY`, `DIDIT_API_KEY` (sandbox), `CALCOM_API_KEY`; later `RECORD_SIGNING_KEY_<ref>`, `ARTIFACT_SIGNING_KEY_<ref>`, `DIDIT_WEBHOOK_SECRET`, `STRIPE_SECRET_KEY` (test mode), `STRIPE_WEBHOOK_SECRET`, `ANTHROPIC_API_KEY`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`. Jobs Worker: `JOB_TOKEN_SECRET`, `SENTRY_DSN` |
| `prd` | Everything in `preview` with production values, plus `BACKUP_JOB_TOKEN_SECRET` (the web Worker verifies backup tokens; same value as in `backup`), `BETTERSTACK_HEARTBEAT_URL_H1`, `BETTERSTACK_HEARTBEAT_URL_H2`, `BETTERSTACK_HEARTBEAT_URL_H3`, `SENTRY_AUTH_TOKEN` (the existing CI-scoped org token), `R2_ARTIFACTS_ACCESS_KEY_ID`, `R2_ARTIFACTS_SECRET_ACCESS_KEY`, `R2_ENDPOINT`, `PROD_DB_PASSWORD` (SB-14); no `CF_ACCESS_*` (production is public; `ops.` uses Access with staff identities) |
| `backup` | `BACKUP_READER_DATABASE_URL`, `BACKUP_AGE_RECIPIENTS` (two public keys, one per line: the founder's offline identity, generated by the founder off-line, and the drill key), `BACKUP_AGE_DRILL_IDENTITY`, `R2_BACKUP_ACCESS_KEY_ID`, `R2_BACKUP_SECRET_ACCESS_KEY`, `R2_ENDPOINT`, `R2_BACKUP_BUCKET`, `JOBS_BASE_URL` (`https://app.pantheonsai.com`), `BACKUP_JOB_TOKEN_SECRET`, `CI_JOB_TOKEN_SECRET` (records drill results, `33` §10.3), `BETTERSTACK_HEARTBEAT_URL_H4`, `CLOUDFLARE_DNS_EXPORT_TOKEN`, `CLOUDFLARE_ZONE_ID`; optional `BACKUP_PG_DUMP_ARGS` if the week-1 spike finds objects `backup_reader` cannot read |

Until the production project exists (§2 item 1), `backup`'s `BACKUP_READER_DATABASE_URL` may point at staging so the first backup and drill run before any real data exists (`33` §19 step 9); it is switched when SB-14 runs.

### 4.7 Sentry (EU, organisation `pantheonsai`)

**Current state:** the session's org auth token is CI-scoped: `GET /organizations/pantheonsai/`, `/teams/` and `/projects/` return 403; `GET /organizations/pantheonsai/releases/` returns 200 with no releases. Projects, team and DSN could not be read (§2 item 6). The working agreement records that no DSN exists yet.

**Target state** (`33` §8.4, `02` §1 row 15, §7 step 7): projects for the two Workers, server-side data scrubbing on, IP scrubbing on, browser-extension and crawler filters on, spike protection on, no replay; `SENTRY_DSN` per environment (`environment` tag separates staging and production); one cron monitor (dispatcher) and one uptime monitor (U2 target) as the second alert channel (ADR-0030).

| ID | Call | Body | Reversible |
|---|---|---|---|
| SE-1 | `GET /organizations/pantheonsai/teams/` | — (team slug, expected `pantheonsai`) | Read-only |
| SE-2 | `POST /teams/pantheonsai/<team>/projects/` (× 2) | `{"name":"pantheons-web","slug":"pantheons-web","platform":"javascript-nextjs"}`; `{"name":"pantheons-jobs","slug":"pantheons-jobs","platform":"node"}` **[verify the platform slug for Workers once the SDK choice in `33` §8.4 is made; it only changes onboarding hints]** | Yes: `DELETE /projects/pantheonsai/<slug>/` |
| SE-3 | `PUT /projects/pantheonsai/<slug>/` (× 2); `GET /projects/pantheonsai/<slug>/keys/` | `{"dataScrubber":true,"dataScrubberDefaults":true,"scrubIPAddresses":true,"sensitiveFields":["email","phone","name","address","authorization","cookie","token","secret","password"]}`; the key's `dsn.public` → Doppler `preview` and `prd` `SENTRY_DSN` (web) | Yes: `PUT` with the previous values |
| SE-4 | `PUT /projects/pantheonsai/<slug>/filters/browser-extensions/` `{"active":true}`; `PUT …/filters/web-crawlers/` `{"active":true}`; `POST /organizations/pantheonsai/spike-protections/` `{"projects":["$all"]}` | — | Yes |
| SE-5 | Later (production go-live): cron monitor for the dispatcher and uptime monitor for `https://app.pantheonsai.com/api/health/deep` | Created with the SDK's monitor config or in the UI; the free plan has one of each (`02` row 15) | Yes |

`SENTRY_AUTH_TOKEN` for `deploy-production.yml` releases is the existing CI-scoped org token (Doppler `prd`). Repository variables `SENTRY_ORG=pantheonsai`, `SENTRY_PROJECT=pantheons-web`, `SENTRY_URL=https://de.sentry.io/`.

### 4.8 GitHub repository (`petermuchendu1000/handshakeai_oline`)

**Current state:** not inspected; this session has no GitHub API access to the repository (`gh` returns "GitHub access to this repository is not enabled for this session"). Until this branch merges there are no workflows on `main`.

**Target state** (`02` §7 step 1, `33` §4.3, §4.4, §5): the three Doppler service tokens as the only Actions secrets (plus the optional production CI token below), repository variables for the gates, read-only default workflow permissions, Dependabot alerts and security updates on, labels the workflows use.

| ID | Call | Body | Reversible |
|---|---|---|---|
| GH-1 | `gh secret set <NAME> --repo petermuchendu1000/handshakeai_oline` (value on stdin) for `DOPPLER_TOKEN_PREVIEW`, `DOPPLER_TOKEN_PRD`, `DOPPLER_TOKEN_BACKUP`; optionally `CI_JOB_TOKEN_SECRET_PRD` (lets `main.yml` post enforcement results to production A-27, §6 item 6) | Equivalent API: `GET /repos/{o}/{r}/actions/secrets/public-key`, then `PUT /repos/{o}/{r}/actions/secrets/<NAME>` `{"encrypted_value":"<sealed box>","key_id":"…"}` | Yes: `gh secret delete` |
| GH-2 | `POST /repos/{o}/{r}/actions/variables` (× 7) | `{"name":"RELEASE_APPROVERS","value":"petermuchendu1000"}` (§2 item 9); `STAGING_BASE_URL=https://staging.pantheonsai.com`; `PRODUCTION_BASE_URL=https://app.pantheonsai.com`; `PG_MAJOR=17`; `SENTRY_ORG=pantheonsai`; `SENTRY_PROJECT=pantheons-web`; `SENTRY_URL=https://de.sentry.io/` | Yes: `DELETE …/actions/variables/<name>` |
| GH-3 | `PUT /repos/{o}/{r}/actions/permissions/workflow` | `{"default_workflow_permissions":"read","can_approve_pull_request_reviews":false}` (each workflow asks for what it needs) | Yes |
| GH-4 | `PUT /repos/{o}/{r}/vulnerability-alerts`; `PUT /repos/{o}/{r}/automated-security-fixes` | — (Dependabot alerts and security updates; version updates come from `.github/dependabot.yml`) | Yes: `DELETE` the same endpoints |
| GH-5 | `POST /repos/{o}/{r}/labels` (× 4) | `{"name":"preview","color":"0e8a16"}`, `{"name":"e2e","color":"1d76db"}`, `{"name":"dependencies","color":"0366d6"}`, `{"name":"security","color":"b60205"}` | Yes |
| GH-6 | Founder check: Actions spending limit stays $0 until `02` row 20's trigger; Settings → Billing | — | — |

What the workflows read: `pr.yml` → `DOPPLER_TOKEN_PREVIEW` (preview upload only); `main.yml` → `DOPPLER_TOKEN_PREVIEW`, optional `CI_JOB_TOKEN_SECRET_PRD`; `deploy-production.yml` → `DOPPLER_TOKEN_PRD`, `DOPPLER_TOKEN_BACKUP` (through `backup.yml`); `backup.yml` and `restore-drill.yml` → `DOPPLER_TOKEN_BACKUP`. Variables: `RELEASE_APPROVERS`, `STAGING_BASE_URL`, `PRODUCTION_BASE_URL`, `PG_MAJOR`, `SENTRY_*`.

---

## 5. Execution order

Each phase can start when the previous one is done; steps inside a phase run top to bottom. "Gate" names the decision from §2 that must be answered first.

| Phase | Steps | Gate | Done when |
|---|---|---|---|
| A. Secrets home | DP-1, DP-2, then DP-3 for the generated values (peppers, `JOB_TOKEN_SECRET`, `CI_JOB_TOKEN_SECRET`, `BACKUP_JOB_TOKEN_SECRET`, `SUPABASE_AUTH_HOOK_SECRET`, KEKs, `FILES_AGE_IDENTITY_V1`, the drill age key) | — | `doppler secrets --project pantheons --config preview` lists the names (values not shown) |
| B. Analytics off | PH-1, PH-2 | — | PostHog shows autocapture, heatmaps, console and performance capture off; replay off |
| C. Email | RS-1, RS-2 (apex stops failing), RS-3, RS-4, CF-10 (Resend records and DMARC `p=none`), RS-5, RS-6 → DP-3 | — | `mail.` and `in.` verified in Resend; apex domain `verified` |
| D. Supabase staging | SB-1, SB-2, SB-3 → DP-3, SB-4, SB-5 (after phase C), SB-15 (optional) | — | `GET /v1/projects/$REF/config/auth` matches §4.3 target; a sign-in email to an allow-listed address arrives from `no-reply@mail.pantheonsai.com` |
| E. Cloudflare | CF-1, CF-2, CF-3/CF-4 (gate), CF-5, CF-6, CF-7 → DP-3, CF-8 → DP-3, CF-9 → DP-3, CF-11 (gate) → DP-3 | §2 items 2, 10 | Buckets, rules and tokens listed; staging asks for Access |
| F. Monitoring | BS-1, BS-2 → DP-3, BS-3 (gate), BS-4, BS-5, CF-10 (`status` CNAME); SE-1…SE-4 (gate) → DP-3 | §2 items 6, 8 | Better Stack shows U1–U3 and H1–H4 (paused where the target is not live); `SENTRY_DSN` in Doppler |
| G. CI wiring | DP-4 → GH-1, GH-2, GH-3, GH-4, GH-5, GH-6 | §2 item 9 | A PR runs `pr.yml` green; merging runs `main.yml`, which migrates and deploys staging |
| H. Roles and keys (after the role migrations reach staging) | SB-9 → DP-3, SB-6 (gate), SB-7, SB-8, SB-10, then SB-11 once the apps use only the new keys | §2 item 7 | `backup.yml` dispatched by hand produces a verified dump (H4 still paused); `restore-drill.yml` reports `passed` or `incomplete` with only module checks skipped; unpause H4 |
| I. When the app endpoints exist | SB-12, SB-13, RS-7 | — | Sign-in email comes through the hook with a `MSG-…` reference (`22` §4.7) |
| J. Production go-live | SB-14 (gate), DP-3 for `prd`, CF-12 (gate), first `deploy-production.yml` with `bootstrap: true`, BS-1 (keyword), unpause U2, U3, H1–H3, SE-5, RS-8 | §2 items 1, 3, 4 | U1–U3 green, H1–H4 green, Sentry release recorded |

---

## 6. Conflicts found and requests to other documents

| # | Finding | Proposed resolution | Owner |
|---|---|---|---|
| 1 | `33` §5.1 names the PR workflow `ci.yml`; this repository uses `pr.yml` (task instruction) and `main.yml` checks for a green `pr.yml` | Rename in `33` §5.1, §5.4, §5.6 and `02` §5, §7 step 1 | 33, 02 |
| 2 | `33` §4.1 and `02` §4 name the non-production Worker `pantheons-web-preview` / `pantheons-jobs-preview`; the code deploys `pantheons-web-staging` / `pantheons-jobs-staging` (`apps/*/wrangler.jsonc`, `env.staging`) | Update `33` §4.1, §4.2 (preview URL wildcard becomes `*-pantheons-web-staging.mitasafi89.workers.dev`) and `02` §4 | 33, 02 |
| 3 | `10` §4.1 step 5 puts the Send Email Hook at `/api/webhooks/supabase-auth/send-email`; `22` §8 (Supabase Auth Send Email Hook row) says `/api/hooks/auth-email` | One path; this plan uses `10`'s | 10, 22 |
| 4 | `30` §4.6 item 3 says `BACKUP_JOB_TOKEN_SECRET` is "held only in Doppler `backup`", but the web Worker must hold it to verify the token | Doppler `prd` holds the same value for the web Worker (§4.6); amend `30` §4.6 and §6.2 | 30, 26 |
| 5 | `33` §10.2 says the dump uses `supabase db dump --role-only`; `backup.sh` uses `pg_dumpall --roles-only --no-role-passwords` with the matching PostgreSQL client (same output without Docker or a full install in the backup job; passwords are in Doppler, not in dumps) | Amend `33` §10.2 "Connection"/table row | 33 |
| 6 | `33` §5.1 lists `CI_JOB_TOKEN` as a secret `main.yml` reads, while ADR-0031 says each workflow holds only its Doppler service token; posting control results to production from `main.yml` needs a production CI token | `main.yml` posts only when the optional GitHub secret `CI_JOB_TOKEN_SECRET_PRD` is set; otherwise it warns. Decide in ADR-0031 whether that one extra secret is accepted or results go to staging | ADR-0031, 25 |
| 7 | `33` §10.2 removes copies of deleted files "in the same run", while the 30-day R2 lock on `storage/` refuses deletes of younger objects | The script retries every night and reports `pending_deletes`; erased data leaves the backup copy within 30 days plus one night, which `34`'s disclosure text should state | 34, 33 |
| 8 | `30` §6.6 lists Open Ledger artefacts in "R2 `ledger-exports`", while ADR-0007 and `34` §2.4 make `ledger-exports` a private Supabase Storage bucket and public artefacts R2 `public-assets` | Correct `30` §6.6 to `public-assets` | 30 |
| 9 | `34` §2.5 and `02` §3.1 place Supabase in `us-east-1` **[assumption]**; the live project is `eu-west-1` | §2 item 1 | 02, 34 |
| 10 | `33` §10.3's domain drill checks name jobs (`standing.verify_chain`, `pay.rederive_statements`, `ledger.verify_frozen_snapshots`) that run inside the app; the drill restores into a bare database | Owners provide the SQL functions in §3 (or the drill boots the release artefact, check `platform.drill.app_boots`, still `skipped` at MVP) | 18, 17, 20, 26 |
| 11 | The staging Workers answer publicly; `33` §4.1 requires Access on staging and previews | CF-11 | — |
| 12 | `docs/architecture/README.md` does not index this document | Add a row under the cross-cutting documents | README owner |
| 13 | `33` §8.7 asks U2 every minute; the free-plan interval is unconfirmed | §2 item 8 | 33 |

## Change log

| Date | Change |
|---|---|
| 8 Oct 2026 | First version: live state of Cloudflare, Resend, Supabase, PostHog, Better Stack, Doppler and Sentry captured read-only; target states and calls; contracts decided while writing the CI workflows; conflicts found |
