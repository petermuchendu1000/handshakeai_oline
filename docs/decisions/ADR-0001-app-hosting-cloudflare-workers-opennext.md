# ADR-0001: Host the Next.js application on Cloudflare Workers via OpenNext

- **Status:** Proposed (8 Oct 2026). Becomes Accepted when the founder signs off and the week-1 spike (decision 5) passes. Amended by `35_integration_resolutions.md` R-157 (one spike checklist) and, for database access, ADR-0016 (R-071).
- **Deciders:** Founder (architecture), with Claude
- **Related:** `docs/architecture/01_system_overview.md` (K2, K10, §7), `docs/architecture/02_stack_and_services.md` §1 rows 1–4, §2 traps 1–3, §9 R3/R4/R7; ADR-0003 (superseded by ADR-0020); ADR-0016; `docs/architecture/35_integration_resolutions.md` R-157

## Context

The web application is one Next.js (App Router) deployable. It serves five hosts: `pantheonsai.com`, `app.`, `labs.`, `ops.` and the API. Its requirements:

- **Budget.** Zero or near-zero cost, with paid upgrades only behind recorded triggers (K2).
- **Commercial use.** Pantheons AI is commercial from its first page, so the hosting tier must allow commercial use (K10).
- **Rendering.** Server-rendered pages that work with JavaScript off (AP8), and ISR for marketing pages.
- **Edge security.** TLS, DDoS protection and an access gate for the ops console and preview builds.
- **Background work.** A place for background jobs (ADR-0003).

Options checked against vendor pages on 8 Oct 2026:

| Option | Commercial on free tier? | Launch cost | Notes |
|---|---|---|---|
| Vercel | **No.** Hobby is "non-commercial personal use only", and taking payment or advertising a service counts as commercial | Pro $20/seat/month (with $20 usage credit) | Best Next.js fidelity |
| Netlify | Yes | $0, but Free is 300 credits/month and each production deploy costs 15 | Too tight for continuous deployment; Personal $9, Pro $20 |
| Render / Fly.io | Render Free spins down after 15 minutes idle; Fly has no free tier | ~$7+/month | Long-running Node server, more ops |
| **Cloudflare Workers + `@opennextjs/cloudflare`** | Yes | Free: 100k requests/day but **10 ms CPU per request**. Paid: **$5/month** for 10 M requests + 30 M CPU-ms, no egress charges | Same plan includes Queues, Workflows, KV, Hyperdrive, cron; DNS/CDN/Access on the same account |

## Decision

1. Deploy the Next.js app with the **OpenNext Cloudflare adapter** to a Worker named `pantheons-web`, bound to all five hosts through custom domains. Background work runs in a second Worker, `pantheons-jobs` (ADR-0003).
2. Use the **Workers Free plan during the build phase** and switch to **Workers Paid ($5/month) at public launch**, or earlier at the first "exceeded CPU" (error 1102) in preview. Cloudflare documents 10–20 ms CPU as typical for SSR and auth, so Free will fail intermittently under real use.
3. Put DNS, CDN, TLS, Turnstile and **Cloudflare Access** (Zero Trust Free, up to 50 users) for `ops.` and preview hosts on the same Cloudflare account.
4. Engineering constraints that follow from the adapter:
   - Middleware runs on the **edge runtime** only, for host routing and cheap redirects. OpenNext does not yet support Node.js middleware.
   - Authorisation happens in Server Components, Server Actions and Route Handlers.
   - Database access from Workers goes through **Hyperdrive** (pooled Postgres, login `app_server`) for all reads and writes inside `db.withActor`, so RLS applies to every query. The Supabase Data API exposes no schema; browsers use only Realtime private channels, signed Storage URLs and Auth sign-in endpoints (amended by ADR-0016, `35` R-071; this replaces the earlier "`supabase-js` for RLS-scoped reads").
   - ISR and the data cache use R2-backed OpenNext caches.
5. **Week-1 spike** (exit criteria for accepting this ADR): a skeleton app on Workers with
   - Supabase Auth sign-in;
   - a Server Action writing through Hyperdrive inside an RLS-claims transaction;
   - an ISR marketing page;
   - `after()`;
   - one edge middleware host route.

   The spike also confirms the bundle size with `wrangler deploy --dry-run`. Cloudflare's limits page says 64 MiB uncompressed on both plans, while OpenNext's docs still say 3/10 MiB compressed.

6. **Week-1 spike checklist** (per `35` R-157). Every **[verify]** item in the architecture is collected here, so nothing is silently assumed. Each outcome is written back into the owning document (and its ADR where one exists) before build starts; a failed item takes the fallback named in that document.

   | # | Verify | Owning document | Fallback if it fails |
   |---|---|---|---|
   | S1 | Hyperdrive reaches Supabase Postgres (IPv6 or the session pooler) with the `app_server` login and `set local role` | `02` §3.1, `00` §5.2, ADR-0016 | Supabase session pooler over IPv4 |
   | S2 | `realtime.send()` inside the writer transaction is delivered on commit to a private channel | `00` §5.3, `26` §4, `30` §4.6 | Server broadcast with the acting user's JWT, never an admin key (R-075) |
   | S3 | Per-purpose Supabase secret keys exist and the legacy `service_role` JWT can be disabled | `00` §5.2, `10` §8, `26` §4.3, ADR-0016 | One key loaded by both admin ports only (R-072) |
   | S4 | A `backup_reader` role with `LOGIN, BYPASSRLS` can be created on Supabase | `00` §5.2, `33` §10.2, ADR-0028 | `postgres` password held in Doppler `backup` only (R-073) |
   | S5 | R2 bucket lock (30-day retention) on `pantheons-backups/` | `33` §10, `34` §5, ADR-0028 | Object versioning plus a separate write-only token |
   | S6 | `pgaudit` availability on the Supabase plan in use | `30`, `26` | Application-level `RecordAudit` only |
   | S7 | Zoho Mail Free forwards `support@pantheonsai.com` to the Resend inbound route | `24`, `22`, ADR-0021 | MX for `help.pantheonsai.com` on Resend inbound; publish `support@help.pantheonsai.com` (R-149) |
   | S8 | Resend daily-cap semantics (per email or per recipient, inbound counted or not) | `02` §1 row 9, `22` §4.4 | Tighter send budget; Pro trigger (R-150) |
   | S9 | Cloudflare Browser Rendering time included in Workers Paid | `26` §8, `02` §1 | `pdf-lib` adapter for tabular documents; HTML stays canonical (R-152) |
   | S10 | Sentry SDK works on OpenNext Workers (both `pantheons-web` and `pantheons-jobs`) | `33` §8 | Workers Logs plus Better Stack only |
   | S11 | Workers preview aliases per branch | `33` §11, ADR-0032 | Single shared preview Worker |
   | S12 | GitHub Free private-repo features (protected branches, environment secrets and reviewers, secret scanning) | `02` §4–§5, `30` §3.4, ADR-0031, ADR-0032 | Workflow-enforced gates and gitleaks (R-151) |
   | S13 | Better Stack Free heartbeat periods and grace for H1–H4 | `33` §8.7, ADR-0030 | Sentry cron monitor as the second channel (R-138) |

7. **Spike results, first pass (8 Oct 2026).** Run while building `apps/web` and `apps/jobs` and deploying them to staging. Versions: Next.js 16.3.8, React 19.3.0, `@opennextjs/cloudflare` 1.20.9, Wrangler 4.149.0 (workerd 1.20261006.1), `compatibility_date` 2026-10-01 with `nodejs_compat`. Account plan, from `GET /accounts/{id}/subscriptions`: **Workers Free** (no Workers Paid subscription; R2 pay-as-you-go enabled; zone `pantheonsai.com` on the Free website plan). Deployed: Worker `pantheons-web-staging` on `staging.`, `staging-app.`, `staging-labs.`, `staging-ops.pantheonsai.com` and `pantheons-web-staging.mitasafi89.workers.dev`; Worker `pantheons-jobs-staging` with one `* * * * *` cron. (`02` §4 and `33` §4.1 name the staging Workers `pantheons-web-preview` and `pantheons-jobs-preview`; the build used `-staging`, to be reconciled.)

   Decision-5 items and adapter checks:

   | Check | Result | Evidence |
   |---|---|---|
   | Next.js and adapter versions | **Fail on Next 16.4.0; pass on 16.3.8.** Pinned `next` 16.3.8 (the adapter's peer floor) | With 16.4.0 every request returned 500: `Unexpected loadManifest(/.next/server/preview-props.json) call!`. Next 16.4 emits a new manifest that the adapter's inline-manifest patch does not include (its glob takes `*-manifest`, `required-server-files`, `prefetch-hints` only); adapter `main` at 82486c8 has no fix yet. Upgrade trigger: an adapter release that inlines `preview-props.json` |
   | Bundle size (`wrangler deploy --dry-run`) | **Pass** on both plans | Web: Total Upload 6,368 KiB, gzip 1,273 KiB (`worker.js` 6.52 MB); 11 static assets, 567 KB. Jobs: 774 KiB, gzip 121 KiB. Cloudflare's limits page (updated 5 Sep 2026): 64 MiB uncompressed on Free and Paid, no compressed limit. The older 3 MiB-compressed Free figure would also be met. Startup time 20–25 ms (limit 1 s). Build 31 s, deploy 16 s |
   | Edge middleware host route | **Pass** | `middleware.ts` on the edge runtime maps each staging host to its shell; `/ops-shell` requested directly returns 404; `www.` returns 308 to the apex; `pa_surface` cookie works on `workers.dev`. Next 16 warns that `middleware` is deprecated in favour of `proxy`, which runs on Node.js and is not supported by the adapter: keep `middleware.ts` until it is |
   | `after()` | **Pass** | `/api/spike/after` (non-production only) scheduled an R2 write with `after()`: response at 19:35:13.502Z, object written 19:35:15.002Z, absent on the first read and present 4 s later |
   | ISR through the R2 incremental cache | **Pass, with two changes** | `/api/spike/isr` (`revalidate = 60`): `HIT` (build content) → `STALE` at 19:38:20 → `HIT` with `generatedAt` 19:38:20.765Z. (1) The adapter's default revalidation queue is a no-op: without `queue: memoryQueue` in `open-next.config.ts` stale entries were never regenerated (seen at 19:35:42). (2) The deploy-time cache upload runs a remote-proxied workerd that could not resolve `*.workers.dev` from the build sandbox; entries were uploaded with `wrangler r2 object put` instead. CI on GitHub Actions should run the stock `opennextjs-cloudflare deploy` |
   | ISR and the nonce CSP | **Open conflict** | `30` §3.5 requires per-request script nonces. A nonce needs per-request rendering, so a page that carries it cannot be ISR; every page is currently dynamic. Marketing ISR needs a decision: hash-based CSP for static marketing pages, or no ISR on marketing |
   | CPU time on Workers Free (10 ms per request) | **Exceeded at the median; no errors yet** | Workers analytics for `pantheons-web-staging`: `/api/health` only (no I/O, 43 requests, 19:42): P50 11.4 ms, P90 29.4 ms. Home page plus health (70 requests, 19:40): P50 28.1 ms, P90 163.6 ms. Minutes with fresh isolates: P50 169–235 ms. 0 errors in about 270 requests. Decision 2's trigger is effectively met: move to Workers Paid before any external traffic |
   | One cron on the jobs Worker (ADR-0020) | **Pass** | `pantheons-jobs-staging` schedule `* * * * *` created 19:35:32Z; first scheduled run 19:44:09Z (about 8.5 minutes to propagate), then every minute. Each tick logs `job.run.started`/`job.run.finished` and calls the web Worker's `/api/health` through a service binding: status 200, 284–415 ms wall time, jobs CPU well under 10 ms |
   | Supabase Auth sign-in; Server Action through Hyperdrive in an RLS-claims transaction | **Not run** in this pass | `apps/web` has no database or auth wiring yet (see S1) |
   | Staging certificates for flat names (`33` §4.2) | **Pass** | Zone certificate packs: Universal, `pantheonsai.com` and `*.pantheonsai.com`, active. The four `staging*` custom domains were created by Wrangler without existing DNS records |
   | API credentials for Wrangler | Global API key works for every step. The user token and the account token can list Worker scripts but get `Authentication error [code: 10000]` on R2, and the user token cannot list memberships (`wrangler whoami` fails) | A CI token needs Workers Scripts edit, Workers R2 Storage edit, and zone Workers Routes/DNS edit for custom domains |

   Checklist items:

   | # | Result (8 Oct 2026) |
   |---|---|
   | S1–S8 | Not run in this pass (database, storage and email items, outside `apps/web` and `apps/jobs`) |
   | S9 | **Answered.** Browser Rendering is now "Browser Run". Workers Paid includes 10 browser hours per month, then $0.09 per hour, and 10 concurrent browsers (averaged monthly), then $2.00 per browser; Workers Free has 10 minutes per day and 3 concurrent browsers (developers.cloudflare.com/browser-run/pricing, fetched 8 Oct 2026) |
   | S10 | **Not run:** no Sentry DSN yet (founder action, `docs/working_agreement.md`) |
   | S11 | **Pass.** `wrangler versions upload --env staging --preview-alias spike-s11` served `/api/health` (200) at `https://spike-s11-pantheons-web-staging.mitasafi89.workers.dev` and at the version URL, while the active deployment stayed on the previous version. Needs `preview_urls: true` on the Worker |
   | S12 | **Partly answered.** The repository is private on a personal GitHub Free account: `GET /repos/…/branches/main/protection` returns 403 "Upgrade to GitHub Pro or make this repository public to enable this feature." Environments and secret scanning could not be queried through the session's GitHub proxy. The R-151 fallback stands |
   | S13 | Not run in this pass |


## Consequences

**Positive**
- Launch hosting costs $5/month. That covers web, jobs, queues, durable workflows, KV and pooled DB connections, with no egress or bandwidth fees.
- Commercial use is allowed. One vendor for DNS, CDN, TLS, DDoS, bot checks, access gating and compute.
- Global edge execution with Smart Placement near the Supabase region.

**Negative**
- The adapter is community-maintained, and some Next.js features lag (Node middleware today). Next.js upgrades must wait for adapter support.
- The Workers runtime is not full Node.js. Libraries that need native modules or the filesystem are excluded, which is a dependency-review rule.
- Concentration on Cloudflare (risk R7 in `02` §9).
- Workers Logs pricing changes on 1 Dec 2026. Re-check then.

**Exit path**
Vercel Pro ($20/seat/month) runs the same Next.js code; only the adapter, the bindings layer (Queues/Workflows/KV/Hyperdrive behind ports) and the deployment workflow change. Netlify Pro is the second fallback.

## Alternatives considered

- **Vercel Hobby.** Rejected: its terms forbid commercial use.
- **Vercel Pro.** Rejected for now: 4× the cost, and it still needs a separate job runner and CDN/access tooling. It is the documented exit.
- **Netlify Free.** Rejected: credit budget (15 credits per production deploy) caps deploy frequency.
- **Render / Fly.io.** Rejected: idle spin-down (Render Free), no free tier (Fly), and more servers to operate for a one-person team.
