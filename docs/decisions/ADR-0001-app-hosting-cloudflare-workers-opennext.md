# ADR-0001: Host the Next.js application on Cloudflare Workers via OpenNext

- **Status:** Proposed (8 Oct 2026). Becomes Accepted when the founder signs off.
- **Deciders:** Founder (architecture), with Claude
- **Related:** `docs/architecture/01_system_overview.md` (K2, K10, §7), `docs/architecture/02_stack_and_services.md` §1 rows 1–4, §2 traps 1–3, §9 R3/R4/R7; ADR-0003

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
   - Database access from Workers goes through **Hyperdrive** (pooled Postgres) for server commands, and `supabase-js` for RLS-scoped reads.
   - ISR and the data cache use R2-backed OpenNext caches.
5. **Week-1 spike** (exit criteria for accepting this ADR): a skeleton app on Workers with
   - Supabase Auth sign-in;
   - a Server Action writing through Hyperdrive inside an RLS-claims transaction;
   - an ISR marketing page;
   - `after()`;
   - one edge middleware host route.

   The spike also confirms the bundle size with `wrangler deploy --dry-run`. Cloudflare's limits page says 64 MiB uncompressed on both plans, while OpenNext's docs still say 3/10 MiB compressed.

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
