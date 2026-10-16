# [Company] Product Design Blueprint, Part 1: Recommendation and Architecture

*Head of Product Design · 8 October 2026 · Internal working document*

**Inputs used.**
- Teardowns: `teardowns/mercor_core_1.md`, `mercor_core_2.md`, `mercor_content.md`, `mercor_work.md`, `handshake_ai.md`, `handshake_other.md`, `alignerr.md`, `labelbox.md`, `outlier.md`.
- Logged-in evidence: `app_screens/mercor/_manifest.md` (85 images), `app_screens/handshake/_manifest.md` (65 images). The image folders `app_screens/alignerr/` (51 images, including Labelbox editor, review and client-portal screens) and `app_screens/outlier/` (12 images) were viewed by file name and selected images, but **their `_manifest.md` files did not exist when this document was written** (checked twice, the last time just before the verdict). Claims about those two app surfaces rest on the file names and the images I opened, and are marked *(no manifest)*.
- *Update (8 Oct 2026, after this document was written):* `app_screens/alignerr/_manifest.md` now exists (95 images, sources HC/LB/AC/RD per row), and Parts 3–8 cite it. The *(no manifest)* marks on `alignerr/…` citations below are historical and can be read as manifest-backed. `app_screens/outlier/` still has no manifest.
- Tokens: `design_tokens/computed_styles.json` (the Labelbox entry is empty: a bot-check page was captured).
- Positioning: `competitor_research/Positioning and messaging playbook.md`, `analysis/voice_experts.md` [VE], `analysis/voice_labs.md` [VL].

**Citation convention.** `mercor_work.md §2` means teardown file and section. `app_screens/mercor/31_…png` means a logged-in image. `screenshots/<company>/<slug>` means the public capture set. All paths are relative to `/home/user/handshakeai_oline/design_research/`.

**Ground rule.** We adopt *patterns and layouts*. We never copy competitor copy, programme names, logos, illustration styles, trademarks or trade dress. Every line of product copy comes from the playbook lexicon (Practitioner, Brief, Engagement, Panel, Referee, Good Standing, Practice Record, Open Ledger, Work log, Pay sheet). Words in the playbook's avoid list (§5.2: contributor, tasker, fellow, elite, "up to $X", offboard, deactivate, "decision is final", "transparent" as an adjective) are banned from UI strings too, not only from marketing.

---

## 1. Recommendation: which competitor is our reference system

### 1.1 What "mock" means here

The mock is the competitor whose **information architecture, screen inventory and interaction mechanics** we use as the starting skeleton, so designers aren't inventing flows the market has already debugged. It is **not** a visual reference. On visual identity we deliberately diverge from all four (section 3).

### 1.2 Weighted scoring matrix

Scores are 1–5. Each one is grounded in the teardown dimension scores (Clarity, Credibility, Conversion, Visual craft, Mobile) and the logged-in manifests. Weights reflect where [Company] wins or loses. The logged-in product (funnel, app, workspace, pay) carries 50% because that is where the playbook's commitments (C1–C11) have to become visible. Marketing alone can't prove them.

| # | Dimension | Weight | Mercor | Handshake AI | Outlier | Alignerr / Labelbox |
|---|---|---|---|---|---|---|
| 1 | Expert-facing marketing | 10 | **4** | 4 | 4 | 3.5 |
| 2 | Job discovery and apply funnel | 15 | **4** | 3.5 | 2 | 3 |
| 3 | Logged-in expert app (home, onboarding, status) | 15 | **4** | 4 | 2.5 | 3 |
| 4 | Task workspace (editor, instructions, review loop) | 10 | 2 | 2 | 2 | **4.5** |
| 5 | Payments / earnings | 10 | **4** | 3.5 | 2.5 | 2.5 |
| 6 | Lab / enterprise site and client product | 10 | 4 | 2.5 | 2 | **4** |
| 7 | Content / authority engine | 8 | 4 | **4.5** | 1 | 3 |
| 8 | Design-system craft | 10 | **4** | 3.5 | 3.5 | 4 |
| 9 | Mobile | 5 | 3 | **4** | 3 | 2 |
| 10 | Credibility (consistency of claims, render reliability) | 7 | 3 | 3 | 3 | 3 |
| | **Weighted total (out of 5)** | 100 | **3.68** | 3.45 | 2.52 | 3.30 |
| | **As /100** | | **73.6** | 68.9 | 50.3 | 66.0 |

**Evidence behind each score.**

1. **Expert-facing marketing.**
   - Mercor: the `/experts` hub scores Clarity 5 / Conversion 4. It has a stat pill-bar, live role cards and a step accordion synced to a product mock (`mercor_core_1.md §10`; `screenshots/mercor/www_mercor_com_experts…`). Its profession-native vertical landers have the "How we use {domain} expertise" navy band (`mercor_core_1.md §11`, `mercor_core_2.md §A`).
   - Handshake: `/ai/` puts a proof chip and live opportunity cards in the hero fold, and it has the best mobile adaptation in the set (`handshake_ai.md §1`).
   - Outlier: has the best "show the work" device, a task-preview mock with a Why/How caption (`outlier.md §1`), but no domain pages.
   - Alignerr: pay-first stat pills and a Process stepper with real UI mocks (`alignerr.md §1, §5`), held back by blank reveal cards on mobile.
2. **Apply funnel.**
   - Mercor shows the full application checklist *before* the start, with "0 of 4 steps", CORE tags and the reused-steps note. The inline start form has 3 fields (`mercor_work.md §2`; `app_screens/mercor/09_job_listing_detail_application_steps.jpg`, `12_application_checklist_upload_resume.png`).
   - Handshake has a sign-up stepper with a time estimate on each step (`app_screens/handshake/03_apply_confirm_work_authorization.png`). Its JDs, though, are "Up to $X" only, with Sign up/Apply vocabulary drift (`handshake_ai.md §3`).
   - Outlier has no public job browser (`outlier.md §6.1`).
   - Alignerr's board defaults to geo-cloned $10–35/hr transcription and 42 of 60 cards render blank (`alignerr.md §4`).
3. **Logged-in expert app.**
   - Mercor uses one checklist/wizard pattern across application, work trial, offer and 12-step contract onboarding. Home has Contracts / Offers / Applications / Assessments / Saved tabs (`app_screens/mercor/04_…`, `31_onboarding_checklist_documentation.png`, `63_home_contracts_tab.png`).
   - Handshake matches it on clarity: the waiting-room checklist has "Required" pills, time estimates and padlocked future steps, and there's a KPI right rail (`app_screens/handshake/05_…`, `06_idv_verify_identity_entry.png`, `62_dashboard_open_opportunities_125hr.png`). Handshake is weaker on contracts and offers.
   - Outlier evidence is thin: marketplace and project-dashboard captures from third parties, `app_screens/outlier/20_…`, `21_…` *(no manifest)*.
   - Alignerr's onboarding is fragmented across Discord, Hubstaff and Stripe/PayPal, and it fails visibly (`app_screens/alignerr/14_onboarding_checklist_paperwork.png`, `22_discord_oauth…`, `25_hubstaff_account_creation_failed.png`) *(no manifest)*.
4. **Task workspace.** This is the only surface where Mercor isn't the reference.
   - Mercor's RL Studio has no public images (`app_screens/mercor/_manifest.md`, journey step 12 "Gap"). Handshake's work happens in a separate tool, Multimango, with no images (`handshake/_manifest.md`, step 14).
   - Labelbox's editor is fully visible: a left question rail plus a centre conversation plus a side-by-side "Model outputs for comparison" (`app_screens/alignerr/37_task_llm_preference_side_by_side_text.png`); an instructions panel (`32_…`); in-editor issue pins with a threaded reply and Resolve (`40_…`–`44_…`); and an AI critic on code tasks (`46_…`, `47_…`) *(no manifest)*.
5. **Payments / earnings.**
   - Mercor has an "Earnings over time" chart with paid vs pending stacks, $/hours toggle, filters and "Data refreshes every hour" (`app_screens/mercor/67_earnings_over_time_desktop.png`, `69_…`). It also has a payout-policy acknowledgement with a published weekly schedule and a "Rate locked" chip (`53_payout_policies_acknowledge.png`, `27_instant_offer_projected_weekly_earnings.png`), and a payout-cycle table per contract (`64_…`).
   - Handshake has KPI tiles (Awaiting payout / Total paid / Tasks / Hours) and embedded tax (`handshake/60_…`, `27_…`).
   - Alignerr: wallet settings only (`alignerr/18_…`, `19_…`) *(no manifest)*.
6. **Lab / enterprise.**
   - Mercor: `/enterprise/evals` has named case cards with a 3-stat strip and an annotated cost-vs-quality chart (`mercor_core_1.md §9`); `/enterprise` has hi-fi faux-product mocks (§7).
   - Labelbox: the Terra buyer-question narrative arc, credential-mix stats, PSR case excerpts and rubric visualisation (`labelbox.md` synthesis, best patterns 3–7). It also has the **only logged-in client portal evidence in the set**: labeling/reviewing performance tables with Rework % and Approval % (`alignerr/60_…`), a workflow canvas with review → rework nodes (`64_…`), project setup (`65_…`, `68_…`) and an expert talent grid and profile (`71_…`, `72_…`) *(no manifest)*. Mercor's client app evidence is 2024-era hiring only (`mercor/82_…`–`85_…`).
   - Handshake Enterprise is an unrelated microsite brand (`handshake_ai.md §7`).
7. **Content / authority.**
   - Handshake's research and benchmarks layer scores Credibility 5. It has a dark "lab" theme, Paper/Dataset/Code pills, named expert provenance and pipeline + rubric breakdown diagrams (`handshake_other.md` best patterns 1–5).
   - Mercor APEX is close behind: a master-detail leaderboard with a sample-task inspector (`mercor_content.md` patterns 1–2). Its expert conversion inside content is near-absent (Conversion 2).
8. **Design-system craft.**
   - Mercor is the most cohesive single system: Inter, one indigo action colour, hairline borders (`mercor_core_1.md §12.2`, Visual craft 4.5). Its app layer is generic shadcn (`mercor_work.md §8.2`).
   - Labelbox has the best typography and coded diagrams but is deployed unevenly (`labelbox.md`).
   - Handshake runs three unreconciled systems (`handshake_ai.md §12.2`).
9. **Mobile.**
   - Handshake's `/ai/` mobile scores 4, and it has a native app with "Earn" as a first-class tab (`handshake/72_appstore_ios_ai_work_opportunities.jpg`).
   - Mercor's responsive web app has a bottom tab bar but ships iOS through TestFlight (`mercor_work.md §6`).
   - Alignerr scores 2.
10. **Credibility.** All four leak trust the same way: number drift, client-only rendering that fails, fake urgency (`mercor_work.md §8.4` "Early applicant" on 297/297; `outlier.md §6.4`; `alignerr.md` worst 1–2; `handshake_ai.md §12.4`). None of them earns more than a 3. **This is the dimension where we win by engineering discipline, not by copying.**

**Sensitivity check.** Raising Task workspace to 20% weight (taking it from Marketing and Content) gives Mercor 3.48 and Alignerr/Labelbox 3.43. Mercor still leads overall, but the gap is narrow. That is why the verdict below is a hybrid with explicit surface ownership.

### 1.3 Verdict: a hybrid, with Mercor as the primary reference system

**Primary mock: Mercor (work.mercor.com + mercor.com/experts + mercor.com/enterprise).** It is the only competitor whose *complete* expert lifecycle is visible end to end:

> discover → apply checklist → assessment → offer → 12-step onboarding wizard → contracts → earnings → settings and deletion

and it uses one coherent interaction grammar throughout (left step rail + centre single-task card + Back/Next footer). That grammar is the backbone our Good Standing, Whole-Time Pay and Practice Record features need to live in.

**Surface ownership (which competitor leads which surface):**

| Surface | Lead reference | Secondary reference | What we take (pattern only) |
|---|---|---|---|
| App shell, navigation, settings | **Mercor** (`mercor_work.md §1`, `app_screens/mercor/04`, `63`, `76`, `77`) | Handshake (top tabs + right KPI rail, `handshake/62`) | Desktop left icon rail; mobile bottom tab bar; per-channel notification toggles; "pause looking for work" snooze |
| Brief board and engagement listing | **Mercor** (`mercor_work.md §1–2`) | Handshake (JD key-facts rail + 4-step strip, `handshake_ai.md §3`) | Pay as line 2 with its unit; checklist-before-start; reusable steps; facts header moved *above* the description |
| Application, assessment, onboarding wizards | **Mercor** (`app_screens/mercor/12`, `21`, `31`–`54`) | Handshake (per-step time estimates, padlocks, "Required" pills, `handshake/03`, `05`, `06`) | One wizard component; time estimate on every step; QR device handoff for ID (`mercor/41`, `handshake/11`) |
| Task workspace and review/QA loop | **Labelbox/Alignerr** (`app_screens/alignerr/32`, `37`–`48`) *(no manifest)* | Mercor QA score card (`mercor/66_qa_review_score_breakdown.jpg`) | Instructions side panel; question rail + content + comparison panes; in-context issue pins with threads; reviewer-vs-author resolution |
| Earnings and pay | **Mercor** (`mercor/53`, `64`, `67`–`69`) | Handshake KPI tiles (`handshake/60`) | Paid vs pending chart; $/hours toggle; payout-cycle table; schedule acknowledgement |
| Lab-facing marketing | **Labelbox** (Terra narrative arc, credential mix, PSR cases, compliance strip, `labelbox.md` best 3–5, 9) | Mercor Evals (named case cards, annotated decision chart, `mercor_core_1.md §9`) | Eyebrow-led "why this is hard → what ships → how it works → samples → FAQ"; audience segmented control in the hero (`labelbox.md §1`) |
| Lab/client portal | **Labelbox** (`alignerr/60`, `64`, `65`, `68`, `69`, `71`, `72`) *(no manifest)* | Mercor 2024 client app (`mercor/82`–`85`) | Workflow node canvas; per-practitioner performance tables; talent grid with filters; project setup stepper |
| Research, Ledger and authority content | **Handshake Research** (`handshake_other.md` best 1–5) | Mercor APEX sample-task inspector (`mercor_content.md` best 1–2) | Dark lab theme for buyers; Paper/Dataset/Code pills; method + n + date on every number; TL;DR/TOC/details article kit |
| Expert marketing explainer devices | **Outlier** task preview with Why/How (`outlier.md §1`) | Alignerr Process page with real UI mocks (`alignerr.md §5`) | Show the actual unit of work and the actual first screens before sign-up |
| Mobile | **Handshake** (`handshake_ai.md §1` mobile; `handshake/72`) | Mercor bottom tabs (`mercor/07`, `28`) | Full-width CTAs; single-card swipe for briefs; accordion footer; sticky apply bar (which no competitor has) |

### 1.4 Risks of copying the chosen mock, and our mitigations

| Risk | Where it shows in Mercor | Mitigation |
|---|---|---|
| **Trade dress / look-alike.** Indigo `#4F46E5` + Inter + hairlines + gradient "M" + glass-slab art is recognisably Mercor (`mercor_core_1.md §12.2`; tokens: `rgb(79,70,229)` on every Mercor URL) | Whole estate | Adopt structure only. No indigo/violet family, no Inter, no isometric lilac 3D, no glass art (section 3). Hold a design review checkpoint at wireframe → visual where someone not on the project asks "could this be mistaken for Mercor?" |
| **Money-first framing conflicts with our pillar order.** Pay, bounties and "Projected weekly earnings" are everywhere; "Refer & earn" is the board's only solid button (`mercor_work.md §1`, `§8.4` #2) | Board, listing, earnings upsell (`mercor/70`) | The playbook (§1.3) leads expert copy with Good Standing → respect → Practice Record → levels, with pay as support. Every engagement card shows its **terms** (notice days, rate lock, paid qualification) as first-class chips next to pay. Referral is a labelled secondary, never a solid primary |
| **Fake or opaque signals.** "Early applicant" on 297/297, "9001 hired", initials avatars, hidden match score, "This role may not be the best fit" (`mercor_work.md §8.4`; `mercor/11_application_fit_warning_mobile.jpg`) | Board, listing, apply | Badges are computed from data with a published rule. Fit assessments show the reason. No synthetic avatars. Momentum numbers come from the Ledger (C6) |
| **AI-interviewer gatekeeping.** The orb video call is a core step (`mercor/15`, `16`) and is subject to litigation [VE §3.2] | Assessment | C8: AI can assist, but a person decides. Our screening conversation UI names the human reviewer and the decision SLA, and shows the score band afterwards |
| **Surveillance tooling.** Insightful desktop timer, Okta, per-project Slack (`mercor/50`–`52`, `65`) | Onboarding, Day 1 | C9 Work log: output-based, in-browser, no screen or keystroke capture by default. Client-required proctoring is disclosed on the listing before applying |
| **Compliance overload before any pay.** 12 steps and 3–5 third-party accounts (`mercor/_manifest.md` pain points) | Onboarding | Split onboarding into "Before your first paid brief" (minimum) and "Before payout" (tax, payout rail). Every required step is paid under C1 or takes under 2 minutes, and its time is stated |
| **Abrupt offboarding by generic email** (`mercor/81_email_project_concluded_offboarding.png`) | Offboarding | Ending an engagement is a first-class in-app flow: notice → reasons → review → wind-down pay (C2, C4, C5). The email only *points to* that page |
| **Metric drift** (30k vs 300k vs 5M experts; `mercor_core_1.md §12.4` #2) | Marketing | One canonical stats source, the Ledger API, feeds every page, each number with its definition and as-of date (C6) |
| **Client-rendered core content failing** (carousels blank on 3 of 4 vertical pages; `mercor_core_1.md §11`) | Marketing | SSR for listings, pay and steps. Reveal motion is enhancement only. Pages are tested with JS off |
| **Generic shadcn app layer** (`mercor_work.md §8.2` "stock shadcn/ui + Tailwind") | App | Our own component library with domain components no competitor has (Terms chip row, Good Standing timeline, Review evidence card, Ledger figure) |
| **Copying Labelbox's editor** brings its density and enterprise-tool feel, including all-caps SUBMIT/CANCEL buttons and saturated node colours (`alignerr/43`, `64`) | Workspace, client portal | Take the layout model (rails, panes, threads, node graph). Re-skin with our tokens, sentence-case labels and semantic colour only |

**Verdict in one line.** Build on Mercor's lifecycle skeleton. Hand the task workspace and client portal to Labelbox's patterns, research/Ledger content to Handshake's research kit, and the marketing "show the work" devices to Outlier and Alignerr. Make the result look like none of them, and make it beat all of them on the one dimension where every competitor scores 3 or below: credibility.

---

## 2. Product surfaces and complete sitemap / IA

### 2.1 Domains and shells

| Shell | Host (placeholder) | Audience | Chrome | Reference |
|---|---|---|---|---|
| **Public site** | `company.com` | Practitioners, labs, press, sceptics | Top nav with an audience fork, one contextual CTA per audience, full footer. Light theme for practitioners; "lab" dark theme for research and buyers | Labelbox audience fork (`labelbox.md §1`); Handshake dark research theme (`handshake_other.md`) |
| **Practitioner app** | `app.company.com` | Signed-in practitioners | Desktop left rail (Home · Briefs · Engagements · Pay · Record · Standing), mobile 5-tab bar; help entry on every screen | Mercor rail and tabs (`mercor_work.md §1`) |
| **Workspace** | `app.company.com/w/…` | Practitioners and Referees while working | Full-screen focus mode: instructions panel, brief pane, verdict rail, Work log timer | Labelbox editor (`alignerr/32`, `37`) *(no manifest)* |
| **Client portal** | `labs.company.com` | Lab and enterprise buyers | Left nav per organisation; project switcher; dark/light | Labelbox client (`alignerr/60`–`72`) *(no manifest)* |
| **Ops console** | `ops.company.com` (internal, SSO-only) | Staff: vetting, PM, QA, payments, T&S, appeals | Dense tables, queue-first, audit trail on every action | Labelbox workflow/performance (`alignerr/60`, `64`) |
| **Public Practice Record** | `company.com/r/<handle>` | Anyone with the link (opt-in) | Minimal, printable, verifiable | Mercor certificate verify URL (`mercor/75`) as precedent |

Global rules:
- Every page has exactly one primary CTA verb per audience. Practitioners: "Apply" on a brief, "Join a panel" elsewhere. Labs: "Scope a project".
- Every number renders from the Ledger service with a definition tooltip and an as-of date.
- Every listing, pay figure and step list is server-rendered.

Priority key:
- **MVP**: needed to recruit, qualify, run, pay and wind down one paid engagement with one lab, and to say C1–C5 truthfully.
- **v1**: needed to run 10+ concurrent engagements and to publish the first Open Ledger.
- **v2**: scale, self-serve and network effects.

### 2.2 (a) Public marketing site, practitioner side (M-01 … M-24)

| ID | Page | Route | Audience | Priority | Notes / reference pattern |
|---|---|---|---|---|---|
| M-01 | Home (audience fork) | `/` | All | MVP | Text-first hero + "For practitioners / For AI labs" segmented control that swaps the proof module below (`labelbox.md §1`; router list from `mercor_core_1.md §1`). Proof: Ledger figures, not network size |
| M-02 | For practitioners (hub) | `/practitioners` | Experts | MVP | Lead order per playbook: Good Standing terms → peer review → Practice Record → levels → pay. Live brief cards in the fold (`handshake_ai.md §1`); step accordion with synced product mock (`mercor_core_1.md §10`) |
| M-03 | Field landing (template) | `/practitioners/fields/:field` (medicine, law, finance, software, sciences, languages…) | Experts by domain | MVP (3 fields), v1 (all) | Profession-voiced lede + "how your field's judgment is used" band with sub-specialty tags (`mercor_core_1.md §11`) + example brief with Why/How (`outlier.md §1`) + named Referee for the field + median realised pay for the field from the Ledger |
| M-04 | Open briefs board (public) | `/briefs` | Experts | MVP | SSR list; filters field, commitment, country eligibility, pay basis; facts on every card (`mercor_work.md §8.5`). Labelled "panel opens when work exists" (C7) |
| M-05 | Engagement listing (public) | `/briefs/:slug` | Experts, SEO | MVP | Facts header (rate + unit, hrs/wk, length, notice days, eligibility incl. visa, monitoring policy, client sector) → application checklist with time and pay per step → description → contract summary. Sticky apply rail / mobile bar (`mercor_work.md §2`; `handshake_ai.md §3`) |
| M-06 | How it works (process) | `/how-it-works` | Experts | MVP | Numbered stepper + per-step cards with real UI screenshots and named third parties (`alignerr.md §5`), each step showing time and whether it is paid |
| M-07 | Good Standing | `/good-standing` | Experts, press | MVP | The four terms (Notice · Reasons · Review · Paid in full) as a contract-style explainer with a worked timeline; links to the live Ledger metrics. Copy gated by C2/C4/C5 sign-off |
| M-08 | Levels and Referees | `/levels` | Experts | v1 | Practitioner → Senior → Referee → Standards Author → Panel Lead, each with criteria and pay step (C18) |
| M-09 | The Practice Record | `/practice-record` | Experts | v1 | What it records, what NDAs allow, sample record, verify flow (C11) |
| M-10 | Pay sheet and method | `/pay` | Experts, press | MVP | Pay-setting method (C17), realised medians by field from the Ledger, payout schedule and rails, Whole-Time Pay explainer (C1). No "up to" anywhere |
| M-11 | Monitoring policy ("Output, not keystrokes") | `/work-log-policy` | Experts | MVP | C9 policy in plain language, with a table of what is and isn't captured |
| M-12 | Practitioner agreement (plain contract) | `/agreement` | Experts | MVP | Full agreement before applying (C19); plain-language summary column next to the legal text |
| M-13 | Eligibility / "Can I work from…?" | `/eligibility` | Experts | MVP | Country search box branching to Apply or Waitlist (fixing Mercor's dead end, `mercor_core_2.md §I`) |
| M-14 | Practitioner stories | `/stories` | Experts | v1 | Named, consented, includes bad weeks (playbook §10.1); what the work made possible [VE §6.6]; transcripts on every video |
| M-15 | Story detail | `/stories/:slug` | Experts | v1 | Long-form + video + "briefs in this field" chips (`mercor_content.md` best 5, 7) |
| M-16 | FAQ (practitioners) | `/help/practitioners` | Experts | MVP | Grouped, searchable, jump-to-section; candid questions on removal, waiting, pay disputes (`handshake_ai.md` best 6) |
| M-17 | Open Floor (community) | `/floor` | Experts, press | v2 | Community with a published moderation log (C12) |
| M-18 | Referral invite landing | `/invite/:code` | Referred experts | v1 | Referrer name shown; bonus terms labelled (`handshake_ai.md §6`) |
| M-19 | Panel waitlist / notify me | `/panels/:field/notify` | Experts | MVP | Published expected wait (C7) |
| M-20 | Open Ledger (public report) | `/ledger` | All, press | v1 (first quarterly) | Quarterly figures from C6 with definitions, method, n, audit status; download CSV. Dark "lab" theme. Interim MVP version: a "What we will publish and when" page |
| M-21 | Ledger figure detail | `/ledger/:metric` | Press, labs | v1 | One metric, its definition, history chart, method notes |
| M-22 | Guides for practitioners | `/guides`, `/guides/:slug` | Experts | v1 | How rubrics, reviews and challenges work; content-to-brief bridge (`mercor_content.md` best 5) |
| M-23 | Press / newsroom | `/press` | Press | v1 | Press email first, fact sheet from the Ledger, Open Door for press (C21) request form (`handshake_other.md` best 10) |
| M-24 | About / independence | `/about` | All | MVP | Ownership statement and cap-table summary (C16), leadership, offices, CEO letter |

### 2.3 (a) Public marketing site, lab side (M-30 … M-44)

| ID | Page | Route | Audience | Priority | Notes / reference pattern |
|---|---|---|---|---|---|
| M-30 | For AI labs (hub) | `/labs` | Lab post-training leads | MVP | Lead with Pillar 5 → 1 → 4. Gate criteria first: neutrality, then security, then measured signal (`voice_labs.md §0`) |
| M-31 | Independence and ownership | `/labs/independence` | Labs, diligence | MVP | Cap-table summary, governance, no-exclusivity policy (C16) |
| M-32 | Security and trust centre | `/trust` | Labs' security teams | MVP | Compliance pills with true status ("SOC 2 Type II: in progress" if so), data-plane diagram, supply-chain controls, breach-notification SLA, subprocessor list (`labelbox.md` best 9; `mercor_core_1.md §7` security headline pattern) |
| M-33 | The Referee Standard (quality method) | `/labs/quality` | Labs | MVP | Inter-rater agreement vs expert ceiling, gold sets, authenticity controls, blind ablation offer; rubric visual (`labelbox.md` best 7) |
| M-34 | Services: Evaluations and rubrics | `/labs/evaluations` | Labs | MVP | Terra-style narrative: why this is hard → what ships → options table → how it works → samples → FAQ → CTA (`labelbox.md` best 3) |
| M-35 | Services: Expert preference and SFT data | `/labs/expert-data` | Labs | MVP | Same template |
| M-36 | Services: Environments and verifiers | `/labs/environments` | Labs | v1 | Same template |
| M-37 | Practitioner network (credential mix) | `/labs/network` | Labs | MVP | Credential-mix figures verified against primary records, years-of-experience distribution, fields (`labelbox.md` best 4) with a single network definition (C6) |
| M-38 | Enterprise (regulated industries) | `/enterprise` | Enterprise AI teams | v1 | Provenance documentation, EU AI Act Art. 10 pack [VL §7] |
| M-39 | Case studies index | `/labs/cases` | Labs | v1 | PSR excerpts with hard numbers; industry pill for NDA clients (`labelbox.md` best 5); named only with permission |
| M-40 | Case study detail | `/labs/cases/:slug` | Labs | v1 | Named case card + 3-stat strip (`mercor_core_1.md §9`) |
| M-41 | Research hub | `/research` | Labs, researchers | v1 | Paper/Dataset/Code rows, sticky TOC, authors, dates (`handshake_other.md` best 1, 3) |
| M-42 | Research article | `/research/:slug` | Researchers | v1 | TL;DR, figures with captions, cite box |
| M-43 | Scope a project (lead form) | `/labs/scope` | Labs | MVP | Progressive form: work email → qualifying select → need; value props beside it (`mercor_core_2.md` best 5; `handshake_ai.md §7` qualifying select) |
| M-44 | Blind ablation request | `/labs/ablation` | Labs | v2 | Request form for the C16 ablation offer |

### 2.4 (b) Practitioner app (E-01 … E-56)

*Correction (8 Oct 2026): this heading previously read "E-01 … E-62". The sitemap below ends at E-56, which matches §2.8. Six pages proposed while writing the specs, but not yet numbered, are listed in `04_practitioner_app_E29-E56.md` §7 as candidates for E-57 onward: Settings index (`/settings`), Public Practice Record (`company.com/r/<handle>`), Record verification page (`/r/verify/:code`), Reference letter document view (`/record/references/:id`), Limited-access shell (restricted account), and Annual tax documents and pay summary (`/pay/tax-documents`). They are not page IDs until this sitemap assigns them (decision D-66 in `09_decision_register.md`).*

Journey: sign-up → verification → assessment → matching → onboarding → workspace → review/QA → pay → Practice Record → Good Standing/appeals → support.

| ID | Page | Route | Audience | Priority | Notes / reference pattern |
|---|---|---|---|---|---|
| **Sign-up and profile** |
| E-01 | Start application (from a brief or a panel) | `/apply/:engagementId` | New practitioner | MVP | 3 fields (name, email, LinkedIn or "no LinkedIn") inline on M-05 (`mercor_work.md §2`). The agreement link sits beside the button (C19) |
| E-02 | Profile builder: CV import | `/onboarding/profile` | New | MVP | CV parse → editable fields (`mercor/03`); 3-tab stepper with minutes per step (`handshake/03`) |
| E-03 | Profile: fields and credentials | `/onboarding/credentials` | New | MVP | Licence/degree entries with a primary-source verification method per credential (C16) |
| E-04 | Profile: availability and preferences | `/onboarding/availability` | New | MVP | Hours/week, private minimum rate (`mercor/76`), sensitive-content opt-in for Protected Assignments (C14) |
| E-05 | Application status (waiting room) | `/applications/:id` | Applicant | MVP | Checklist with time, pay and "Required" per step (`handshake/05`); published expected wait (C7); named human decision-maker and SLA (C8) |
| **Verification** |
| E-06 | Identity verification | `/verify/identity` | Applicant | MVP | Vendor flow skinned to our tokens, QR handoff (`mercor/41`, `handshake/11`). Biometric retention period stated up front (`handshake/_manifest.md` strengths) |
| E-07 | Credential verification status | `/verify/credentials` | Applicant | MVP | Per-credential state: submitted → checked with registry → verified, with the method shown |
| E-08 | Work authorisation and tax residency | `/verify/work-authorisation` | Applicant | MVP | Plain legal callouts (`mercor/46`) |
| E-09 | Phone verification | `/verify/phone` | Applicant | MVP | SMS/WhatsApp; informational vs promotional opt-ins kept separate (`handshake/02`) |
| E-10 | Background check (if client-required) | `/verify/background` | Applicant | v1 | Disclosed on the listing first; FCRA consent accordion (`handshake/21`) |
| **Assessment (paid qualification, C1)** |
| E-11 | Qualification hub | `/qualifications` | Applicants, practitioners | MVP | Reusable qualifications with "used by N engagements", paid rate and estimated time (`mercor/21`) |
| E-12 | Qualification brief (in workspace) | `/qualifications/:id/run` | Applicant | MVP | Same workspace as W-01, flagged "paid qualification"; Work log running |
| E-13 | Screening conversation | `/qualifications/:id/conversation` | Applicant | v1 | AI-assisted or live; device check lobby (`mercor/14`); issue triage grid incl. accommodation (`mercor/17`); "a person decides" banner (C8) |
| E-14 | Qualification result | `/qualifications/:id/result` | Applicant | MVP | Score band + reasons + reviewer name/level + "ask for a review" (C8, C10). Never a bare pass/fail |
| **Matching and offers** |
| E-15 | Home (dashboard) | `/home` | Practitioner | MVP | Sections: Action needed · Active engagements (terms chips) · Offers · This week (hours, pay pending) · Standing status · Panel outlook (expected briefs this week). Pattern: Mercor tabs (`mercor/63`) + Handshake right KPI rail (`handshake/62`) |
| E-16 | Briefs board (signed-in) | `/briefs` | Practitioner | MVP | M-04 plus "already qualified" ticks and a fit reason (not a hidden score) |
| E-17 | Engagement offer | `/offers/:id` | Practitioner | MVP | Two-column offer: terms left, right rail with rate (Rate Lock badge, C3), hours, length, notice days, wind-down pay, required signatures; sticky Decline / Accept (`mercor/29`) |
| E-18 | Sign documents | `/offers/:id/sign` | Practitioner | MVP | Inline PDF + plain summary + typed signature (`mercor/30`, `32`) |
| E-19 | Panel outlook | `/panels` | Practitioner | v1 | Panels you're on, expected work and honest "no briefs this week" states (playbook §5.3) |
| **Onboarding to an engagement** |
| E-20 | Engagement onboarding wizard | `/engagements/:id/onboarding` | Practitioner | MVP | One wizard: Documents → Verification (if not reused) → Standards training (paid) → Calibration round (paid) → Pay setup → Ready. Left step rail with % and time (`mercor/31`) |
| E-21 | Standards training module | `/engagements/:id/training/:module` | Practitioner | MVP | Lesson + knowledge check (`mercor/74`), paid time |
| E-22 | Calibration round results | `/engagements/:id/calibration` | Practitioner | v1 | Your verdicts vs reference verdicts, with explanations |
| **Workspace** (see W-series below) |
| E-23 | Engagement overview | `/engagements/:id` | Practitioner | MVP | Brief queue, standards (current version + changelog, C3 Rule Lock), contacts, Work log summary, notice terms, client sector (C13) |
| E-24 | Standards and guidelines viewer | `/engagements/:id/standards` | Practitioner | MVP | Versioned; changes need notice + reason + grace period, highlighted as a diff (C3) |
| E-25 | Engagement changelog and notices | `/engagements/:id/notices` | Practitioner | MVP | Every rule, rate or timeline change with its date and reason |
| **Review / QA (practitioner side)** |
| E-26 | Review record | `/record/reviews` | Practitioner | MVP | Average vs target + distribution (`mercor/66`), each item linked to evidence |
| E-27 | Review detail and evidence | `/record/reviews/:id` | Practitioner | MVP | Your verdict, Referee's verdict, the standard clause applied, comments thread (`alignerr/43`) |
| E-28 | Challenge a review | `/record/reviews/:id/challenge` | Practitioner | MVP | Written response → second qualified Referee → outcome (C10) |
| **Pay** |
| E-29 | Pay overview | `/pay` | Practitioner | MVP | Paid vs pending chart, $/hours toggle (`mercor/67`), next payout date, on-time guarantee status (C5) |
| E-30 | Pay statements (per cycle) | `/pay/statements/:cycle` | Practitioner | MVP | Line items by engagement: brief time, qualification time, calibration, wind-down; downloadable (fills Mercor's gap, `mercor/_manifest.md` step 14) |
| E-31 | Work log | `/pay/work-log` | Practitioner | MVP | Time per brief with estimate vs actual (C1); edit-with-reason for one submission (`handshake/24`) |
| E-32 | Pay disputes | `/pay/disputes`, `/pay/disputes/:id` | Practitioner | MVP | Disputed amount held aside and its status (C5) |
| E-33 | Payout methods and tax | `/pay/setup` | Practitioner | MVP | Country → rail; embedded tax form (`handshake/27`, `mercor/54`) |
| E-34 | Late-payment compensation log | `/pay/late` | Practitioner | v1 | Automatic credits when a payout misses the schedule (C5) |
| **Practice Record (C11)** |
| E-35 | My Practice Record | `/record` | Practitioner | v1 (MVP: basic engagement list) | Engagements (NDA-safe descriptions), levels, review outcomes, qualifications |
| E-36 | Record sharing and verification | `/record/share` | Practitioner | v1 | Public link, PDF, verify code; per-item visibility |
| E-37 | Reference letter request | `/record/references` | Practitioner | v1 | Request → generated draft → Panel Lead signs |
| E-38 | Levels and progress | `/record/level` | Practitioner | v1 | Current level, criteria met, next step and its pay step (C18) |
| **Good Standing and appeals (C2, C4, C5)** |
| E-39 | Standing centre | `/standing` | Practitioner | MVP | Current status (Good Standing), open notices, open reviews, history. Always reachable from the rail |
| E-40 | Engagement ending notice | `/standing/notices/:id` | Practitioner | MVP | End date, notice days, wind-down pay amount, reason category, contact person |
| E-41 | Account review notice | `/standing/reviews/:id` | Practitioner | MVP | Specific reason + evidence + what is restricted + pay held aside (if any) + "Ask for a review" |
| E-42 | Request a review (appeal) | `/standing/reviews/:id/appeal` | Practitioner | MVP | Written statement + attachments; names the independent reviewer's role and the N-day SLA |
| E-43 | Review outcome | `/standing/reviews/:id/outcome` | Practitioner | MVP | Decision, reasoning, pay released; never the words "final" or "no appeal" (playbook §5.2) |
| **Grow** |
| E-44 | Referrals | `/referrals` | Practitioner | v1 | Funnel tiles (`mercor/72`), labelled bonus terms; secondary in the nav |
| E-45 | Referee workspace entry (level-gated) | `/referee` | Referees | v1 | Review queue for Referees (see W-05) |
| E-46 | Standards authoring (level-gated) | `/standards-author` | Standards Authors | v2 | Draft and version rubrics with clients |
| **Settings and support** |
| E-47 | Settings: profile | `/settings/profile` | Practitioner | MVP | |
| E-48 | Settings: notifications | `/settings/notifications` | Practitioner | MVP | Channels × categories; pause looking for work (`mercor/76`, `77`) |
| E-49 | Settings: privacy and data | `/settings/privacy` | Practitioner | MVP | What we hold, the deletion schedule (C15), download my data |
| E-50 | Settings: security (MFA, sessions) | `/settings/security` | Practitioner | MVP | MFA with recovery codes (`alignerr/03`, `04`) |
| E-51 | Delete account | `/settings/delete` | Practitioner | MVP | What's deleted / kept and why / what blocks deletion (pay owed) (`mercor_work.md §5`) |
| E-52 | Help centre (in app) | `/help` | Practitioner | MVP | Searchable; contextual articles per page |
| E-53 | Contact a person | `/help/contact` | Practitioner | MVP | A human SLA is shown; AI assist is labelled as AI (`mercor/80` precedent) |
| E-54 | Support tickets | `/help/tickets`, `/help/tickets/:id` | Practitioner | v1 | |
| E-55 | Notifications centre | `/notifications` | Practitioner | MVP | Grouped by Action needed / Pay / Standing / Engagements |
| E-56 | Protected Assignments settings | `/settings/protected` | Practitioner | v1 | Opt-in, exposure caps, counselling access, step away without penalty (C14) |

**Workspace (W-01 … W-08)**

| ID | Page | Route | Audience | Priority | Notes / reference pattern |
|---|---|---|---|---|---|
| W-01 | Brief workspace: general shell | `/w/:briefId` | Practitioner | MVP | Header: brief name, rate, time estimate, Work log timer (visible, pausable), standards version. Left: verdict questions rail (numbered). Centre: content. Right (collapsible): standards panel with search (`alignerr/32`, `37`) |
| W-02 | Brief type: pairwise / ranked preference | `/w/:briefId` (type) | Practitioner | MVP | Side-by-side or N-up responses, rank control, reason field (`alignerr/37`, `38`, `39`) |
| W-03 | Brief type: rubric authoring and grading | `/w/:briefId` (type) | Practitioner | MVP | Criteria rows × score chips, reference-verdict comparison (`labelbox.md` best 7; `mercor/19`) |
| W-04 | Brief type: prompt + reference response / code | `/w/:briefId` (type) | Practitioner | v1 | Editor with an *optional*, clearly labelled AI critic (`alignerr/46`, `47`); authenticity attestation on submit (C16) |
| W-05 | Referee review mode | `/w/:briefId/review` | Referee | MVP | Author's verdict read-only + issue pins + thread + approve / request rework / escalate (`alignerr/40`–`44`, `48`) |
| W-06 | Submission confirmation | `/w/:briefId/submitted` | Practitioner | MVP | Time logged vs estimate, pay credited, next brief (`handshake/23`) |
| W-07 | No briefs available state | `/w/empty` | Practitioner | MVP | Honest "No briefs this week" + panel outlook + Ledger utilisation (playbook §5.3) |
| W-08 | Report a problem with a brief | modal on W-01 | Practitioner | MVP | Triage grid: broken content, unclear standard, harmful content (routes to C14), technical (`mercor/17`) |

### 2.5 (c) Lab / client portal (L-01 … L-26)

| ID | Page | Route | Audience | Priority | Notes / reference pattern |
|---|---|---|---|---|---|
| L-01 | Organisation home | `/` | Lab PM, research lead | MVP | Projects with status, throughput, agreement rate, spend vs budget, alerts |
| L-02 | New project: scoping wizard | `/projects/new` | Lab PM | MVP | Stepper: objective → brief types → fields and credentials → volume and timeline → quality targets → security tier → review (`alignerr/65`, `68`, `69`) |
| L-03 | Statement of work and approval | `/projects/:id/sow` | Lab PM, procurement | MVP | Versioned SOW, e-sign, pay-share disclosure (VL §6 "transparent contractor pay share") |
| L-04 | Project overview | `/projects/:id` | Lab PM | MVP | Progress, delivery schedule, quality headline (IAA vs ceiling), open issues |
| L-05 | Standards (rubric) editor | `/projects/:id/standards` | Lab researcher + Standards Author | MVP | Versioning with changelog. A change triggers practitioner notice (C3) |
| L-06 | Workflow designer | `/projects/:id/workflow` | Lab PM | v1 | Node canvas: author → Referee review → rework → done (`alignerr/64`) |
| L-07 | Expert sourcing: panel builder | `/projects/:id/panel` | Lab PM | MVP | Required credentials, fields, languages, years; live pool size and forecast ramp; no individual PII by default |
| L-08 | Practitioner directory (anonymised) | `/network` | Lab PM | v1 | Grid/list toggle, credential and field filters, verified-credential badges (`alignerr/71`). Pseudonymous by default |
| L-09 | Practitioner profile (client view) | `/network/:pseudonym` | Lab PM | v1 | Verified credentials, Practice Record summary, agreement rate (`alignerr/72`) |
| L-10 | Pilot / calibration batch | `/projects/:id/pilot` | Lab researcher | MVP | Sample results vs client gold set; go/no-go |
| L-11 | Quality dashboard | `/projects/:id/quality` | Lab researcher | MVP | IAA (κ) over time vs expert ceiling, gold-set accuracy, Referee reversal rate, per-field breakdown, authenticity flags. Every chart shows n and method |
| L-12 | Performance tables | `/projects/:id/quality/practitioners` | Lab PM | v1 | Authoring/reviewing tabs with rework % and approval % (`alignerr/60`), pseudonymised |
| L-13 | Sample inspector | `/projects/:id/samples/:itemId` | Lab researcher | MVP | Item + all verdicts + Referee notes + standard clauses cited (`mercor_content.md` best 2 master-detail) |
| L-14 | Issues and feedback to practitioners | `/projects/:id/issues` | Lab researcher | v1 | Threaded issues routed through Referees, not direct to individuals |
| L-15 | Data deliveries | `/projects/:id/deliveries` | Lab ML engineer | MVP | Batches, schema, checksums, download/API/bucket, delivery manifest with provenance |
| L-16 | Delivery detail and datasheet | `/projects/:id/deliveries/:batchId` | Lab ML engineer | MVP | Datasheet: who (credential mix), how (standards version), quality stats, authenticity attestations |
| L-17 | API keys and integrations | `/settings/api` | Lab ML engineer | v1 | |
| L-18 | Open Ledger: project view (audit) | `/projects/:id/ledger` | Lab researcher, diligence | v1 | Project-level agreement, practitioner pay share, hours, notice compliance on this project: the client's slice of C6 |
| L-19 | Audit log | `/audit` | Lab security | MVP | Every access, export and standards change; exportable |
| L-20 | Security and data handling | `/security` | Lab security | MVP | Segregation status, retention schedule, subprocessors, attestations download (C16) |
| L-21 | Access control (users, roles, SSO) | `/settings/members` | Lab admin | MVP | SAML SSO, roles |
| L-22 | Billing and invoices | `/billing` | Lab finance | MVP | Spend tiles + invoice table (`mercor/85`) |
| L-23 | Ablation results | `/projects/:id/ablation` | Lab researcher | v2 | Blind A/B report (C16) |
| L-24 | Model-error findings ("where models agree and are wrong") | `/projects/:id/findings` | Lab researcher | v2 | Pillar 1 proof |
| L-25 | Support and account team | `/support` | Lab | MVP | Named contacts, SLA |
| L-26 | Diligence pack | `/diligence` | Lab procurement | v1 | Cap table summary, classification opinion (C20), IP warranties, SOC 2 report request |

### 2.6 (d) Internal ops / admin console (A-01 … A-30)

| ID | Page | Route | Audience | Priority | Notes |
|---|---|---|---|---|---|
| A-01 | Ops home (queues overview) | `/` | All staff | MVP | Counts and SLA breaches by queue |
| **Vetting** |
| A-02 | Applicant queue | `/vetting` | Vetting team | MVP | Filters by field, panel demand (C7 intake caps) |
| A-03 | Applicant review | `/vetting/:applicantId` | Vetting reviewer | MVP | CV, credentials, qualification results, AI-assist summary labelled as such; human decision + reason code required (C8) |
| A-04 | Credential verification desk | `/vetting/credentials` | Verification team | MVP | Registry lookup results, manual evidence |
| A-05 | Panel capacity planner | `/panels` | Supply ops | MVP | Forecast demand vs admitted practitioners; intake caps per field (C7) |
| **Project management** |
| A-06 | Projects list | `/projects` | Delivery leads | MVP | |
| A-07 | Project control room | `/projects/:id` | Delivery lead | MVP | Throughput, quality, staffing, notices due |
| A-08 | Staffing and offers | `/projects/:id/staffing` | Delivery lead | MVP | Invite, offer, rate (locked after acceptance, C3) |
| A-09 | Standards release manager | `/projects/:id/standards` | Delivery lead | MVP | Publishing a change requires a notice text, reason and grace date (C3) |
| A-10 | Engagement wind-down planner | `/projects/:id/wind-down` | Delivery lead | MVP | Generates notices and calculates wind-down pay (C2) |
| **QA** |
| A-11 | QA overview | `/qa` | QA leads | MVP | IAA, gold accuracy, Referee calibration |
| A-12 | Referee management | `/qa/referees` | QA leads | v1 | Qualification-in-field check (C10), load, reversal rates |
| A-13 | Gold set manager | `/qa/gold` | QA leads | MVP | Reference verdicts per project |
| A-14 | Review challenges queue | `/qa/challenges` | Second Referees | MVP | Assigns to a second qualified Referee (C10) |
| A-15 | Authenticity investigations | `/qa/authenticity` | QA / T&S | v1 | Evidence-based; not detector-only (C16) |
| **Payments** |
| A-16 | Pay runs | `/pay/runs` | Finance ops | MVP | Scheduled runs, on-time status, failures |
| A-17 | Pay run detail | `/pay/runs/:id` | Finance ops | MVP | |
| A-18 | Practitioner pay ledger | `/pay/practitioners/:id` | Finance ops | MVP | Every line, held amounts, releases |
| A-19 | Disputes and holds | `/pay/disputes` | Finance ops | MVP | Hold aside → release on review success (C5) |
| A-20 | Rate tables and pay method | `/pay/rates` | Finance + Legal | v1 | Published method versioning (C17) |
| **Trust and safety** |
| A-21 | T&S cases | `/trust-safety` | T&S | MVP | Fraud, impersonation, account sharing |
| A-22 | Case detail | `/trust-safety/:caseId` | T&S | MVP | Evidence locker; any restriction requires reason + evidence + notice template (C4) |
| A-23 | Protected Assignments welfare | `/welfare` | Welfare lead | v1 | Exposure caps, counselling referrals (C14) |
| **Appeals** |
| A-24 | Appeals queue | `/appeals` | Independent reviewers | MVP | Excludes anyone involved in the original decision (C4); N-day SLA timers |
| A-25 | Appeal decision | `/appeals/:id` | Independent reviewer | MVP | Decision + reasoning (published to the practitioner verbatim) |
| **Governance and Ledger** |
| A-26 | Ledger metrics console | `/ledger` | Data + Comms | v1 | Metric definitions, quarterly freeze, audit trail (C6) |
| A-27 | Commitment Register status | `/commitments` | Ops, Legal, Finance | MVP | C1–C22 owner, policy, enforcing system, metric, sign-off. Marketing copy gating reads from here (playbook §3.4) |
| A-28 | Community moderation log | `/floor/moderation` | Community | v2 | Published log (C12) |
| A-29 | Staff access and audit | `/admin/access` | Security | MVP | Least privilege, client data segregation |
| A-30 | Notification template manager | `/admin/templates` | Ops | MVP | All practitioner messages; lint for banned words (playbook §5.2) |

### 2.7 (e) System pages (S-01 … S-30)

| ID | Page | Route | Audience | Priority | Notes |
|---|---|---|---|---|---|
| S-01 | Sign in / sign up (single entry) | `/auth` | All | MVP | One email field; the system works out new vs returning (fixes the Login/Sign up fork, `mercor_work.md §3`); Google; SSO for labs |
| S-02 | Magic link / code sent | `/auth/check-email` | All | MVP | |
| S-03 | Link expired or used | `/auth/link-expired` | All | MVP | Cause + fix + two exits (`mercor_work.md §7`) |
| S-04 | MFA setup and challenge | `/auth/mfa` | All | MVP | Recovery codes (`alignerr/03`, `04`) |
| S-05 | Gated route with context | `/auth?next=…` | All | MVP | Contextual banner slot + preview of what's behind the wall (`mercor_work.md §3`) |
| S-06 | 404 | `*` | All | MVP | Search + links to Briefs / Help |
| S-07 | 500 / something broke | — | All | MVP | Branded, incident link to status, retry |
| S-08 | Maintenance | — | All | v1 | |
| S-09 | Offline / poor connection (workspace) | — | Practitioner | v1 | Autosave status; Work log paused, not lost |
| S-10 | Session expired mid-brief | — | Practitioner | MVP | Work preserved; time preserved |
| S-11 | Region not supported | `/unavailable` | Visitors | MVP | Links to M-13 waitlist (`alignerr/02_signup_location_denied.png`) |
| S-12 | Status page | `status.company.com` | All | v1 | Including payout-run status |
| S-13 | Terms of service | `/legal/terms` | All | MVP | One legal template with TOC and plain summaries (`mercor_core_2.md` implications) |
| S-14 | Privacy notice (+ practitioner privacy) | `/legal/privacy` | All | MVP | |
| S-15 | Practitioner agreement (legal copy) | `/legal/practitioner-agreement` | Experts | MVP | Same as M-12, legal view |
| S-16 | Client terms and DPA | `/legal/client-terms`, `/legal/dpa` | Labs | MVP | |
| S-17 | Cookie policy and preferences | `/legal/cookies` | All | MVP | Compact, equal-weight Accept/Reject banner that never covers the hero CTA on mobile (`mercor_core_1.md §12.4` #4) |
| S-18 | Subprocessors | `/legal/subprocessors` | Labs | MVP | |
| S-19 | Accessibility statement | `/legal/accessibility` | All | v1 | |
| S-20 | Referral programme terms | `/legal/referrals` | Experts | v1 | |
| S-21 | Responsible disclosure | `/security/disclosure` | Researchers | MVP | |
| S-22 | Careers (staff roles) | `/careers` | Job seekers | v1 | Practitioner-deflection bar (`mercor_core_1.md §3`) |
| S-23 | Brand / press kit | `/brand` | Press | v2 | (`mercor_core_1.md §2` rail + preview + format chips) |
| S-24 | Email: transactional template system | — | All | MVP | One email shell; every email links to an in-app page holding the full facts |
| S-25 | Email set: application (received, needs action, decision with reasons) | — | Applicants | MVP | Decision emails include a score band and a review route (C8) |
| S-26 | Email set: engagement (offer, standards change notice, ending notice) | — | Practitioners | MVP | Notice emails state days and wind-down pay (C2, C3) |
| S-27 | Email set: pay (statement ready, paid, delayed + compensation) | — | Practitioners | MVP | Contrast with `mercor/71` |
| S-28 | Email set: Standing (account review, review outcome) | — | Practitioners | MVP | |
| S-29 | Push / SMS notification catalogue | — | Practitioners | v1 | |
| S-30 | Lab notifications (delivery ready, quality alert) | — | Labs | v1 | |

### 2.8 Sitemap size

| Area | Pages | MVP | v1 | v2 |
|---|---|---|---|---|
| (a) Marketing, practitioner (M-01–M-24) | 24 | 14 | 9 | 1 |
| (a) Marketing, lab (M-30–M-44) | 15 | 8 | 6 | 1 |
| (b) Practitioner app (E-01–E-56) | 56 | 42 | 13 | 1 |
| (b) Workspace (W-01–W-08) | 8 | 7 | 1 | 0 |
| (c) Client portal (L-01–L-26) | 26 | 16 | 8 | 2 |
| (d) Ops console (A-01–A-30) | 30 | 24 | 5 | 1 |
| (e) System (S-01–S-30) | 30 | 21 | 8 | 1 |
| **Total** | **189** | **132** | **50** | **7** |

M-03, M-05, M-15, M-40, M-42 and W-02 to W-04 are templates. MVP is deliberately large (132) because Good Standing, pay and ops pages are what make commitments C1–C5 true. Section 4 picks the first 10 to design. The counts above treat each template as one page.

```
company.com ─┬─ / (M-01) ── fork: Practitioners | AI labs
             ├─ /practitioners (M-02) ─ fields/:field (M-03) ─ /briefs (M-04) ─ /briefs/:slug (M-05) ─▶ E-01
             ├─ /how-it-works · /good-standing · /levels · /practice-record · /pay · /work-log-policy · /agreement · /eligibility
             ├─ /stories · /help/practitioners · /floor · /invite/:code · /panels/:field/notify
             ├─ /ledger (M-20) ─ /ledger/:metric          [dark "lab" theme]
             ├─ /labs (M-30) ─ independence · quality · evaluations · expert-data · environments · network · cases · scope · ablation
             ├─ /trust · /enterprise · /research · /press · /about · /careers · /legal/*
app.company.com ─ /home · /briefs · /applications · /qualifications · /offers · /engagements/:id (+ onboarding, standards, notices)
                 /w/:briefId (workspace) · /record (+ reviews, share, references, level) · /pay (+ statements, work-log, disputes, setup)
                 /standing (+ notices, reviews, appeal, outcome) · /referrals · /referee · /settings/* · /help/* · /notifications
labs.company.com ─ / · /projects/new · /projects/:id (sow, standards, workflow, panel, pilot, quality, samples, issues,
                  deliveries, ledger, ablation, findings) · /network · /audit · /security · /billing · /diligence · /settings/*
ops.company.com ─ vetting · panels · projects · qa · pay · trust-safety · welfare · appeals · ledger · commitments · admin
```

---

## 3. Design direction

### 3.1 Design principles (each tied to a playbook pillar)

| # | Principle | Pillar / commitment | What it means on screen | Test a designer can apply |
|---|---|---|---|---|
| P1 | **Terms before pay** | Pillar 2 Good Standing (C2, C3, C5) | Every engagement surface (card, listing, offer, home) shows a **Terms chip row**: notice days · Rate Lock · paid qualification · monitoring policy. It has the same visual weight as the rate and sits beside it. Competitors put pay alone on line 2 (`mercor_work.md §1`; `handshake_ai.md §2`) | Cover the rate: can you still tell what happens if this engagement ends early? |
| P2 | **Every verdict carries its evidence** | Pillar 1 Verification (C4, C8, C10) | No score, decision, restriction or rejection renders without (a) the reason, (b) the evidence item(s), (c) who decided and at what level, (d) the route to a review. Contrast: `mercor/11` fit warning; `handshake/65` "irregular activity" | Does the screen answer "why?" and "what can I do?" without leaving the page? |
| P3 | **A number is a promise** | Pillar 4 Open Ledger (C6) | Every figure uses the **Ledger figure** component: value, unit, definition on hover/tap, as-of date, n where relevant. No ceilings ("up to"), no unexplained badges. Contrast: the "Early applicant" badge on 297 of 297 listings (`mercor_work.md §2`) and metric drift at all four | Can a journalist cite this number from the screen alone? |
| P4 | **Professional, not gig** | Pillar 3 Respect that compounds (C11, C18) | Document-grade typography and calm density. Vocabulary from the lexicon only. Progress is shown as a **record** (entries, levels, seals), never as streaks, confetti, leaderboards of earnings or bounty marquees. Contrast: `mercor/73` referral reward board | Would a senior physician feel patronised by this screen? |
| P5 | **Unhurried by design** | Pillar 1 (Wen 2025: hurried checks get gamed), C9 | The Work log timer is visible and calm, never red or flashing. Estimates come as a range. No countdowns on qualification. No proctoring UI unless disclosed. Contrast: `mercor/15` 38-minute interview timer, `handshake/23` active/inactive bar | Does any element create time pressure that is not in the contract? |
| P6 | **Independent and secure, visibly** | Pillar 5 (C15, C16) | Client portal surfaces security state (segregation, retention, access log) as first-class UI. Practitioner app labels where data goes (screening recordings: purpose, deletion date) | Can a lab's security reviewer find the answer in two clicks? |
| P7 | **Renders without faith** | Credibility (all teardowns' #1 failure) | SSR for all content. Motion is enhancement only, with `prefers-reduced-motion`. No content hides behind carousels on desktop. A sticky primary action on mobile. Contrast: blank reveal cards (`alignerr.md §4`), failed carousels (`mercor_core_1.md §11`), blank About (`outlier.md §2`) | Load with JS off and on a 3G profile: is every fact still there? |
| P8 | **One system, two moods** | Brand coherence (Handshake runs three unreconciled systems, `handshake_ai.md §12.2`) | Practitioner and marketing surfaces use the light "paper" mood. Lab, research and Ledger surfaces use the dark "lab" mood. Same tokens, same components, same type (pattern from `handshake_other.md` best 5) | Can you swap a component between moods without restyling? |

### 3.2 Token evidence: what the competitors actually ship (from `computed_styles.json`)

| | Mercor (www + work) | Handshake AI (/ai/) | Handshake Enterprise | Outlier | Alignerr |
|---|---|---|---|---|---|
| Typefaces | Inter only (147–190 nodes) | Noi Grotesk Regular/Medium | Helvetica Neue, Geist Mono, Geist Pixel, DM Mono | Inter only | The Future (display) + IBM Plex Sans |
| Dominant sizes | 14/15/16 body; 24/48/64 display; app 14 with 9–10px meta | 16 body; 72/56/32 display | 24/14/16; 90–110 display | **20px body-large**; 54/40 display | 14/16; 96/60 display |
| Weights | 400 (dominant), 500, 600 | 400 (177 of 193) | 400, 600 | 600/500/400 | 400/500 |
| Action colour | Indigo `#4F46E5` | Ink `#14151C` buttons, lime `#D3FB52`, cyan `#7AF3FF` | Orange `#F94F00` | Orange `#F7803C` | Teal `#36707F`, rust `#B15E3A` |
| Ink / body | `#111827` / `#4B5563` / `#6B7280` | `#14151C` + 60% alpha | black / 50–70% alpha | `#000` / `#333` / `#707A75` | `#2A2622` + 74% alpha |
| Surfaces | white, `#F9FAFB`, `#F3F4F6`, app `#F1F5F9` | white, `#F8F8F8`, footer teal `#052326` | `#0F0F0F`, `#202020` | white, `#F5F5F5` | putty `#F1EDE6`, pastel tints |
| Radii | 6px buttons, 8px cards, 9999 pills; app 6/4 | 8 buttons, 16–24 cards, 100% | 0 / 999 | 12 cards, 120px pills | 8 / 16 / 9999 |
| Elevation | hairline ring, one soft shadow | none | none | almost none | none |

Observations that shape our foundation:
- **Everyone is flat, border-led and grotesque-set.** Four of five systems use a single sans family at weight 400. A serif display face plus a precise sans is unclaimed territory and reads "professional record / journal", which is exactly Pillar 3.
- **Saturated action colours are taken:** indigo (Mercor), orange (Outlier, Handshake Enterprise), lime/cyan (Handshake), teal (Alignerr/Labelbox). Muted navy-ink with a brass accent is free.
- **Pills are everywhere** (9999px / 120px). A slightly squarer shape language (4–6px) will read as "document and instrument" rather than "consumer app".
- **Small meta type fails AA in practice**: `#9CA3AF` on white (`mercor_core_1.md §1`), the `#CF6325` eyebrow at about 3.9:1 (`outlier.md §1`), Alignerr's 74% alpha. We set a hard floor of 4.5:1 for all text, including meta.

### 3.3 Proposed foundation

> **Superseded for colour and typeface by ADR-0043 (16 Oct 2026).** The brand to follow is
> Walden's, read from Walden University's live `wal_base_2024` CSS, and the built palette lives in
> `packages/ui/src/tokens/`. The faces are Noto Serif and Mulish, not Source Serif 4 and Public
> Sans; the navy is Walden's `#00334c`, not "Ledger Navy" `#1F3355`; the brass is Walden Gold
> `#fdb71a` and is a fill, never text. The colour table and the face table below are **history**:
> do not build from them. What survives, because it is about USE rather than value, is everything
> under "Rules" that is not a hex — status colours carry the four Good Standing meanings, no
> gradients on UI, meta never below 12 and only at weight 500 with ink-600 or darker, tabular
> numerals wherever money or time appears, no all-caps headings, no session replay on any surface,
> and the data-viz palette goes through the validator before build.

**Typography**

| Role | Face (all open-licensed; confirm licences in brand review) | Use |
|---|---|---|
| Display / headings | **Source Serif 4** (optical sizes), weights 500–600 | Marketing H1–H3, record and certificate titles, Ledger headline figures. Never used for UI controls |
| UI and body | **Public Sans**, weights 400/500/600 | All app UI, body copy, forms, tables |
| Numerals / IDs / code | **JetBrains Mono**, 400/500 | Ledger values in tables, brief IDs, pay statement amounts (tabular), code in workspace |

Scale (rem at 16px base, ratio about 1.25): 12 · 14 · 16 · 18 · 20 · 24 · 30 · 38 · 48 · 60.
- App body is 16, not 14. This is deliberate: Mercor's app runs on 14/15 with 9–10px meta (`work.mercor.com` tokens).
- Workspace reading text is 17/1.65 at a measure of 68–75ch.
- Meta is never below 12, and 12 is only used at weight 500 with ink-600 or darker.
- Tabular numerals everywhere money or time appears.
- Display tracking is −0.5% at 48+. No all-caps headings (the condensed caps H1 failure in `handshake_ai.md §3`). Eyebrows use small caps via `font-variant-caps` at 13px with +4% tracking.

**Colour** (light "paper" mood; dark "lab" mood in brackets)

| Token | Light | Dark | Use |
|---|---|---|---|
| `ink-900` | `#15181E` | `#ECEAE5` | Primary text |
| `ink-700` | `#3B404A` | `#C4C2BC` | Secondary text |
| `ink-500` | `#5B6170` (≥ 5:1 on paper) | `#9C9A94` | Meta, captions |
| `line` | `#DCD9D1` | `#2C333C` | Hairlines, borders |
| `paper` | `#FAF9F6` | `#0F1318` | Page background |
| `surface` | `#FFFFFF` | `#161B22` | Cards, panels |
| `surface-sunk` | `#F2F0EA` | `#1D232B` | Wells, table headers, workspace canvas |
| `action` | **Ledger Navy `#1F3355`** | `#9DB4DA` | The only solid-fill button colour; links |
| `action-hover` | `#16263F` | `#B7C9E6` | |
| `seal` | **Brass `#8A6A1E`** (text) / `#E9D9A8` (fill) | `#D6B65E` | Levels, verified credentials, Practice Record seals. Never used for buttons |
| `standing` | `#1E6B47` / bg `#E6F2EB` | `#6CC79A` | Good Standing, paid, verified |
| `notice` | `#8F5200` / bg `#FFF3DC` | `#F0B45A` | Notice periods, standards changes, pending |
| `review` | `#24589E` / bg `#E7EEF8` | `#86AEE6` | Open reviews, challenges, info |
| `restricted` | `#A3271F` / bg `#FBE9E7` | `#F08A80` | Restrictions, errors, destructive actions |

Rules:
- Contrast check (computed): ink-500 on paper 5.9:1; brass text on white 5.1:1; each status text on its own tint 5.6–6.3:1; navy on paper 12:1. **Brass text on the brass fill is only 3.6:1**, so seal fills carry ink-900 text or an icon only.
- Colour carries meaning. **Status colours are the four Good Standing states**, so a practitioner learns them once and reads them everywhere (home, Standing centre, emails).
- No gradients on UI.
- Marketing may use one restrained duotone photographic treatment (navy/paper) for practitioner portraits.
- No 3D, isometric or glass art. Mercor, Handshake and Labelbox all own variants (`mercor_core_1.md §12.2`; `handshake_ai.md §12.2`).
- Data viz: run the categorical palette through the dataviz skill's validator before build. Charts always carry n, method and as-of date.

**Spacing, shape, elevation, motion**
- Spacing: a 4px base with steps 4 · 8 · 12 · 16 · 24 · 32 · 48 · 64 · 96.
  - Marketing section gaps are 96 (desktop) and 64 (mobile). That is tighter than the competitors' 120–200px, which produced 15–29-screen mobile pages.
  - App density is "comfortable" by default, with a "compact" toggle for Referees and ops.
- Radius: 4 (inputs, chips), 6 (buttons), 8 (cards), 12 (modals/sheets). Pills only for status tags. Buttons are rectangular, which sets us apart from Outlier's 120px and Mercor's pill nav buttons.
- Elevation: borders by default. One shadow level for popovers and sheets, one for modals.
- Motion: 120–200ms ease-out for state changes only. No marquees, no auto-advancing carousels, no scroll-reveal for content. Respect `prefers-reduced-motion`.
- Grid: 12 columns, max content 1200 on marketing and 1440 in the app (with a 72px rail). Gutters 24 (desktop) and 16 (mobile).
- Icons: a 1.5px stroke line set at 16/20/24 (e.g. Lucide), with our own glyphs for the Standing states and the seal.
- Accessibility: WCAG 2.2 AA minimum. Visible focus rings in `action` at 2px offset. Hit targets 44×44 on mobile.

**Signature components (the ones that make us look and behave differently)**

| Component | Used on | Origin pattern → our twist |
|---|---|---|
| **Terms chip row** | M-04, M-05, E-15, E-16, E-17, E-23 | Mercor's contract boilerplate (`mercor_work.md §2` #7) moved up from the bottom of the listing into chips: Notice 14 days · Rate Lock · Paid qualification · Output-only Work log · Client: frontier lab |
| **Facts header** | M-05, E-17, E-23 | Handshake's JD icon rail (`handshake_ai.md §3`) made sticky, with posted date and status ("Open · 12 places") first |
| **Step rail wizard** | E-02–E-10, E-20, L-02 | Mercor's wizard (`mercor/31`) + Handshake's time estimates and padlocks (`handshake/06`) + a **"paid / unpaid · est. time"** label on every row (C1) |
| **Ledger figure** | Everywhere numbers appear | New. Value + unit + definition popover + as-of + n + source link to M-21 |
| **Evidence card** | E-14, E-27, E-41, A-03, A-22, L-13 | New. Reason · evidence excerpt · standard clause cited · decided by (role, level) · "Ask for a review" |
| **Standing timeline** | E-39–E-43, M-07 | New. A horizontal track: Notice → Reasons → Review → Paid in full, with dates and SLAs, reused on the marketing explainer so the promise and the product look identical |
| **Verdict rail + compare panes** | W-01–W-05 | Labelbox editor (`alignerr/37`) with standards search, keyboard-first, serif reading text |
| **Issue pin + thread** | W-05, E-27, L-14 | Labelbox review issues (`alignerr/40`–`44`), sentence case, with a "challenge" path (C10) |
| **Work log meter** | W-01, E-31 | Replaces surveillance-style timers (`mercor/52`, `handshake/23`). Shows estimate vs actual, not active/inactive |
| **Pay statement table** | E-30, A-17, A-18 | Mercor payout-cycle table (`mercor/64`) extended with line types (brief, qualification, calibration, wind-down, late compensation) |
| **Record entry + seal** | E-35, E-36, public record | New. Brass seal, verify code, NDA-safe description |
| **Honest empty state** | W-07, E-19, M-04 | New. "No briefs this week in Clinical Medicine. Expected next: week of 19 Oct." plus the Ledger utilisation figure |

### 3.4 How we differ visibly from each competitor

| Competitor | Their signature (do not reproduce) | What we emulate (structure only) | How we look different |
|---|---|---|---|
| **Mercor** | Indigo `#4F46E5`, gradient "M", Inter at weight 300–400 with tight tracking, glass-slab / isometric lilac art, shadcn app, "Ask Maven" edge tab | App shell, wizard grammar, contracts/earnings IA, profession-voiced vertical pages, named case cards | Serif + sans pairing, navy-ink and brass, rectangular buttons, no 3D art, documentary portrait photography, terms chips instead of bounty chips |
| **Handshake AI** | Cyan→lime gradients, lime wordmark footer, Noi Grotesk, glassy 3D sparkles, condensed caps H1, black buttons | Proof chip above H1, briefs in the hero fold, time-estimated checklists, dark research theme, mobile adaptation | No gradients, no oversized wordmark footer, sentence-case serif H1, navy buttons, paper (not white) ground |
| **Outlier** | Rose→teal blurred aura, orange pill CTA, monoline doodles, faces+stats marquee | Task preview with Why/How, onboarding step 1 previewed, eyebrow → H2 rhythm | Static grids, not marquees; no aura; no doodles; real example briefs rendered as live components |
| **Alignerr / Labelbox** | Warm putty ground, The Future + Plex, teal + rust, pastel card tints, topographic art, coded fleet-grid diagrams | Process stepper with real UI, Terra narrative arc, rubric visual, editor and review layout, client tables and workflow canvas | Cooler paper ground (`#FAF9F6` vs `#F1EDE6`), serif display, tints reserved for status meaning (not decoration), navy (not teal) action |

---

## 4. Recommended order for visualising pages (first 10)

The ordering logic:
1. Design the pages that **define the component system** first, so later pages assemble rather than invent.
2. Design the pages where our **commitments become visible** (P1–P3) before marketing pages that describe them. Then marketing can show real screens, as Alignerr's Process page did (`alignerr.md §5`), and never promise UI that doesn't exist.
3. Alternate dense and calm surfaces so both moods and densities are tested early.

| Order | Page(s) | Why now |
|---|---|---|
| 1 | **M-05 Engagement listing (public)**, with its signed-in twin E-17 Offer as a variant | The single page where P1 (terms before pay), P3 (Ledger figure) and P7 (SSR, sticky apply) all meet. It produces the Facts header, Terms chip row, application checklist and sticky mobile apply bar. It fixes the most-cited listing failures: buried freshness/eligibility, "Early applicant" everywhere, faded form (`mercor_work.md §2`; `handshake_ai.md §3`). It is also our main SEO entry |
| 2 | **E-05 Application status + the Step rail wizard shell** (E-02 as the first filled step) | Defines the wizard grammar reused by ~15 pages (verification, onboarding, scoping). Proves C1 (paid / time on every row) and C8 (named human decision-maker, SLA). Pattern sources: `mercor/12`, `31`; `handshake/05`, `06` |
| 3 | **E-15 Home (dashboard)** | Sets the app shell (rail, mobile tabs, right rail), the four Standing colours and the honest panel outlook. Every later app page inherits it. References: `mercor/04`, `63`; `handshake/62` |
| 4 | **W-01 + W-02 Workspace: pairwise / ranked preference** | The highest-craft surface and the one where every competitor's evidence is weakest (no public Mercor or Handshake workspace). Defines the verdict rail, compare panes, standards panel, Work log meter (P5) and serif reading type. References: `alignerr/32`, `37`–`39` |
| 5 | **E-27 Review detail + E-28 Challenge** (shares components with W-05 Referee mode) | The Evidence card and Issue thread are born here (P2, C10). This is the pattern for every decision page that follows. References: `alignerr/40`–`44`; `mercor/66` |
| 6 | **E-29 Pay overview + E-30 Pay statement** | Money is the top motive [VE §6.6]. Shows C1 and C5 in line items (qualification time, wind-down, late compensation). Introduces the chart and table styles for all data viz. References: `mercor/53`, `64`, `67`; `handshake/60` |
| 7 | **E-41 Account review notice + E-42 Request a review + E-43 Outcome** | The Good Standing core and the playbook's lead expert promise (Pillar 2). It is the flow no competitor has designed. Its absence is the market's most damaging pattern [VE §4]. Designing it early forces Ops and Legal to define C4 in product terms. It also produces the Standing timeline |
| 8 | **E-35 Practice Record** (and its public view `/r/:handle`) | Pillar 3's tangible artefact and the most concrete non-cash motive [VE §6.1]. Defines the Record entry and Brass seal, and the print/PDF style. Precedent: `mercor/75` certificate with verify URL, which we make NDA-safe and portable |
| 9 | **M-02 For practitioners (hub)** | Now marketing can show items 1–8 as real screens (step accordion synced to real product UI, `mercor_core_1.md §10`) in the playbook's lead order. Tests the light marketing mood, serif display at 48–60px, live brief cards in the fold (`handshake_ai.md §1`), and the mobile sticky CTA |
| 10 | **L-11 Quality dashboard (client portal)** | The lab-side proof of Pillars 1 and 5: IAA vs expert ceiling, gold accuracy, reversal rate, each with n and method. First full use of the dark "lab" mood and the Ledger figure in charts. Seeds M-20 (Open Ledger) and M-33 (Referee Standard), which reuse its charts. References: `alignerr/60`, `61`; `labelbox.md` best 6–7 |

**Next in the queue (11–15):** M-01 Home (audience fork) · M-20 Open Ledger · E-20 Engagement onboarding wizard · L-02 Project scoping wizard · A-03 Applicant review (ops), which pressure-tests C8 from the staff side.

**Hand-off note for designers.**
- Wireframe each page at 390px and 1440px.
- Annotate every number with its Ledger metric ID and every decision with its commitment ID (C#).
- Lint all strings against playbook §5.2 before visual design.
- Any line that states a commitment carries a "gated by C#" annotation until the Commitment Register (A-27) marks it live.
