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
