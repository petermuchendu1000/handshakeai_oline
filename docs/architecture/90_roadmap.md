# 90 · Roadmap

*Delivery plan · 8 October 2026 · Status: baseline v1 (proposed, pending founder sign-off) · Owner: founder (delivery), with Claude · Reads with: `CLAUDE.md`, `00`–`03`, `35_integration_resolutions.md` (binding; cited as R-nnn), `33_observability_testing_devops.md` (repository, CI, tests, release), `32_end_to_end_journeys.md` (journeys and hand-offs), `31_audit_ledger_events_jobs.md` (events, jobs, clocks), blueprint `00_README.md` (page priorities) and `09_decision_register.md` (D-01 to D-85)*

This document is the build plan from an empty repository to the MVP launch and beyond. It is written for one founder working with Claude: one person reviews, decides and signs; Claude writes most of the code, tests and copy drafts. It decides **the order of work**, what each milestone must contain, what gates it, which business decisions must be answered before it starts, and when each free tier turns into a bill.

**What it does not decide.** Designs (module documents `10`–`26`), vendors (`02`), test mechanics (`33`), event and job names (`31`), or any business value (the D-xx owners). Where a resolution in `35` changes a module document that has not been edited yet, this plan follows `35`.

**Definition of the releases** (blueprint `01` §2.1, `01_system_overview.md` §1.2):

| Release | Means | Pages |
|---|---|---|
| **MVP** | Recruit, qualify, run, pay and wind down **one paid engagement with one lab**, and say C1–C5 truthfully | 132 (plus provisional A-31, A-32 and the limited-access shell, R-158, D-66) |
| **v1** | Run 10+ concurrent engagements and publish the first Open Ledger | 50 |
| **v2** | Scale, self-serve and network effects | 7 |

Contents: 1 Summary · 2 Sequencing principles · 3 Phase 0: setup · 4 Milestones M1–M11 · 5 Dependency graph · 6 Schedule · 7 The first runnable vertical slice · 8 Launch readiness checklist · 9 Decision schedule · 10 After MVP: v1 and v2 · 11 Risk register · 12 Cost trajectory · 13 Page allocation index · 14 Open questions

---

## 1. Summary

| # | Milestone | Goal in one line | Weeks [est] | Ends (P50) |
|---|---|---|---|---|
| M0 | Phase 0: setup and spike | Accounts, repository scaffold, CI, environments, the ADR-0001 spike | 2 | 25 Oct 2026 |
| M1 | Platform kernel and identity | Outbox, jobs, clocks, audit, files, parameters, flags; sign-in, MFA, staff and lab access | 4 | 22 Nov 2026 |
| M2 | Decision Records, pay ledger and Commitment Register | The trust kernel: DR chain, reason codes, append-only pay lines and journal, copy gates that fail closed | 3 | 13 Dec 2026 |
| M3 | **First runnable vertical slice** | Listing → application → paid qualification → workspace → review → statement → two-person pay run, on staging | 4 (+1 holiday) | 17 Jan 2027 |
| M4 | Supply: profile, checks and admission | CV import, identity, credentials, work authorisation, eligibility, panels, waitlist, Work-First Intake | 4 | 14 Feb 2027 |
| M5 | Demand: labs, Standards and engagements | Lead to signed SOW, Standards with Rule Lock, panel spec, offers and signatures with Rate Lock, onboarding | 5 | 21 Mar 2027 |
| M6 | Production work, quality and delivery | All MVP brief types, Work log, Referee review, challenges, gold, pilot, quality dashboard, delivery batches | 5 | 25 Apr 2027 |
| M7 | Money end to end | Payout methods and tax forms, live rails, holds and disputes, late-pay compensation, lab invoicing | 3 | 16 May 2027 |
| M8 | Endings, Standing and appeals | Ending notices with wind-down pay, T&S cases, account reviews, restrictions, appeals, Standing centre | 4 | 13 Jun 2027 |
| M9 | Communications, support and privacy | Full notification catalogue, support desk, settings, data export, deletion and retention | 3 | 4 Jul 2027 |
| M10 | Public site, legal and trust surfaces | Marketing and legal pages, ops home, lab audit and security pages, every commitment behind its copy gate | 3 | 25 Jul 2027 |
| M11 | Launch readiness and private beta | Hardening, restore drill, legal and commitment sign-offs, one lab and one paid engagement in private beta | 4 | 22 Aug 2027 |
| – | **Public MVP launch** | Applications open; C1–C5 claimed only where A-27 says `claimed` | – | **about 23 Aug 2027** |

**MVP duration estimate: about 45 calendar weeks (P50) from a start on Monday 12 October 2026**, which is roughly 10.5 months, with a plausible range of 36 to 56 weeks (§6.1 states the assumptions). The schedule is driven by founder review and decision bandwidth, not by typing speed: 132 MVP pages, 17 module packages, about 400 tables and 43 MVP-blocking business decisions.

**First runnable vertical slice (M3, §7):** a visitor reads the public listing M-05, applies (E-01, E-05), completes a **paid** qualification brief in the workspace (E-12 in W-01/W-02), a Referee grades it in W-05, ops admits the applicant (A-02, A-03), the admitted practitioner submits one production pairwise brief (W-02, W-06) that a Referee reviews (W-05), the pay cycle closes, two staff approve the pay run (A-16, A-17), and the practitioner reads a pay statement (E-30) whose every line traces to Work log time. It runs on staging with seeded lab data and test-mode payouts by mid-January 2027.

---

## 2. Sequencing principles

| # | Principle | What it means in practice |
|---|---|---|
| SP1 | **Trust kernel first.** Platform kernel, identity, Decision Records and the pay ledger exist before any feature that decides about a person or owes money | M1 and M2 come before every product milestone. No command that is consequential (`00` §12.1) merges before `RecordDecision` exists; no screen that shows money merges before pay lines and the journal are append-only and tested |
| SP2 | **Vertical slices end to end.** Each milestone after M2 ships working pages through the real stack (page → Server Action → module command → outbox → subscriber → job → page), not layers | A milestone is "done" only when a seeded persona can walk its path on staging with JavaScript off where the page is an MVP read page (AP8) |
| SP3 | **Thin first, then widen.** The M3 slice touches nine modules at minimum depth; M4–M10 widen one area each | Tables are created with their final shape (AP14, expand-then-contract); depth (states, edge cases, ops tooling) arrives with the milestone that owns the area |
| SP4 | **Promises fail closed until proven.** Every commitment statement renders its pre-live variant until A-27 marks it `claimed` (R-116) | Copy gates and `ops.commitments` exist from M2, so no page written later can state a commitment by accident (CLAUDE.md principle 5) |
| SP5 | **Decisions are defaults, not blockers, for the build** (R-166) | Every open D-xx is a named parameter, flag or copy gate with the module's proposed default. A decision blocks **launch copy and claims**, not the code. §9 lists when each answer is needed |
| SP6 | **Money and rights before convenience.** Within a milestone, build the control and its test before the screen | Test IDs from the module documents are written first (DV3); `test:ids` fails CI when a built module lacks one |
| SP7 | **One concern per pull request, always releasable** | Trunk-based on `main` behind `release` flags (ADR-0029); unfinished pages are flagged off in production; every merge deploys to staging |
| SP8 | **Free tier first, meter running** | Each milestone names the accounts it opens and the triggers it can fire (§12); a paid line appears only with its `02` trigger and an ADR |
| SP9 | **Business track in parallel** | Entity, legal drafting, vendor DPAs (D-43), contracted reviewers (R-087) and the first lab conversation run beside the build, timed so they land before the milestone that needs them (§6, §9) |
| SP10 | **Ephemeral environment discipline** | Commit and push finished work at the end of every session (CLAUDE.md); each milestone ends with its `docs/` updates and the module documents' open questions marked |

---

## 3. Phase 0: setup (M0, weeks 1–2)

Goal: a repository that deploys an empty but real app to staging through CI, every Phase 0 account opened with 2FA, and the ADR-0001 spike answered so the rest of the plan does not rest on an unverified assumption.

### 3.1 Accounts, in the order of `02` §7

Phase 0 needs no entity and no spend. Turn on 2FA (TOTP or passkey; hardware key on GitHub, Cloudflare and Doppler) as each account is created, and add each one to the draft subprocessor list for S-18.

| Order | `02` §7 # | Account | Needed by | Notes |
|---|---|---|---|---|
| 1 | 1 | GitHub, private repo | M0 | Free private repositories may lack protected branches and environment reviewers **[verify]**: gates live inside the workflows (R-151, ADR-0032); gitleaks replaces secret scanning |
| 2 | 2 | Cloudflare (Free), zone `pantheonsai.com`, R2 bucket `pantheons-backups` | M0 | Nameservers moved; registrar transfer optional. Flat staging names (`staging-app.` etc., `33` §4.2) |
| 3 | 3 | Zoho Mail Forever Free | M0 | `founder@`; aliases `support@`, `security@`, `press@`, `privacy@`. Write ADR-0009 (email domains, DMARC) at DNS setup |
| 4 | 4 | Doppler Developer | M0 | Configs `dev`, `ci`, `preview`, `prd`, `backup`; one service token per workflow; zero config syncs (ADR-0031) |
| 5 | 5 | Supabase Free: `pantheons-staging`, `pantheons-prod` | M0 | Data API exposes no schema (R-071); create login roles `app_server`, `migrator`, `backup_reader` (R-073) |
| 6 | 6 | Resend Free | M1 | Domain `mail.` (send) and `in.` (inbound); wire Supabase custom SMTP; DMARC `p=quarantine` after a clean week |
| 7 | 7 | Sentry Developer | M0 | Server-side PII scrubbing; replay disabled (`platform.no_replay_config`) |
| 8 | 8 | PostHog EU Cloud (Free) | M10 | Not before ADR-0008's consent work lands; replay and autocapture off; billing limit set |
| 9 | 9 | Better Stack Free | M0 | U1–U3 and H4 in M0; H1 and H3 when the dispatcher and composite check exist (M1), H2 with the pay run (M3) (ADR-0030); `status.` CNAME later (S-12 is v1) |
| 10 | 10 | Didit (Free, sandbox) | M4 | Live only after the D-43 review (DPA, biometric retention) |
| 11 | 11 | Cal.com Free, Documenso Free | M5 | Help Scout is **dropped** (R-149, ADR-0021): the support desk is built in |
| 12 | 12 | Cloudflare Zero Trust Free | M0 | Access applications for staging, previews and later `ops.`; JWT verified in middleware (R-082) |

Phase 1 accounts (Workers Paid, Anthropic, entity, bank, Stripe live, Wise, startup programmes) and Phase 2 accounts (Supabase Pro, Resend Pro) open between M3 and M11, each at its trigger (§12).

### 3.2 Repository scaffold (`33` §19 steps 1–9)

| Step | Create | Done when |
|---|---|---|
| 1 | Root workspace: `package.json` (`packageManager`), `pnpm-workspace.yaml`, `turbo.json`, `tsconfig.base.json` (strict), ESLint flat config, Prettier, `lefthook.yml` with gitleaks, `.gitleaks.toml`, PR template (`33` §14) | `pnpm install && pnpm check` passes on an empty workspace |
| 2 | `packages/kernel`, `contracts`, `db`, `observability`, `testing`, `lexicon`, `tooling/*`, with typed IDs, money and time and their property tests | Money and typed-ID property tests pass |
| 3 | `tooling/arch` (dependency-cruiser, manifest checks, test-ID registry per ADR-0027) and `pnpm gen:module <schema>`; generate all 17 module packages empty | A deliberate cross-module import fails CI (ADR-0026) |
| 4 | `supabase/` with the first migrations: `app.uuid_v7`, `app.uuid_v5` (R-020), `app` RLS helper schema (R-086), `platform.forbid_mutation` and the TRUNCATE guard (R-115 d), writer roles; pgTAP catalogue tests; `db:lint` (Squawk + custom rules) | `pnpm test:db` passes and fails on a table without RLS |
| 5 | `apps/web` (OpenNext, edge middleware host routing and `/__surface` chooser, `env.ts`, public-config script, `/api/health`, Sentry, error pages S-06 and S-07) and `apps/jobs` (one cron calling relay and dispatcher stubs, queue consumer stubs) | `pnpm preview:worker` serves `/api/health`; `wrangler deploy --dry-run` size check passes |
| 6 | `.github/workflows`: `ci.yml`, `main.yml`, `deploy-production.yml`, `backup.yml`, `restore-drill.yml`, `weekly.yml`, `staging-reset.yml`; `dependabot.yml` | A PR runs `verify`; a merge to `main` deploys to staging |
| 7 | Wiring: Doppler service tokens, Better Stack monitors, Sentry cron and uptime monitors, Cloudflare Access on staging and previews | A test alert reaches the founder by email |
| 8 | `tooling/seed` (profiles `minimal`, `preview`, `e2e`, canaries) and `apps/e2e` (`smoke`, `js-off`, `a11y`, `privacy` projects) against the skeleton | e2e smoke passes on `main` |
| 9 | First production backup and first restore drill (empty database), including the deletion-replay step (ADR-0028) | `restore-drill.yml` passes; H4 green |

### 3.3 CI and environments

- **Environments** follow `33` §4.1: local (Docker Supabase, fakes), CI (ephemeral local Supabase per job), preview (per PR, `pr-<n>` alias, Cloudflare Access), staging (`main`, shared `pantheons-staging`, preview seed, weekly reset, cron on for `environment_scope = 'all'` schedules, R-140) and production (founder-dispatched deploys only, ADR-0032).
- **CI** is `33` §5: `verify` on every PR (lint, typecheck, unit, property, contract, architecture, copy lint, test IDs, migration lint, gitleaks, contract schema diff), `db` on non-draft PRs that touch data, preview and e2e on demand. Budget ≈ 1,450 of 2,000 free minutes (R-150); the 70% alert is wired in M1 with `platform.check_quota_usage`.
- **Production** is created in M0 but receives no real user data until M11. The first production deploy proves `deploy-production.yml` end to end: gate → backup → migrate → deploy → verify.

### 3.4 The OpenNext-on-Workers spike (ADR-0001 decision 5, R-157)

One time-boxed spike (3 to 4 days inside M0). Each outcome is written back into ADR-0001's spike section and the owning document.

| # | Check | Pass condition | If it fails |
|---|---|---|---|
| S1 | Supabase Auth sign-in from a Server Action on Workers | Email code sign-in sets the session cookie; `iam` claims readable server-side | Fall back to Auth's PKCE route handler pattern |
| S2 | Server Action writing through Hyperdrive inside `db.withActor` (set local role and claims) | Insert visible under RLS; a foreign-tenant read returns nothing | Supavisor session pooler (IPv4) instead of the direct IPv6 string (`02` R15) |
| S3 | ISR marketing page with the R2-backed OpenNext cache | Revalidation works; page renders with JS off | Static generation with on-demand revalidation only |
| S4 | `after()` and one edge middleware host route | After-commit nudge runs; `app.` and `ops.` route to their shells | Move after-commit work to a queue send |
| S5 | Bundle size | `wrangler deploy --dry-run` under the Workers limit with headroom | Split heavy routes; exit path is Vercel Pro ($20/month, ADR-0001) |
| S6 | `realtime.send()` inside a writer transaction delivers on commit to a private channel (R-075) | Subscriber receives only its own topic | Server broadcast with the acting user's JWT, never an admin key |
| S7 | Per-purpose Supabase secret keys; legacy `service_role` disabled (R-072) | Two keys, each usable only by its port | One key loaded by both ports only |
| S8 | `backup_reader` with `BYPASSRLS` (R-073); `pgaudit` availability | Role created; dump runs as it | `postgres` password in Doppler `backup` only |
| S9 | R2 bucket lock on `pantheons-backups` (R-130) | 30-day lock set | Object versioning plus a separate write-only token |
| S10 | Workers preview aliases; Sentry SDK on OpenNext; Browser Rendering quota on Workers Paid (R-152) | Alias URL per PR; errors reach Sentry with source maps; quota recorded | Preview without alias (one preview at a time); `pdf-lib` adapter for PDFs |
| S11 | GitHub Free private-repo features; Better Stack heartbeat periods; Resend daily-cap semantics; Zoho Free forwarding (R-149) | Each recorded as fact in `02` | The fallbacks named in `35` R-149, R-150, R-151 |

**Exit criterion:** ADR-0001 moves from Proposed to Accepted, or the exit path is triggered by its own ADR. M1 does not start on an unanswered S1, S2 or S5.

### 3.5 M0 definition of done

- Every Phase 0 account in §3.1 that M0 needs exists with 2FA and is listed in the subprocessor draft.
- `33` §19 steps 1–9 green; the spike table filled in; ADR-0001 accepted; ADR-0009 written.
- S-06 and S-07 render on staging; `/api/health` is watched by U2 and Sentry's uptime monitor.
- Cost so far: the domain only (~$0.92/month amortised, `02` §6.2).

---

## 4. Milestones

Each milestone is a table with the same rows. Conventions:

- **Modules and tables** name the module package (`modules/<schema>`) and the tables whose migrations land in this milestone, in their final shape (AP14). Migrations follow `33` §6.2: `YYYYMMDDHHMMSS_<schema>_<description>.sql`, one schema per file, RLS enabled and forced, named policies, append-only trigger and TRUNCATE guard on ledgers, a pgTAP file per table.
- **Pages** are blueprint IDs first built in this milestone. "thin" means a page that a later milestone widens; §13 is the full allocation.
- **Events and jobs** use the canonical names of `31` §3 as amended by `35` (producer's name wins, R-031). A subscriber is listed under the consuming module.
- **Tests that gate it** are canonical test IDs (ADR-0027; the legacy prefixes `iam_`, `prf_`, `vet_`, `wrk_`, `plt_` normalise to `iam.`, `profile.`, `vetting.`, `work.`, `platform.`). Every test named in the module documents for the tables and commands built in the milestone is also required (`test:ids`); the ones listed are the gate the founder checks by name.
- **Commitments** says which commitment controls become *true in the running system*. None is *claimable* until A-27 marks it `claimed` (R-116), which needs its D-xx answered and two eligible humans for every two-person rule it depends on (R-087, D-73). Claims are switched on in M11.
- **Decisions first** are the decision-register rows whose answer must exist (or whose default must be explicitly accepted by the owner) before the milestone's pages can carry final copy. The build itself proceeds on defaults (R-166).

### 4.1 M1 · Platform kernel and identity (weeks 3–6)

| | |
|---|---|
| **Goal** | Every later module can append events, run jobs, start clocks, write audit rows, store files, read parameters and flags, and act as an authenticated actor under RLS. Practitioners, lab users and staff can sign in |
| **Modules and tables** | **26** `platform.outbox_events` (insert-only), `outbox_pending`, `consumer_receipts`, `job_runs`, `job_run_daily_counts` (R-139), `schedules`, `idempotency_keys`, `audit_log` (+ `audit_daily_rollups`), `files`, `sla_definitions`, `sla_clocks`, `sla_clock_events`, `business_calendars`, `config_parameters`, `feature_flags` (ADR-0029), `change_proposals`, `countries` (`region_group`, R-004), `currencies`, `languages`, `reference_codes`, `rate_limit_counters`, `retention_policies` (34 §4.2 codes, R-121), `retention_targets`, `deletion_receipts`, `legal_holds`, `webhook_inbox`, `incidents`, `signing_keys` (R-079). **10** `iam.users`, `contact_points`, `contact_point_challenges`, `sign_in_attempts`, `auth_throttles`, `session_contexts`, `mfa_recovery_codes`, `staff_members` (`is_external`, `github_login`, R-087, R-089), `roles`, `access_grants`, `access_grant_revocations`, `lab_memberships`, `lab_invitations`, `lab_access_policies` (`requires_mfa`, R-080). **11** `profile.practitioners` (created from `iam.user.created`, R-069). **22** minimal: `comms.templates`, `template_versions`, `messages`, `message_bodies`, `message_deliveries`, `send_budgets`, `suppressions` (sign-in emails through 10's Send Email Hook, R-165). Libraries: `db.withActor`, kernel command set (R-026), `KeyWrapPort` and `encryptedFields.ts` (ADR-0017), `ArtifactSigner` (ADR-0018), `getParameter`, flags client |
| **Pages** | S-01, S-02, S-03, S-04, S-05, S-10, E-50, A-29 (thin: staff list, grants, TOTP status) |
| **Events and jobs** | Events: `iam.user.created` (`is_urgent`), `iam.auth_email.sent`, `iam.sign_in.new_device`, `iam.mfa_factor.enrolled`, `iam.staff_access.granted`, `platform.file.scanned`. Jobs (one cron, ADR-0020): `platform.relay_outbox`, `platform.dispatch_due_jobs` (H1), `platform.sweep_clocks`, `platform.check_critical_schedules` (H3), `platform.check_quota_usage`, `platform.rollup_audit_daily`, `platform.scan_file`, `platform.sync_schedules`, `iam.expire_grants`, `iam.prune_unconfirmed_auth_users`, `iam.reconcile_auth_users`. GitHub Actions: `backup.yml` (H4), `restore-drill.yml` |
| **Tests that gate it** | `platform.append_only_tables_reject_update_delete`, `platform.dispatcher_no_double_run`, `platform.catalogue.definer_search_path_pinned`, `platform.signed_url_requires_rls_read`, `platform.storage_prefix_matches_tenant`, `platform.clock_events_append_only`, `platform.no_replay_config`; `iam.sign_in_enumeration_safe`, `iam.signup_collects_email_only`, `iam.revoked_session_reads_nothing`, `iam.staff_rls_requires_aal2`, `iam.no_self_grant`, `iam.grant_requires_expiry`, `iam.membership_project_cross_tenant_denied`, `iam.phone_not_auth_factor`; L6 Worker-runtime tests for relay ordering, receipts and DLQ; CI checks `events_subscribers_resolve` and `events_schema_matches_producer` (R-031); the admin-key import fence (R-072) |
| **External accounts** | Resend (custom SMTP for Supabase Auth, raised hourly limit), Zoho aliases, Turnstile widget on S-01 |
| **Commitments (controls true)** | C15 foundations (email-only sign-up, application-layer encryption, signed URLs only); C16 foundations (tenant isolation tests on every tenant table, staff access mirrored to the tenant's audit view). Not claimable |
| **Decisions first** | D-12 (authentication and security-tier policy; build defaults R-084), D-13 (account created at E-01 submit or after confirmation). Non-blocking: D-21 (LinkedIn sign-in, default off), D-23 (cooling-off, placeholder) |
| **ADRs** | Implements ADR-0010, 0011, 0016, 0017, 0018, 0020, 0029, 0031; no new ADR |
| **Definition of done** | A practitioner persona signs in by email code on staging; a staff persona needs a verified Cloudflare Access JWT plus TOTP for `staging-ops.`; a forged Access header is refused. One cron drives relay and dispatcher with H1 green; an event survives a forced consumer failure and replays without a duplicate effect. A clock starts, sweeps and breaches on a test definition. `platform.check_quota_usage` alerts at 70% of a lowered test threshold. Nightly backup and drill pass against the populated schema |

### 4.2 M2 · Decision Records, pay ledger and Commitment Register (weeks 7–9)

| | |
|---|---|
| **Goal** | The rest of the trust kernel: every consequential command can write a hash-chained Decision Record with reasons and evidence in its own transaction; money can only ever be appended; no page can state a commitment that A-27 has not marked `claimed` |
| **Modules and tables** | **18 (kernel part)** `standing.decision_records`, `decision_record_texts`, `decision_action_types`, `reason_code_families` (seeded table, R-112), `reason_codes`, `reason_code_versions`, `evidence_items` (no `is_legal_hold`, R-122), `evidence_citations`, `decision_chain_days` (`anchor_root_sha256`, R-115), `decision_chain_anchors`, `decision_chain_verifications`; kernel commands `RecordDecision`, `AttachEvidence`. **17 (ledger core)** `pay.contracting_entities`, `rate_methods`, `rate_method_versions`, `rate_cards` (`pay_location_group`, R-004), `fx_rates` (ECB, R-153), `accounting_periods`, `gl_accounts`, `journal_entries`, `journal_postings`, `gl_account_balances`, `pay_cycles`, `pay_lines`, `pay_line_events` (incl. `superseded`), `pay_line_states`, `adjustments`, `wind_down_calculations`; queries `GetRateCard`, `GetPayOwed`, `GetBriefPayStatus` (R-070, R-100). **25** `ops.commitments`, `commitment_versions`, `commitment_parameters`, `enforcement_controls`. **23** `content.copy_gates`, `copy_gate_usages`; the `<Gate>` component in `packages/ui` |
| **Pages** | A-27 (Commitment Register status: commitments, parameters awaiting sign-off, enforcement-test results) |
| **Events and jobs** | Events: `standing.decision.recorded`, `standing.chain.anchored`, `standing.chain.verification_failed` (26 opens an integrity incident, R-050), `standing.reason_codes.published`, `pay.rate_method.published`, `pay.pay_line.accrued` (payload per R-051), `content.copy_gate.changed`. Jobs: `standing.seal_chain_day`, `standing.anchor_chain_day` (FreeTSA + OpenTimestamps), `standing.verify_chain`, `pay.reconcile_ledger_integrity`, `ops.run_control_probes`, `content.reconcile_gates`; CI-token endpoints `ops.list_enforcement_tests`, `ops.record_enforcement_tests` (R-090) |
| **Tests that gate it** | `standing.dr_chain_verifies`, the seal-lock test for R-115(b), `pay.c5.no_negative_without_fraud_finding`, `pay.journal.practitioner_liability_never_negative`, `pay.journal.bypass_function_fails_at_commit`, `pay.journal.no_posting_into_closed_period`, `pay.c17.draft_method_never_quotes`, `pay.c15.no_bank_or_tin_columns`, `ops.params.immutable_after_approval`, `content.gate_fails_closed_to_prelive`, `content.no_raw_statistics`; the generic integration test "every `consequential: true` command writes a DR in the same transaction" (`33` §14); property tests for chain serialisation (`31` §6.3) and journal balance |
| **External accounts** | None (FreeTSA and OpenTimestamps need no account) |
| **Commitments (controls true)** | C4 and C5 foundations (DR with reasons and evidence; X3: accepted pay never decreases without a fraud-finding DR); SP4 in force: all C1–C22 render pre-live |
| **Decisions first** | D-25 (pay cadence, cutoff, time zone: parameter defaults), D-26 (submitted time payable; default `on_submission`, R-101), D-30 (pay-setting method; default global parity), D-73 (how commitments go live; A-27 workflow). Legal starts the practitioner-facing wording of reason-code families (R-112) |
| **ADRs** | ADR-0013 (DR chain anchoring) written with `standing.verify_chain` (`02` §11) |
| **Definition of done** | On staging a fixture command writes a DR with two evidence items; the day seals at 00:xx, anchors with both services and verifies; a deliberate row edit in a scratch database is detected. Pay lines accrue from a fixture event, the journal balances, a negative adjustment without a fraud-finding DR is refused. A-27 lists C1–C22 as not claimable; a seeded page using a gated phrase renders its pre-live variant |

### 4.3 M3 · First runnable vertical slice (weeks 10–14, including one holiday week)

The full step-by-step slice, with commands, events, tables and tests, is §7. This table is its milestone summary.

| | |
|---|---|
| **Goal** | Prove that the modules compose: one applicant goes from a public listing to a pay statement and a two-person pay run, every hand-off fires once, every minute asked for is paid, and every decision has a named human and a DR |
| **Modules and tables** | **12** `vetting.applications`, `application_steps`, `application_events`, `application_intents`, `qualifications`, `qualification_engagements`, `qualification_attempts`, `qualification_brief_grades`, `qualification_results`, `qualification_result_criteria`, `score_band_schemes`, `vetting_decisions`, `vetting_decision_drafts`, `vetting_texts`, `case_notes`. **13 (thin)** `labs.lab_orgs`, `projects`, `engagements`, `engagement_listings`, `standards`, `standard_versions`, `standard_clauses`, `training_modules` (seeded, no lab UI). **14 (thin)** `staffing.panels`, `intake_settings`, `demand_forecasts`, `expected_wait_publications`, `panel_memberships`, `offers`, `placements`, `placement_onboarding_steps` (commands only, no pages). **15** `work.brief_types`, `brief_type_versions`, `brief_config_versions`, `items`, `briefs`, `brief_drafts`, `brief_draft_answers`, `submissions`, `submission_payloads`, `work_log_events`, `work_sessions`, `work_eligibility` (`ready_at`, R-040), `brief_queue_counts`. **16** `quality.review_policies`, `submission_assessments`, `referee_qualifications` (seeded), `referee_assignments`, `reviews`, `review_issues`, `issue_messages`, `item_verdicts`, `quality_texts`. **17** `payees`, `pay_runs`, `pay_run_items`, `pay_run_item_lines`, `pay_run_exceptions`, `statements`, `statement_lines`, `statement_documents`, `payout_attempts`, `payout_attempt_events`, `pay_rails`. **22** catalogue engine: `comms.notification_types` (`trigger_events`, `recipient_rule`, R-034), `in_app_notifications`, `notification_preferences` (defaults only). **11** minimal profile fields used by the checklist |
| **Pages** | M-05, E-01, E-05, E-11, E-12, E-14, W-01 (thin), W-02, W-05 (thin), W-06, E-29 (thin), E-30 (thin), A-02 (thin), A-03 (thin), A-16 (thin), A-17 (thin), S-24, S-25 (S-25.1, .5, .6, .7 only) |
| **Events and jobs** | `vetting.application.started`, `.completed`, `vetting.qualification.invited`, `vetting.qualification_attempt.started`, `.submitted`, `vetting.qualification_result.issued` (R-001 payload), `vetting.application.decided`, `staffing.panel_membership.admitted` / `.waitlisted`, `staffing.placement.started`, `.ready`, `work.brief.reserved`, `work.brief.submitted`, `work.work_session.closed` (R-051 payload), `quality.submission.sampled`, `quality.review.started`, `quality.review.approved`, `quality.item.finalised`, `pay.pay_line.accrued`, `pay.cycle.closed`, `pay.pay_run.prepared`, `.approved`, `.sent`, `pay.statement.published`, `pay.payout.succeeded`. Subscribers: 15 `OpenReviewSession` (R-038), 17 `AccrueWorkTime`, 14 `AdmitToPanel`, 22 `comms.notify_from_catalogue`. Jobs: `pay.close_cycle`, `PayRunWorkflow`, `pay.prepare_deadline_check` (H2), `work.return_expired_reservations`, `work.reconcile_work_log`, `vetting.expire_qualification_attempts` |
| **Tests that gate it** | New suite `e2e.slice_listing_to_statement` (register it; becomes a subset of `e2e.j1_practitioner_lifecycle` and `e2e.j3_money_flow`); `pay.c1.qualification_paid_regardless_of_result`, `pay.c1.every_closed_session_accrues_lines`, `pay.c5.statement_before_money`, `pay.c6.statement_rederivation_matches`, `pay.payout.crash_after_call_does_not_duplicate`; `work.c1_every_terminal_path_closes_session`, `work.c3_brief_pin_immutable`, `work.c9_no_content_columns`, `work.c9_event_schema_matches_policy`, `platform.csp_blocks_third_party_on_workspace`; `quality.c1.referee_work_has_work_session`, `quality.c10.referee_must_be_field_qualified`, `quality.d09.qualification_answers_not_gold`; `vetting.c8_decision_requires_human_actor`, `vetting.c8_ai_summary_cannot_decide`, `vetting.c8_decline_has_reason_band_and_change`, `vetting.c7_admit_blocked_at_capacity`; `comms.rights_message_always_in_app`; hand-off tests `e2e.handoff_<nn>` for HO-01 to HO-05 (R-146) |
| **External accounts** | Stripe account in test mode (no entity needed for test mode), or the `FakeRail` adapter if test-mode Connect onboarding is not usable without an entity **[verify]** |
| **Commitments (controls true)** | C1 for qualification, brief and review time; C8 (human admission with reasons or a band); C9 (Work log events only, workspace CSP); C10 partial (field-qualified Referee; challenge path arrives in M6) |
| **Decisions first** | D-01 (C1 threshold for unpaid required steps), D-06 (pause detection, paste logging: the Work log design depends on it), D-09 (qualification answers never gold, default), D-34 (Referee pay basis; default hourly, R-117), D-39 (SLA values for `SLA-APP-DECIDE`, `SLA-QUAL-RESULT`), D-40 (naming policy for decision-makers and Referees), D-61 (score-band scheme), D-62 (verdict-scale house defaults). Non-blocking: D-47, D-48 |
| **ADRs** | None new |
| **Definition of done** | §7.4 |

### 4.4 M4 · Supply: profile, checks and admission (weeks 15–18)

| | |
|---|---|
| **Goal** | Real applicants can build a profile from a CV, pass identity, credential and work-authorisation checks, learn whether they can work from their country, and be admitted or waitlisted by Work-First Intake with honest expected waits |
| **Modules and tables** | **11** `profile.cv_documents`, `experience_entries`, `practitioner_fields`, `practitioner_languages`, `professional_links`, `credentials`, `credential_verifications`, `registries`, `identity_verifications`, `practitioner_identities`, `work_authorisations` (+ `work_authorisation_texts`, R-126), `availability`, `pseudonyms`, `taxonomy_versions`, `taxonomy_suggestions`, `pool_index`; access view `profile.lab_pseudonyms_v`; reporting views `rv_credentials`, `rv_practitioner_dimensions` (R-008). **12** `vetting.jurisdiction_eligibility`, `eligibility_check_counts`, `ai_assist_summaries`. **14** `staffing.waitlist_subscriptions`, `waitlist_notifications`, `candidate_features` (`is_deletion_pending`, R-059). **26** search: `platform.search_documents` (Postgres FTS, `IndexDocument`). Ports: `CvParser` (Anthropic, labelled AI assist, C8), `IdentityVerifier` (Didit, ADR-0005 as amended by ADR-0025), `RegistryLookup` |
| **Pages** | E-02, E-03, E-04, E-06, E-07, E-08, E-09, M-13, S-11, A-04, E-15, E-16, M-04, M-19, A-05, E-47; widens E-05, A-02, A-03 (AI summary, bulk confirm) |
| **Events and jobs** | `profile.cv.uploaded`, `.parsed`, `.parse_failed`, `profile.credential.added`, `.verified`, `.unverifiable`, `profile.identity_verification.started`, `.passed`, `.failed`, `.manual_review_requested`, `.referred`, `profile.work_authorisation.declared`, `vetting.jurisdiction.eligibility_changed`, `staffing.panel.forecast_computed`, `staffing.panel.expected_wait_published`, `staffing.panel_membership.expected_wait_slipped`, `staffing.waitlist.subscribed`, `.notified`. Jobs: `profile.parse_cv` (Workflow), `profile.run_registry_lookup`, `profile.reconcile_identity_sessions`, `profile.purge_vendor_identity_data`, `profile.expire_credentials`, `vetting.generate_ai_summary`, `vetting.refresh_checklists_nightly`, `vetting.propose_capacity_waitlist`, `staffing.compute_demand_forecasts`, `staffing.notify_waitlist`, `staffing.reorder_waitlist`; webhook intake `platform.ReceiveWebhook` with the Didit allowlist (R-092) |
| **Tests that gate it** | `profile.c15_no_biometric_storage`, `profile.c15_cv_parse_adapter_requires_no_training_terms`, `profile.c15_vendor_deletion_on_schedule`, `profile.c4_idv_failure_routes_to_person`, `profile.c4_unverifiable_requires_human`, `profile.c16_verification_requires_method_and_evidence`, `profile.c20_availability_not_lab_visible`; `vetting.c1_required_steps_over_threshold_paid`, `vetting.c7_no_forecast_waitlist_only`, `vetting.c8_decider_field_qualified`, `vetting.c15_screening_not_lab_visible`; `staffing.admit_beyond_intake_becomes_waitlist`, `staffing.no_forecast_forces_waitlist_only`, `staffing.published_wait_never_shorter`; `e2e.j1_practitioner_lifecycle` steps through admission |
| **External accounts** | Didit sandbox (live after D-43), Anthropic API console with a monthly spend limit and confirmed no-training terms (`02` §7 #18, prepaid credits), Cloudflare Turnstile on M-13 and M-19 |
| **Commitments (controls true)** | C7 (Work-First Intake: no admission beyond forecast demand; waits published and never shortened), C8 complete (AI summary labelled and never decides), C15 (no ID images or biometrics stored, R-091), C13 partial (sector shown on listings) |
| **Decisions first** | D-02 (jurisdictions and contracting model: drives E-08, M-13), D-15 (sanction-region wording on S-11), D-41 (forecast policy), D-42 (credential registries per field and country), D-43 (Didit and Anthropic contracts before live use), D-46 (taxonomy owner), D-08 (retention for CVs and vendor data, provisional values R-132), D-72 (proctored listings on the board), D-74 (client disclosure on listings). Non-blocking: D-51, D-52, D-69, D-70 |
| **ADRs** | ADR-0012 (LLM use: labelled AI assist, no-training terms, per-route model by eval) before E-02; ADR-0014 (search on Postgres FTS, Meilisearch trigger) with the M-04 filters |
| **Definition of done** | A preview applicant uploads a CV and sees parsed, editable fields labelled as AI-assisted; passes Didit sandbox; a credential is verified by a staff persona on A-04 with method and evidence; M-13 answers from `vetting.jurisdiction_eligibility` and the rail table, never hard-coded countries; with demand set to zero the next admission becomes a waitlist place with a published expected wait. No ID image exists in Storage or `webhook_inbox` (canary scan) |

### 4.5 M5 · Demand: labs, Standards and engagements (weeks 19–23)

| | |
|---|---|
| **Goal** | A lab can go from the scoping form to a signed SOW, author a Standard and publish it with Rule Lock, specify a panel, and see offers go out; practitioners can accept an offer, sign, be placed at a locked rate, and complete onboarding to `ready` |
| **Modules and tables** | **13** `labs.leads`, `project_scopes`, `project_scope_steps`, `project_phase_changes`, `sows`, `sow_versions`, `sow_comments`, `sow_signatures`, `sow_signature_texts`, `standard_clause_comments`, `standard_version_approvals`, `standard_releases` (`withdrawn`, R-011), `workflows`, `workflow_versions` (house default only at MVP), `engagement_notices`, `engagement_notice_acknowledgements`, `billing_accounts`; engagement fields `wind_down_billing` (R-104), `client_name_disclosure` (R-159). **14** `staffing.panel_specs`, `panel_spec_requirements`, `panel_spec_composition_targets`, `matching_policy_versions`, `match_runs`, `match_candidates`, `offer_revisions`, `document_signatures` (+ `document_signature_texts`, R-126), `placement_rate_changes`. **15** `work.training_progress`. **10** lab membership management, `iam.lab_membership_projects` |
| **Pages** | M-43, L-01 (thin), L-02, L-03, L-04 (thin), L-05, L-07, L-21, A-06, A-07 (thin), A-08, A-09, E-17, E-18, E-20, E-21, E-23, E-24, E-25, S-26 (offer and Standards-change notices; ending notices arrive in M8) |
| **Events and jobs** | `labs.lead.submitted`, `labs.lab_org.created`, `labs.project.created`, `labs.project_scope.submitted`, `labs.sow.sent`, `labs.sow.signed`, `labs.project.phase_changed`, `labs.standard_version.submitted`, `.approved`, `labs.standard_release.published`, `.effective`, `.withdrawn`, `labs.training_module.published`, `labs.engagement.opened`, `labs.engagement.rate_raised`, `labs.engagement.requirements_changed` (R-053), `labs.engagement_notice.issued`, `staffing.panel_spec.confirmed`, `staffing.match_run.completed`, `staffing.offer.sent`, `.accepted`, `.declined`, `.expired`, `staffing.placement.started`, `.ready`, `staffing.placement.rate_raised`, `work.training.completed`. Subscribers: 14 `RaisePlacementRate` on `labs.engagement.rate_raised` (R-052), 12 checklist refresh (R-053). Jobs: `labs.make_release_effective`, `labs.close_due_engagements`, `labs.flag_pause_deadlines`, `staffing.countersign_documents`, `staffing.mark_ready_on_start_date`, `staffing.compute_offer_parity`; clocks `SLA-RULE-GRACE`, `SLA-LEAD-REPLY`, `SLA-SOW-DRAFT` |
| **Tests that gate it** | `staffing.placement_rate_never_decreases` (X1), `staffing.offer_rate_not_below_rate_card`, `staffing.offer_revision_never_lowers_terms`, `staffing.offer_requires_sector_label`, `staffing.offer_monitoring_matches_listing`, `staffing.signature_binds_document_hash`, `staffing.matching_uses_only_allowlisted_factors`, `staffing.match_run_replay_is_identical`, `staffing.lab_read_models_pseudonymous`, `staffing.lab_commands_never_target_individuals`; `labs.c3_scheduled_version_is_immutable_for_every_role`, `labs.c3_rate_increase_requires_notice`, `labs.c3_release_not_withdrawable_after_effect`, `labs.c3_urgent_release_requires_three_people`, `labs.c2_sow_requires_wind_down_estimate`, `labs.c1_training_module_requires_estimate`, `labs.c13_listing_requires_sector`, `labs.c13_client_name_requires_permission_file`, `labs.c20_lab_commands_have_no_practitioner_inputs`, `labs.x10_lab_read_models_have_no_identifiers`; `pay.c3.line_rate_never_below_locked_rate`, `pay.c3.method_publish_cannot_lower_placements`; `e2e.j2_lab_lifecycle` through `ready` |
| **External accounts** | Cal.com Free (M-43 scoping calls), Documenso Free (lab SOW and MSA signatures; in-house typed signature for practitioner documents) |
| **Commitments (controls true)** | C3 (Rate Lock: no path lowers a locked rate; Rule Lock: releases carry notice, reason and grace, work judged against its pinned version); C13 (sector at the start, client name only with permission); C20 product controls (labs direct work, not people); C1 for training time |
| **Decisions first** | D-03 (what counts as an ending or notice-triggering change), D-44 (Standards-change governance and minimum grace), D-45 (onboarding content and paid refreshers), D-27 (expected-hours basis, for the offer's wind-down example, R-105), D-32 (pay-share disclosure on L-03), D-33 (wind-down billed or absorbed; default absorbed, R-104), D-74. Non-blocking: D-77 (rival-lab neutrality, default rule), D-78, D-79 (pricing), D-82 |
| **ADRs** | ADR-0006 (in-house typed e-signature for practitioner documents; Documenso for lab documents) before E-17/E-18 |
| **Definition of done** | On staging a lab persona submits M-43, a staff persona converts the lead, the lab completes L-02, signs the SOW on L-03 (Documenso sandbox) with an "Ending early" estimate from `pay.CalculateWindDown` in `projection` mode (R-103), publishes a Standard (lab approver plus our Standards approver, D-44 default), and confirms a panel spec on L-07. Offers reach admitted personas, who accept and sign on E-17/E-18 and reach `ready` through E-20/E-21; a later rate raise reaches every active placement; an attempt to lower a rate fails at the database |

### 4.6 M6 · Production work, quality and delivery (weeks 24–28)

| | |
|---|---|
| **Goal** | Production runs at MVP depth: both MVP brief families, honest Work log and time corrections, problem reports, Referee review with rework, challenges decided by a second Referee, gold checks, pilot and calibration, the lab quality dashboard, and delivery batches the lab accepts |
| **Modules and tables** | **15** `work.time_corrections`, `skips`, `problem_reports`, `item_imports`, `work_log_notes`, `work_process_events` (D-06 allowlist), `brief_queue_counts`. **16** `quality.challenges`, `challenge_points`, `challenge_decisions`, `gold_sets`, `gold_set_versions`, `gold_items`, `adjudications`, `calibration_rounds`, `calibration_results`, `pilot_rounds`, `pilot_criterion_results`, `rating_observations`, `agreement_methods`, `agreement_runs`, `agreement_snapshots`, `ceiling_references`, `lab_issues` (internal only at MVP), reporting views `rv_project_agreement`, `rv_project_gold_accuracy`, `rv_review_challenges`. **21** `delivery.export_schemas`, `delivery_schedules`, `delivery_batches` (`kind`, `cancelled`), `batch_items`, `batch_item_exclusions`, `batch_criterion_results`, `batch_rework_items`, `batch_acceptances`, `delivery_files`, `datasheets` (download-only destinations at MVP, R-154). **13** `labs.usage_records`, `usage_allocations` (usage from `work.work_session.closed`, R-094) |
| **Pages** | W-03, W-07, W-08, E-26, E-27, E-28, E-31, A-11, A-13, A-14, L-10, L-11, L-13, L-15, L-16; widens W-01, W-05, A-07 (Deliveries tab, R-160) |
| **Events and jobs** | `work.brief.opened`, `.skipped`, `.returned`, `.resubmitted`, `.voided`, `work.problem_report.submitted`, `.acknowledged`, `work.time_correction.requested`, `.decided`, `work.work_session.credited`, `work.item_import.completed`, `quality.review.rework_requested`, `.escalated`, `quality.submission.not_accepted` (R-039), `quality.challenge.submitted`, `.assigned`, `.decided`, `quality.gold_set.published`, `quality.calibration_round.issued` (R-037), `.completed`, `quality.pilot.decided`, `quality.agreement.computed`, `quality.quality_alert.raised`, `delivery.batch.prepared`, `.ready`, `.delivered`, `.accepted`, `.rework_requested`, `.superseded`, `delivery.datasheet.generated`. Subscribers: 15 `IssueCalibrationBriefs`, `MarkBriefNotAccepted`, `RefreshGoldCheckPool`; 16 `onBatchReworkRequested` (R-041), calibration start on `work.training.completed` (R-099); 17 `AccrueOutageCredit`. Jobs: `quality.compute_agreement`, `quality.release_stale_reviews`, `quality.expire_challenge_drafts`, `delivery.prepare_batch` (Workflow), `work.process_item_import`; clocks `SLA-CHALLENGE`, `SLA-PROBLEM-ACK` |
| **Tests that gate it** | `quality.c10.every_decisive_review_is_challengeable`, `quality.c10.second_referee_differs_and_is_unconflicted`, `quality.c10.decision_addresses_every_point`, `quality.c5.accepted_is_terminal`, `quality.c5.challenge_never_moves_away_from_acceptance`, `quality.c3.clause_must_belong_to_pinned_version`, `quality.c3.gold_comparison_same_standard_version`, `quality.gold.no_reference_leak`, `quality.gold.retroactive_never_penalises`, `quality.c6.agreement_run_is_reproducible`, `quality.c16.lab_figure_has_ci_n_ceiling`, `quality.c20.no_lab_command_targets_individual`, `quality.c4.module_never_restricts`; `work.c1_over_estimate_counted`, `work.c1_hold_is_recoverable`, `work.c1_outage_credit_applied`, `work.c5_no_time_decrement_path`, `work.c20_lab_views_no_time`, `work.c3_config_change_requires_release`; `delivery.cross_tenant_batch_read_denied`, `delivery.rows_contain_only_tenant_pseudonyms`, `delivery.ready_requires_signed_manifest`, `delivery.rework_never_reverses_pay`, `delivery.single_acceptance_per_batch`, `delivery.export_schema_has_no_pii_fields`; `e2e.privacy` canary scan on every `labs.` page; `e2e.resilience` (offline autosave) |
| **External accounts** | None new |
| **Commitments (controls true)** | C10 (every review challengeable, decided by a second uninvolved Referee); C1 for calibration, rework, review and outage time (D-35 default automatic credit); C9 (no per-person time in lab views, D-07 default); C16 (per-lab segregation of content and deliveries, pseudonymous lab views); C5 (accepted work is terminal) |
| **Decisions first** | D-60 (agreement statistic and ceiling method; L-11 copy says α per R-013), D-62, D-35 (standby and outage time), D-07 (individual time visible to labs), D-19 (lab access to practitioner-level data; defaults ship). Non-blocking: D-50, D-55, D-63, D-65, D-68 |
| **ADRs** | None new |
| **Definition of done** | A seeded engagement runs a pilot on L-10, passes, and moves to production; pairwise and rubric briefs flow through review, rework and a challenge decided by a second Referee; a not-accepted submission keeps its paid time (R-101 default) and re-queues the item; L-11 shows agreement with n, method and as-of date, suppressed below the minimum cell size; a delivery batch is prepared, released from A-07, downloaded through a 300-second signed URL and accepted on L-16; the canary token never appears on any `labs.` response |

### 4.7 M7 · Money end to end (weeks 29–31)

| | |
|---|---|
| **Goal** | Real money can move safely: payout methods and tax forms, live rails behind a kill switch, holds and pay queries with their clocks, late-pay detection with automatic compensation, reconciliation, and lab invoices whose lines equal recorded usage |
| **Modules and tables** | **17** `pay.payout_methods` (provider tokens only), `tax_profiles`, `tax_documents` (append-only, retention-deletable, R-126), `provider_accounts`, `provider_balance_snapshots`, `holds`, `hold_lines`, `pay_disputes`, `pay_dispute_lines`, `pay_dispute_messages`, `pay_dispute_message_texts`, `late_pay_incidents`, `reconciliation_runs`, `reconciliation_matches`, `reconciliation_exceptions`, `provider_report_lines`; rail adapters in `pay/infra/rails` (Stripe Connect Express, Stripe Global Payouts, Wise as gap rail, ADR-0004); W-8BEN rendered server-side and `age`-encrypted into bucket `tax-forms` (R-078). **13** `labs.invoices`, `invoice_lines`, `invoice_payments` (Stripe Invoicing + ACH; wind-down lines only when `billed_at_cost`, R-094) |
| **Pages** | E-32, E-33, A-18, A-19, L-22, S-27; widens E-29, E-30, A-16, A-17 |
| **Events and jobs** | `pay.payout_method.changed`, `.ready`, `.needs_attention`, `pay.tax_form.submitted`, `.status_changed`, `pay.hold.created`, `.released`, `.forfeited` (guarded, M8), `pay.dispute.opened`, `.acknowledged`, `.information_requested`, `.decided`, `pay.late_pay.detected`, `pay.late_compensation.issued`, `pay.pay_run.late`, `.settled`, `pay.payout.failed`, `.returned`, `pay.reconciliation.exception_raised` (staff alert type, R-050), `pay.balance.settled`, `labs.invoice.issued`, `.paid`, `.overdue`. Subscribers: 10 records `pay.payout_method.changed` as a security event (R-049). Jobs: `pay.poll_payouts`, `pay.resolve_unknown_payouts`, `pay.detect_late_pay`, `pay.enforce_hold_limits`, `pay.release_due_holds`, `pay.fund_check`, `pay.reconcile_subledger`, `pay.reconcile_work_log`, `pay.rederive_statements`, `labs.mark_overdue_invoices`, `labs.sync_billing_customer`; flag `pay.payouts_enabled` (R-119); clocks `SLA-PAY-RUN`, `SLA-DISPUTE`, `SLA-HOLD-REVIEW`, `SLA-RELEASE` |
| **Tests that gate it** | `pay.c5.hold_requires_basis_and_two_people`, `pay.c5.no_hold_outlives_basis`, `pay.c5.late_credit_auto_issued`, `pay.c5.pay_independent_of_invoice` (R-120), `pay.c5.closure_blocked_while_owed`, `pay.c1.reconcile_reaccrues_missing`, `pay.c1.overrun_paid_to_cap`, `pay.run.inputs_changed_requires_re_review`, `pay.line.supersede_decrease_requires_guard_s`, `pay.payout.crash_after_call_does_not_duplicate` against each rail adapter's sandbox; `labs.invoice_immutable_after_issue`; `e2e.j3_money_flow` and `e2e.j7_pay_run_incident` green |
| **External accounts** | **Phase 1 (`02` §7):** business entity (#13, D-02, ADR-0015) and its EIN; business bank account (#14); Stripe live (#16) with Connect Express, Global Payouts access requested, Invoicing, ACH Direct Debit and 1099 reporting; Wise Business (#17) only when the first practitioner in a Stripe-gap country is engaged; startup programmes that need an entity (#19, `02` §8). Live mode stays behind `pay.payouts_enabled = false` until M11 |
| **Commitments (controls true)** | C5 (paid in full and on time: statement before money, holds only with a basis and a review, late-pay compensation automatic, pay independent of client payment); C1 complete (every closed session accrues); C17 mechanism (rate methods versioned and published; the method itself is D-30) |
| **Decisions first** | D-25 (cadence, cutoff, time zone: final values), D-28 (late-pay compensation formula and cap), D-29 (rails per country, minimum payout and carry-over, tax-form timing, 48-hour hold after a method change), D-31 (C5 independence from client payment is financially safe), D-26 (confirm), D-02 (entity, which sets the Stripe account country), D-30 |
| **ADRs** | ADR-0015 (contracting entity and jurisdiction) **before** opening Stripe live, per `02` §11 |
| **Definition of done** | In Stripe test mode a full cycle runs: payout methods onboard, a W-8BEN is rendered, encrypted and readable only through the decrypting route, two finance personas approve, payouts settle and reconcile; an injected provider timeout produces no duplicate transfer and a late incident with automatic compensation; H2 pings only when every due run is `sent`; an invoice for the pilot equals the usage records |

### 4.8 M8 · Endings, Standing and appeals (weeks 32–35)

| | |
|---|---|
| **Goal** | The Good Standing promises work end to end: no ending without notice or wind-down pay, no restriction without written reasons, evidence and a review route, an independent appeal decided by someone uninvolved, and held pay released or forfeited only by the rules |
| **Modules and tables** | **18** `standing.account_reviews`, `account_review_reasons`, `restrictions` (scope catalogue never covers Help, Pay, Standing or Data routes, R-110), `appeals`, `appeal_drafts`, `appeal_messages`, `appeal_attachments`, `appeal_reason_responses`, `appeal_decisions`, `appeal_decision_findings`, `remedies`, `outcome_feedback`, `conflict_exclusions`, `standing_events`, `standing_statuses`; kernel `OpenAccountReview` (incl. `kind = information_request`, R-109), `ImposeRestriction`, `LiftRestriction`; queries `GetActiveRestrictions`, `GetConflictRules`, `GetConflictExclusions`, `ListRecentDecisions`, `GetEvidenceVisibility`. **25** `ops.ts_signals`, `ts_rules`, `ts_cases`, `case_texts`, `case_findings`, `proposed_actions`, protective locks, `decision_samples`, `decision_sample_items`. **14** `staffing.ending_notice_batches`, `ending_notices`, `ending_notice_amendments` (`practitioner_agreement_dr_id`, R-060). **17** wind-down accrual (notice amount is a floor, R-102), forfeiture guard `PAY.FORFEIT_APPEAL_PENDING` (R-097). **10** limited-access shell (D-66) |
| **Pages** | E-39, E-40, E-41, E-42, E-43, A-10, A-21, A-22, A-24, A-25, S-28, limited-access shell; widens E-15 (Standing colours), E-25 |
| **Events and jobs** | `staffing.placement.ending_notice_issued`, `.ending_notice_amended`, `.ending_notice_withdrawn`, `staffing.placement.ended`, `standing.account_review.opened`, `.information_requested`, `.responded`, `.response_due_soon`, `.decided`, `standing.restriction.imposed`, `.lifted`, `standing.appeal.submitted`, `.assigned`, `.extension_requested`, `.deadline_extended`, `.decided`, `.escalated`, `.withdrawn`, `standing.status.changed`, `standing.remedy.retry_requested`, `ops.protective_lock.applied`, `.reviewed`, `.released` (R-043), `ops.case.fraud_finding_reversed`. Subscribers per R-042, R-043, R-046, R-048, R-095, R-096. Jobs: `staffing.issue_ending_notices` (Workflow), `staffing.end_placements`, `staffing.remind_unacknowledged_notices`, `standing.open_default_reviews`, `standing.remind_response_window`, `standing.watch_remedies`, `standing.rebuild_standing_statuses`, `ops.evaluate_batch_rules`; clocks `SLA-NOTICE`, `SLA-APPEAL` (with `ExtendClock`, R-113), `SLA-TS-TRIAGE`, `SLA-LOCK-NOTIFY`, `SLA-LOCK-REVIEW` |
| **Tests that gate it** | `staffing.ending_notice_fails_closed_without_wind_down` (X8), `staffing.ending_amendment_never_worsens_terms`, `pay.c2.wind_down_accrued_for_short_notice`, `pay.c2.never_below_promised_amount`, `labs.c2_wind_down_phase_does_not_end_placements`, `labs.c2_end_date_only_extends`; `standing.restriction_requires_reason_evidence_route` (X5), `standing.restricted_keeps_pay_and_standing_access`, `iam.limited_shell_keeps_pay_and_standing`, `standing.no_automated_appeal_decision`, `standing.appeal_decider_not_excluded`, `standing.overturn_orders_pay_release`, `standing.upheld_without_fraud_releases_pay`, `standing.level_change_only_via_decision_effect`; `ops.c4.two_person_restriction`, `ops.c4.no_automated_restriction`, `ops.c4.protective_lock_human_review`, `ops.c5.fraud_finding_two_person`, `ops.c5.forfeit_requires_fraud_finding`, `ops.c5.lock_never_withholds_pay_owed`; `comms.lint_requires_ending_notice_facts`, `comms.lint_requires_restriction_facts`; `e2e.j4_good_standing`, `e2e.j5_wind_down` |
| **External accounts** | None new. **People:** contracted external `appeals_reviewer` and second `finance_approver` (fractional bookkeeper) onboarded as `is_external` staff with scoped grants and MFA, so two-person flows are exercised by real people before launch (R-087) |
| **Commitments (controls true)** | C2 (notice or wind-down pay, notice amount a floor); C4 (reasons, evidence, review route, independent appeal; restriction effective at commit, R-096); C5 (holds tied to a review, released on time, forfeiture only after an upheld appeal with a fraud finding) |
| **Decisions first** | D-03, D-04 (interim restrictions and investigation disclosure; defaults R-108), D-05 (fraud standard of proof and signers), D-10 (how much Standing and ending emails say), D-27, D-39 (notice days, response window, appeal SLA), D-40, D-49 (Practitioner Advocate), D-66 (limited-access shell), D-73 (two eligible humans per two-person control). Non-blocking: D-50 |
| **ADRs** | None new |
| **Definition of done** | On staging: an ending batch on A-10 refuses to send when `CalculateWindDown` fails and, when it works, accrues at least the promised amount; a T&S signal becomes a case, a two-person restriction with evidence, a notice within the hour (in-app always, email per D-10), an appeal decided by the external reviewer persona, and pay released by the remedy; a forfeiture before the appeal decision is refused; the restricted persona keeps Pay, Standing, Help and Data |

### 4.9 M9 · Communications, support and privacy (weeks 36–38)

| | |
|---|---|
| **Goal** | Every rights-affecting change reaches the person in writing on time, people can reach a human, and the privacy promises are real: settings, a 48-hour data export, account deletion that never forfeits pay, retention that executes on schedule and survives a restore |
| **Modules and tables** | **22** full catalogue (rights-locked types, R-045), `comms.scheduled_notifications`, `quiet_hours`, `reply_routes` (static `support@in.` route, R-149), `inbound_messages`, `webhook_endpoints` (lab webhooks v1; table now), `send_budgets` with rights headroom. **24** `support.contact_routes`, `tickets`, `ticket_messages`, `ticket_events`, `ticket_links` (`engagement_notice`, R-161), `ticket_escalations`, `ticket_ratings`, `ai_answers`, `advocate_assignments`, `advocate_current`, `account_teams`, `account_team_members`, `privacy_requests`, `privacy_request_events` (no helpdesk tables, R-149). **10** `iam.data_export_requests`, `account_closures` (`erasing` → `closed`, R-123), exporter and eraser registries. **All modules** `ExportPractitionerData` queries (R-125) and erasure handlers (R-123, R-124). **26** retention executor, `retention_deferrals`, deletion-replay mirror (R-130), `platform.analytics_consents` (R-127). **23** help-centre MDX with `context_page_ids` |
| **Pages** | E-48, E-49, E-51, E-52, E-53, E-55, A-30, L-25, A-31 (support desk), A-32 (privacy desk) (provisional, D-85) |
| **Events and jobs** | `iam.data_export.requested`, `.ready`, `iam.account_deletion.scheduled`, `.cancelled`, `.completed`, `.erasure_confirmed`, `comms.message.sent`, `.delivered`, `.failed`, `.bounced`, `comms.inbound_reply.received`, `comms.send_budget.threshold_reached`, `comms.template.published`, `comms.notification.resolved`, support ticket and privacy-request events. Jobs: `DataExportWorkflow` (`iam.export_data`), `iam.confirm_account_erasures` (every 15 min), `iam.watch_data_export_due`, `iam.reevaluate_account_closures`, `platform.execute_retention` (Workflow), `platform.mirror_deletion_receipt`, `comms.sweep_deferred`, `comms.run_scheduled_notifications`, `comms.reconcile_provider_status`, `support.auto_resolve_waiting`, `support.reconcile_ticket_clocks`, `support.reassign_orphaned_advocates`; clocks `SLA-SUPPORT-HUMAN`, `SLA-SUPPORT-URGENT`, `SLA-SUPPORT-LAB-P1` to `-P4`, `SLA-PRIVACY-RESPONSE`, `SLA-PRIVACY-EXTENSION` |
| **Tests that gate it** | `comms.catalogue_complete`, `comms.rights_types_locked_on`, `comms.rights_message_always_in_app`, `comms.budget_reserves_rights_headroom`, `comms.no_tracking_pixels`, `comms.provider_tracking_disabled`, `comms.push_standing_lock_screen_private`; `support.no_standing_write_path`, `support.no_pay_write_path`, `support.ai_assisted_reply_labelled`, `support.ai_answer_unsourced_number_blocked`, `support.ai_message_cannot_stop_clock`, `support.welfare_route_bypasses_ai_and_queue`, `support.lab_ticket_never_exposes_identity`, `support.privacy_request_starts_statutory_clock`, `support.sla_copy_from_parameter`; `iam.export_due_within_48h`, `iam.closure_blocked_while_pay_owed`, `iam.closure_fails_closed_when_pay_unknown`, `iam.execute_rechecks_pay_owed`, `iam.deletion_writes_receipt`; `platform.every_deletion_has_receipt`, `platform.retention_executes_within_lag`, the pgTAP check that every registered `erase_function` calls `IsUnderLegalHold` (R-122); `e2e.j6_deletion_export`; a restore drill with replay that proves erased rows stay erased |
| **External accounts** | Resend inbound route on `in.`; Zoho alias forwarding `support@` to it **[verify]**, else the `help.` MX fallback (R-149) |
| **Commitments (controls true)** | C15 (export within 48 hours, deletion with receipts per module, retention on schedule, re-applied after a restore, legal holds respected); C4 and C5 notices rights-locked; C2 and C3 notices delivered |
| **Decisions first** | D-08 (retention values; ship provisional with "pending legal review", R-132), D-23 (cooling-off), D-53 (support model: async tickets, no live chat), D-84 (breach-notice windows), D-85 (A-31, A-32 IDs), D-10, D-22 (cookieless marketing measurement) |
| **ADRs** | None new (ADR-0021, 0023, 0028 implemented) |
| **Definition of done** | A persona requests an export and receives one zip with every module's part inside 48 hours of the request (fake clock in CI, real in staging); deletion is blocked while pay is owed and, once clear, completes only when every eraser has reported; a support email to `support@` opens a ticket on A-31 with a running clock and the reply goes out through 22; staff edit a template on A-30 and lint blocks a rights template that lacks its facts |

### 4.10 M10 · Public site, legal and trust surfaces (weeks 39–41)

| | |
|---|---|
| **Goal** | The public story matches the running system: marketing and legal pages render from MDX and live queries, every commitment phrase sits behind its copy gate, every number resolves to a definition, and labs can see their audit log and security posture |
| **Modules and tables** | **23** `content.documents`, `document_versions`, `legal_documents`, `legal_document_versions`, `legal_acceptances`, `consents` (incl. `named_to_client`, `monitoring_policy_ack`, R-161), `diligence_documents`, `media_assets`, `redirects`, `update_subscriptions`, `article_feedback` (no `cookie_consents`, R-127). **20 (MVP subset)** metric definitions and versions for the `live_internal` A-01 tiles `LG-APP-SLA`, `LG-CHAL-SLA`, `LG-HOLD-AGED` (R-016) over the `34` §6.3 reporting views; no publication. **25** ops home queries. **26** L-19 tenant audit view `platform.audit_log_tenant_v`, `tenant_security_profiles` projection (R-022), SBOM in the security pack (R-147) |
| **Pages** | M-01, M-02, M-03 (three fields), M-06, M-07, M-10, M-11, M-12, M-16, M-24, M-30, M-31, M-32, M-33, M-34, M-35, M-37, S-13, S-14, S-15, S-16, S-17, S-18, S-21, A-01, L-19, L-20; widens L-01 and E-15 to their final composites |
| **Events and jobs** | `content.document.published`, `content.copy_gate.changed`, `content.consent.recorded`, `.revoked`, `content.diligence_document.published`, `ledger.metric_computation.completed`. Jobs: `content.legal_effective`, `content.review_due`, `content.reconcile_gates`, `ledger.compute_live_metrics`, `platform.refresh_tenant_security_profiles`, `platform.forward_analytics` (aggregate-only for marketing, R-128); release preflight validates content (R-143) |
| **Tests that gate it** | `content.gate_fails_closed_to_prelive`, `content.no_raw_statistics`, `content.embedded_metrics_resolve`, `content.legal_versions_immutable`, `content.material_change_needs_notice`, `content.named_person_requires_consent`, `content.gpc_honoured`; `platform.analytics_requires_consent`, `platform.analytics_rejects_unregistered_properties`, `platform.staff_tenant_access_visible_in_l19`; `ledger.public_figures_never_below_min_n`, `ledger.no_unregistered_figure_keys`; `copy:lint` with zero banned words; `js-off` and `a11y` projects over every MVP page (100% visited, `33` §7.11); Lighthouse budgets for marketing pages (`01` §3.5) |
| **External accounts** | PostHog EU Cloud (#8, ADR-0008) with replay and autocapture off; Cloudflare Web Analytics on marketing hosts; PostHog for Startups application once the entity exists (`02` §8) |
| **Commitments (controls true)** | C9 (M-11 monitoring policy states the method actually used, R-164), C16 (M-31 independence and M-32 trust centre state only what is true: "SOC 2: not started" until D-14 changes it), C19 (practitioner agreement published before application, once Legal signs), C13 (M-03 sector chips with n thresholds) |
| **Decisions first** | D-11 (agreement and terms drafting), D-14 (security attestations at launch), D-16 (counsel wording for commitment copy), D-75 (ownership disclosure), D-74, D-22, D-60 (M-33 method), D-30 (M-10 pay method), D-06 (M-11), D-02 (M-12 and S-15 per jurisdiction) |
| **ADRs** | None new |
| **Definition of done** | Every MVP page exists, exports its `pageId`, passes axe and renders its facts with JS off; every commitment phrase on the site renders pre-live while A-27 says so and flips live in one change when it says `claimed`; no hand-typed figure exists in MDX or catalogues; the lawyer has the S-13 to S-16 drafts |

### 4.11 M11 · Launch readiness and private beta (weeks 42–45)

| | |
|---|---|
| **Goal** | Turn a working system into a launchable one: harden, rehearse failure, close the legal and commitment sign-offs, and run one real engagement with one lab and real practitioners before opening applications to the public |
| **Scope** | Weeks 42–43: hardening (security checklist `30` §13, dependency audit, secrets rotation rehearsal, restore drill with the offline identity, RB-01 manual pay run rehearsal, incident and breach drill, load check on workspace autosave and pay run), fix-forward of every open MVP-blocking `35` row still unimplemented. Weeks 44–45: private beta on production with the first lab under a signed SOW and a small invited panel; first real pay cycle; first real ending or rate-raise if the engagement produces one |
| **Pages** | None new. The release flags of all 132 MVP pages (plus A-31, A-32 and the limited-access shell) turned on in production |
| **Events and jobs** | Production schedules `environment_scope = 'production'` enabled (money-moving and external-effect jobs, R-140); `pay.payouts_enabled = true` after the first two-person approved run in production; `platform.deploy_guard` freeze windows around the pay run |
| **Tests that gate it** | All of §8; every registered commitment-control test green on `main` and in production probes (`ops.run_control_probes`); `e2e.j1` to `e2e.j7` green; weekly cross-browser and JS-off suites green two weeks running |
| **External accounts** | **Phase 2 triggers (`02` §7):** Supabase Pro on `pantheons-prod` at the first signed SOW or before the first pay run (#20, ADR-0002); Workers Paid at public launch at the latest (#15); Resend Pro before any day over 80 sends (#21); Didit and Anthropic live after D-43 |
| **Commitments** | A-27 sign-off: C1–C5 move to `claimed` only where D-73 says so and two eligible humans exist for each two-person rule; C7, C8, C9, C10, C13, C15, C16, C19 claimed as their decisions close. Everything else stays pre-live |
| **Decisions first** | D-73 (which commitments are live at launch), D-43 (all vendor contracts signed), D-84, plus every MVP-blocking row in §9 that is still open |
| **Definition of done** | The launch readiness checklist (§8) is fully ticked with evidence links; the private-beta engagement has produced at least one statement and one settled payout in production; the founder dispatches the launch deploy |

---

## 5. Dependency graph

Solid arrows are build dependencies (the later milestone uses tables, commands or events the earlier one creates). Dashed arrows are business-track inputs that must land before the milestone can finish (§9 for decisions).

```mermaid
flowchart LR
  M0["M0 Phase 0<br/>accounts, scaffold, CI, spike"]
  M1["M1 Platform kernel<br/>and identity"]
  M2["M2 Decision Records,<br/>pay ledger, Commitment Register"]
  M3["M3 First runnable<br/>vertical slice"]
  M4["M4 Supply<br/>profile, checks, admission"]
  M5["M5 Demand<br/>labs, Standards, engagements"]
  M6["M6 Production work,<br/>quality, delivery"]
  M7["M7 Money<br/>end to end"]
  M8["M8 Endings, Standing<br/>and appeals"]
  M9["M9 Communications,<br/>support, privacy"]
  M10["M10 Public site,<br/>legal, trust surfaces"]
  M11["M11 Launch readiness<br/>and private beta"]
  L(["Public MVP launch"])
  V1(["v1 tracks, section 10"])

  M0 --> M1 --> M2 --> M3
  M3 --> M4
  M3 --> M5
  M4 --> M5
  M5 --> M6
  M3 --> M7
  M6 --> M7
  M5 --> M8
  M7 --> M8
  M4 --> M9
  M8 --> M9
  M2 --> M10
  M9 --> M10
  M10 --> M11 --> L --> V1

  subgraph biz["Business track"]
    B1["Decision batches A to E<br/>D-01 to D-85"]
    B2["Entity, bank, Stripe live<br/>D-02, ADR-0015"]
    B3["Vendor DPAs<br/>D-43"]
    B4["Contracted reviewers<br/>R-087, D-73"]
    B5["Counsel: S-13 to S-16,<br/>classification opinion"]
    B6["First lab SOW"]
  end

  B3 -.-> M4
  B2 -.-> M7
  B4 -.-> M8
  B5 -.-> M10
  B1 -.-> M11
  B6 -.-> M11
```

Critical path: M0 → M1 → M2 → M3 → M4 → M5 → M6 → M7 → M8 → M9 → M10 → M11. The graph allows parallel work (M4 beside M5's lab-side pages, M7 rail adapters beside M6, M10 MDX drafting from M8 onwards), but with one reviewer the build track is serial in practice; the parallelism that matters is the business track.

---

## 6. Schedule

### 6.1 Assumptions behind the durations

| # | Assumption | Effect if wrong |
|---|---|---|
| A1 | The founder gives about 45 focused hours a week; from M5 the business track (first lab, counsel, entity, contractors) takes about a quarter of that | Each 10% less founder time adds about 4 weeks to the MVP |
| A2 | Claude drafts about 80–90% of migrations, code, tests and copy from the module documents; the founder reviews every pull request, answers decisions and tests on staging. **Review and decision bandwidth, not code generation, is the constraint** | If review throughput halves, M3–M10 stretch by about 50% |
| A3 | The `35` edit plan (B1–B6) lands in the documents before the milestone that builds each file; residual drift costs about 10% and is inside the buffers | A milestone that starts on an unedited document spends its first week reconciling it |
| A4 | Each milestone carries about 20% buffer; one holiday week at the end of December | – |
| A5 | Vendors behave as recorded in `02` on 8 Oct 2026; the longest external wait is Stripe Global Payouts access (assumed under 6 weeks) | Rail delays push M11, not the build: the private beta can start with Stripe Connect countries only |
| A6 | No hires before launch; contracted external reviewers part-time from M8; counsel engaged by April 2027 | Without two eligible humans per two-person control, C4 and C5 stay pre-live at launch (R-087) |
| A7 | Decision owners answer each batch by the dates in §9; a late answer delays launch copy, not code (SP5, R-166) | Late MVP-blocking answers move the launch date one-for-one once M11 starts |

**Estimate:** about **45 weeks (P50)** from 12 Oct 2026 to a public launch around **23 Aug 2027**; optimistic 36 weeks (clean spike, decisions on time, slices land without rework); pessimistic 56 weeks (OpenNext exit to Vercel Pro, Stripe access delays, counsel review longer, first lab later). The first runnable slice is due mid-January 2027 in every case, because it depends only on M0–M2.

### 6.2 Gantt chart (P50)

```mermaid
gantt
  title Build plan to MVP launch, solo founder with Claude (P50)
  dateFormat YYYY-MM-DD
  axisFormat %b %Y
  section Build track
  M0 Phase 0 setup and spike             :m0, 2026-10-12, 14d
  M1 Platform kernel and identity        :m1, 2026-10-26, 28d
  M2 DRs, pay ledger and register        :m2, 2026-11-23, 21d
  M3 First vertical slice                :crit, m3, 2026-12-14, 35d
  M4 Supply                              :m4, 2027-01-18, 28d
  M5 Demand                              :m5, 2027-02-15, 35d
  M6 Work, quality and delivery          :m6, 2027-03-22, 35d
  M7 Money end to end                    :m7, 2027-04-26, 21d
  M8 Endings, Standing and appeals       :m8, 2027-05-17, 28d
  M9 Communications, support and privacy :m9, 2027-06-14, 21d
  M10 Public site, legal and trust       :m10, 2027-07-05, 21d
  M11 Hardening                          :m11a, 2027-07-26, 14d
  M11 Private beta with first lab        :crit, m11b, 2027-08-09, 14d
  Public MVP launch                      :milestone, launch, 2027-08-23, 0d
  section Calendar
  Holiday week inside M3                 :hol, 2026-12-21, 7d
  Re-check Cloudflare pricing changes    :cf, 2026-12-01, 7d
  section Decisions
  Batch A identity and pay basics        :da, 2026-10-26, 42d
  Batch B vetting and workspace          :db, 2026-11-23, 42d
  Batch C jurisdiction, supply and labs  :dc, 2027-01-04, 63d
  Batch D quality, money and Standing    :dd, 2027-03-08, 70d
  Batch E privacy, copy and launch claims:de, 2027-05-17, 77d
  section Business track
  Vendor DPA reviews D-43                :bv, 2027-01-04, 112d
  Entity, EIN and bank                   :be, 2027-02-01, 42d
  Stripe live and Global Payouts access  :bs, 2027-03-15, 42d
  First lab conversations                :bl, 2027-02-15, 154d
  Counsel review S-13 to S-16 and C20    :bc, 2027-04-05, 105d
  Contract external reviewers R-087      :br, 2027-04-19, 28d
  First lab SOW signed                   :milestone, sow, 2027-07-23, 0d
```

### 6.3 Schedule levers (founder's choice; none is assumed above)

`91_fast_track_plan.md` combines these levers with concierge operations and a 12-week Founding Beta, for a beta in about week 24 and a public MVP in about week 36 (proposed).

| Lever | Saves [est] | Cost |
|---|---|---|
| Ship W-03 rubric briefs in v1 if the first engagement is pairwise or ranked only | 1 week in M6 | First lab must fit pairwise or ranked work; needs a blueprint priority change (Design) |
| M-03 for one field instead of three; trim marketing to the pages that carry commitments | 1 week in M10 | Weaker practitioner acquisition at launch; priority change (Design, Exec) |
| One payout rail (Stripe Connect countries) at MVP, with M-13 saying so from the rail table | 1 week in M7 | Narrower supply until v1 (K5 keeps it data-driven) |
| Staff operate L-02, L-05 and L-07 on the first lab's behalf, building the lab pages after launch | 2–3 weeks in M5 | The lab sees less of its own project; L-pages are MVP in the blueprint, so this is an Exec and Design decision |
| Defer A-30 (template manager) and edit templates in code until v1 | 1 week in M9 | Every copy change to a notice needs a deploy |

---

## 7. The first runnable vertical slice (M3)

### 7.1 What it proves

That nine modules (11, 12, 13, 14, 15, 16, 17, 22, 26, with 10 and 18 underneath) compose through the outbox exactly as `32` §3 describes; that the trust kernel holds under real use (every decision has a named human and a DR, every paid minute becomes a pay line, nothing is updated in place); and that a practitioner can see why they were paid what they were paid. It is also the founder's first preview for a prospective lab.

### 7.2 Preconditions (seed profile `slice`)

`pnpm seed --profile=slice` calls the real module commands as the `system` actor, never raw SQL: one lab org, project and engagement (pairwise preference, one field), a published engagement listing with sector label, an approved and effective Standard version, the `pairwise` brief type and configuration, a published rate method and rate cards for `qualification`, `brief` and `review` time, one qualification with six items, a panel with intake settings and a non-zero demand forecast (so admission is not waitlist-only), two Referee personas with field qualifications, a vetting reviewer, and two distinct finance approver personas, all staff with TOTP. The engagement's requirement version marks identity, credential and work-authorisation checks `not_required`; M4 turns them on through data, not code.

### 7.3 Steps

| # | Step | Pages | Commands (module) | Events | Tables written | Proof |
|---|---|---|---|---|---|---|
| 1 | Read the listing | M-05 | `GetEngagementListing` (13), `GetRateCard` (17), expected wait (14); read only | – | – | `js-off` render of M-05; `labs.c13_listing_requires_sector` |
| 2 | Sign up and apply | S-01, S-02, E-01, E-05 | Email-code sign-in (10); practitioner created on `iam.user.created` (11, R-069); `StartApplicationIntent`, step completion, `MarkApplicationComplete` (12) | `iam.user.created`, `profile.practitioner.created`, `vetting.application.started`, `.completed` | `iam.users`, `profile.practitioners`, `vetting.application_intents`, `applications`, `application_steps`, `application_events`, `platform.sla_clocks` (`SLA-APP-DECIDE`) | E-05 shows the deciding role and a due date from `platform.PreviewDueAt` (R-137); S-25.1 sent through the catalogue engine |
| 3 | Paid qualification brief | E-11, E-12 in W-01/W-02 | Invite and start attempt (12); `ReserveNextBrief` with `standing.GetActiveRestrictions` in the same transaction (15, R-096); autosave; `SubmitBrief` (15) | `vetting.qualification.invited`, `vetting.qualification_attempt.started`, `work.brief.reserved`, `work.brief.submitted`, `work.work_session.closed`, `vetting.qualification_attempt.submitted`, `pay.pay_line.accrued` | `work.briefs`, `brief_drafts`, `brief_draft_answers`, `submissions`, `submission_payloads`, `work_log_events`, `work_sessions`; `pay.pay_lines`, `pay_line_events`, `journal_entries`, `journal_postings` | `pay.c1.qualification_paid_regardless_of_result`; `work.c9_no_content_columns`; `platform.csp_blocks_third_party_on_workspace` |
| 4 | Referee grades the qualification | W-05, E-14 | Assessment and review (16); `OpenReviewSession` on `quality.review.started` (15, R-038); grades recorded and result issued with DR `QUAL-RESULT/*` (12) | `quality.review.started`, `quality.review.approved`, `work.work_session.closed` (`subject_type = review`), `vetting.qualification_result.issued` (R-001), `pay.pay_line.accrued` (Referee review time) | `quality.submission_assessments`, `referee_assignments`, `reviews`, `review_issues`; `vetting.qualification_brief_grades`, `qualification_results`; `standing.decision_records` | `quality.c1.referee_work_has_work_session`; `quality.c10.referee_must_be_field_qualified`; `quality.d09.qualification_answers_not_gold`; E-14 shows the band (D-61 default) |
| 5 | Ops admits | A-02, A-03 | `DecideApplication` by a human actor, reading `staffing.GetPanelCapacity` (12); `AdmitToPanel` on `vetting.application.decided` (14) | `vetting.application.decided`, `staffing.panel_membership.admitted` | `vetting.vetting_decisions`, `standing.decision_records` (one DR, R-098), `staffing.panel_memberships`; clock stopped | `vetting.c8_decision_requires_human_actor`; `vetting.c7_admit_blocked_at_capacity`; S-25.5 sent on the staffing event, not the vetting one (R-036) |
| 6 | Placement (commands only) |, (E-17, E-18, E-20 arrive in M5) | The seeder calls `SendOffers`, `AcceptOffer`, `StartPlacement`, `MarkPlacementReady` (14) as the personas | `staffing.offer.sent`, `.accepted`, `staffing.placement.started`, `.ready` | `staffing.offers`, `placements`, `placement_onboarding_steps`; `work.work_eligibility.ready_at` (R-040) | Production pool refuses a reservation before `ready_at` |
| 7 | Production brief | W-01, W-02, W-06 | `ReserveNextBrief` on the production pool, Standard version pinned (15); `SubmitBrief`; time accrues at submission (17, R-101) | `work.brief.reserved`, `work.brief.submitted`, `work.work_session.closed`, `pay.pay_line.accrued` | as step 3, plus the brief's pinned `standard_version_id` | `work.c3_brief_pin_immutable`; `work.c1_every_terminal_path_closes_session`; W-06 shows paid time and what happens next |
| 8 | Referee review | W-05 | Sampling and review (16); review session (15) | `quality.submission.sampled`, `quality.review.started`, `.approved`, `quality.submission.accepted`, `quality.item.finalised`, `pay.pay_line.accepted` | `quality.reviews`, `item_verdicts`; `pay.pay_line_events` | `quality.item_verdict.append_only`; `quality.c5.accepted_is_terminal` |
| 9 | Cycle close and two-person pay run | A-16, A-17 | `pay.close_cycle` job; `PayRunWorkflow`: `PreparePayRun`, two approvals by distinct finance personas, statements, `SendPayRun` in test mode (17) | `pay.cycle.closed`, `pay.pay_run.prepared`, `.approved`, `pay.statement.published`, `pay.payout.succeeded`, `pay.pay_run.sent` | `pay.pay_cycles`, `pay_runs`, `pay_run_items`, `pay_run_item_lines`, `statements`, `statement_lines`, `payout_attempts`, `payout_attempt_events`, journal | `pay.c5.statement_before_money`; `pay.payout.crash_after_call_does_not_duplicate`; a single approver is refused; H2 pings |
| 10 | Read the statement | E-30, E-29 (thin) | `GetStatement` (17); read only | – | – | `pay.c6.statement_rederivation_matches`; every line shows rate snapshot, minutes and its Work log session; renders with JS off |
| 11 | Close the day | – | `standing.seal_chain_day`, `anchor_chain_day`, `verify_chain` | `standing.chain.anchored` | `standing.decision_chain_days`, `decision_chain_anchors`, `decision_chain_verifications` | `standing.dr_chain_verifies` |

```mermaid
sequenceDiagram
  autonumber
  participant P as "Applicant"
  participant W as "Pages M-05, E-01, E-05, W-02, E-30"
  participant V as "12 Vetting"
  participant K as "15 Work"
  participant Q as "16 Quality"
  participant S as "14 Staffing"
  participant Y as "17 Pay"
  participant D as "18 DR kernel"
  participant O as "Staff on A-03, A-16, A-17"
  P->>W: read listing, sign up, apply
  W->>V: MarkApplicationComplete
  V->>K: qualification brief issued
  P->>K: ReserveNextBrief, autosave, SubmitBrief
  K-->>Y: work.work_session.closed
  Y->>Y: accrue qualification time
  K-->>Q: work.brief.submitted
  Q->>K: quality.review.started opens a review session
  Q-->>V: quality.review.approved with grades
  V->>D: RecordDecision for the result
  O->>V: DecideApplication
  V->>D: RecordDecision APP admit
  V-->>S: vetting.application.decided
  S->>S: AdmitToPanel, placement started and ready
  P->>K: production brief, SubmitBrief
  K-->>Y: brief time accrues on submission
  Q-->>Y: quality.review.approved, line accepted
  O->>Y: two approvals on the pay run
  Y->>Y: statements published before payouts
  Y-->>W: E-30 statement lines
```

### 7.4 Deliberate simplifications, and the milestone that removes each

| Simplification | Removed in |
|---|---|
| No lab portal: lab, project, engagement and Standard are seeded through real commands | M5 |
| Identity, credential and work-authorisation checks `not_required` on the seeded engagement | M4 |
| Offer, signature and onboarding pages absent; their commands are called by the seeder | M5 |
| One brief type (pairwise), one field, one engagement, no rework, no challenge | M6 |
| Payouts in Stripe test mode (or `FakeRail` **[verify]**); no payout-method or tax pages | M7 |
| Notification catalogue holds S-24 and the S-25 subset; `comms.catalogue_complete` runs in warning mode | M9 (error mode) |
| AI summary and CV import off | M4 |

### 7.5 Definition of done for the slice

1. From a fresh `staging-reset.yml` plus `pnpm seed --profile=slice`, the founder walks steps 1–10 in a browser on staging in under 15 minutes, with JavaScript off on M-05, E-05, E-14, W-06, E-30 and A-17.
2. `e2e.slice_listing_to_statement` runs green on every `main` build on the L5 harness (`33` §7.9), asserting: each hand-off fired exactly once; one DR per decision (result, admission, each pay-run approval); journal balanced after every step; statement published before any payout; no duplicate payout under an injected crash.
3. The DR chain for the slice days is sealed, anchored and verified; `platform.job_runs` shows no failed critical schedule; H1–H4 green.
4. A-27 still shows every commitment pre-live, and every slice page renders the pre-live copy variants.
5. The milestone's module documents have their open questions updated and the code is pushed (SP10).

---

## 8. Launch readiness checklist

Every box needs an evidence link (CI run, A-27 row, signed document, drill record) before the founder dispatches the launch deploy. Items marked **gate** block launch outright; the others block the copy or feature they name.

### 8.1 Security

- [ ] **gate** RLS enabled and forced on 100% of tables; every tenant table has a passing cross-tenant denial test; every append-only table passes `assert_append_only` and the TRUNCATE guard (`01` §3.1, R-115).
- [ ] **gate** Data API exposes no schema; admin keys only inside `AuthAdminPort` and `StorageAdminPort`, import fence green; login roles `app_server`, `migrator`, `backup_reader` as R-073 (ADR-0016).
- [ ] **gate** MFA enforced for every staff role and every lab role in R-080; `ops.` accepts only a verified Cloudflare Access JWT bound to the staff user (R-082); hardware keys on GitHub, Cloudflare and Doppler.
- [ ] KEK families `KEK_PII_V1` and `KEK_SECRETS_V1` live, escrowed to the offline `age` identity; one rotation rehearsed with `platform.rewrap_ciphertexts` (ADR-0017).
- [ ] `30` §13 security checklist complete; gitleaks clean on full history; `pnpm audit` has no critical advisory; SBOM attached to the release and to the L-20 security pack (R-147).
- [ ] Signing keys registered for `record` and `artifact` purposes and published at `/.well-known/pantheons-signing-keys.json`; compromise runbook RB-14 rehearsed (ADR-0018).
- [ ] S-21 responsible-disclosure page live and `security@` monitored; vulnerability response targets in `01` §3.1 written into the runbook.
- [ ] Incident and breach drill run end to end: `platform.incidents` of kind `personal_data_breach`, `breach_assessments`, clocks `SLA-BREACH-AUTHORITY` and `SLA-BREACH-NOTICE`, tenant notice type (R-064, R-131, ADR-0019).

### 8.2 Privacy and data

- [ ] **gate** Nightly backup green for 14 consecutive days; a restore drill with deletion replay passed within the last 35 days; one quarterly drill with the founder's offline identity done (R-130, ADR-0028).
- [ ] **gate** `e2e.j6_deletion_export` green: export inside 48 hours, deletion blocked while pay is owed, every registered eraser reports before `closed` (R-123, R-125).
- [ ] Retention policies seeded with the `34` §4.2 codes; no table uses `unspecified`; provisional periods labelled "pending legal review" on E-49 until D-08 closes (R-121, R-132).
- [ ] No identity-document images or biometric results stored anywhere we control; Didit webhook allowlist active (R-091, R-092).
- [ ] PostHog replay off at project level, autocapture off on `/w/*`, analytics only after consent in the app, marketing cookieless; `privacy` e2e project green (C9, R-127, R-128).
- [ ] Subprocessor list S-18 matches the accounts actually opened (`02` §7) with DPA status from D-43.

### 8.3 Legal (business track; owners per `09`)

- [ ] **gate** Contracting entity formed, EIN issued, bank account open, Stripe live account in the entity's country (D-02, ADR-0015).
- [ ] **gate** Counsel has signed off S-13 Terms, S-14 Privacy notice, S-15 Practitioner agreement, S-16 Client terms and DPA, and the plain-language summaries on M-12 (D-11, C19).
- [ ] Worker-classification opinion for each launch jurisdiction, or those jurisdictions closed on M-13 (C20, D-02).
- [ ] Tax set-up confirmed: 1099 reporting through Stripe for US persons, W-8BEN collection before the first non-US payout, treaty and 1042-S questions answered (D-29).
- [ ] Vendor contracts signed with no-training and retention terms where copy depends on them: Didit, Anthropic, Resend, Supabase, PostHog, Sentry (D-43).
- [ ] Sanction-region wording on S-11 (D-15); breach-notice windows set (D-84).

### 8.4 Ops and people

- [ ] **gate** At least two eligible humans for every two-person control a launch claim depends on: contracted `appeals_reviewer`, second `finance_approver`, Standards approver; external accounts scoped, MFA on, access review scheduled (R-087, K4).
- [ ] A Practitioner Advocate is named if C4 is claimed (D-49).
- [ ] SLA parameters signed in A-27 with their sources: `SLA-APP-DECIDE`, `SLA-QUAL-RESULT`, `SLA-CHALLENGE`, `SLA-APPEAL`, `SLA-NOTICE`, `SLA-DISPUTE`, `SLA-SUPPORT-HUMAN` (D-39).
- [ ] L-25 out-of-hours P1 target set to what one founder can meet (R-163); the 24×7 promise stays off until the responder-licence trigger.
- [ ] Runbooks RB-01 (manual pay run), RB-02 (jobs down), RB-06 (restore) rehearsed; every alert in `33` §9.3 links to a runbook.
- [ ] A-31 support desk staffed during published hours; `support@` reaches it (R-149).
- [ ] Monitors U1–U3 and heartbeats H1–H4 green for 14 days; quota alerts at 70% wired for every service in §12.

### 8.5 Money

- [ ] **gate** One production pay run completed in the private beta: statements before money, two approvers, payouts settled and reconciled, H2 green (C5).
- [ ] Pay calendar published on M-10 from parameters (D-25); late-pay compensation formula live (D-28); minimum payout and carry-over rules published (D-29).
- [ ] `pay.payouts_enabled` kill switch tested both ways; `platform.deploy_guard` refuses a deploy inside the pay-run window (R-119, R-143).
- [ ] Payout-rail coverage per country shown on M-13 from the rail table, never hard-coded (K5, `02` trap 6).
- [ ] Supabase Pro active on `pantheons-prod` before the first real pay line is owed (ADR-0002).

### 8.6 Commitments and copy

- [ ] **gate** Every commitment statement on every surface sits behind a copy gate; `content.gate_fails_closed_to_prelive` and `copy:lint` green; zero hand-typed figures (`content.no_raw_statistics`, CLAUDE.md principle 5).
- [ ] **gate** A-27 shows each of C1–C5 as `claimed` only if D-73 approved it, its D-xx rows are answered, its control tests pass in CI and production, and its two-person rules have two eligible humans; otherwise the pre-live variant ships (R-087, R-116).
- [ ] Other launch candidates (C7, C8, C9, C10, C13, C15, C16, C19) reviewed one by one under the same rule; C6, C11, C12, C14, C17, C18, C21, C22 stay pre-live (v1 or later).
- [ ] Copy fixes from R-164 applied: M-09 verify codes, E-41 forfeiture wording, E-51 hold blocker, E-24 cites `LG-RULE-GRACE`, M-11 states the real pause method, S-12 pay-runs panel signed-in only.
- [ ] M-32 states SOC 2 status as it is ("not started" until D-14 changes it); M-31 states only ownership facts that are true now (D-75).
- [ ] Lexicon and banned-word lint clean on catalogues, MDX and seeded templates (playbook §5).

### 8.7 Product quality

- [ ] **gate** `e2e.j1` to `e2e.j7` green on `main`; `smoke`, `js-off`, `a11y` and `privacy` projects visit 100% of MVP pages (`33` §7.11).
- [ ] WCAG 2.2 AA: zero axe violations; contrast at least 4.5:1 including meta text.
- [ ] Performance targets of `01` §3.5 met on staging: marketing LCP p75 ≤ 2.0 s, app reads p95 ≤ 500 ms, workspace autosave p95 ≤ 300 ms.
- [ ] Workspace resilience: offline mid-answer loses at most one field and no verdict (`e2e.resilience`).

---

## 9. Decision schedule

Every MVP-blocking row of `09_decision_register.md` (43) plus D-84 and D-85, with the milestone that first needs the answer. The build uses the default in the last column until the owner decides (R-166); "needed by" is when the default stops being good enough because final copy or behaviour ships. Gantt batches A–E in §6.2 group these rows.

| D | Decision | Owner | Needed by | Batch | Build default meanwhile |
|---|---|---|---|---|---|
| D-12 | Authentication and security-tier policy | Legal (Security) | M1 · 26 Oct 2026 | A | R-084 parameters: OTP 900 s, practitioner 12 h sliding / 30 days absolute, ops 8 h, TOTP plus recovery codes |
| D-13 | When the account is created on E-01 | Legal (Security) | M1 · 26 Oct 2026 | A | After the email code is confirmed (`iam.user_created_only_after_verification`) |
| D-25 | Pay cadence, cutoff, time zone | Finance | M2 · 23 Nov 2026 (final by M7) | A | Parameters `pay.cycle_cadence`, `pay.cycle_cutoff_*` with a placeholder value on staging only |
| D-26 | Pay for submitted but not accepted briefs | Finance (+Legal) | M2 (confirm by M7) | A | `on_submission` (R-101) |
| D-30 | Pay-setting method | Finance (+Legal) | M2 (M-10 copy in M10) | A | Global parity; `pay_location_group = global` |
| D-73 | Which commitments are live at launch | Exec | M2 process; M11 sign-off | A, E | Everything pre-live |
| D-01 | C1 threshold for unpaid required steps | Legal (+Finance) | M3 · 14 Dec 2026 | B | Every required step paid; no unpaid threshold claimed |
| D-06 | C9 monitoring disclosure | Legal | M3 | B | Explicit pause plus idle auto-pause; paste logging off (`work.paste_event_logging = false`) |
| D-09 | Qualification answers as gold | Legal | M3 | B | Never (`quality.d09.qualification_answers_not_gold`) |
| D-34 | Referee pay basis | Finance | M3 | B | Hourly through review sessions (R-117) |
| D-39 | N values for promise clocks | Ops (+Legal, Finance) | M3 (first values), M8 (all) | B, D | `09` recommendations as provisional parameters, copy pre-live |
| D-40 | Naming policy for decision-makers and Referees | Ops (+T&S) | M3 | B | Role, level and stable pseudonymous Referee ID |
| D-61 | Score-band scheme | Research (+Ops) | M3 | B | A–E bands from `vetting.score_band_schemes` v1 |
| D-62 | Verdict-scale house defaults | Research | M3 | B | 7-point preference; 0/1/3/5 rubric; blind-first review on |
| D-02 | Jurisdictions and contracting model | Legal | M4 · 18 Jan 2027 (entity by M7) | C | Single entity, contractor model, eligibility from data |
| D-08 | Retention per data category | Legal | M4 provisional; M9 final | C, E | R-132 provisional values, labelled pending review |
| D-15 | Sanction-region wording | Legal | M4 | C | S-11 shows the region and the route to ask, no legal characterisation |
| D-41 | Forecast policy | Ops | M4 | C | Forecasts up to 8 weeks; slip notice at more than 7 days; no confidence line |
| D-42 | Credential verification registries | Ops | M4 | C | Registry where one exists; employer letters as labelled secondary evidence |
| D-43 | Vendor contracts that make copy true | Ops (procurement) | M4 (Didit, Anthropic); M11 (all) | C, E | Sandbox only until signed |
| D-46 | Owner of the field and credential taxonomy | Ops | M4 | C | Module 11 holds it; Ops edits it |
| D-72 | Proctoring at MVP | Exec | M4 | C | No proctored engagements (`labs.proctored_engagements` flag off) |
| D-74 | Client disclosure | Exec (+Legal) | M4 | C | Sector only as a Terms chip; names only with written permission |
| D-03 | What counts as an ending or notice-triggering change | Legal (+Ops, Finance) | M5 · 15 Feb 2027 | C | `09` recommendation as parameters; maximum pause 10 business days |
| D-27 | Expected-hours basis for wind-down | Finance (+Legal, Ops) | M5 | C | Higher of offer hours and trailing 4-week average (R-105) |
| D-32 | Pay-share disclosure | Finance (+Exec) | M5 | C | Delivery leads see it; practitioners from v1 |
| D-33 | Wind-down billed or absorbed | Finance (+Exec) | M5 | C | `absorbed` (R-104) |
| D-44 | Governance of Standards changes | Ops (+Legal) | M5 | C | Labs draft; one lab approver plus our Standards approver publish; minimum grace as a parameter |
| D-45 | Engagement onboarding content | Ops | M5 | C | Calibration required; refreshers paid when required |
| D-07 | Individual time per brief visible to labs | Legal | M6 · 22 Mar 2027 | D | Never in lab views; audit-export route off |
| D-35 | Standby and outage time | Finance (+Legal) | M6 | D | Automatic outage credit; model outages paid |
| D-60 | Agreement statistic and expert ceiling | Research | M6 | D | Krippendorff's α labelled as such (R-013); home-page figure pre-live until n ≥ 3 projects |
| D-28 | Late-pay compensation | Finance | M7 · 26 Apr 2027 | D | Mechanism live, amount parameter pre-live in copy |
| D-29 | Pay rails and pay-method rules | Finance | M7 | D | Stripe Connect countries plus Global Payouts list; 48-hour hold after a method change |
| D-31 | Is C5 independence safe at launch | Finance | M7 | D | Pay never waits for invoices (`pay.c5.pay_independent_of_invoice`); copy pre-live |
| D-04 | Interim restrictions and investigation disclosure | Legal (+Ops) | M8 · 17 May 2027 | D | R-108 defaults; restricted people keep Pay, Standing, Help and Data |
| D-05 | Fraud exception to C5 | Legal | M8 | D | Two-person fraud finding before any forfeiture, after appeal (R-097) |
| D-10 | How much Standing and ending emails say | Legal | M8 | D | Reason category by email, full reasons in the app |
| D-66 | IDs for unnumbered pages (limited-access shell) | Design | M8 | D | Shell built as a state of the app layout |
| D-84 | Breach-notice windows | Legal | M9 · 14 Jun 2027 | E | 72-hour authority default; practitioner and lab windows pre-live |
| D-85 | Provisional page IDs A-31, A-32, E-57, L-27 | Design | M9 | E | As listed in R-158 |
| D-11 | Agreement and terms drafting | Legal | M10 · 5 Jul 2027 (counsel from Apr 2027) | E | Drafts marked draft; S-15 not published as final |
| D-14 | Security attestations at launch | Legal (Security) | M10 | E | "SOC 2: not started" |
| D-16 | Commitment copy needing counsel's wording | Legal | M10 | E | Pre-live variants |
| D-75 | Ownership disclosure detail | Exec | M10 | E | State only what is true now |

---

## 10. After MVP: v1 and v2

### 10.1 Sequence

```mermaid
flowchart LR
  L(["MVP launch<br/>Aug 2027"]) --> S0["V1-0 Stabilise<br/>4 weeks"]
  S0 --> A["V1-A Practice Record<br/>and levels"]
  A --> B["V1-B Open Ledger<br/>first quarter"]
  B --> C["V1-C Scale to 10+<br/>engagements"]
  C --> D["V1-D Protected work,<br/>screening, checks"]
  D --> E["V1-E Growth<br/>and content"]
  E --> V2(["v2 tracks"])
  Q["Quarter closes<br/>31 Dec 2027"] -.-> B
```

V1-B is pinned to the calendar: the first Open Ledger covers the first full quarter after launch (Q4 2027), so its freeze and publication tooling must be ready before 31 December 2027 and the publication follows in January 2028. Content-only work in V1-E (MDX articles, guides) can be drafted by Claude alongside any track because it needs little review.

### 10.2 v1 tracks (50 pages)

| Track | Weeks [est] | Pages | Commitments made true | Decisions first | Notes and triggers |
|---|---|---|---|---|---|
| V1-0 Stabilise | 4 | – | – | – | Fix-forward, support load, quota watch; first public cohort |
| V1-A Practice Record and levels | 6 | E-35 (full), E-36, E-37, E-38, E-45, M-08, M-09, A-12 | C11, C18 | D-17, D-18, D-57 | Public `/r/:handle` and `/r/verify/:code` (D-66); R-058 promotion calibration by event; R-159 lab approval of Record descriptions on L-01 and L-04; signed PDFs through `PdfRenderer` (R-152); clock `SLA-PROMOTION` |
| V1-B Open Ledger, first quarter | 5 | M-20, M-21, A-26, L-18 | C6 | D-64, D-60 | `ledger.freeze_quarter` and `ledger.render_publication` Workflows; two-person freeze sign-off; `34` §6.3 reporting views complete; clock `SLA-LEDGER-PUBLISH` |
| V1-C Scale to 10+ engagements | 8 | E-19, E-22, E-34, E-54, W-04, L-06, L-08, L-09, L-12, L-14, L-17, A-15, A-20, S-08, S-09, S-12, S-29, S-30, plus E-57 and L-27 (provisional) | C17 published method on A-20 and M-10 | D-59, D-68, D-78, D-81, D-82 | Lab API keys and SIEM pull API (R-165); outbound webhooks; S-12 status page on Better Stack; push notifications; first hire likely here (triggers: Sentry Team, Doppler 4th user, GitHub Pro, Google Workspace, hardware keys for the second staff member, R-083) |
| V1-D Protected work, screening, checks | 5 | E-56, A-23, E-13, E-10 | C14 | D-54, D-76, D-20 | Fixed paid units for counselling and background checks (R-111); LiveKit Build (trigger above 4,000 minutes); screening bucket `age`-encrypted (R-078) |
| V1-E Growth and content | 4 | E-44, M-18, S-20, M-03 (all fields), M-14, M-15, M-22, M-23, M-36, M-38, M-39, M-40, M-41, M-42, L-26, S-19, S-22 | C21 (press access) | D-24, D-37, D-56, D-80, D-83 | Referrals; diligence pack L-26; research hub; C22 outcomes study commissioned (business, not product) |

v1 ends about May 2028 at the current pace [est]. Count: 8 + 4 + 18 + 4 + 16 = 50 (M-03's all-field variant is the v1 half of a page counted at MVP).

### 10.3 v2 tracks (7 pages and platform work)

| Track | Pages | Commitments | Notes |
|---|---|---|---|
| V2-A Open Floor | M-17, A-28 | C12 | Moderation rules and DR family `MODERATE`; D-80 |
| V2-B Research products | M-44, L-23, L-24 | – | Blind ablation and model-error findings; D-79, D-83 |
| V2-C Standards authoring | E-46 | C18 (Standards Author step) | Level-gated authoring with D-44 governance |
| V2-D Brand kit | S-23 | – | – |
| V2 platform | – | C16 attestations | SAML SSO and SCIM (Supabase Pro SSO MAU pricing), native app or PWA push (D-81), self-serve billing extracted from 13, SOC 2 with Comp AI or a vendor (D-14), Meilisearch when search passes its trigger, AWS KMS when a contract needs HSM-backed keys (R-077) |

---

## 11. Risk register

| # | Risk | Likelihood / impact | Mitigation | Early signal |
|---|---|---|---|---|
| RR-01 | **Founder bandwidth.** One person reviews everything, answers 43 blocking decisions, sells to the first lab and runs ops | High / high | Serial build track with one review queue; decisions as defaults (SP5); business track timed in §6.2; schedule levers in §6.3; Claude drafts decision memos from `09` options so each decision is a choice, not research | Review queue over 3 days old; a decision batch past its date |
| RR-02 | **Bus factor of one** (accounts, keys, knowledge) | Medium / catastrophic | Hardware-key 2FA everywhere; KEK and backup identities escrowed offline; runbooks; everything in the repository and `docs/`; Doppler as the only secret store | Any secret or procedure that exists only in someone's head |
| RR-03 | **OpenNext on Workers fails a needed feature** | Medium / medium | Week-1 spike with exit criteria (§3.4); edge-only middleware; documented exit to Vercel Pro ($20/month) without code changes beyond the adapter | Spike S1, S2 or S5 fails; error 1102 rates in preview |
| RR-04 | **Two-person controls cannot run** because only one human exists | Certain before M8 / high | Contracted external reviewers from April 2027 (R-087); A-27 keeps affected commitments pre-live until they exist | Reviewer contracts unsigned at M8 start |
| RR-05 | **Specification size versus a solo build** (132 MVP pages, ~400 tables) | High / high | Thin-then-widen slices; tables in final shape; v1 surfaces behind flags; levers in §6.3 need Design and Exec sign-off | A milestone over its buffer by more than a week |
| RR-06 | **Documents drift while `35` edits land in parallel** | Medium / medium | `35` overrides until edited; each milestone starts by checking the edit-plan batch for its files; new conflicts go to `_integration_notes.md` | A module document still contradicting a resolution when its milestone starts |
| RR-07 | **No first lab by launch** (no revenue, no real engagement for the private beta) | Medium / high | First-lab conversations from Feb 2027 with the M3 slice as the preview; M-43 live early on staging for design partners; SOW template and wind-down estimate ready in M5 | No scoping call booked by May 2027 |
| RR-08 | **Legal and classification uncertainty** (D-02, C20, tax) | Medium / high | Single-entity contractor default, jurisdictions as data; counsel engaged by April 2027; jurisdictions without an opinion closed on M-13 | Counsel quote or scope not agreed by April 2027 |
| RR-09 | **Payout rail gaps or Stripe Global Payouts access delayed** | High in some regions / medium | Rail table per country (K5); Wise as gap rail; launch with the countries we can pay, stated on M-13 | Access request pending more than 4 weeks |
| RR-10 | **Free-tier ceiling reached unnoticed** (Supabase 500 MB, Resend 100/day, Actions minutes, Better Stack slots) | Medium / medium | `platform.check_quota_usage` alerts at 70%; job-run rollup (R-139); triggers in §12 | Any 70% alert |
| RR-11 | **A launch claim that is not true** (CLAUDE.md principle 5) | Low with gates / severe | Copy gates fail closed; A-27 `claimed` only after D-73, tests and two humans; `copy:lint`; production probes auto-revoke claimability | A gated phrase rendered live in a preview without an A-27 change |
| RR-12 | **Money defect** (double payout, wrong statement) | Low / severe | Append-only journal, statement before money, provider idempotency keys, `pay.payouts_enabled` kill switch, RB-01, ≥ 90% branch coverage on `pay` and `standing` | Reconciliation exception; unknown payout outcome |
| RR-13 | **Data loss or erased data resurrected by a restore** | Low / severe | Nightly encrypted dumps plus Storage copies; monthly drills with deletion replay; H3/H4 heartbeats (ADR-0028) | Drill older than 35 days; H4 missed |
| RR-14 | **Security incident or tenant data exposure** | Low / severe | RLS everywhere with cross-tenant tests; server-only data access; canary scans on `labs.`; breach drill before launch | Canary token seen in a `labs.` response |
| RR-15 | **AI-generated code that passes review but is wrong** | Medium / high | Tests as evidence with IDs from the documents written first (SP6); property tests on money and chains; L5 integration against real Postgres; founder reads every migration | A defect in `pay` or `standing` that tests should have caught (triggers StrykerJS, `33` §7.11) |
| RR-16 | **Vendor terms or prices change** (Better Stack "personal projects", Cloudflare Observability pricing from 1 Dec 2026, Workflows billing) | Medium / low | Ports for every vendor (AP10); runner-ups pre-chosen in `02`; re-check in December 2026 (Gantt) | Vendor notice or invoice |
| RR-17 | **Didit cannot run a document-only manual review flow** | Medium / medium | R-091 fallback: encrypted officer-only bucket with its own retention parameter, recorded as an ADR amendment | D-43 review finding |
| RR-18 | **Support load after launch exceeds one person** | Medium / medium | Async tickets only (D-53); labelled AI answers with sources; SLA copy from parameters; L-25 out-of-hours target honest (R-163) | `SLA-SUPPORT-HUMAN` at-risk more than twice a week |

---

## 12. Cost trajectory

All figures come from `02` §1 and §6 (checked 8 Oct 2026) unless marked; nothing here adds a paid line without its `02` trigger and an ADR.

### 12.1 Monthly fixed cost by stage

| Stage | When (P50) | Monthly [`02` §6.2] | What changes | Trigger (`02` row) |
|---|---|---|---|---|
| Build | M0–M2, Oct–Dec 2026 | ~$0.92 (domain amortised) | Everything on free plans | – |
| Preview with real SSR | likely from M3, Dec 2026 | ~$6 | Workers Paid $5 | First "exceeded CPU" error 1102 in preview, or public launch at the latest (row 1) |
| AI assist in development | M4, Jan 2027 | + a few dollars of Anthropic usage under a spend limit | CV import and staff summaries on staging | Spend over $50/month triggers per-route evals, caching and Batches (row 29) |
| Entity and live payments | M7, Apr–May 2027 | unchanged monthly | One-off: Stripe Atlas $500 if Delaware through Atlas (row 13); Wise $31 only for the first gap-country practitioner (row 22); payout fees from margin (§6.3 of `02`) | ADR-0015 before Phase 1 |
| First signed SOW, private beta | M11, Jul–Aug 2027 | ~$31 (+ Anthropic ~$18.50 at 100 practitioners) | Supabase Pro $25 on `pantheons-prod` | First signed SOW or before the first pay run; or database over 350 MB (row 5, ADR-0002) |
| Public launch, ~100 practitioners | Aug 2027 | ~$49 | Resend Pro $20 when needed | Any day over 80 sends or a month over 2,400, or sign-in emails over 50 a day for 3 days (row 9, R-150) |
| ~1,000 practitioners | v1, 2028 [est] | ~$150–155 | Supabase compute, Resend Pro, LLM | Rows 5, 9, 29 |
| ~10,000 practitioners | v2 [est] | ~$1,235 | Per-applicant LLM (~$555) and identity checks (~$231) dominate | Rows 21, 29 |

### 12.2 Triggers to watch, by the milestone that can first fire them

| Milestone | Trigger | Paid step |
|---|---|---|
| M1 | Actions minutes over 1,800 in two consecutive months, or any stopped month (R-150) | $10/month spending limit |
| M2 | Cloudflare Workers Logs moves to Observability pricing on 1 Dec 2026; Workflows step billing (`02` trap 13) | Re-check and record in `02` |
| M3 | Workers Free CPU cap hit (error 1102) | Workers Paid $5/month |
| M4 | Didit over 500 checks a month (v1 at the earliest) | $0.33 per check |
| M4 | Anthropic spend over $50/month | Evals and Batches first, then budget |
| M5 | More than 5 lab documents a month on Documenso | Teams $40/month or self-hosted DocuSeal |
| M5 | Round-robin scheduling across staff | Cal.com Teams $12/user/month |
| M7 | First practitioner in a Stripe-gap country | Wise Business $31 setup |
| M8 | Contracted reviewers need access: Cloudflare Access users stay under 50 | 51st user $7/user/month **[3P]** |
| M9 | Resend daily or monthly cap; inbound support mail counts against it | Resend Pro $20/month |
| M10 | PostHog over 800k events a month | PostHog for Startups credits, then pay-as-you-go |
| M11 | First signed SOW or first real pay run | Supabase Pro $25/month |
| M11 | Better Stack 11th monitor, or a lab 24×7 P1 promise | Responder licence $29 annual / $34 monthly |
| v1 | Second engineer, or over 4k Sentry errors a month for two months | Sentry Team $26/month |
| v1 | Fourth human in Doppler; a second human with GitHub write access | Doppler $8/user; GitHub Pro or Team (~$4/user **[verify]**) |
| v1 | First staff hire | Google Workspace ~$8.40/user/month **[3P]** |
| v1 | R2 over 10 GB (dumps plus Storage copies) | $0.015/GB-month |
| v1 | LiveKit over 4,000 minutes a month | Ship $50/month |
| v2 | A contract requiring HSM-backed keys, SAML for a lab, or a SOC 2 report | AWS KMS (R-077), Supabase SSO MAU pricing, auditor quotes |

**Not infrastructure, but real:** counsel for S-13 to S-16 and the classification opinions, the contracted appeals reviewer and finance approver, and any SOC 2 auditor are quotes the founder must obtain; this plan does not estimate them. Payment pass-through fees (`02` §6.3) are paid from gross margin per payout, not from the infrastructure budget.

---

## 13. Page allocation index

Each MVP page appears in exactly one milestone: the one that first builds it. Later milestones may widen it (noted in §4).

| Milestone | Pages first built | Count |
|---|---|---|
| M0 | S-06, S-07 | 2 |
| M1 | S-01, S-02, S-03, S-04, S-05, S-10, E-50, A-29 | 8 |
| M2 | A-27 | 1 |
| M3 | M-05, E-01, E-05, E-11, E-12, E-14, E-29, E-30, W-01, W-02, W-05, W-06, A-02, A-03, A-16, A-17, S-24, S-25 | 18 |
| M4 | M-04, M-13, M-19, E-02, E-03, E-04, E-06, E-07, E-08, E-09, E-15, E-16, E-47, A-04, A-05, S-11 | 16 |
| M5 | M-43, E-17, E-18, E-20, E-21, E-23, E-24, E-25, L-01, L-02, L-03, L-04, L-05, L-07, L-21, A-06, A-07, A-08, A-09, S-26 | 20 |
| M6 | E-26, E-27, E-28, E-31, W-03, W-07, W-08, L-10, L-11, L-13, L-15, L-16, A-11, A-13, A-14 | 15 |
| M7 | E-32, E-33, L-22, A-18, A-19, S-27 | 6 |
| M8 | E-39, E-40, E-41, E-42, E-43, A-10, A-21, A-22, A-24, A-25, S-28 | 11 |
| M9 | E-48, E-49, E-51, E-52, E-53, E-55, L-25, A-30 | 8 |
| M10 | M-01, M-02, M-03, M-06, M-07, M-10, M-11, M-12, M-16, M-24, M-30, M-31, M-32, M-33, M-34, M-35, M-37, S-13, S-14, S-15, S-16, S-17, S-18, S-21, L-19, L-20, A-01 | 27 |
| **MVP total** | M 22 · E 42 · W 7 · L 16 · A 24 · S 21 | **132** |
| Outside the 132 | A-31, A-32 (M9, provisional, D-85); limited-access shell (M8, D-66); E-35 basic engagement list (M8, thin, read from 14's `GetPlacementSummary`; the full page is V1-A) | – |
| v1 | V1-A 8 · V1-B 4 · V1-C 18 · V1-D 4 · V1-E 16 (§10.2) | 50 |
| v2 | M-17, M-44, E-46, L-23, L-24, A-28, S-23 | 7 |

---

## 14. Open questions

| # | Question | Proposed answer | Needs |
|---|---|---|---|
| Q-90-1 | Is 132 MVP pages the right scope for one founder, or should some lab-portal and marketing pages move to v1 (§6.3)? | Keep the blueprint priorities; revisit at the end of M5 with real velocity data | Design, Exec |
| Q-90-2 | Can Stripe Connect test mode onboard connected accounts before the entity exists? | Assume yes for test mode; otherwise the slice uses a `FakeRail` adapter and Stripe test mode arrives in M7 **[verify]** | Spike S11 |
| Q-90-3 | `comms.catalogue_complete` (R-034) fails a deploy when a documented notifying event has no type; before M9 most types do not exist | Run it in warning mode until M9, error mode from M9; needs a mode switch in 22 and 33 | `22`, `33` |
| Q-90-4 | Register `e2e.slice_listing_to_statement` as a new journey suite, or express the slice as a tagged subset of `e2e.j1` and `e2e.j3`? | Register it now (ADR-0027 registry); retire it into `e2e.j1` and `e2e.j3` at M6 | `33` |
| Q-90-5 | Where does E-35's MVP "basic engagement list" live, given the blueprint counts E-35 as v1? | Thin E-35 in M8 reading 14's `GetPlacementSummary`; full Record in V1-A | Design (D-66 family) |
| Q-90-6 | Should the private beta run before or after the public launch copy is final? | Before: the beta proves the pay run and the two-person controls with real people, which is what A-27 needs to mark C5 claimable | Exec (D-73) |

---

## Change log

| Date | Change |
|---|---|
| 8 Oct 2026 | Baseline v1: sequencing principles, Phase 0, milestones M1–M11, dependency graph, P50 schedule (about 45 weeks to a public launch around 23 Aug 2027), the first runnable vertical slice, launch readiness checklist, decision schedule for the 43 MVP-blocking rows plus D-84 and D-85, v1 and v2 tracks, risk register, cost trajectory and page allocation index. Follows `35_integration_resolutions.md` where module documents are not yet edited |
