# 02 · Stack and services

*Platform architecture · 8 October 2026 · Status: baseline v1 (proposed, pending founder sign-off) · Owner: founder (architecture) · Reads with: `01_system_overview.md` (containers, quality targets, constraints K1–K10, open issues OI-1–OI-6), `docs/decisions/ADR-0001`–`ADR-0005`*

This document picks a vendor for every capability the platform needs, at zero or near-zero cost, and records the exact event that makes each one paid. `01_system_overview.md` §3.6 sets the rule: **no paid service without a recorded trigger here and an ADR in `docs/decisions/`.**

**How the limits were checked.** Every limit, price and term below was read from the vendor's own pricing, limits or terms page on **8 October 2026** (URLs in §12). Figures marked **[3P]** could not be read from an official page (JavaScript-only page, blocked fetch or no public page) and come from third-party sources; confirm them at signup. Figures marked **[est]** are our own estimates. Nothing here is legal or tax advice; rows that touch tax, classification or money transmission name the decision-register item (D-xx) that Legal or Finance must close.

---

## Contents

1. [Decision summary](#1-decision-summary)
2. [Traps found while checking](#2-traps-found-while-checking)
3. [Deployment topology](#3-deployment-topology)
4. [Environments](#4-environments)
5. [CI/CD pipeline](#5-cicd-pipeline)
6. [Monthly cost model](#6-monthly-cost-model)
7. [Account-setup checklist, in order](#7-account-setup-checklist-in-order)
8. [Startup programmes a solo pre-revenue founder can get](#8-startup-programmes-a-solo-pre-revenue-founder-can-get)
9. [Free-tier risks and mitigations](#9-free-tier-risks-and-mitigations)
10. [Capability comparisons](#10-capability-comparisons)
11. [ADR-worthy decisions](#11-adr-worthy-decisions)
12. [Sources](#12-sources)

---

## 1. Decision summary

"Free" means the vendor's permanent free plan. "Included" means covered by a plan we already pay for (in practice the $5/month Cloudflare Workers Paid plan). Upgrade triggers are written so an ops alert can fire on them (`01` §3.6: alert at 70% of any quota).

| # | Capability | Chosen | Free-tier limits (checked 2026-10-08) | Why | Runner-up | Paid-upgrade trigger and cost |
|---|---|---|---|---|---|---|
| 1 | Web hosting and compute (Next.js) | **Cloudflare Workers + `@opennextjs/cloudflare`** (ADR-0001) | Free: 100,000 requests/day, **10 ms CPU per request**, 128 MB memory, 5 cron triggers, 100 Workers. Paid: $5/month minimum, 10 M requests + 30 M CPU-ms included, then $0.30 per M requests and $0.02 per M CPU-ms; no egress or bandwidth charges | Commercial use allowed on every plan; the same $5 covers web, jobs, queues, Workflows, KV and Hyperdrive; zero egress | Vercel Pro ($20/month per seat; Hobby is non-commercial only) | **Workers Paid $5/month at public launch**, or earlier at the first "exceeded CPU" (error 1102) in preview. Revisit (Vercel Pro $20) only if OpenNext blocks a Next.js feature we need |
| 2 | DNS, CDN, TLS, DDoS | **Cloudflare Free plan** | DNS, CDN, universal TLS, unmetered L3/4 and L7 DDoS protection | Already the hosting vendor; one control plane | Netlify/Vercel built-in CDN | None expected. Cloudflare Pro only if we need managed WAF rulesets (price not checked in this pass) |
| 3 | Domain registrar | **Cloudflare Registrar** | At-cost registration and renewal, no markup | Same account as DNS | Current registrar of `pantheonsai.com` (transfer is optional) | ~$11/year for a .com **[est]** |
| 4 | Edge access gate for `ops.` and previews | **Cloudflare Zero Trust (Access) Free** | Up to 50 users **[3P]**; 24 h log retention **[3P]** | Puts a second, identity-aware gate in front of the ops console and preview URLs at $0 (OI-3) | Google Workspace OAuth restricted to our domain (needs paid Workspace) | 51st staff/reviewer user → pay-as-you-go $7/user/month **[3P]** |
| 5 | Database (system of record) | **Supabase Postgres** (settled; tier plan in ADR-0002) | Free: 500 MB database, shared CPU/500 MB RAM, 5 GB egress, **2 active projects, paused after 1 week of inactivity, no automatic backups**, 1-day log retention | Settled direction (K3); RLS + Auth + Realtime in one service | Neon Free (1 GB/project, 100 CU-hours/project, scale-to-zero after 5 min) + Better Auth | **Pro $25/month at the first signed SOW or before the first pay run** (K9, OI-4), or when DB > 350 MB or egress > 3.5 GB/month, whichever comes first. Pro includes $10 compute credit (Micro, 1 GB). Small compute $15 (net +$5) when app p95 > 500 ms. PITR $100/month per 7 days only when a lab contract requires RPO < 24 h |
| 6 | Authentication | **Supabase Auth** (settled) | Free: 50,000 MAU, social OAuth, basic MFA, custom SMTP, Auth Hooks (custom access token, custom email/SMS). Not on Free: leaked-password protection, auth audit logs beyond 1 hour, SAML SSO | Settled; email link/code + Google + MFA match `01` §3.1 | Better Auth (library; managed on Neon Free up to 60k MAU) | Comes with Pro (row 5): 100k MAU, 7-day auth audit logs. SAML for a lab (OI-2): 50 SSO MAU included on Pro, then $0.015/MAU |
| 7 | Private file storage (CVs, evidence, deliveries) | **Supabase Storage** (settled) | Free: 1 GB, 50 MB max upload, 5 GB cached egress. Pro: 100 GB, 500 GB max upload, 250 GB cached egress | Storage policies sit next to RLS; signed URLs after an RLS-checked query (`01` §7.2) | Cloudflare R2 for everything | Comes with Pro. Move a bucket class to R2 if Storage egress passes 200 GB/month |
| 8 | Object storage for backups, exports, ISR cache, public assets | **Cloudflare R2** | 10 GB-month storage, 1 M Class A and 10 M Class B operations per month free; **egress free** | Off-platform copy of the database (RPO ≤ 24 h, `01` §3.4); zero-egress lab exports | Supabase Storage (egress-metered) | > 10 GB stored → $0.015/GB-month (Standard class) |
| 9 | Transactional email | **Resend** (settled) | Free: 3,000 emails/month, **100/day**, 3 domains, 30-day data retention; inbound emails count against the quota | Settled; React Email templates; inbound parsing | Cloudflare Email Service (Workers Paid: 3,000/month included, then $0.35 per 1,000; still beta) | **Pro $20/month** (50,000/month, no daily cap, $0.90 per extra 1,000) when any day needs > 80 sends or a month > 2,400, expected before the first wind-down notice or pay-statement batch |
| 10 | Inbound support email and helpdesk | **Help Scout Free**, fed by `support@` | 5 users, 1 inbox, 1 Docs site | Shared inbox with assignment and history at $0; help-centre content stays in our MDX (one source for M-16 and in-app help, Q-5.6) | Chatwoot Cloud Free (2 agents, 500 conversations/month) | Second inbox (labs vs practitioners) or 6th user → Standard $25/user/month |
| 11 | Human mailboxes on our domain | **Zoho Mail Forever Free** | Up to 5 users, 1 domain, 5 GB/user, web and mobile apps; **no IMAP/POP/ActiveSync** | Real business tenant at $0 (keeps company mail out of personal accounts) | Google Workspace Business Starter: $7/user/month annual, $8.40 flexible **[3P]** | First staff hire, or when ops staff sign-in should be Google OAuth restricted to our domain (OI-3) → Google Workspace ~$8.40/user/month |
| 12 | Background jobs, outbox relay, schedules | **Postgres outbox + Cloudflare Cron Triggers + Queues + Workflows** (ADR-0003); Supabase `pg_cron` for in-database maintenance | Included in Workers Paid: Queues 1 M operations/month (+$0.40/M), Workflows 500,000 steps/month (+$0.80 per 100k) and 1 GB state, 250 cron triggers. (Workers Free: 10,000 queue ops/day, 3,000 steps/day, 5 crons) | $0 incremental; durable steps, sleeps up to a year, retries; no second vendor | Inngest Free (50,000 executions/month, 5 concurrent steps, 24 h traces; next plan $99/month) | > 1 M queue operations/month → $0.40 per M; > 500k Workflow steps → $0.80 per 100k |
| 13 | Cache and rate limiting | **Workers Rate Limiting binding + Workers KV**; exact per-account counters in Postgres; Supabase Auth's own rate limits | Rate-limit binding: per-location, eventually consistent, 10 s or 60 s periods. KV on Paid: 10 M reads, 1 M writes, 1 GB included | Included; edge abuse control without another vendor | Upstash Redis Free (256 MB, 500k commands/month; PAYG $0.20 per 100k) | Need exact global counters at high request rates → Upstash pay-as-you-go |
| 14 | Bot protection | **Cloudflare Turnstile Free** | Unlimited challenges, up to 20 widgets, 10 hostnames per widget, 7-day analytics | Free for production; Supabase Auth supports a CAPTCHA token on sign-in | hCaptcha (not checked) | None expected (Enterprise only adds ephemeral IDs and branding removal) |
| 15 | Error monitoring | **Sentry Developer (free)** | 1 user, 5k errors, 5 M spans, 5 GB logs, 50 replays (we disable replay), 1 uptime monitor, 1 cron monitor | Best Next.js support; PII scrubbing | Better Stack Free (100,000 exceptions/month in its free bundle) | Second engineer, or > 4k errors/month for two months → Team $26/month (annual billing) |
| 16 | Product analytics and feature flags | **PostHog Cloud Free**, **session replay off**, cookieless or consent-gated, reverse-proxied through our domain; **Cloudflare Web Analytics** (free, cookieless) for marketing pages | 1 M events, 1 M flag requests, 5k recordings (unused), **1 project**, 1-year retention; usage stops at the limit (no surprise bill) | Flags + funnels + events in one tool; replay off satisfies "no session replay on any surface" (`01` §3.3, C9) | Self-hosted PostHog (needs a server); Plausible (paid) | > 800k events/month → apply to PostHog for Startups ($50k credits, see §8), then pay-as-you-go |
| 17 | Uptime checks and status page (S-12) | **Better Stack Free** | 10 monitors and heartbeats, 1 status page, Slack and email alerts | Status page + cron heartbeats (pay-run job) at $0 | OpenStatus Hobby (1 monitor, 10-minute interval, 1 page with 3 components) | Lab SLA or phone on-call needed → responder licence $29/month annual, $34 monthly |
| 18 | Logs | **Cloudflare Workers Logs** + Supabase logs. Audit-relevant facts are **not** logs: they live in Postgres ledgers and Decision Records | Workers Free: 200,000 log events/day, 3-day retention. Paid: 20 M/month included, 7-day retention, +$0.60 per M. **Workers Logs moves to "Cloudflare Observability" pricing on 1 Dec 2026.** Supabase: 1 day (Free), 7 days (Pro) | Included; nothing to wire | Axiom Personal (500 GB/month loading, 25 GB storage, 30-day retention); Better Stack (3 GB, 3 days) | Searchable retention > 7 days needed (SOC 2 evidence) → Axiom Cloud $25/month or Logpush |
| 19 | Secrets management | **Doppler Developer (free)** syncing to Cloudflare Workers and GitHub Actions; `doppler run` locally | Free for 3 users, non-human identities free, 5 config syncs, 3-day activity logs | One source of truth with cheap growth ($8 per extra user) | Infisical Free (5 identities including machines, unlimited projects; open source) | 4th human user → $8/user/month; secret-access audit retention needed (SOC 2) → Team $21/user/month |
| 20 | CI/CD | **GitHub Actions** (private repo, GitHub Free) | 2,000 Linux minutes/month, 500 MB artifact storage, 10 GB cache per repository; self-hosted runners free | Already where the code lives | Cloudflare Workers Builds (not checked) | > 1,800 min/month → tune caching first; overage $0.006/min (Linux 2-core) |
| 21 | Identity verification (E-06) | **Didit** (ADR-0005) | **500 full KYC checks per month, free, permanently** (ID document + liveness + face match + device and IP); then $0.33 per full KYC; à-la-carte ID $0.15, liveness $0.10, face match $0.05 | Only permanent free tier with liveness; no minimums or contracts | Persona Startup Program (500/month free for up to 12 months, then deactivated unless on a paid plan; Essential from $250/month, 12-month term **[3P]**) | > 500 checks/month → $0.33 each, pay-as-you-go |
| 22 | Practitioner payouts (E-33, A-16) | **Stripe Connect (Express)** for US/UK/EEA/CA/CH + **Stripe Global Payouts** for other listed countries + **Wise Business** as gap rail (ADR-0004) | No fixed fee. Connect: $2 per monthly active account + 0.25% + $0.25 per payout. Global Payouts (US sender): $1.50 per payout + 0.25–1.25% cross-border + 1% FX (0.5% between USD/EUR/GBP). Wise Business: one-time $31 setup, transfer fees from 0.23% depending on currency | One vendor for payee onboarding, payout tokens (no raw bank numbers in our DB, `01` §3.3) and 1099s; covers ~90 countries | Trolley (Pay $49/month + Tax $150/month **[3P]**); Deel $49/contractor/month; Remote $29/contractor/month | Variable only (see §6.3). Contractor-of-Record (Deel $325/contractor/month) only where D-02 says classification risk demands it |
| 23 | Tax forms (W-9, W-8BEN, 1099) | **Stripe Connect tax reporting** for US persons; **in-app W-8BEN** (E-33) stored as a signed, hashed document | 1099: $2.99 per form e-filed with the IRS, $1.49 per state e-file, $2.99 per mailed copy | No subscription; W-8BEN is a form we can render in our tokens (E-33 spec) | Trolley Tax module | > 200 treaty-claim W-8BENs/year or any 1042-S obligation → Trolley Tax (Legal/Finance to confirm, D-29) |
| 24 | Lab invoicing and collection (L-22) | **Stripe Invoicing + ACH Direct Debit** (bank wire for large invoices) | ACH Direct Debit 0.8%, capped at $5; cards 2.9% + 30¢; an invoice fee of 0.4% is listed on the pricing page (confirm which invoicing plan applies) | Same Stripe account as payouts | Bank transfer only (manual reconciliation) | Variable only |
| 25 | E-signature | **In-house typed signature** (practitioner agreement, offers, E-17/E-18) + **Documenso Cloud Free** for lab SOW/MSA (L-03) | Documenso Free: 5 documents/month, up to 10 recipients per document | Renders our own HTML; the signature is a Decision Record with a hash of the exact text (C19); answers the E-18 open question | DocuSeal (AGPL, self-host free; cloud Pro $20/user/month); Dropbox Sign API (from $75/month) | > 5 lab documents/month → Documenso Teams $40/month (annual) or self-hosted DocuSeal |
| 26 | Scheduling (M-43 scoping calls, E-13 "book a person") | **Cal.com Free** | Individuals: unlimited event types and calendars | Free, embeddable, API | Google Calendar appointment schedules (needs Workspace) | Round-robin across several staff → Teams $12/user/month |
| 27 | CMS (marketing, guides, help, research) | **MDX in the repository** | n/a | Versioned, reviewable, Claude-editable, $0; Ledger figures come from the database, never the CMS (C6) | Payload (MIT, runs inside the Next.js app on our Postgres); Sanity Free (20 seats, 2 **public** datasets) | A non-developer editor joins → Payload inside the same app ($0) |
| 28 | Search (brief board, help, ops queues) | **Postgres full-text search** (`tsvector` + GIN, `pg_trgm`) | n/a | No new vendor; respects RLS | Meilisearch Cloud (14-day trial, then from $20/month; self-host free) | > 200k searchable documents or typo-tolerant faceting needed → Meilisearch Cloud ~$30/month |
| 29 | LLM (labelled AI assist: CV import E-02, staff summaries A-03, support answers E-53) | **Anthropic API**, Claude Opus 5.5 (`claude-opus-5-5`) by default | No free tier. Opus 5.5 $4 input / $20 output per M tokens, cache reads $0.20; Sonnet 5.5 $2/$10; Haiku 5.5 $0.10/$0.50 (prompts ≤ 100k tokens); Message Batches at 50% | Strong document input for CV parsing; never decides (C8) | Claude on Amazon Bedrock paid with AWS Activate credits (§8; confirm credits cover Anthropic models) | Spend > $50/month → per-route evals, prompt caching and Batches; model per route is the founder's call after an eval |
| 30 | Video/voice screening (E-13, v1) | **LiveKit Cloud Build (free)** | 5,000 WebRTC minutes, 1,000 agent-session minutes, 100 concurrent connections, 50 GB downstream | Open-source stack, so it can be self-hosted later | Daily (pricing page did not render; not checked); Jitsi | > 4,000 minutes/month → Ship $50/month (150,000 WebRTC minutes) |
| 31 | Timestamp anchor for the daily DR chain root (`01` §3.2) | **FreeTSA.org** (RFC 3161) **+ OpenTimestamps** calendars | Both free; OpenTimestamps needs no registration or API key | Two independent anchors at $0 | Commercial TSA | A lab requires a qualified (eIDAS) timestamp → paid trust service provider |
| 32 | SOC 2 tooling (M-32, D-14) | **Comp AI open source** (AGPL), self-hosted only when needed; M-32 says "SOC 2: not started" until true | Free (self-host) | Policies and control tracking without a subscription | Vanta / Drata / Comp AI cloud (quote-only, no public price) | First lab that requires a SOC 2 report → platform + auditor quotes, ADR |
| 33 | Legal templates | **Common Paper** standards (CC BY 4.0: mutual NDA, cloud service agreement, DPA) for the lab side; **Termly Free** for cookie banner basics; practitioner agreement (S-15, C19) drafted with a lawyer | Free | Lawyer-maintained, free to adapt | Generators only (not enough for C19/C20) | Lawyer review of S-13–S-16 before launch (quote) |
| 34 | Deferred (v1+) | Background checks (E-10): client-paid per check; SMS (S-29): pay-per-use vendor, never for authentication; web push: free | — | Not MVP | — | Chosen by ADR when the v1 page is scheduled |

---

## 2. Traps found while checking

1. **Vercel Hobby forbids commercial use.** "Hobby teams are restricted to non-commercial personal use only", and taking payment or "advertising the sale of a product or service" counts as commercial (Vercel fair-use guidelines, updated 14 Sep 2026). Pantheons AI is commercial from its first page, so Vercel means Pro at $20/seat/month from day one.
2. **Cloudflare Workers Free gives 10 ms CPU per request.** Cloudflare's own docs put typical server-rendering and auth Workers at 10–20 ms. Next.js SSR on the free plan will intermittently fail with error 1102. The $5 Paid plan is the real launch cost.
3. **OpenNext's docs disagree with Cloudflare's.** The OpenNext page still says Workers are capped at 3 MiB (Free) and 10 MiB (Paid) compressed. Cloudflare's limits page now says 64 MiB uncompressed on both plans and no compressed limit. Cloudflare is authoritative; verify with `wrangler deploy --dry-run` in the first spike. OpenNext also does **not yet support Node.js middleware** (Next.js 15.2+). Keep middleware on the edge runtime and limited to host routing and cheap redirects (`01` §7.2 already says this).
4. **Supabase Free pauses after one week of inactivity, has no automatic backups and allows 2 active projects.** Free also keeps auth audit logs for 1 hour and has no leaked-password protection. Its built-in SMTP sends **2 emails per hour** and is "not meant for production". Custom SMTP (Resend) starts at a 30/hour limit that we must raise.
5. **Resend Free has a 100-per-day cap** as well as the 3,000/month quota, and inbound mail counts against it. A wind-down notice to a panel of 150 practitioners would fail on Free.
6. **Stripe Connect cross-border payouts are self-serve only among the US, UK, EEA, Canada and Switzerland.** Everywhere else needs Global Payouts. On 8 Oct 2026 its destination list did **not** include Nigeria, Pakistan, Bangladesh, Brazil, Vietnam, Ghana, Japan or South Korea (Argentina, Colombia and Egypt were added in March 2026 per Stripe's changelog). Those countries need Wise or another rail. M-13 eligibility must read the rail table, not hard-code countries (K5).
7. **Persona's "500 free" is now a startup programme, not a permanent plan.** Access lasts up to 12 months, then the account is deactivated unless it moves to a paid plan (Essential reported from $250/month on a 12-month term **[3P]**).
8. **Inngest's next plan after Free is $99/month.** That cliff is why jobs live in Cloudflare (ADR-0003).
9. **PostHog Free allows one project.** Preview and production share it, separated by an `environment` property. Analytics must never be the source of any published figure: Ledger numbers come from Postgres (C6).
10. **Netlify Free is 300 credits/month, and each production deploy costs 15 credits.** That is about 20 production deploys a month before bandwidth, which is too tight for continuous deployment.
11. **Render Free web services spin down after 15 minutes idle** (about a minute to wake), and Free Render Postgres expires after 30 days. **Fly.io has no free tier** for new organisations, only a 2-hour/7-day trial.
12. **Better Stack labels its free plan "Free for personal projects".** We found no non-commercial clause in its terms (checked 8 Oct 2026). Treat it as a risk and keep OpenStatus as the fallback.
13. **Cloudflare billing changes mid-flight.** Workflows step and storage billing started on 10 Aug 2026, and Workers Logs moves to new Observability pricing on 1 Dec 2026. Re-check both in December.
14. **Startup credits expire.** Cloudflare (1 year **[3P]**), Microsoft (reports of 90-day validity on the first $1,000 **[3P]**) and PostHog (12 months). Nothing in the architecture depends on credits.

---

## 3. Deployment topology

### 3.1 Production topology

```mermaid
flowchart LR
  subgraph users["Users"]
    V["Visitors"]
    P["Practitioners and Referees"]
    L["Lab users and lab pipelines"]
    S["Ops staff and external reviewers"]
  end

  subgraph cf["Cloudflare account · Workers Paid $5/month"]
    DNS["DNS + Registrar<br/>pantheonsai.com"]
    EDGE["CDN · TLS · DDoS<br/>Turnstile · Web Analytics"]
    ZT["Zero Trust Access<br/>gate for ops. and previews"]
    WEB["Worker: pantheons-web<br/>Next.js via OpenNext<br/>marketing · app · labs · ops · /api"]
    JOB["Worker: pantheons-jobs<br/>cron · queue consumers · Workflows"]
    Q["Queues<br/>domain-events · email · webhooks"]
    WF["Workflows<br/>pay run · wind-down · exports"]
    KV["KV + rate-limit binding"]
    HD["Hyperdrive<br/>pooled Postgres from Workers"]
    R2[("R2<br/>DB backups · exports<br/>ISR cache · public assets")]
  end

  subgraph supa["Supabase · prod project · Pro from first pay run"]
    PG[("Postgres<br/>schemas per module · RLS<br/>ledgers · outbox · DR chain")]
    AUTH["Auth<br/>email link and code · Google · MFA"]
    STO[("Storage<br/>private buckets")]
    RT["Realtime"]
    CRON["pg_cron<br/>in-DB maintenance"]
  end

  subgraph saas["Third-party services"]
    RS["Resend<br/>email out and in"]
    DD["Didit<br/>identity verification"]
    ST["Stripe<br/>Connect · Global Payouts · Invoicing"]
    WI["Wise Business<br/>gap payout rail"]
    AN["Anthropic API"]
    PH["PostHog<br/>no replay"]
    SE["Sentry"]
    BS["Better Stack<br/>uptime · status page"]
    LK["LiveKit Cloud · v1"]
    TSA["FreeTSA + OpenTimestamps"]
    OTH["Cal.com · Documenso<br/>Help Scout · Zoho Mail"]
  end

  V --> DNS
  P --> DNS
  L --> DNS
  S --> DNS
  DNS --> EDGE
  EDGE --> WEB
  EDGE -->|"ops. host and previews"| ZT
  ZT --> WEB

  WEB -->|"SQL in actor-bound transactions"| HD
  HD --> PG
  WEB -->|"session, JWT"| AUTH
  WEB -->|"signed URLs"| STO
  P -.->|"subscribe"| RT
  WEB --> KV
  WEB -->|"enqueue"| Q
  WEB --> R2

  JOB -->|"cron: relay outbox every minute"| HD
  JOB --> Q
  Q --> JOB
  JOB --> WF
  WF -->|"signed calls to /api/jobs"| WEB
  JOB -->|"nightly pg_dump"| R2
  JOB -->|"daily DR root"| TSA

  WEB --> RS
  RS -->|"inbound and event webhooks"| WEB
  WEB <-->|"sessions, webhooks"| DD
  WEB <-->|"payouts, invoices, webhooks"| ST
  WEB <-->|"batch payouts"| WI
  WEB --> AN
  WEB --> PH
  WEB --> SE
  BS -->|"checks and heartbeats"| WEB
  WEB <--> LK
  WEB --> OTH
```

**Hosts.** One Worker (`pantheons-web`) serves `pantheonsai.com`, `app.`, `labs.` and `ops.` through custom domains; Next.js host routing picks the shell (`01` §2.1). `status.pantheonsai.com` is a CNAME to the Better Stack status page. Email: MX for `pantheonsai.com` goes to Zoho (human mailboxes). Resend sends from `mail.pantheonsai.com` (SPF/DKIM/DMARC on that subdomain) and receives inbound replies on `in.pantheonsai.com`, so the two never compete for the apex MX.

**Database access from Workers.** Two paths, both through RLS:
- Browser reads and Realtime use `supabase-js` with the user's JWT (PostgREST and Realtime).
- Server commands use `postgres.js` through **Hyperdrive** (Cloudflare docs recommend the Supabase *direct* connection string; Supabase's direct connection is IPv6. Verify reachability in the first spike, or fall back to the Supavisor session pooler). Each command opens a transaction that sets `role authenticated` and the request's JWT claims before running module code (`01` §8 command path).

**Region.** Supabase project in `us-east-1` and Workers Smart Placement near it **[assumption]**: the first labs and the contracting entity are expected to be US-based (D-02). GDPR transfer terms and per-category retention (D-08) are Legal's call; the topology does not change if the region does.

### 3.2 Jobs and events (detail of ADR-0003)

```mermaid
flowchart TB
  CMD["Module command<br/>in one Postgres transaction"] -->|"INSERT state + DR + outbox row"| OB[("platform.outbox_events<br/>id · aggregate · seq · payload · created_at")]
  CR["Cron Trigger · every minute"] --> RL["Relay in pantheons-jobs<br/>SELECT ... FOR UPDATE SKIP LOCKED<br/>ordered per aggregate"]
  RL --> OB
  RL -->|"send batch"| QE["Queue: domain-events"]
  QE --> CON["Queue consumer<br/>idempotent via platform.consumer_receipts"]
  CON -->|"short work"| API["POST /api/jobs/:job<br/>signed token · system actor"]
  CON -->|"long or multi-step work"| WFL["Workflow instance<br/>step.do · step.sleep · retries"]
  WFL --> API
  API --> MOD["Module commands<br/>never raw SQL"]
  QE -->|"after max retries"| DLQ["Dead-letter queue<br/>alert to Better Stack and Sentry"]
  RL -->|"marks relayed_at"| OB
```

- The relay is the only reader of the outbox. Consumers record the event ID in a per-consumer `platform.consumer_receipts` table, so re-delivery is harmless (`01` §8 event path).
- Workflows handle anything with waits or many steps: the pay run (A-16), wind-down schedules (A-10), dataset exports, Ledger freezes. A Workflow calls back into the monolith through `/api/jobs/:job`, so all domain logic stays in the Next.js deployable (`01` §7.2).
- **Pay-run safety (C5).** A Better Stack heartbeat expects the pay-run Workflow to report by 10:00 on pay day. A missed heartbeat pages the founder, and the manual runbook (`33`) still sends the same day.

---

## 4. Environments

| | Local | Preview (per pull request) | Production |
|---|---|---|---|
| Purpose | Build and test | Review a branch in a real browser | Real users |
| Web runtime | `next dev`; `opennextjs-cloudflare preview` (workerd) before pushing | Preview version of the `pantheons-web-preview` Worker (Workers preview URL per upload, **verify alias support in the spike**) | `pantheons-web` and `pantheons-jobs` on custom domains |
| Database | `supabase start` (Docker: Postgres, Auth, Storage, Realtime, Inbucket mail catcher) | Shared Supabase **staging** project (second free project). Migrations reach staging **only from `main`**; a PR with migrations is tested on an ephemeral CI database instead | Supabase **prod** project (Pro from the first pay run) |
| Seed data | Deterministic seed script with fictional people (never real names, CVs or IDs) | Same seed, reset weekly | Real data only |
| Email | Inbucket (local) | Resend test mode: allowlisted staff recipients only | Resend live |
| Identity verification | Didit sandbox | Didit sandbox | Didit live |
| Payments | Stripe test mode + `stripe listen` | Stripe test mode | Stripe live |
| Analytics / errors | PostHog off; Sentry off | PostHog `environment=preview`; Sentry `environment=preview` | `environment=production` |
| Access | Developer machine | **Cloudflare Access** (staff and reviewers only); `noindex` | Public hosts; `ops.` behind Access + Supabase MFA |
| Secrets | `doppler run --config dev` | Doppler `preview` config synced to the preview Worker and GitHub environment | Doppler `prd` config synced to production Workers and the GitHub `production` environment (required reviewer: founder) |
| Jobs | Workflows and Queues run locally in `wrangler dev`; cron fired by hand | Preview jobs Worker with crons **disabled** (5 crons max on Free, and no duplicate pay runs) | Production crons enabled |

The staging project may pause after a week without use. That is acceptable: restore it from the dashboard. Production never relies on a keep-alive (§9).

---

## 5. CI/CD pipeline

```mermaid
flowchart LR
  subgraph pr["Pull request · GitHub Actions"]
    A1["Install<br/>pnpm with cache"] --> A2["Lint · typecheck<br/>banned-word lint · secret scan"]
    A2 --> A3["Unit tests"]
    A3 --> A4["supabase start in CI<br/>apply migrations<br/>RLS linter + RLS tests"]
    A4 --> A5["Integration tests<br/>outbox · ledgers · DR chain"]
    A5 --> A6["Build with OpenNext<br/>size check"]
    A6 --> A7["Upload preview version<br/>comment URL on PR"]
    A7 --> A8["Playwright smoke<br/>JS-off checks on MVP pages"]
  end

  subgraph main["Merge to main · production pipeline"]
    B1["Migrations to staging<br/>supabase db push"] --> B2["Smoke on staging"]
    B2 --> B3{"Founder approval<br/>GitHub environment: production"}
    B3 --> B4["Nightly-style backup<br/>pg_dump to R2"]
    B4 --> B5["Migrations to prod<br/>expand then contract"]
    B5 --> B6["wrangler deploy<br/>web + jobs"]
    B6 --> B7["Post-deploy smoke<br/>Sentry release · Better Stack check"]
  end

  A8 -->|"all checks green, review"| B1
  B7 -->|"failure"| RB["wrangler rollback for code<br/>forward-fix migration for schema"]
```

Rules:
- `main` is production (CLAUDE.md). Branch protection requires every PR check.
- **Migrations are expand-then-contract** so the previous Worker version keeps working after the schema changes, and `wrangler rollback` is always safe. Migrations that touch ledger tables can only add; `UPDATE`/`DELETE` grants on ledgers are never issued (`01` AP3, CLAUDE.md rule 2).
- **Minute budget:** about 8 minutes per PR run × 150 runs + 6 minutes × 60 deploys ≈ 1,560 of the 2,000 free minutes **[est]**. Levers: path filters (docs-only changes skip tests), `concurrency: cancel-in-progress`, dependency and Playwright browser caching.
- Sentry source maps upload on deploy; Doppler syncs secrets, so no secret is ever pasted into a workflow file.

---

## 6. Monthly cost model

### 6.1 Assumptions [est]

| Driver | 0 (build) | 100 | 1,000 | 10,000 |
|---|---|---|---|---|
| Registered practitioners | 0 | 100 | 1,000 | 10,000 |
| Active in the month | 0 | 60 | 400 | 3,000 |
| Paid in the month | 0 | 40 | 300 | 2,000 |
| New applicants per month | 0 | 100 | 400 | 3,000 |
| Labs / staff seats | 0 / 1 | 1 / 1 | 5 / 3 | 20 / 8 |
| Worker requests | < 3k/day | ~170k/month | ~1.1 M/month | ~8 M/month (avg 15 ms CPU) |
| Emails per month | ~0 | ~1,100 | ~10,600 | ~89,000 |
| Database size | < 50 MB | < 200 MB | ~1.5 GB | ~15 GB |
| PostHog events (app only; marketing uses Cloudflare Web Analytics) | ~0 | ~20k | ~150k | ~1 M |
| LLM per applicant (Opus 5.5) | — | CV import ~$0.08 + staff summary ~$0.08 | same | same |
| LLM per support answer | — | ~$0.05 (50/month) | 200/month | 1,500/month |

LLM unit costs come from the Opus 5.5 rates in row 29. A CV import is about 6.5k input tokens plus 2.5k output and thinking tokens: 6.5k × $4/M + 2.5k × $20/M ≈ $0.076.

### 6.2 Infrastructure and services (USD per month)

| Line | 0 (build) | 100 | 1,000 | 10,000 |
|---|---|---|---|---|
| Cloudflare Workers (web, jobs, Queues, Workflows, KV, Hyperdrive) | 0 (Free) | 5.00 | 5.00 | ~7.00 (CPU over 30 M ms) |
| Cloudflare DNS, CDN, Turnstile, Web Analytics, Zero Trust | 0 | 0 | 0 | 0 |
| Cloudflare R2 (backups, exports) | 0 | 0 | ~0.05 | ~3.00 |
| Supabase | 0 (Free) | 25.00 (Pro: pay runs exist) | 25.00–30.00 (Micro or Small) | ~76.00 (Pro + Medium compute $60 − $10 credit + disk) |
| Resend | 0 | 0 (watch the 100/day cap) | 20.00 (Pro) | ~55.00 (Pro + 39k × $0.90/1k) |
| Didit | 0 | 0 | 0 | ~231.00 (1,200 checks − 500 free) × $0.33 |
| Anthropic API (Opus 5.5) | 0 | ~18.50 | ~74.00 | ~555.00 |
| PostHog | 0 | 0 | 0 | 0 (at the free limit; startup credits after) |
| Sentry | 0 | 0 | 0 | 26.00 (Team) |
| Better Stack | 0 | 0 | 0 | 34.00 (responder, monthly) |
| Doppler | 0 | 0 | 0 | 8.00 (4th user) |
| Help Scout | 0 | 0 | 0 | ~75.00 (3 × Standard) |
| Human mailboxes | 0 (Zoho) | 0 (Zoho) | ~25.20 (Google Workspace × 3, if adopted at first hire **[3P]**) | ~67.20 (× 8) |
| LiveKit (E-13, v1) | 0 | 0 | 0 | 50.00 (Ship) |
| Documenso | 0 | 0 | 0 | 40.00 (Teams, annual) |
| GitHub Actions | 0 | 0 | 0 | ~6.00 (overage) |
| Domain (amortised) | ~0.92 | ~0.92 | ~0.92 | ~0.92 |
| **Total** | **~$0.92** | **~$49** | **~$150–155** | **~$1,235** |
| Total without LLM | ~$0.92 | ~$31 | ~$76–81 | ~$680 |

How to read it:
- **At public launch (applications open, no SOW signed, no pay run yet): about $6/month**, which is Workers Paid $5 plus the domain. Supabase stays Free with nightly R2 backups until the first signed SOW or pay run.
- **From the first paid engagement: about $31/month** ($5 + $25 + domain), plus Anthropic usage if the AI-assist features are switched on (~$18 at 100 practitioners).
- At 10,000 practitioners, **two lines are per-applicant variable costs**: LLM (~$555) and identity checks (~$231). Both scale with applicants, not with revenue. The LLM line falls substantially if the founder moves routes to Sonnet 5.5 or Haiku 5.5 after an eval, or uses Batches (50%) for the asynchronous CV and summary jobs. That is a quality decision, not an infrastructure one.

### 6.3 Payment pass-through costs (not infrastructure; paid from gross margin)

Per practitioner paid **$1,200 in a month in two payouts** (bi-weekly; weekly doubles the fixed parts; D-25):

| Rail (destination) | Fees | Per $1,200 | Share |
|---|---|---|---|
| Stripe Connect, domestic US | $2 active account + 2 × ($0.25 + 0.25%) | $5.50 | 0.46% |
| Stripe Connect, US platform to UK/EEA/CA/CH | as above + cross-border fee from 0.25% of volume + FX conversion | ≥ $8.50 | ≥ 0.71% + FX |
| Stripe Global Payouts, India (0.75% cross-border) | 2 × $1.50 + 0.75% + 1% FX | $24.00 | 2.0% |
| Stripe Global Payouts, Philippines (1.00%) | 2 × $1.50 + 1.00% + 1% FX | $27.00 | 2.25% |
| Wise Business (gap countries) | per-currency fee from 0.23%, plus fixed fee per payment | check per currency | — |

Plus **1099-NEC**: $2.99 (IRS) + $1.49 (state) per US practitioner per year. Labs paying by ACH: 0.8% capped at $5 per invoice. Cross-border fees are a material margin item for Asia, Africa and LatAm practitioners. Finance should set the payout cadence and minimum payout (D-25, D-29) with this table in hand, and publish the method on M-10 (no "up to").

---

## 7. Account-setup checklist, in order

Needs: **Card** = payment card required; **Entity** = a registered business (and EIN) required; **Domain** = DNS records on `pantheonsai.com` required. Turn on 2FA (TOTP or passkey) on every account as it is created, and record the account in the subprocessor list (S-18).

### Phase 0: no entity, no spend (build phase)

| # | Account | Card | Entity | Domain | What to do |
|---|---|---|---|---|---|
| 1 | GitHub (private repo, branch protection on `main`) | No | No | No | Enable secret scanning and Dependabot |
| 2 | Cloudflare (Free plan) | No | No | Yes | Add the zone, move nameservers, optionally transfer the domain to Cloudflare Registrar (at cost). Create R2 bucket `pantheons-backups` (R2 activation may ask for a card even within the free allowance **[assumption]**) |
| 3 | Zoho Mail Forever Free | No | No | Yes (MX, SPF, DKIM) | Mailboxes: `founder@`; aliases `support@`, `security@` (S-21), `press@`, `privacy@` |
| 4 | Doppler Developer | No | No | No | Project `pantheons` with configs `dev`, `preview`, `prd` |
| 5 | Supabase (Free) | No | No | No | Projects `pantheons-staging` and `pantheons-prod` in `us-east-1` **[assumption]**; enable MFA (TOTP); wire custom SMTP to Resend once step 6 is done |
| 6 | Resend (Free) | No | No | Yes (subdomain `mail.` and `in.`) | Verify domain; DMARC `p=quarantine` after a clean week |
| 7 | Sentry (Developer) | No | No | No | Turn on server-side PII scrubbing; **session replay disabled** |
| 8 | PostHog Cloud (Free) | No | No | Yes (reverse-proxy subdomain) | Disable session recording and autocapture in the workspace routes; set billing limits |
| 9 | Better Stack (Free) | No | No | Yes (`status.` CNAME) | Monitors for each host; heartbeat for the pay-run Workflow |
| 10 | Didit (Free) | No | No | No | Sandbox first; confirm biometric retention settings and DPA for D-08/D-43 before live |
| 11 | Cal.com, Help Scout, Documenso (Free) | No | No | Help Scout forwarding from `support@` | Event types for M-43 scoping calls |
| 12 | Cloudflare Zero Trust (Free) | No [3P] | No | Yes | Access application for `ops.` and preview hosts; allow staff emails only |

### Phase 1: entity and first spend (before public launch)

| # | Account | Card | Entity | Domain | What to do |
|---|---|---|---|---|---|
| 13 | **Business entity** (D-02). If Delaware: Stripe Atlas, $500 one-time (includes state fees and first-year registered agent; refunded if $5,000 is deposited in Stripe Treasury within 90 days; registered agent renews yearly after year 1) | Yes | — | No | Produces the EIN needed by Stripe, Wise and most vendor contracts |
| 14 | Business bank account | No | Yes | No | Holds the payout float; pay runs are funded from it |
| 15 | Cloudflare **Workers Paid** ($5/month) | Yes | No | No | At public launch (§1 row 1) |
| 16 | Stripe (live) | No (fees netted) | Yes | Yes (statement descriptor, support URL) | Enable Connect (Express, platform pricing), request **Global Payouts** access, enable Invoicing and ACH Direct Debit, enable 1099 tax reporting |
| 17 | Wise Business | Yes ($31 setup) | Yes | No | Only when the first practitioner in a Stripe-gap country is engaged |
| 18 | Anthropic API (Console) | Yes (prepaid credits) | No (business email preferred) | No | Set a monthly spend limit; confirm the no-training terms for D-43 (C15) |
| 19 | Startup programmes (§8) | Varies | Usually yes | Usually yes (website, business email) | Apply in the order in §8 |

### Phase 2: first paid engagement

| # | Account | Card | Entity | Domain | What to do |
|---|---|---|---|---|---|
| 20 | Supabase **Pro** ($25/month) on `pantheons-prod` | Yes | No | No | At the first signed SOW or before the first pay run; turn on leaked-password protection; keep the nightly R2 dumps anyway |
| 21 | Resend **Pro** ($20/month) | Yes | No | No | Before the first wind-down or pay-statement batch exceeding 80/day |

---

## 8. Startup programmes a solo pre-revenue founder can get

Ranked by value for this stack and by how realistic approval is. Credits are a bonus; nothing in the design depends on them.

| Programme | Realistic for us? | What it gives | Conditions (source) | How to apply |
|---|---|---|---|---|
| **PostHog for Startups** | **Yes** | $50,000 PostHog credits for 12 months + ~$12k partner perks | < 2 years old and < $5 M raised (official page) | Create the PostHog account, then the 2-minute form at posthog.com/startups |
| **Stripe Atlas perks** | **Yes**, if Atlas is used for the entity | $2,500 Stripe product credits for the first year + "over $50,000" in partner discounts | Incorporate through Atlas ($500) (official page) | Part of Atlas onboarding |
| **AWS Activate Founders** | **Yes** | $1,000 credits, up to $5,000 for selected companies **[3P: AWS pages disagree]** | Self-funded, pre-Series B, founded < 10 years, AWS account on a paid tier plan | Builder ID → Activate Founders form; 5–10 business days. Useful for Claude on Bedrock (confirm coverage) and SES as an email fallback |
| **Didit** | Already free | 500 KYC/month permanently | None | — |
| **Google for Startups Cloud, Start tier** | Probably | Up to $2,000 over 1 year **[3P]** | Not equity-funded yet, founded within 24 months, MVP and business model **[3P]** | cloud.google.com/startup; little use in this stack |
| **Microsoft for Startups (Founders Hub)** | Probably | Self-service up to $5,000 Azure credits **[3P]**; first $1,000 reported valid 90 days **[3P]** | Idea stage accepted **[3P]** | Low value for this stack; skip unless a need appears |
| **Cloudflare for Startups** | Maybe | Bootstrapped tier $5k–$10k **[3P, sources conflict]**; larger tiers need an affiliated investor; 1-year expiry; R2 credit capped **[3P]** | Website, business email, LinkedIn **[3P]** | cloudflare.com/startups. At ~$5–7/month Cloudflare spend, low priority |
| **Persona Startup Program** | Yes, as an IDV fallback | 500 verifications/month for up to 12 months | Eligibility terms apply; deactivated after 12 months unless paid **[3P]** | Only if Didit fails our evaluation (ADR-0005) |
| **Neon for Startups** | Not needed | Up to $100k credits (official pricing page) | Early-stage | Only if ADR-0002 is reversed |
| **Anthropic for Startups** | **Not now** | API credits and priority rate limits | Official page: available through Anthropic's VC partners | Revisit after joining an accelerator or raising |
| **Sentry for Startups** | Unknown | Not verified (page did not render) | — | Check sentry.io/for/startups when Team is needed |

---

## 9. Free-tier risks and mitigations

| # | Risk | Likelihood / impact | Mitigation |
|---|---|---|---|
| R1 | **Supabase Free project pauses** after 1 week of inactivity | Low in production once users exist; certain for staging | **No keep-alive pinger.** Supabase's Terms and Acceptable Use Policy (read 8 Oct 2026) contain no clause that forbids one, but the Terms reserve the right to apply "usage caps, or throttling mechanisms" and to suspend accounts. A keep-alive is an attempt to defeat a stated plan limit, which is the sort of thing fair-use clauses target. Production moves to Pro before money is owed (ADR-0002); staging may pause and is restored by hand |
| R2 | **No backups on Supabase Free**; ledgers are irreplaceable | Low / catastrophic | Nightly `pg_dump` (custom format, encrypted with an age key held offline) to R2 from day one, 30 daily + 12 monthly copies; monthly restore test into a scratch project (`01` §3.4 RPO ≤ 24 h). Kept after the move to Pro as an off-platform copy |
| R3 | **Workers Free CPU cap (10 ms)** breaks SSR | High / medium | Workers Paid ($5) at launch; preview runs on Paid too, since Paid is account-wide |
| R4 | **OpenNext gap** (Node middleware unsupported; adapter community-maintained) | Medium / medium | Edge middleware only; week-1 spike deploys a skeleton with auth, Server Actions, ISR and `after()`; exit path to Vercel Pro ($20/month) needs no code changes beyond the adapter (ADR-0001) |
| R5 | **Resend 100/day cap** drops a batch of notices | Medium / high (C2/C5 notices are commitments) | Communications module queues sends with a per-day budget and alerts at 70; Resend Pro before the first engagement with > 60 practitioners |
| R6 | **Vendor changes a free tier** (Didit, PostHog, Better Stack, Doppler) | Medium / low–medium | Every vendor sits behind a port (`01` AP10); runner-ups in §1 are pre-chosen; quotas are metered and alert at 70% |
| R7 | **Concentration on Cloudflare** (DNS, hosting, jobs, R2, Access) | Low / high | Portable building blocks: Next.js, a Postgres outbox, S3-compatible R2, standard cron. Documented exit: Vercel Pro + Inngest + S3. Domain registrar lock and Cloudflare account 2FA with hardware key |
| R8 | **Payout gaps in Stripe's country list** | High for Africa and South Asia / medium | Rail table per country is data (K5); Wise Business gap rail; M-13 shows the rail and fees per country from that table |
| R9 | **Money transmission and tax exposure** | Low / high | We pay our own contractors from our own account (not holding third-party funds). W-8BEN collection, 1042-S and treaty questions go to Legal/Finance (D-29) before the first non-US payout |
| R10 | **Free plans lack DPAs or retention controls** needed for C15 / D-08 | Medium / medium | D-43 vendor review before go-live: DPA, subprocessor list, retention and no-training terms for Supabase, Resend, Didit, Anthropic, PostHog, Sentry, LiveKit; S-18 lists each one |
| R11 | **Analytics drift into surveillance** (C9) | Low / high | PostHog replay off at project level, autocapture off on `/w/*`, no keystroke or input capture; CSP blocks third-party scripts; quarterly check in A-27 |
| R12 | **Single-user free plans** (Sentry Developer, Zoho 5 users, Help Scout 5 users) | Certain on first hire / low | Triggers in §1 rows 10, 11 and 15; the cost is already in §6 |
| R13 | **Credit expiry** creates a surprise bill | Medium / low | Calendar reminder 30 days before each expiry; billing limits wherever offered (PostHog, Anthropic, Cloudflare notifications) |
| R14 | **Cloudflare pricing changes** (Workers Logs on 1 Dec 2026; Workflows step billing since 10 Aug 2026) | Certain / low | Re-check in December; Workflows usage stays far below the 500k included steps at all four sizes in §6 |
| R15 | **Hyperdrive to Supabase over IPv6** may not connect | Medium / medium | Spike in week 1; fallback is the Supavisor session pooler (IPv4) or Supabase's IPv4 add-on (price not checked) |

---

## 10. Capability comparisons

Short matrices for the choices in §1. Prices are monthly unless stated.

### 10.1 Hosting for Next.js

| Option | Free tier usable commercially? | Cost at launch | Notes |
|---|---|---|---|
| **Cloudflare Workers + OpenNext** | Yes, but 10 ms CPU | **$5** | Zero egress; Queues/Workflows/KV included; Node middleware unsupported |
| Vercel | **No** (Hobby is non-commercial) | $20/seat (Pro, includes $20 usage credit) | First-class Next.js; usage-priced CPU, data transfer and invocations above Pro inclusions |
| Netlify | Yes (no non-commercial clause found) | $0 → $9 (Personal, 1,000 credits) → $20 (Pro, 3,000 credits) | Credits: 15 per production deploy, 20 per GB bandwidth |
| Render / Fly.io | Render Free spins down after 15 min; Fly has no free tier | Render from $7/instance; Fly usage-based | Long-running Node server; cold starts on Render Free |

### 10.2 Database, auth, storage

| Option | Free tier | Paid entry | Notes |
|---|---|---|---|
| **Supabase** | 500 MB, 2 projects, pauses after 7 days, no backups | Pro $25 (8 GB, daily backups 7 days, no pausing) | Settled; RLS-first; Auth + Storage + Realtime included |
| Neon + Better Auth | 1 GB/project, 100 projects, 100 CU-hours/project, managed Better Auth to 60k MAU, 6-hour restore window | Launch: usage-based ($0.106/CU-hour, $0.35/GB-month) | Branching per PR; would need our own Realtime and storage |

### 10.3 Transactional email

| Option | Free | Paid entry | Notes |
|---|---|---|---|
| **Resend** | 3,000/month, 100/day | Pro $20 / 50k | Settled; inbound parsing; React Email |
| Cloudflare Email Service | Send to verified addresses only | Included in Workers Paid: 3,000/month, then $0.35/1k | Beta; cheapest at volume; revisit at 10,000 practitioners |
| Postmark | 100/month (testing) | Basic $15 / 10k | Strong deliverability |
| Amazon SES | Free-tier terms not captured | $0.10 / 1,000 | Cheapest; more setup |
| Brevo | 300/day | — | Marketing-oriented |

### 10.4 Background jobs

| Option | Free | Next step | Notes |
|---|---|---|---|
| **Cloudflare Queues + Workflows + Cron** | 10k queue ops/day, 3,000 steps/day, 5 crons on Free | Included in Workers Paid ($5) | Same runtime as the app; durable sleeps; no extra vendor |
| Inngest | 50k executions, 5 concurrent steps | $99 | Excellent DX; price cliff |
| Trigger.dev | $5 usage credit, 20 concurrent runs, 10 schedules, 1-day logs | $10 (Hobby) | Good for long-running tasks |
| Upstash QStash | 1,000 messages/day | $1 per 100k messages | HTTP push only; no durable steps |
| Supabase `pg_cron` + Queues (pgmq) | Included | — | Used for in-database maintenance only; external calls stay out of the database |

### 10.5 Identity verification

| Option | Free | Per check after | Minimum |
|---|---|---|---|
| **Didit** | 500/month, permanent | $0.33 full KYC | None |
| Persona | 500/month for ≤ 12 months (startup programme) | $1.00 **[3P]** | Essential from $250/month **[3P]** |
| Stripe Identity | First 50 | $1.50 | None |
| Veriff | 15-day trial | $0.80 | $49/month |
| Sumsub | 14-day trial, 50 checks | $1.35 | $149/month |

### 10.6 Contractor payouts

| Option | Coverage | Cost | Tax forms |
|---|---|---|---|
| **Stripe Connect (Express)** | Self-serve cross-border among US, UK, EEA, CA, CH | $2/active account + 0.25% + $0.25 per payout | 1099 e-file $2.99 + $1.49 state |
| **Stripe Global Payouts** | ~90 destination countries (US and UK senders) | $1.50 per payout (US sender) + 0.25–1.25% + FX 1% | None (we collect W-8BEN) |
| **Wise Business** | Broad currency list | $31 setup; from 0.23% per transfer | None |
| Trolley | 210+ countries and regions | Pay $49 + Tax $150 per month **[3P]**; 2% FX margin **[3P]** | W-9/W-8, 1099, 1042-S, DAC7 |
| Deel / Remote (contractor management) | Global | $49 / $29 per contractor per month | Included |
| Payoneer | Global | Fee page unreachable on 8 Oct 2026 | — |

### 10.7 Analytics, errors, uptime, logs

| Need | Chosen | Alternatives checked |
|---|---|---|
| Product analytics + flags | PostHog Free (1 M events, 1 project) | Cloudflare Web Analytics (marketing only, cookieless, free) |
| Errors | Sentry Developer (1 user, 5k errors) | Better Stack Free (100k exceptions); Sentry Team $26 |
| Uptime + status | Better Stack Free (10 monitors, 1 page) | OpenStatus Hobby (1 monitor, 10 min); OpenStatus Starter $30 |
| Logs | Workers Logs + Supabase logs | Axiom Personal (30-day retention); Better Stack (3 GB, 3 days) |

### 10.8 Secrets, CI

| Need | Chosen | Alternatives checked |
|---|---|---|
| Secrets | Doppler Developer (3 users free, machine identities free) | Infisical Free (5 identities total); GitHub Environments only (write-only, no local sync) |
| CI | GitHub Actions (2,000 min) | Self-hosted runner (free minutes, but our machine has to run it) |

### 10.9 E-signature, scheduling, CMS, search, video, email domain, helpdesk

| Need | Chosen | Alternatives checked |
|---|---|---|
| E-signature | In-house typed signature + Documenso Free (5 docs/month) | DocuSeal (AGPL self-host; cloud Basic: 10 request emails/month); Dropbox Sign API (from $75/month, test mode free) |
| Scheduling | Cal.com Free | Cal.com Teams $12/user |
| CMS | MDX in repo | Payload (MIT); Sanity Free (20 seats, public datasets) |
| Search | Postgres FTS | Meilisearch Cloud ($20+ after trial); Typesense Cloud (no permanent free tier found) |
| Video | LiveKit Build (5,000 min) | Daily (not checked); Jitsi |
| Domain mail | Zoho Mail Free | Google Workspace $7–8.40 **[3P]**; Cloudflare Email Routing (forwarding only; cannot share the apex MX with a mailbox host) |
| Helpdesk | Help Scout Free | Chatwoot Free (2 agents, 500 conversations); Freshdesk (paid tiers from $19/agent annual; free tier not confirmed); Zoho Desk (trial) |

---

## 11. ADR-worthy decisions

Written now (`docs/decisions/`):

| ADR | Decision |
|---|---|
| ADR-0001 | Host the Next.js app on Cloudflare Workers via OpenNext (Workers Paid from launch), not Vercel |
| ADR-0002 | Supabase tier plan: Free until the first pay run, Pro before money is owed; nightly off-platform backups to R2; no keep-alive |
| ADR-0003 | Background jobs: Postgres transactional outbox relayed by Cloudflare Cron into Queues and Workflows |
| ADR-0004 | Practitioner payouts: Stripe Connect + Stripe Global Payouts + Wise as gap rail; W-8BEN in-app, 1099 via Stripe |
| ADR-0005 | Identity verification: Didit behind a vendor-neutral port; Persona as fallback |

Proposed next (write when the work starts):

| Proposed ADR | Decision to record | Trigger to write it |
|---|---|---|
| ADR-0006 | In-house typed e-signature for practitioner documents; Documenso for lab documents (answers E-18 open question, D-43) | Before E-17/E-18 build |
| ADR-0007 | Object storage split: Supabase Storage for private RLS objects, R2 for backups, exports, ISR cache and public assets | Before the first upload feature |
| ADR-0008 | Analytics policy: PostHog without replay, cookieless or consent-gated, reverse-proxied; Cloudflare Web Analytics for marketing (D-22, C9) | Before analytics code lands |
| ADR-0009 | Email domains: Zoho on the apex MX; Resend on `mail.` and `in.`; DMARC policy | At DNS setup |
| ADR-0010 | Secrets: Doppler as source of truth, synced to Cloudflare and GitHub | At repository bootstrap |
| ADR-0011 | Ops console access: Cloudflare Access + Supabase MFA (deviation from OI-3's Google Workspace OAuth until the first hire) | Before A-pages ship |
| ADR-0012 | LLM use: Anthropic API, labelled AI assist only, no-training terms, per-route model choice by eval (C8, C15) | Before E-02 CV import |
| ADR-0013 | DR chain anchoring with FreeTSA + OpenTimestamps | With the `standing.verify_chain` job |
| ADR-0014 | Search on Postgres FTS; Meilisearch trigger | When M-04 filters are built |
| ADR-0015 | Contracting entity and jurisdiction (business decision D-02; drives Stripe account country and tax forms) | **Before Phase 1 of §7** |

Flags for the founder (not blockers to the settled direction):
- **Job runner.** K3 says "free-tier job runner". The chosen runner costs $0 on top of the $5 Workers Paid plan we need anyway for hosting. It is not a separate free tier.
- **OI-3 deviation.** Staff sign-in uses Supabase Auth + MFA behind Cloudflare Access instead of Google Workspace OAuth until the first hire, because Workspace is the only paid line it would add.

---

## 12. Sources

All checked **8 October 2026**. Official vendor pages unless marked [3P].

| Topic | URL |
|---|---|
| Cloudflare Workers limits | https://developers.cloudflare.com/workers/platform/limits/ |
| Cloudflare Workers pricing (incl. KV, Queues, Hyperdrive, Workers Logs, D1) | https://developers.cloudflare.com/workers/platform/pricing/ |
| Cloudflare Workflows pricing and limits | https://developers.cloudflare.com/workflows/reference/pricing/ · https://developers.cloudflare.com/workflows/reference/limits/ |
| Cloudflare Rate Limiting binding | https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/ |
| Hyperdrive with Supabase | https://developers.cloudflare.com/hyperdrive/examples/connect-to-postgres/postgres-database-providers/supabase/ |
| Cloudflare R2 pricing | https://developers.cloudflare.com/r2/pricing/ |
| Cloudflare Turnstile plans | https://developers.cloudflare.com/turnstile/plans/ |
| Cloudflare Email Routing/Service limits and pricing | https://developers.cloudflare.com/email-routing/limits/ · https://developers.cloudflare.com/email-service/platform/pricing/ |
| Cloudflare Registrar | https://www.cloudflare.com/products/registrar/ |
| Cloudflare Free plan | https://www.cloudflare.com/plans/free/ |
| Cloudflare Zero Trust free plan [3P] | https://costbench.com/software/business-vpn/cloudflare-zero-trust/free-plan/ |
| OpenNext for Cloudflare | https://opennext.js.org/cloudflare |
| Vercel fair use (commercial usage) | https://vercel.com/docs/limits/fair-use-guidelines |
| Vercel pricing | https://vercel.com/pricing |
| Netlify pricing | https://www.netlify.com/pricing/ |
| Render pricing and free tier | https://render.com/pricing · https://render.com/docs/free |
| Fly.io pricing | https://fly.io/docs/about/pricing/ |
| Supabase pricing | https://supabase.com/pricing |
| Supabase billing FAQ, terms, AUP | https://supabase.com/docs/guides/platform/billing-faq · https://supabase.com/terms · https://supabase.com/aup |
| Supabase custom SMTP | https://supabase.com/docs/guides/auth/auth-smtp |
| Neon pricing | https://neon.com/pricing |
| Resend pricing | https://resend.com/pricing |
| Postmark pricing | https://postmarkapp.com/pricing |
| Amazon SES pricing | https://aws.amazon.com/ses/pricing/ |
| Brevo pricing | https://www.brevo.com/pricing/ |
| Inngest pricing | https://www.inngest.com/pricing |
| Trigger.dev pricing | https://trigger.dev/pricing |
| Upstash Redis and QStash pricing | https://upstash.com/pricing/redis · https://upstash.com/pricing/qstash |
| Sentry pricing | https://sentry.io/pricing/ |
| PostHog pricing and startups | https://posthog.com/pricing · https://posthog.com/startups |
| Better Stack pricing and terms | https://betterstack.com/pricing · https://betterstack.com/terms |
| OpenStatus pricing | https://www.openstatus.dev/pricing |
| Axiom pricing | https://axiom.co/pricing |
| Infisical pricing | https://infisical.com/pricing |
| Doppler pricing | https://www.doppler.com/pricing |
| GitHub Actions billing | https://docs.github.com/en/billing/concepts/product-billing/github-actions |
| Didit pricing | https://didit.me/pricing |
| Persona pricing and startup programme [3P summary of official pages] | https://withpersona.com/pricing · https://withpersona.com/startups |
| Stripe Identity | https://stripe.com/identity |
| Veriff plans | https://www.veriff.com/plans |
| Sumsub pricing | https://sumsub.com/pricing/ |
| Stripe Connect pricing | https://stripe.com/connect/pricing |
| Stripe cross-border payouts | https://docs.stripe.com/connect/cross-border-payouts |
| Stripe Global Payouts pricing and changelog | https://docs.stripe.com/global-payouts/pricing · https://docs.stripe.com/changelog/dahlia/2026-03-25/cross-border-payouts-new-countries.md |
| Stripe pricing (ACH, cards, invoices) | https://stripe.com/pricing |
| Stripe Atlas | https://stripe.com/atlas |
| Wise Business pricing | https://wise.com/us/pricing/business |
| Deel pricing | https://www.deel.com/pricing |
| Remote pricing | https://remote.com/pricing |
| Trolley pricing [3P summary] | https://trolley.com/trolley-pricing |
| Documenso pricing; licence | https://documenso.com/pricing · https://github.com/documenso/documenso (AGPL-3.0) |
| DocuSeal pricing; licence | https://www.docuseal.com/pricing · https://github.com/docusealco/docuseal (AGPL-3.0) |
| Dropbox Sign API pricing | https://sign.dropbox.com/products/dropbox-sign-api/pricing |
| Cal.com pricing | https://cal.com/pricing |
| Sanity pricing | https://www.sanity.io/pricing |
| Payload licence | https://github.com/payloadcms/payload (MIT) |
| Meilisearch pricing | https://www.meilisearch.com/pricing |
| Typesense Cloud pricing | https://cloud.typesense.org/pricing |
| LiveKit pricing | https://livekit.io/pricing |
| Anthropic model pricing | Claude API reference bundled with Claude Code (model table cached 2026-10-06); live: https://docs.anthropic.com/en/docs/about-claude/pricing |
| Anthropic for Startups | https://www.anthropic.com/startups |
| Comp AI (pricing; AGPL licence) | https://trycomp.ai/pricing · https://github.com/trycompai/comp |
| Vanta pricing | https://www.vanta.com/pricing |
| Google Workspace pricing [3P figures] | https://workspace.google.com/pricing · https://www.emailvendorselection.com/google-workspace-pricing/ |
| Zoho Mail pricing | https://www.zoho.com/mail/zohomail-pricing.html |
| Help Scout, Freshdesk, Chatwoot, Zoho Desk pricing | https://www.helpscout.com/pricing/ · https://www.freshworks.com/freshdesk/pricing/ · https://www.chatwoot.com/pricing · https://www.zoho.com/desk/pricing.html |
| Common Paper standards (CC BY 4.0) | https://commonpaper.com/standards/ |
| Termly pricing | https://termly.io/pricing/ |
| FreeTSA; OpenTimestamps | https://freetsa.org/index_en.php · https://opentimestamps.org/ |
| AWS Activate [3P summary of official pages] | https://aws.amazon.com/startups/credits/ |
| Google for Startups Cloud [3P] | https://grantcompass.ca/grants/google-for-startups-cloud-program |
| Microsoft for Startups [3P] | https://spendbase.co/blog/saas-management/azure-credits-for-startups/ |
| Cloudflare for Startups [3P] | https://innmind.com/startup-deals/cloudflare-startup-program-credits/ · https://agentdeals.dev/startup-credits |
