# 02 · Stack and services

*Platform architecture · 8 October 2026 · Status: baseline v1 (proposed, pending founder sign-off; integration round 1 applied per `35`) · Owner: founder (architecture) · Reads with: `01_system_overview.md` (containers, quality targets, constraints K1–K10, open issues OI-1–OI-6), `33_observability_testing_devops.md` (environments, CI/CD, backups, monitoring), `35_integration_resolutions.md`, `docs/decisions/ADR-0001`–`ADR-0032` (§11)*

This document picks a vendor for every capability the platform needs, at zero or near-zero cost, and records the exact event that makes each one paid. `01_system_overview.md` §3.6 sets the rule: **no paid service without a recorded trigger here and an ADR in `docs/decisions/`.**

**How the limits were checked.** Every limit, price and term below was read from the vendor's own pricing, limits or terms page on **8 October 2026** (URLs in §12). Figures marked **[3P]** could not be read from an official page (JavaScript-only page, blocked fetch or no public page) and come from third-party sources; confirm them at signup. Figures marked **[est]** are our own estimates. Items marked **[verify]** are collected in one week-1 spike checklist in ADR-0001; each outcome is written back here (`35` R-157). Nothing here is legal or tax advice; rows that touch tax, classification or money transmission name the decision-register item (D-xx) that Legal or Finance must close.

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
| 5 | Database (system of record) | **Supabase Postgres** (settled; tier plan in ADR-0002) | Free: 500 MB database, shared CPU/500 MB RAM, 5 GB egress, **2 active projects, paused after 1 week of inactivity, no automatic backups**, 1-day log retention | Settled direction (K3); RLS + Auth + Realtime in one service | Neon Free (1 GB/project, 100 CU-hours/project, scale-to-zero after 5 min) + Better Auth | **Pro $25/month at the first signed SOW or before the first pay run** (K9, OI-4), or when DB > 350 MB (`platform.check_quota_usage` measures `pg_database_size` daily; the job-run no-op rollup keeps growth down, `35` R-139, R-150) or egress > 3.5 GB/month, whichever comes first. The two Free projects are staging and prod; restore drills run in a CI-local Supabase stack, not a third project (R-130). Pro includes $10 compute credit (Micro, 1 GB). Small compute $15 (net +$5) when app p95 > 500 ms. PITR $100/month per 7 days only when a lab contract requires RPO < 24 h |
| 6 | Authentication | **Supabase Auth** (settled) | Free: 50,000 MAU, social OAuth, basic MFA, custom SMTP, Auth Hooks (custom access token, custom email/SMS). Not on Free: leaked-password protection, auth audit logs beyond 1 hour, SAML SSO | Settled; email link/code + Google + MFA match `01` §3.1 | Better Auth (library; managed on Neon Free up to 60k MAU) | Comes with Pro (row 5): 100k MAU, 7-day auth audit logs. SAML for a lab (OI-2): 50 SSO MAU included on Pro, then $0.015/MAU |
| 7 | Private file storage (CVs, evidence, deliveries) | **Supabase Storage** (settled) | Free: 1 GB, 50 MB max upload, 5 GB cached egress. Pro: 100 GB, 500 GB max upload, 250 GB cached egress | Storage policies sit next to RLS; signed URLs after an RLS-checked query (`01` §7.2) | Cloudflare R2 for everything | Comes with Pro. Move a bucket class to R2 if Storage egress passes 200 GB/month |
| 8 | Object storage for backups, exports, ISR cache, public assets | **Cloudflare R2** | 10 GB-month storage, 1 M Class A and 10 M Class B operations per month free; **egress free** | Off-platform copy of the database and of the seven non-rebuildable Storage buckets, plus the deletion replay log (RPO ≤ 24 h, `01` §3.4; ADR-0028, `35` R-130); bucket `pantheons-backups` with a 30-day bucket lock **[verify]**; zero-egress lab exports | Supabase Storage (egress-metered) | Alert at 7 GB stored (70%); > 10 GB stored → $0.015/GB-month (Standard class). Dumps + object copies fit the free 10 GB until the database passes ~350 MB **[est]** |
| 9 | Transactional email | **Resend** (settled) | Free: 3,000 emails/month, **100/day**, 3 domains, 30-day data retention; inbound emails count against the quota. The budget counts sign-in emails (10's Send Email Hook) and inbound support mail; 22's send budget counts per email per UTC day **[verify Resend daily-cap semantics]** (`35` R-150) | Settled; React Email templates; inbound parsing | Cloudflare Email Service (Workers Paid: 3,000/month included, then $0.35 per 1,000; still beta) | **Pro $20/month** (50,000/month, no daily cap, $0.90 per extra 1,000) when any day needs > 80 sends, a month > 2,400, or sign-in emails exceed 50/day for 3 days running (R-150), expected before the first wind-down notice or pay-statement batch |
| 10 | Inbound support email and helpdesk | **No third-party helpdesk at MVP: built-in support desk** (ADR-0021, `35` R-149). 24's tickets are the only inbox; staff work in the ops desk (A-31). Inbound mail reaches a static Resend inbound route `support@in.pantheonsai.com`; the public `support@pantheonsai.com` is a Zoho alias forwarding to it **[verify Zoho Mail Free forwarding]**; fallback: MX for `help.pantheonsai.com` → Resend inbound, published address `support@help.pantheonsai.com` | n/a (inbound mail counts against Resend, row 9) | One system of record; Help Scout Free (chosen earlier) is reported by third-party 2026 summaries to have no API or webhooks and ~100 contacts/month **[3P]**, which would force a fragile email bridge; one fewer subprocessor (C15). Help-centre content stays in our MDX (one source for M-16 and in-app help, Q-5.6) | Chatwoot (Cloud Free: 2 agents, 500 conversations/month; or self-hosted) behind a `ChatPort` when live chat is scheduled (v1, D-53) | None at MVP. Live chat scheduled (D-53) → Chatwoot Cloud Free, then its paid plan or self-hosting |
| 11 | Human mailboxes on our domain | **Zoho Mail Forever Free** | Up to 5 users, 1 domain, 5 GB/user, web and mobile apps; **no IMAP/POP/ActiveSync** | Real business tenant at $0 (keeps company mail out of personal accounts) | Google Workspace Business Starter: $7/user/month annual, $8.40 flexible **[3P]** | First staff hire, or when ops staff sign-in should be Google OAuth restricted to our domain (OI-3) → Google Workspace ~$8.40/user/month |
| 12 | Background jobs, outbox relay, schedules | **Postgres outbox + one Cloudflare Cron Trigger + Queues + Workflows** (ADR-0020, which supersedes ADR-0003; `35` R-133): every schedule is a `platform.schedules` row, the only exceptions being GitHub Actions `backup.yml` and `restore-drill.yml` (R-140); Supabase `pg_cron` for in-database maintenance | Included in Workers Paid: Queues 1 M operations/month (+$0.40/M), Workflows 500,000 steps/month (+$0.80 per 100k) and 1 GB state, 250 cron triggers. (Workers Free: 10,000 queue ops/day, 3,000 steps/day, 5 crons) | $0 incremental; durable steps, sleeps up to a year, retries; no second vendor | Inngest Free (50,000 executions/month, 5 concurrent steps, 24 h traces; next plan $99/month) | > 1 M queue operations/month → $0.40 per M; > 500k Workflow steps → $0.80 per 100k |
| 13 | Cache and rate limiting | **Workers Rate Limiting binding + Workers KV**; exact per-account counters in Postgres; Supabase Auth's own rate limits | Rate-limit binding: per-location, eventually consistent, 10 s or 60 s periods. KV on Paid: 10 M reads, 1 M writes, 1 GB included | Included; edge abuse control without another vendor | Upstash Redis Free (256 MB, 500k commands/month; PAYG $0.20 per 100k) | Need exact global counters at high request rates → Upstash pay-as-you-go |
| 14 | Bot protection | **Cloudflare Turnstile Free** | Unlimited challenges, up to 20 widgets, 10 hostnames per widget, 7-day analytics | Free for production; Supabase Auth supports a CAPTCHA token on sign-in | hCaptcha (not checked) | None expected (Enterprise only adds ephemeral IDs and branding removal) |
| 15 | Error monitoring | **Sentry Developer (free)** | 1 user, 5k errors, 5 M spans, 5 GB logs, 50 replays (we disable replay), 1 uptime monitor, 1 cron monitor. Both monitors are used as the second alert channel: the cron monitor watches the dispatcher (H1) and the uptime monitor watches U2's target (ADR-0030, `35` R-138, R-150) | Best Next.js support; PII scrubbing | Better Stack Free (100,000 exceptions/month in its free bundle) | Second engineer, or > 4k errors/month for two months → Team $26/month (annual billing) |
| 16 | Product analytics (feature flags are not here: they are `platform.feature_flags`, ADR-0029, `35` R-144) | **PostHog EU Cloud Free** (ADR-0008, `35` R-155), analytics only, **session replay off**, consent-gated in the app (opt-in), reverse-proxied through our domain; only keyed hashes and registered properties leave; **Cloudflare Web Analytics** (free, cookieless, no banner) for marketing pages | 1 M events, 1 M flag requests (unused), 5k recordings (unused), **1 project**, 1-year retention; usage stops at the limit (no surprise bill) | Funnels + events in one tool; replay off satisfies "no session replay on any surface" (`01` §3.3, C9); flags stay server-evaluated in Platform so kill switches have no third-party dependency and no consent question; experiment exposure is a `TrackEvent`. EU region simplifies EU/UK transfer terms (revisit only if D-43 finds a contractual blocker) | Self-hosted PostHog (needs a server); Plausible (paid) | > 800k events/month → apply to PostHog for Startups ($50k credits, see §8), then pay-as-you-go |
| 17 | Uptime checks and status page (S-12) | **Better Stack Free** | 10 monitors and heartbeats, 1 status page, Slack and email alerts. **Allocation (ADR-0030, `35` R-138): 7 of 10 used**: U1 `pantheonsai.com` keyword, U2 `app.…/api/health/deep`, U3 `labs.…/api/health`; H1 dispatcher, H2 pay day (`pay.prepare_deadline_check`), H3 composite `platform.check_critical_schedules` (every commitment-critical schedule), H4 nightly backup; three slots spare | Status page + uptime + heartbeats at $0; the composite H3 covers every commitment-critical job in one slot | OpenStatus Hobby (1 monitor, 10-minute interval, 1 page with 3 components) | An 11th monitor, a lab 24×7 SLA, or phone on-call needed → responder licence $29/month annual, $34 monthly |
| 18 | Logs | **Cloudflare Workers Logs** + Supabase logs. Audit-relevant facts are **not** logs: they live in Postgres ledgers and Decision Records | Workers Free: 200,000 log events/day, 3-day retention. Paid: 20 M/month included, 7-day retention, +$0.60 per M. **Workers Logs moves to "Cloudflare Observability" pricing on 1 Dec 2026.** Supabase: 1 day (Free), 7 days (Pro) | Included; nothing to wire | Axiom Personal (500 GB/month loading, 25 GB storage, 30-day retention); Better Stack (3 GB, 3 days) | Searchable retention > 7 days needed (SOC 2 evidence) → Axiom Cloud $25/month or Logpush |
| 19 | Secrets management | **Doppler Developer (free)** as the source of truth; **zero config syncs** (ADR-0031, `35` R-151): each GitHub Actions workflow holds one Doppler service token and pushes Worker secrets with `wrangler secret bulk` at deploy; `doppler run` locally. Also holds the KEK families `KEK_PII_V<n>` and `KEK_SECRETS_V<n>` for application-layer envelope encryption (no cloud KMS at MVP, ADR-0017, `35` R-077) and the `migrator` password (`prd`/`preview`) and `backup_reader` password (`backup`) (R-073) | Free for 3 users, non-human identities free, 5 config syncs (none used), 3-day activity logs | One source of truth with cheap growth ($8 per extra user) | Infisical Free (5 identities including machines, unlimited projects; open source) | 4th human user → $8/user/month; secret-access audit retention needed (SOC 2) → Team $21/user/month. A lab contract or SOC 2 control that requires HSM-backed keys → AWS KMS behind the same `KeyWrapPort` (per-key monthly fee **[verify]**; R-077) |
| 20 | CI/CD | **GitHub Actions** (private repo, GitHub Free). Workflows enforce their own gates (founder-dispatched production deploys, required checks verified inside the workflow, deploy guard) and gitleaks replaces secret scanning, because Free private repositories lack protected branches, environment secrets and reviewers, and secret scanning **[verify]** (`35` R-151) | 2,000 Linux minutes/month, 500 MB artifact storage, 10 GB cache per repository; self-hosted runners free. Budget ≈ 1,450 min/month after levers (`33` §5.5, R-150) | Already where the code lives | Cloudflare Workers Builds (not checked) | > 1,800 min/month two months running, or any month where Actions stop → $10/month spending limit (overage $0.006/min, Linux 2-core). A second human with write access, or a lab asking for branch-protection evidence → GitHub Pro or Team (~$4/user/month **[verify]**) |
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
| 35 | PDF rendering (pay statements, notices, Record and Ledger PDFs) | **Cloudflare Browser Rendering** (headless Chromium from a Worker, called from a Workflow step) behind 26's `PdfRenderer` port, rendering our own HTML templates; fallback adapter `pdf-lib` for simple tabular documents (`35` R-152) | Included browser time on Workers Paid **[verify]** | Same runtime, no new vendor, one template source; HTML is canonical, PDFs are signed with `ArtifactSigner` (R-079) | `pdf-lib` only (no HTML layout) | Included browser time exceeded → Browser Rendering usage pricing **[verify]** |
| 36 | Reference FX rates (display and estimates only) | **ECB daily euro reference rates** (`35` R-153) | Free, public | Free, citable source; the provider's actual rate is stored on each payout attempt, so the reference rate never sets pay | Provider quote APIs (Stripe, Wise) | None expected |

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
    JOB["Worker: pantheons-jobs<br/>one cron · queue consumers · Workflows"]
    Q["Queues<br/>domain-events · iam-after-commit · email<br/>webhooks-in · webhooks-out"]
    WF["Workflows<br/>pay run · wind-down · exports"]
    KV["KV + rate-limit binding"]
    HD["Hyperdrive<br/>pooled Postgres from Workers"]
    R2[("R2<br/>DB and object backups · deletion replay<br/>exports · ISR cache · public assets")]
  end

  subgraph gh["GitHub Actions"]
    BK["backup.yml 03:17 UTC<br/>restore-drill.yml"]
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
    OTH["Cal.com · Documenso<br/>Zoho Mail"]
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
  WEB -->|"issues signed URLs"| STO
  P -.->|"upload and download via signed URL"| STO
  P -.->|"private channels, user JWT"| RT
  WEB --> KV
  WEB -->|"enqueue"| Q
  WEB --> R2

  JOB -->|"one cron: relay outbox and dispatch jobs every minute"| HD
  JOB --> Q
  Q --> JOB
  JOB --> WF
  WF -->|"signed calls to /api/jobs"| WEB
  BK -->|"pg_dump as backup_reader via session pooler"| PG
  BK -->|"bucket object copies"| STO
  BK -->|"age-encrypted dumps and copies"| R2
  JOB -->|"deletion replay log"| R2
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

**Database access: server-only** (ADR-0016, `35` R-071). Supabase API settings expose no schema (empty exposed-schema list), so PostgREST serves nothing. Browsers reach Supabase only for:
1. **Realtime private channels**, with the user's JWT and the publishable key;
2. **Storage uploads and downloads through server-issued signed URLs** (TTL 60 s; 300 s for delivery files; 120 s for Restricted tier);
3. **Supabase Auth's own sign-in endpoints**, driven by 10's flows.

All reads are Server Components; all writes are Server Actions or Route Handlers. They use `postgres.js` through **Hyperdrive** (Cloudflare docs recommend the Supabase *direct* connection string; Supabase's direct connection is IPv6. Verify reachability in the week-1 spike (ADR-0001), or fall back to the Supavisor session pooler). The Workers connect as the login role **`app_server`** (`noinherit`, `nobypassrls`, owns nothing; statement timeouts 15 s / 120 s). Each command opens a transaction in which `db.withActor` (the only code allowed to issue `set local role`, enforced by lint) switches to `authenticated`, `anon`, `writer_<schema>`, `app_system` or `app_retention` and sets the request's JWT claims before running module code (`01` §8 command path), so RLS applies to every server query. Two other login roles exist (R-073): **`migrator`** (owner roles; password in Doppler `prd`/`preview`, used only by the CI migration step) and **`backup_reader`** (`LOGIN`, `BYPASSRLS`, select-only on all schemas; password only in Doppler `backup`; **[verify `BYPASSRLS` on Supabase; fallback: the `postgres` password held in Doppler `backup` only]**). Supabase admin keys are used only inside `AuthAdminPort` and `StorageAdminPort` (ADR-0016).

**Region.** Supabase project in `eu-west-1` (Ireland) and Workers Smart Placement near it: the contracting entity is a UK limited company (D-02, ADR-0015) and the staging project already runs there. GDPR transfer terms and per-category retention (D-08) are Legal's call; the topology does not change if the region does.

### 3.2 Jobs and events (detail of ADR-0020, which supersedes ADR-0003)

```mermaid
flowchart TB
  CMD["Module command<br/>in one Postgres transaction"] -->|"INSERT state + DR + outbox row + pending row"| OB[("platform.outbox_events<br/>strictly insert-only<br/>id · aggregate_id · payload · recorded_at")]
  CMD --> PEND[("platform.outbox_pending<br/>ephemeral work table<br/>event id · recorded_at · lease")]
  CR["One Cron Trigger · every minute"] --> RL["RelayOutbox in pantheons-jobs<br/>claim pending rows in recorded_at, id order<br/>FOR UPDATE SKIP LOCKED · 60 s lease"]
  CR --> DSP["DispatchDueJobs<br/>over platform.schedules"]
  RL --> PEND
  RL -->|"send event ids only, then delete pending row"| QE["Queue: domain-events"]
  QE --> CON["DeliverEvent<br/>loads payload from Postgres<br/>ordering guard per aggregate<br/>receipt is first statement of the handler transaction"]
  CON -->|"short work"| API["POST /api/jobs/:job<br/>signed token · system actor"]
  CON -->|"long or multi-step work"| WFL["Workflow instance<br/>step.do · step.sleep · retries"]
  DSP --> API
  DSP --> WFL
  WFL --> API
  API --> MOD["Module commands<br/>never raw SQL"]
  API --> RUNS[("platform.job_runs")]
  QE -->|"after maxAttempts, at most 10"| DLQ["Dead-letter queue<br/>MarkConsumerDead · alert · RequestEventReplay"]
```

- `platform.outbox_events` is strictly insert-only (no `relayed_at` column); the relay works from the ephemeral `platform.outbox_pending` table and sends event ids only, so no personal or tenant data sits in a queue. Events marked `is_urgent` get an after-commit relay nudge (ADR-0020, `35` R-133).
- Per-aggregate order is enforced at the consumer by the ordering guard, not by the relay. Each consumer's `(consumer, event_id)` receipt in `platform.consumer_receipts` is the first statement of its handler's own transaction, so re-delivery is harmless and "processed" means "effects committed" (`01` §8 event path).
- **One** Cron Trigger (`* * * * *`) runs `RelayOutbox` and `DispatchDueJobs`; every schedule is a `platform.schedules` row declared in `jobs.ts`, so adding a job needs no Worker redeploy. Runs are recorded in `platform.job_runs` (unique `job_name, idempotency_key, attempt`).
- Workflows handle anything with waits or many steps: the pay run (A-16), wind-down schedules (A-10), dataset exports, Ledger freezes. A Workflow is named after the job that starts it and calls back into the monolith through `/api/jobs/:job`, so all domain logic stays in the Next.js deployable (`01` §7.2).
- **Pay-run safety (C5).** Better Stack heartbeat H2 (`pay.prepare_deadline_check`) expects the pay day to be on track, and the composite H3 covers `pay.close_cycle` and the other commitment-critical jobs (ADR-0030). A missed heartbeat pages the founder. If the pay run fails, the founder runs it by hand the same day (RB-01) whenever the database is available; if it is not, the run is late and late-pay compensation applies automatically (C5, D-28). There are no out-of-band payouts at MVP (`35` R-118).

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
| Secrets | `doppler run --config dev` | Doppler `preview` config, fetched at run time by the workflow's Doppler service token and pushed to the preview/staging Workers with `wrangler secret bulk` at deploy; no config syncs (ADR-0031, `35` R-151) | Doppler `prd` config, same mechanism (`DOPPLER_TOKEN_PRD` held only by the production workflow). Production deploys are founder-dispatched and the workflow verifies its own gates; no GitHub environment or required reviewer is assumed (GitHub Free private repositories lack them **[verify]**, R-151) |
| Jobs | Workflows and Queues run locally in `wrangler dev`; cron fired by hand | Preview versions run **no crons**. The staging jobs Worker (`pantheons-jobs-preview`, deployed from `main`) keeps its one cron on, and `SyncSchedules` registers only `environment_scope = 'all'` schedules there; money-moving and external-effect jobs are `environment_scope = 'production'`, so staging exercises event flows without paying anyone or mailing anyone outside the allowlist (`35` R-140) | `pantheons-jobs`: one cron (`* * * * *`), all schedules |

Staging is the merged-`main` deploy of the preview Worker on its own hosts (`staging.`, `staging-app.`, `staging-labs.`, `staging-ops.`), against the same staging project; `33` §4 extends this table with the CI and staging columns. Every schedule is a `platform.schedules` row declared in `jobs.ts`; modules do not declare their own Cron Triggers, and the only schedules outside it are the GitHub Actions workflows `backup.yml` and `restore-drill.yml` (R-140).

The staging project may pause after a week without use. That is acceptable: restore it from the dashboard. Production never relies on a keep-alive (§9).

---

## 5. CI/CD pipeline

```mermaid
flowchart LR
  subgraph pr["Pull request · GitHub Actions"]
    A1["Install<br/>pnpm with cache"] --> A2["Lint · typecheck<br/>banned-word lint · gitleaks"]
    A2 --> A3["Unit tests"]
    A3 --> A4["supabase start in CI<br/>apply migrations<br/>RLS linter + RLS tests"]
    A4 --> A5["Integration tests<br/>outbox · ledgers · DR chain"]
    A5 --> A6["Build with OpenNext<br/>size check"]
    A6 --> A7["Upload preview version<br/>comment URL on PR"]
    A7 --> A8["Playwright smoke<br/>JS-off checks on MVP pages"]
  end

  subgraph main["Merge to main · main.yml, then deploy-production.yml"]
    B1["Migrations to staging<br/>as migrator · supabase db push"] --> B2["Deploy and smoke on staging"]
    B2 --> B3{"Founder dispatches deploy-production<br/>workflow gate: approver · provenance<br/>green build · migration safety · deploy guard"}
    B3 --> B4["Pre-migration backup<br/>backup.yml to R2 db/predeploy/sha"]
    B4 --> B5["Migrations to prod<br/>expand then contract"]
    B5 --> B5a["release_preflight<br/>validate catalogues"]
    B5a --> B6["wrangler secret bulk · wrangler deploy<br/>web + jobs"]
    B6 --> B6a["release_sync<br/>failure rolls the Worker back"]
    B6a --> B7["Post-deploy smoke<br/>Sentry release · Better Stack check"]
  end

  A8 -->|"all checks green, review"| B1
  B7 -->|"failure"| RB["wrangler rollback for code<br/>forward-fix migration for schema"]
```

Rules:
- `main` is production (CLAUDE.md). GitHub Free private repositories lack protected branches, environment secrets and required reviewers, and secret scanning **[verify]**, so the workflows enforce their own gates (`33` §5.4, `35` R-151): production deploys are dispatched by the founder; the `gate` job verifies approver, provenance, a green `main` build, migration safety and the deploy guard; `main.yml` fails loudly if a push to `main` did not come from a merged PR with a green `ci.yml`. gitleaks replaces secret scanning; Dependabot stays on. These gate logs are the SOC 2 CC8.1 change-management evidence. Trigger: a second human with write access, or a lab asking for branch-protection evidence → GitHub Pro or Team (row 20).
- **Migrations are expand-then-contract** so the previous Worker version keeps working after the schema changes, and `wrangler rollback` is always safe. Migrations that touch ledger tables can only add; `UPDATE`/`DELETE` grants on ledgers are never issued (`01` AP3, CLAUDE.md rule 2).
- **Minute budget** (`33` §5.5, `35` R-150): ≈ 1,950 of the 2,000 free minutes before levers, ≈ 1,450 after them **[est]**. Levers are part of the design: path filters (docs-only changes skip tests), `concurrency: cancel-in-progress`, pnpm/turbo/Playwright caching, preview and e2e on demand for PRs, full e2e smoke on every `main` build. `platform.check_quota_usage` alerts at 70% (1,400 minutes). Trigger: > 1,800 minutes two months running, or any month where Actions stop → $10/month spending limit.
- **Release sync is two-phase** (ADR-0032, `35` R-143): `platform.release_preflight` validates every catalogue against production before the traffic switch and can fail the deploy cleanly; `platform.release_sync` applies after the switch, and a failure there rolls the Worker back.
- Sentry source maps upload on deploy. Secrets reach CI through one Doppler service token per workflow and reach Workers through `wrangler secret bulk` at deploy (ADR-0031); no secret is ever pasted into a workflow file, and no Doppler config sync is used.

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
| Support desk (built in, ADR-0021; no helpdesk vendor) | 0 | 0 | 0 | 0 |
| Human mailboxes | 0 (Zoho) | 0 (Zoho) | ~25.20 (Google Workspace × 3, if adopted at first hire **[3P]**) | ~67.20 (× 8) |
| LiveKit (E-13, v1) | 0 | 0 | 0 | 50.00 (Ship) |
| Documenso | 0 | 0 | 0 | 40.00 (Teams, annual) |
| GitHub Actions | 0 | 0 | 0 | ~6.00 (overage, under the $10 spending limit) |
| Domain (amortised) | ~0.92 | ~0.92 | ~0.92 | ~0.92 |
| **Total** | **~$0.92** | **~$49** | **~$150–155** | **~$1,160** |
| Total without LLM | ~$0.92 | ~$31 | ~$76–81 | ~$605 |

How to read it:
- **At public launch (applications open, no SOW signed, no pay run yet): about $6/month**, which is Workers Paid $5 plus the domain. Supabase stays Free with nightly R2 backups until the first signed SOW or pay run.
- **From the first paid engagement: about $31/month** ($5 + $25 + domain), plus Anthropic usage if the AI-assist features are switched on (~$18 at 100 practitioners).
- At 10,000 practitioners, **two lines are per-applicant variable costs**: LLM (~$555) and identity checks (~$231). Both scale with applicants, not with revenue. The LLM line falls substantially if the founder moves routes to Sonnet 5.5 or Haiku 5.5 after an eval, or uses Batches (50%) for the asynchronous CV and summary jobs. That is a quality decision, not an infrastructure one.

The 10,000 column dropped by ~$75 when Help Scout was replaced by the built-in support desk (ADR-0021, `35` R-149).

### 6.3 Payment pass-through costs (not infrastructure; paid from gross margin)

Per practitioner paid **$1,200 in a month in two payouts** (bi-weekly; weekly doubles the fixed parts; D-25):

| Rail (destination) | Fees | Per $1,200 | Share |
|---|---|---|---|
| Stripe Connect, domestic US | $2 active account + 2 × ($0.25 + 0.25%) | $5.50 | 0.46% |
| Stripe Connect, US platform to UK/EEA/CA/CH | as above + cross-border fee from 0.25% of volume + FX conversion | ≥ $8.50 | ≥ 0.71% + FX |
| Stripe Global Payouts, India (0.75% cross-border) | 2 × $1.50 + 0.75% + 1% FX | $24.00 | 2.0% |
| Stripe Global Payouts, Philippines (1.00%) | 2 × $1.50 + 1.00% + 1% FX | $27.00 | 2.25% |
| Wise Business (gap countries) | per-currency fee from 0.23%, plus fixed fee per payment | check per currency | — |

Reference FX rates shown to practitioners (estimates only) come from the ECB daily reference rates (row 36); the provider's actual rate is stored on each payout attempt (`35` R-153).

Plus **1099-NEC**: $2.99 (IRS) + $1.49 (state) per US practitioner per year. Labs paying by ACH: 0.8% capped at $5 per invoice. Cross-border fees are a material margin item for Asia, Africa and LatAm practitioners. Finance should set the payout cadence and minimum payout (D-25, D-29) with this table in hand, and publish the method on M-10 (no "up to").

### 6.4 Free-tier budgets and alerts

Every free quota has a budget, a 70% alert raised by `platform.check_quota_usage` (`26` §7) and a paid trigger recorded in §1 (`35` R-150).

| Service | Free quota | Budgeted use | Alert | Paid trigger (§1 row) |
|---|---|---|---|---|
| Better Stack | 10 monitors and heartbeats | 7 (U1–U3, H1–H4; ADR-0030, R-138) | n/a (fixed allocation) | 11th monitor or a lab 24×7 SLA → responder licence (row 17) |
| Supabase database | 500 MB | Job-run no-op rollup keeps runs small (R-139) | 350 MB | 350 MB is also the Pro trigger (row 5, ADR-0002) |
| Supabase projects | 2 | staging + prod; restore drills run in a CI-local stack (R-130) | n/a | A third hosted environment → Pro (row 5) |
| GitHub Actions | 2,000 Linux minutes | ≈ 1,450 after levers (§5, `33` §5.5) | 1,400 minutes | > 1,800 minutes two months running, or any month where Actions stop → $10/month spending limit (row 20) |
| Doppler | 5 config syncs | 0 (service tokens and `wrangler secret bulk`, ADR-0031, R-151) | n/a | 4th human user (row 19) |
| Resend | 100/day, 3,000/month (sign-in emails and inbound support mail count) | 22's per-day send budget **[verify daily-cap semantics]** | 70/day; 2,100/month | Any day > 80 sends, a month > 2,400, or sign-in emails > 50/day for 3 days → Pro (row 9) |
| Cloudflare R2 | 10 GB-month | Dumps + object copies + deletion replay log (R-130) | 7 GB | > 10 GB → $0.015/GB-month (row 8) |
| Sentry | 1 cron + 1 uptime monitor; 5k errors | Both monitors used as the second alert channel (R-138) | 3,500 errors | > 4k errors/month for two months → Team (row 15) |

---

## 7. Account-setup checklist, in order

Needs: **Card** = payment card required; **Entity** = a registered business (and EIN) required; **Domain** = DNS records on `pantheonsai.com` required. Turn on 2FA (TOTP or passkey) on every account as it is created, and record the account in the subprocessor list (S-18).

### Phase 0: no entity, no spend (build phase)

| # | Account | Card | Entity | Domain | What to do |
|---|---|---|---|---|---|
| 1 | GitHub (private repo, GitHub Free) | No | No | No | Enable Dependabot; add gitleaks to `ci.yml` (secret scanning on private repos is paid **[verify]**); set repository variable `RELEASE_APPROVERS`; workflows enforce their own gates instead of branch protection and environment reviewers (`35` R-151) |
| 2 | Cloudflare (Free plan) | No | No | Yes | Add the zone, move nameservers, optionally transfer the domain to Cloudflare Registrar (at cost). Create R2 bucket `pantheons-backups` with a 30-day bucket lock **[verify]** for dumps, object copies and the deletion replay log (ADR-0028, `35` R-130) (R2 activation may ask for a card even within the free allowance **[assumption]**) |
| 3 | Zoho Mail Forever Free | No | No | Yes (MX, SPF, DKIM) | Mailboxes: `founder@`; aliases `security@` (S-21), `press@`, `privacy@`; `support@` is an alias forwarding to the Resend inbound route `support@in.pantheonsai.com` **[verify Zoho Free forwarding]**; fallback: MX for `help.pantheonsai.com` → Resend inbound (ADR-0021, `35` R-149) |
| 4 | Doppler Developer | No | No | No | Project `pantheons` with configs `dev`, `preview`, `prd`, `backup`; one service token per GitHub workflow (`DOPPLER_TOKEN_PREVIEW`, `DOPPLER_TOKEN_PRD`, `DOPPLER_TOKEN_BACKUP`), zero config syncs (ADR-0031); KEKs `KEK_PII_V1`, `KEK_SECRETS_V1`, each escrowed to the offline `age` identity (ADR-0017) |
| 5 | Supabase (Free) | No | No | No | Projects `pantheons-staging` and `pantheons-prod` in `eu-west-1` (ADR-0015); enable MFA (TOTP); wire custom SMTP to Resend once step 6 is done; set the exposed-schema list to empty (no PostgREST, ADR-0016); create login roles `app_server`, `migrator`, `backup_reader` (`35` R-073) and per-purpose secret keys for `AuthAdminPort` and `StorageAdminPort` **[verify]** |
| 6 | Resend (Free) | No | No | Yes (subdomain `mail.` and `in.`) | Verify domain; DMARC `p=quarantine` after a clean week; inbound route `support@in.pantheonsai.com` (`target_type = support_inbox`) for the built-in support desk |
| 7 | Sentry (Developer) | No | No | No | Turn on server-side PII scrubbing; **session replay disabled** |
| 8 | PostHog **EU** Cloud (Free) | No | No | Yes (reverse-proxy subdomain) | Choose the EU region at signup (ADR-0008); disable session recording and autocapture in the workspace routes; do not use its feature flags (ADR-0029); set billing limits |
| 9 | Better Stack (Free) | No | No | Yes (`status.` CNAME) | Seven monitors per ADR-0030: uptime U1–U3, heartbeats H1 dispatcher, H2 pay day, H3 composite critical schedules, H4 nightly backup **[verify heartbeat periods]** |
| 10 | Didit (Free) | No | No | No | Sandbox first; confirm biometric retention settings and DPA for D-08/D-43 before live |
| 11 | Cal.com, Documenso (Free) | No | No | No | Event types for M-43 scoping calls (no helpdesk account: ADR-0021) |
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
| 22 | AWS account (free; **v1**, not MVP) | Yes (account verification) | No | No | Only when lab delivery to a lab's own S3 bucket is scheduled: one IAM user allowed only `sts:AssumeRole` with an external id; no AWS spend. MVP delivery is download only (`35` R-154, `21`) |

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
| R2 | **No backups on Supabase Free**; ledgers and evidence are irreplaceable; erased data could come back after a restore | Low / catastrophic | ADR-0028 (`35` R-130): GitHub Actions `backup.yml` at 03:17 UTC (Workers cannot run `pg_dump`) and before every production migration: `pg_dump -Fc` of the whole database plus a role dump as `backup_reader`, and incremental per-object copies of the seven non-rebuildable buckets (`evidence`, `statements`, `tax-forms`, `record-documents`, `certificates`, `diligence`, `cv-documents`); `age`-encrypted to two recipients (the founder's offline identity and a drill key in Doppler `backup`); R2 `pantheons-backups/` with a 30-day bucket lock **[verify]**; 30 daily + 12 monthly copies. A deletion replay log (400 days) is replayed before any restore or drill reopens. Monthly unattended restore drill into a local Supabase stack inside the runner (no third project), quarterly founder drill with the offline identity (`01` §3.4 RPO ≤ 24 h). Kept after the move to Pro as an off-platform copy |
| R3 | **Workers Free CPU cap (10 ms)** breaks SSR | High / medium | Workers Paid ($5) at launch; preview runs on Paid too, since Paid is account-wide |
| R4 | **OpenNext gap** (Node middleware unsupported; adapter community-maintained) | Medium / medium | Edge middleware only; week-1 spike deploys a skeleton with auth, Server Actions, ISR and `after()`; exit path to Vercel Pro ($20/month) needs no code changes beyond the adapter (ADR-0001) |
| R5 | **Resend 100/day cap** drops a batch of notices; sign-in emails and inbound support mail share the cap | Medium / high (C2/C5 notices are commitments) | Communications module queues sends with a per-day budget (per email per UTC day **[verify]**) and alerts at 70; Resend Pro before the first engagement with > 60 practitioners, or when sign-in emails exceed 50/day for 3 days (§6.4) |
| R6 | **Vendor changes a free tier** (Didit, PostHog, Better Stack, Doppler) | Medium / low–medium | Every vendor sits behind a port (`01` AP10); runner-ups in §1 are pre-chosen; quotas are metered and alert at 70% |
| R7 | **Concentration on Cloudflare** (DNS, hosting, jobs, R2, Access) | Low / high | Portable building blocks: Next.js, a Postgres outbox, S3-compatible R2, standard cron. Documented exit: Vercel Pro + Inngest + S3. Domain registrar lock and Cloudflare account 2FA with hardware key |
| R8 | **Payout gaps in Stripe's country list** | High for Africa and South Asia / medium | Rail table per country is data (K5); Wise Business gap rail; M-13 shows the rail and fees per country from that table |
| R9 | **Money transmission and tax exposure** | Low / high | We pay our own contractors from our own account (not holding third-party funds). W-8BEN collection, 1042-S and treaty questions go to Legal/Finance (D-29) before the first non-US payout |
| R10 | **Free plans lack DPAs or retention controls** needed for C15 / D-08 | Medium / medium | D-43 vendor review before go-live: DPA, subprocessor list, retention and no-training terms for Supabase, Resend, Didit, Anthropic, PostHog, Sentry, LiveKit; S-18 lists each one |
| R11 | **Analytics drift into surveillance** (C9) | Low / high | PostHog replay off at project level, autocapture off on `/w/*`, no keystroke or input capture; CSP blocks third-party scripts; quarterly check in A-27 |
| R12 | **Single-user free plans** (Sentry Developer, Zoho 5 users, GitHub Free gates) | Certain on first hire / low | Triggers in §1 rows 11, 15 and 20; the cost is already in §6. No helpdesk seats exist: the support desk is built in (ADR-0021) |
| R13 | **Credit expiry** creates a surprise bill | Medium / low | Calendar reminder 30 days before each expiry; billing limits wherever offered (PostHog, Anthropic, Cloudflare notifications) |
| R14 | **Cloudflare pricing changes** (Workers Logs on 1 Dec 2026; Workflows step billing since 10 Aug 2026) | Certain / low | Re-check in December; Workflows usage stays far below the 500k included steps at all four sizes in §6 |
| R15 | **Hyperdrive to Supabase over IPv6** may not connect | Medium / medium | Spike in week 1 (ADR-0001 spike checklist, `35` R-157); fallback is the Supavisor session pooler (IPv4) or Supabase's IPv4 add-on (price not checked) |
| R16 | **GitHub Actions minutes run out**, stopping CI and the backup workflow | Medium / high (backups) | Levers keep use ≈ 1,450 minutes (§5); 70% alert; $10/month spending limit at the §1 row 20 trigger; `backup.yml` has a fallback (`33` §10.2) |
| R17 | **Supabase Free database reaches 500 MB** (job-run history, outbox) | Medium / medium | No-op runs of short-cadence jobs are rolled into `platform.job_run_daily_counts` after 7 days (R-139); `platform.check_quota_usage` alerts at 350 MB, which is the Pro trigger |
| R18 | **Unverified vendor assumptions** (items marked **[verify]**) | Medium / medium | One week-1 spike checklist in ADR-0001 (`35` R-157): Hyperdrive to Supabase (IPv6), `realtime.send()`, per-purpose Supabase secret keys, `BYPASSRLS` role creation, R2 bucket lock, `pgaudit`, Zoho Free forwarding, Resend daily-cap semantics, Browser Rendering quota, Sentry SDK on OpenNext, Workers preview aliases, GitHub Free private-repo features, Better Stack heartbeat periods; each outcome is written back into this document |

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
| Product analytics | PostHog EU Cloud Free (1 M events, 1 project), analytics only (ADR-0008) | Cloudflare Web Analytics (marketing only, cookieless, free) |
| Feature flags | `platform.feature_flags` (server-evaluated, versioned, audited; ADR-0029) | PostHog flags (rejected: third-party dependency on kill switches, consent question) |
| Errors | Sentry Developer (1 user, 5k errors) | Better Stack Free (100k exceptions); Sentry Team $26 |
| Uptime + status | Better Stack Free (10 monitors, 1 page; 7 allocated, ADR-0030) | OpenStatus Hobby (1 monitor, 10 min); OpenStatus Starter $30 |
| Logs | Workers Logs + Supabase logs | Axiom Personal (30-day retention); Better Stack (3 GB, 3 days) |

### 10.8 Secrets, CI

| Need | Chosen | Alternatives checked |
|---|---|---|
| Secrets | Doppler Developer (3 users free, machine identities free; service tokens, zero config syncs, ADR-0031) | Infisical Free (5 identities total); GitHub Environments only (write-only, no local sync; not available on Free private repos **[verify]**) |
| Key management | Doppler-held KEKs with WebCrypto envelope encryption (ADR-0017) | AWS KMS (paid trigger: HSM-backed keys required by a lab or SOC 2 control) |
| CI | GitHub Actions (2,000 min) | Self-hosted runner (free minutes, but our machine has to run it) |

### 10.9 E-signature, scheduling, CMS, search, video, email domain, helpdesk, PDF

| Need | Chosen | Alternatives checked |
|---|---|---|
| E-signature | In-house typed signature + Documenso Free (5 docs/month) | DocuSeal (AGPL self-host; cloud Basic: 10 request emails/month); Dropbox Sign API (from $75/month, test mode free) |
| Scheduling | Cal.com Free | Cal.com Teams $12/user |
| CMS | MDX in repo | Payload (MIT); Sanity Free (20 seats, public datasets) |
| Search | Postgres FTS | Meilisearch Cloud ($20+ after trial); Typesense Cloud (no permanent free tier found) |
| Video | LiveKit Build (5,000 min) | Daily (not checked); Jitsi |
| Domain mail | Zoho Mail Free | Google Workspace $7–8.40 **[3P]**; Cloudflare Email Routing (forwarding only; cannot share the apex MX with a mailbox host) |
| Helpdesk | Built-in support desk (ADR-0021) with a static Resend inbound route | Help Scout Free (dropped: no API or webhooks on Free **[3P]**); Chatwoot Free (2 agents, 500 conversations; v1 live-chat runner-up); Freshdesk (paid tiers from $19/agent annual; free tier not confirmed); Zoho Desk (trial) |
| PDF rendering | Cloudflare Browser Rendering behind `PdfRenderer` (row 35) | `pdf-lib` (fallback adapter for tabular documents) |

---

## 11. ADR-worthy decisions

ADR numbers are fixed by `35` §10 (R-156): ADR-0006, 0009, 0012, 0013, 0014 and 0015 stay reserved for the topics below; ADR-0007, 0008, 0010 and 0011 are written on this document's topics; ADR-0016 to 0019 carry `30`'s topics; ADR-0020 onward are new; `33`'s seven are ADR-0026 to 0032.

Written (`docs/decisions/`):

| ADR | Decision |
|---|---|
| ADR-0001 | Host the Next.js app on Cloudflare Workers via OpenNext (Workers Paid from launch), not Vercel; holds the week-1 spike checklist (R-157) |
| ADR-0002 | Supabase tier plan: Free until the first pay run, Pro before money is owed; no keep-alive. Decision 4 (backups) superseded by ADR-0028 |
| ADR-0003 | Background jobs: Postgres transactional outbox relayed by Cloudflare Cron into Queues and Workflows. **Superseded by ADR-0020** |
| ADR-0004 | Practitioner payouts: Stripe Connect + Stripe Global Payouts + Wise as gap rail; W-8BEN in-app, 1099 via Stripe |
| ADR-0005 | Identity verification: Didit behind a vendor-neutral port; Persona as fallback. Amended by ADR-0025 |
| ADR-0007 | Object storage split (Supabase Storage for private RLS objects, R2 for backups, exports, ISR cache and public assets) and the bucket catalogue |
| ADR-0008 | Analytics, consent and PostHog region: PostHog EU Cloud without replay, consent-gated in the app; Cloudflare Web Analytics for marketing (D-22, C9) |
| ADR-0010 | Secrets: Doppler as the source of truth, one secret per purpose |
| ADR-0011 | Ops console access: Cloudflare Access + Supabase MFA and step-up (deviation from OI-3's Google Workspace OAuth until the first hire) |
| ADR-0016 | Database access model (server-only), login roles and Supabase admin keys |
| ADR-0017 | Application-layer encryption and key management without a cloud KMS |
| ADR-0018 | One Ed25519 signing-key registry for Record and artifacts |
| ADR-0019 | Incident and personal-data breach notification model |
| ADR-0020 | Outbox, relay, jobs and run records (supersedes ADR-0003) |
| ADR-0021 | Built-in support desk; no third-party helpdesk at MVP |
| ADR-0022 | Event registry and consumer contract |
| ADR-0023 | Retention catalogue, erasure orchestration and legal holds |
| ADR-0024 | Amendments to the conventions and domain model (integration round 1) |
| ADR-0025 | Identity verification data minimisation (amends ADR-0005) |
| ADR-0026 | Monorepo and module packages |
| ADR-0027 | Test IDs as commitment evidence |
| ADR-0028 | Backups, restore drills and deletion replay (supersedes ADR-0002 decision 4) |
| ADR-0029 | Feature flags live in Platform only |
| ADR-0030 | Monitoring allocation on free plans |
| ADR-0031 | Secrets delivery without Doppler config syncs |
| ADR-0032 | Release process |

Reserved (write when the work starts):

| Proposed ADR | Decision to record | Trigger to write it |
|---|---|---|
| ADR-0006 | In-house typed e-signature for practitioner documents; Documenso for lab documents (answers E-18 open question, D-43) | Before E-17/E-18 build |
| ADR-0009 | Email domains: Zoho on the apex MX; Resend on `mail.` and `in.`; DMARC policy | At DNS setup |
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
