# Service connections

Verified on 2026-10-28 by `scripts/verify_connections.py`.
**15 passing · 1 warning · 1 blocked.**

Run it yourself:

```bash
export HANDSHAKE_ENV_FILE=/path/to/env/outside/this/repo
python3 scripts/verify_connections.py --env "$HANDSHAKE_ENV_FILE"
```

Add `--write-probe` to include checks that create something (currently one
PostHog analytics event). Add `--only name1,name2` to run a subset.

## How secrets are handled

- Credentials live in a single file **outside this repository**, `chmod 600`.
  Nothing secret is committed, and `.gitignore` blocks `.env*` as a backstop.
- Code reads credentials from the environment only. No secret is ever passed
  on a command line, where it would land in shell history and process lists.
- `scripts/_secure.py` keeps a registry of every loaded secret and routes
  **all** stdout/stderr through a scrubber, so a secret cannot reach the
  terminal even via a library debug line, a traceback, or an API that echoes
  a credential back. Where a script must identify a credential it prints
  `len=N sha256:xxxxxxxxxx`, never the value.

## Status by service

| Service | Status | What works |
|---|---|---|
| Cloudflare Workers AI | ✅ | Inference via `@cf/meta/llama-3.1-8b-instruct` |
| Cloudflare account API | ✅ | Global API key (legacy email+key auth) |
| Cloudflare R2 | ✅ | Both buckets readable over the S3 API |
| Supabase Management API | ✅ | 2 projects, both `ACTIVE_HEALTHY` |
| Supabase database | ✅ | PostgreSQL 17.11 (see transport note) |
| Resend | ✅ | 3 domains, 2 verified |
| Sentry | ✅ | Org token valid, scope `org:ci` |
| PostHog | ✅ | EU region, project 298862 |
| PostHog ingest | ✅ | Test event accepted |
| BetterStack | ✅ | 1 monitor, `pantheonsai.com` up |
| Doppler | ✅ | Personal token, workplace `pantheonsai` |
| Didit | ✅ | v2 sessions API |
| Cal.com | ✅ | v2, user `cosialm22-o7q0xn` |
| LiveKit | ✅ | RoomService reachable |
| Anthropic | ⚠️ | Authenticates, cannot serve inference |
| Namecheap | ❌ | Blocked by IP allowlisting |

## Notes that affect how you write code against these

### Cloudflare — use the right credential for the right job

The four Cloudflare credentials are **not** interchangeable:

| Credential | Verdict | Use for |
|---|---|---|
| `CLOUDFLARE_WORKERS_API_TOKEN` | active | Workers AI inference |
| `CLOUDFLARE_API_TOKEN` | active | Workers scope; **403** on account resources |
| `CLOUDFLARE_GLOBAL_API_KEY` | active | Account, R2, zones, Workers management |
| `CLOUDFLARE_TOKEN_VALUE` | **invalid** | Nothing — rejected with `1000 Invalid API Token` |

`CLOUDFLARE_TOKEN_VALUE` is dead and should be dropped or regenerated. The two
bearer tokens are scoped to Workers and return `9109 Unauthorized` on account
endpoints, so account-level reads go through the global key.

The global key carries **full account access** — it is the most dangerous
credential in the set. Prefer a narrowly scoped API token for anything that
runs in production, and keep the global key for administrative tasks.

Account resources visible: 2 R2 buckets (`nostrel-kyc`,
`pantheons-web-staging-opennext-cache`), 4 Workers scripts
(`lastdonor-cron`, `pantheons-jobs-staging`, `pantheons-staging-preview`,
`pantheons-web-staging`), and 20+ active zones.

> Cloudflare's control plane intermittently returns HTTP 429 with error **971**
> from shared egress ranges. It is an IP-level throttle, not a bad credential.
> `_req()` retries with backoff; treat a 971 as "retry", never as "revoke".

### R2 keys are bucket-scoped

`ListBuckets` returns `AccessDenied` because that is an account-level
permission these keys do not hold. Every per-bucket operation works. Do not
write code that enumerates buckets at runtime — address buckets by name.

### Supabase — direct Postgres is blocked *from this sandbox only*

Ports 5432 and 6543 time out here because this environment's egress policy
permits HTTPS. This is a property of the sandbox, not of your credentials.

- **In this sandbox:** use the Management API,
  `POST /v1/projects/{ref}/database/query`, which runs SQL over HTTPS.
- **In normal deployment:** use `SUPABASE_DB_URL` directly.

Write data-access code against an interface that can sit on either transport,
so local verification here does not diverge from production.

The target project `aejqbbdloqvllwibarqr` (`pantheonsai`, eu-west-1) currently
has **0 tables in `public`** — the schema is unmigrated.

### Sentry — the org token cannot fetch a DSN

Scope is `org:ci`, which covers release creation and source-map upload via
`sentry-cli`. It deliberately cannot read projects, issues, or DSNs — the
403s are correct behaviour, not a broken token.

For runtime error reporting you need a **project DSN**, which is a separate
value. Copy it from the Sentry UI into `SENTRY_DSN`.

### Resend — one domain is not sendable

`elopis.com` and `lastdonor.org` are verified. `pantheonsai.com` is
`partially_failed`; its DNS records need fixing before you send from it.

### PostHog is on the EU region

Analytics API: `https://eu.posthog.com`. Ingest: `https://eu.i.posthog.com`.
Pointing at the US host silently gives you a different, empty project.

### Anthropic — valid key, no workspace

The key authenticates (`/v1/organizations/workspaces` returns 200), but the
organization has **no workspaces**, so the mandatory `anthropic-workspace-id`
header cannot be populated and every inference call fails with HTTP 400. This
is a workspace-provisioning problem, not a credits problem. **Cloudflare
Workers AI is the configured LLM backend** and is confirmed working.

### Namecheap — blocked, and not by a bad key

Namecheap validates the **observed source IP** of each request against an
account allowlist. This host egresses from a rotating pool across
`160.79.106.0/24`: every request leaves from a different address, so no
`ClientIp` value can match, and the address changes again between retries.
Measured across 8 consecutive attempts, 8 distinct source IPs were observed.

The API key itself has not been disproven — it has never been reachable
enough to test. Three ways forward, best first:

1. **Manage DNS through Cloudflare.** 20+ zones are already on Cloudflare and
   the global key works, so DNS automation needs no Namecheap API at all.
   Namecheap then stays a registrar you touch by hand for renewals and
   nameserver changes.
2. **Run registrar calls from a fixed-IP host** — a small VPS or a Cloudflare
   Zero Trust egress IP — and allowlist that one address.
3. **Allowlist the range** under Profile → Tools → API Access. Namecheap
   takes individual addresses rather than CIDR blocks, and this pool is
   shared infrastructure outside your control, so this is the weakest option.

`scripts/verify_connections.py` reports the observed IPs on each run, so the
check starts passing the moment any of these is in place.
