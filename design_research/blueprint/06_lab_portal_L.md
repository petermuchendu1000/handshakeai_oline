# [Company] Product Design Blueprint, Part 6: Lab / Client Portal (L-01 … L-26)

*Stage 2 page specifications · 8 October 2026 · Internal working document*

**Scope.** Every page in sitemap §2.5 of `01_recommendation_and_architecture.md` (L-01 to L-26, 26 pages: 16 MVP, 8 v1, 2 v2). Page IDs, routes and priorities are unchanged from that document.

**Inputs used.**
- Architecture and verdict: `blueprint/01_recommendation_and_architecture.md` (surface ownership: Labelbox leads the client portal, Mercor 2024 client app is secondary; principles P1–P8; tokens §3.3; signature components §3.3).
- Buyer criteria: `competitor_research/analysis/voice_labs.md` [VL]. Cited as VL G1/G2 (gates), VL §1.1–§1.8 (ranked differentiators), VL §4 (pain points), VL §6 (claims → proof table), VL §7 (enterprise).
- Logged-in client evidence: `app_screens/alignerr/_manifest.md` (now present) and images 30, 31, 34, 35, 40–44, 60–72; `app_screens/mercor/82`–`85` (2024 client app).
- Teardowns: `labelbox.md` (best patterns 2, 3, 6, 7, 9; §8 Privacy & Security page), `mercor_core_1.md` §7 (enterprise security headline, faux-product mocks), §9 (named case card + 3-stat strip, annotated decision chart), `mercor_content.md` best 2 (master-detail inspector), `handshake_other.md` best 1–5 (dark lab theme, method-forward figures).
- Positioning: `Positioning and messaging playbook.md` §3.4 Commitment Register (C1–C22), §4.2 (lab messaging), §5.2–5.3 (lexicon), §7.2 owned lines L1–L15.

**Citation convention.** As in Part 1: `alignerr/64` = `app_screens/alignerr/64_client_workflow_review_rework_nodes.png`; `labelbox.md §8` = teardown section. Paths relative to `design_research/`.

**Evidence caveat.** The Labelbox client screens are documentation images (2023–2025, Labelbox docs via Wayback; see manifest "Source URL" column). They show components, not complete page layouts. The manifest records one explicit gap on the client side: *no image of data export or delivery*. L-15/L-16 are therefore designed from buyer criteria rather than from a competitor pattern.

---

## 0. Portal-wide conventions (apply to every L page)

### 0.1 Who the buyer is, and what the portal must prove

The lab-side reader is not shopping. They have already passed us through two gates and are now checking, every week, whether to keep us. The portal is where the sales claims either hold or fail. Map of buyer criteria to portal surfaces:

| Buyer criterion [VL] | What the buyer will test in-product | Where it is answered |
|---|---|---|
| G1 Neutrality (cap table, not promise) | "Who else can see this? Who owns you?" | L-20, L-26, footer ownership line on every page |
| G2 Recipe security | "Where do my standards, prompts and edge cases live, and who touched them?" | L-05 (standards are recipe), L-19 audit log, L-20 segregation status, L-21 access |
| §1.1 Measured signal | "Does this data move my model?" | L-11, L-10, L-23 ablation, L-24 findings |
| §1.2 Verifiable expertise | "Are the people who they say?" | L-07, L-08, L-09, L-16 datasheet credential mix |
| §1.3 Task realism | "Is this contrived?" | L-10 pilot realism review, L-13 sample inspector |
| §1.4 Verifier/rubric engineering | "Are the standards good enough not to be gamed?" | L-05, L-06, L-11 Referee reversal |
| §1.5 Ramp and adaptability | "When will I have 40 cardiologists, and can you switch format in two weeks?" | L-02, L-07 forecast ramp, L-04 delivery schedule |
| §1.6 Human authenticity | "Did anyone use AI?" | L-11 authenticity flags, L-16 attestations, L-13 per-item attestation |
| §1.7 Price per unit of improvement | "What am I paying for and how much goes to the experts?" | L-03 pay-share disclosure, L-22 billing, L-23 |
| §1.8 Provenance, labour, compliance | "Will this land in my diligence file?" | L-16 datasheet, L-18 project Ledger, L-26 diligence pack |

Rule that follows: **no quality number in the portal is self-reported without its method.** VL §6 notes that every quality claim found in the market was self-reported. Our portal's job is to make each number inspectable down to the item (L-11 → L-13).

### 0.2 Shell

- **Host:** `labs.company.com`. SSO (SAML/OIDC) is the default login; email magic link only for invited guests (S-01).
- **Mood:** dark "lab" mood by default (P8, tokens §3.3 dark column), light toggle in the user menu, remembered per user. Same components as the practitioner app. Charts are validated in both moods.
- **Left nav (240px expanded / 72px collapsed rail), top to bottom:**
  1. Organisation switcher (for users in more than one org, e.g. a lab and its enterprise subsidiary).
  2. Home (L-01)
  3. Projects, with a project switcher combobox (type-ahead, status dot per project)
  4. Network (L-08, v1)
  5. Billing (L-22)
  6. Security (L-20), Audit log (L-19), Diligence (L-26, v1), grouped under a "Trust" label
  7. Support (L-25), pinned to the bottom with the named account lead's avatar initials *only if* they consented to a photo, otherwise a role glyph
  8. Settings (members L-21, API L-17)
- **Project sub-navigation.** Labelbox runs nine flat tabs (Overview, Data Rows, Workflow, Performance, Issues, Notifications, Automation, Export, Settings; `alignerr/34`). We group the 14 project pages into four verbs, each a top tab with its own secondary row:
  - **Overview** (L-04)
  - **Set up**: Scope & SOW (L-03) · Standards (L-05) · Workflow (L-06) · Panel (L-07) · Pilot (L-10)
  - **Measure**: Quality (L-11) · Practitioners (L-12) · Samples (L-13) · Project Ledger (L-18) · Ablation (L-23) · Findings (L-24)
  - **Collaborate**: Issues (L-14)
  - **Receive**: Deliveries (L-15, L-16)
  A phase badge sits beside the project name (Scoping → Contracting → Panel forming → Pilot → Production → Winding down → Complete), the same phase vocabulary as L-04's phase track.
- **Global header (56px):** breadcrumb (Org / Project / Page), search (items by ID, issues, deliveries, standards clauses), notifications bell (S-30), help, user menu.
- **Footer line (every page, 12px ink-500 at ≥ 4.5:1):** "Independent: no AI lab or hyperscaler holds equity control · Your data is segregated in tenant `<id>` · Last security review `<date>`", each a link to L-20/L-26. Gated by C16. This is the "visibly independent and secure" principle P6 made ambient rather than a marketing page.
- **Grid:** 12 columns, max content 1440, gutters 24. Density "comfortable" by default; "compact" toggle on tables (L-12, L-13, L-15, L-19).

### 0.3 Shared components used across the portal

| Component | Origin (Part 1 §3.3) | Portal-specific rules |
|---|---|---|
| **Ledger figure** | New | Every number: value, unit, definition popover, as-of timestamp, n, method link. In the portal it adds a **"Inspect"** affordance that drills to the items behind it (L-13 filtered). |
| **Quality figure** (portal variant of Ledger figure) | New | "Agreement coefficient (α)": the statistic named by the published method version (Krippendorff's α under `AGR-1`; κ appears only where Cohen's or Fleiss' κ is the statistic actually computed and shown; per `35_integration_resolutions.md` R-013), with 95% CI, n items, n raters, compared against the **expert ceiling** (human–human agreement on the client's gold set or, absent one, the published reference ceiling; GDPval reported 71% [VL §6]). Never shown without the ceiling. |
| **Phase track** | `alignerr/69` (Requested → Calibration → Production → Complete stepper) | Seven phases; each segment shows date entered, owner, and the next decision. Segments use `review` (current), `standing` (done), `surface-sunk` (future). |
| **Practitioner pseudonym chip** | New | `P-7Q2K` + field + credential summary ("Board-certified cardiologist · 14 yrs · Verified 2026-08"). No name, photo, country of residence or contact by default. Never initials-in-a-circle (the `alignerr/71` and `mercor/82` pattern), which simulates a person while hiding one. |
| **Evidence card** | New | Used for any flag, finding or reversal shown to the lab (L-11, L-13, L-24). |
| **Terms chip row (client variant)** | New | On project and SOW pages: Notice N days · Wind-down pay reserved · Rate locked until `<date>` · Output-only Work log · Referee in-field. Shows the lab the terms its practitioners work under, because those terms are what keep the panel stable (owned line L9). |
| **Standards version pill** | New | `Standard v3.2 · effective 2026-10-01`; amber `notice` style when a change is pending its grace date. |
| **Commitment gate annotation** | Part 1 §4 hand-off note | Every string stating a commitment carries a design annotation "gated by C#" until A-27 marks it live. If not live, the component renders the honest interim ("SOC 2 Type II: audit in progress, report expected Q2 2027"). |

### 0.4 Portal-wide rules

1. **Pseudonymous by default.** Labs see practitioners as pseudonyms with verified credentials. Named attribution requires the practitioner's opt-in (C11 named credit) *and* the lab's contract permitting it. Rationale: protects practitioners (C15 minimum PII) and protects the lab from being an employer-of-record by conduct (C20).
2. **Labs direct the work, not the people.** Labs set standards, volumes and quality targets; they do not assign, rank-to-remove or message individual practitioners. Feedback goes through Referees (L-14). Every control is reviewed against the classification opinion (C20) because the misclassification suits cite client and vendor monitoring and metrics as evidence of control [VL §1.8]. This is a buyer benefit: labs want vendors to absorb welfare risk [VL §1.8 GlobalLogic].
3. **Lexicon.** UI strings use: Practitioner, Referee, Brief, Engagement (practitioner-side term; the lab sees "Project"), Panel, Standard, Reference verdicts (not "gold labels" in UI copy; "gold set" is allowed as an established research term in method notes), Work log, Open Ledger. Banned in UI: labeler, annotator, contributor, tasker, workforce, data factory/foundry, "transparent", "elite", "millions of experts", "best-in-class". String lint runs in CI (A-30 rule set).
4. **SSR and export everywhere.** Every table and chart has a CSV export and a "copy as citation" (value + definition + as-of + n) for researchers writing papers or internal memos. Charts have a data-table fallback (P7).
5. **No fake urgency or vanity.** No star ratings (`alignerr/71` shows 5.0 stars on every card), no "top expert" badges, no counts without definitions.
6. **Accessibility baseline.** WCAG 2.2 AA; keyboard operation of every table, canvas and chart; charts expose values via the data table and `aria-describedby` summaries; colour never the sole carrier (status pills have icon + text).

### 0.5 Instrumentation baseline (all pages)

Page view, time to first meaningful paint, export clicks, "Inspect" drill-downs from any figure (the core trust behaviour: a buyer checking our numbers), definition-popover opens, support contact from page, error rate. Each page lists its specific events below.

---

## L-01 Organisation home

| | |
|---|---|
| **Route** | `/` |
| **Audience** | Lab PM (primary), research lead, delivery manager on the lab side |
| **Priority** | MVP |
| **Entry** | SSO login; email digest (S-30) links; logo click from any page |
| **Exits** | Project overview (L-04), new project (L-02), alert targets (L-05 pending change, L-11 quality alert, L-15 delivery ready, L-22 invoice due), support (L-25) |

**Goal.** In 10 seconds a PM knows: which projects are on schedule, which need a decision from them, and whether quality is holding. **Primary action:** open the project that needs a decision (the top row of "Needs your decision"). Secondary: "Scope a new project" (outline button, top right). Per Part 1 global rules, labs' one primary verb is "Scope a project"; on home it is outranked by pending decisions when any exist, and becomes the primary when none do.

**Layout (desktop, 12-col).**
1. **Page header (cols 1–12).** H1 "Projects" in Source Serif 4 30px; org name eyebrow; right: "Scope a new project" button.
2. **Needs your decision (cols 1–8).** A list, not cards. Each row: decision type icon, project, one-line description, due date, consequence if missed ("Pilot results ready: go/no-go by 14 Oct. Panel is held and paid until then."), button "Review". Types: SOW signature (L-03), pilot go/no-go (L-10), standards change awaiting your approval (L-05), delivery acceptance (L-16), Referee escalation needing a clause interpretation (L-14), and (v1) **Record descriptions to approve** (L-04 "Record descriptions" panel; the engagement description practitioners will show on their Practice Record, C11; per `35_integration_resolutions.md` R-159). Empty state: "Nothing needs you this week." with the next scheduled decision and its date.
3. **Account health rail (cols 9–12).** Four Ledger figures stacked: Items accepted this month (n, vs plan); Median agreement across active projects vs ceiling (Quality figure); On-time delivery rate (deliveries landed by SOW date / due, last 90 days); Spend vs committed budget (this quarter). Each with as-of and "Inspect".
4. **Projects table (cols 1–12).** Columns: Project (name + phase badge) · Brief types · Panel (active practitioners / planned, e.g. "38 / 40") · Throughput (items/week, sparkline 8 weeks) · Agreement coefficient (α, with ceiling marker, mini bullet chart; R-013) · Next delivery (date + status) · Spend vs budget (bar) · Alerts (count, coloured by type). Sort by "needs attention" by default. Row click → L-04. Group toggle: Active / In setup / Winding down / Complete. Pattern: Labelbox collapsible Active/Paused/Archive groups (`alignerr/30b`, `30c`) but with the quality and delivery columns a buyer actually cares about; Labelbox's labeler-side list shows only pay rate and row counts.
5. **Recent activity (cols 1–8).** Feed of material events: delivery published, standard version effective, panel milestone, Referee escalation resolved. Each with actor role ("Delivery lead", "Referee, Cardiology") not personal name unless staff.
6. **Your account team (cols 9–12).** Named delivery lead and security contact with SLA ("Replies within 4 business hours"). Links to L-25.

**Components and states.**
- Loading: skeleton rows with fixed heights (no layout shift); figures show "–" with "Loading" sr-only text.
- Empty (new org, no projects): replaces sections 2–5 with a three-step "How a project starts" strip (Scope → Pilot → Production), each with typical duration ranges taken from our Ledger (time to first delivery, median and range), and the primary button "Scope a project". No invented figures: if fewer than N completed projects exist, show "We'll publish typical durations once we have 10 completed projects" (honest-empty pattern, Part 1 §3.3).
- Error: per-module error with retry; the projects table renders server-side even if figures fail.
- Quality alert state: row Alerts cell shows `restricted`-tinted pill "Agreement below target 3 days" → L-11.
- Edge: a project in "Winding down" shows the wind-down end date and wind-down pay committed (so the PM sees the cost of ending, C2).

**Competitor patterns combined.** Labelbox project list grouping (`alignerr/30b`, `30c`); Handshake right KPI rail logic from the practitioner app (`handshake/62`) transplanted to the buyer; Mercor 2024 client KPI tiles (`mercor/85`). **Different:** decisions first (no competitor surfaces "what the lab owes the process"); quality with ceiling in the list; no per-contractor cost rows (Mercor `mercor/84`, `85` list contractors by name and salary, which is a staffing-agency mental model).

**Differentiators surfaced (as commitments).** Agreement rate on every project (C16, owned line L3 "Every score comes with its agreement rate"); wind-down cost visible (C2); footer independence line (C16).

**Mobile.** Read-and-decide only. Stack: Needs your decision (full-width rows, 44px targets) → health figures as a 2×2 grid → projects as cards (name, phase, agreement, next delivery). Projects table becomes a list; no sparklines below 480px.

**Accessibility.** Sparklines and bullet charts have text equivalents ("Throughput rising, 1,240 items last week"). Alert pills include icon + text.

**Instrument.** Time from login to first decision opened; decisions overdue count; % sessions that use "Inspect"; scope-new-project clicks; project row clicks by column sorted.

**Open questions.**
1. Should the account health rail show spend at all on home, or only to users with the Finance role (L-21)?
2. Do we show "projects at other vendors" comparisons? Recommendation: no; it implies knowledge of rival-lab work, banned by playbook §4.2.

---

## L-02 New project: scoping wizard

| | |
|---|---|
| **Route** | `/projects/new` (and `/projects/:id/scope` to resume a draft) |
| **Audience** | Lab PM, with a research lead as co-editor |
| **Priority** | MVP |
| **Entry** | L-01 "Scope a new project"; M-43 public lead form (the wizard resumes with the lead form's answers pre-filled after the account is created); L-25 account lead invite |
| **Exits** | Submit → L-03 SOW draft (generated by our delivery lead within the stated SLA); save draft → L-01 |

**Goal.** Collect enough to price, staff and pilot a project, while showing the lab at each step what we can honestly deliver (pool size, ramp, ceiling). **Primary action:** "Send for scoping review" on the final step.

**Layout.** Step rail wizard (Part 1 signature component; `mercor/31` grammar + `handshake/06` time estimates) in the dark mood. Left rail (cols 1–3): seven steps with status (done / current / not started), an estimated time per step, and a completion %. Centre (cols 4–9): the single step card. Right (cols 10–12): **"What this means" panel**, a live summary that updates as the lab answers (pool size, ramp, indicative price band, pilot size). Footer bar: Back · Save draft · Next.

Steps:
1. **Objective (≈3 min).** Project name; what the data is for (SFT, preference/RLHF, evaluation/benchmark, rubric authoring, RL environment tasks and verifiers, red-teaming); target model behaviour in free text; whether this is a recurring or one-off need. A "sector disclosure" choice: how the lab wants to be described to practitioners ("frontier lab", "enterprise legal", named once contracts allow). Explain: practitioners see this at the start (C13).
2. **Brief types (≈5 min).** Card picker of our brief templates (pairwise/ranked preference W-02, rubric authoring and grading W-03, prompt + reference response/code W-04, custom). Each card shows a static, coded preview of the workspace (Labelbox best 2, "coded product diagrams") and typical minutes per item from our Ledger. Choosing "custom" opens a text field and a file upload for an example item. Pattern: Labelbox project-type header with icon and name (`alignerr/65`), but as an explained choice rather than a bare form.
3. **Fields and credentials (≈5 min).** Field taxonomy multi-select (e.g. Medicine → Cardiology → Interventional); required credentials per field (licence, board certification, degree level, years in practice, current practice vs former); languages and locales. **Live pool panel:** "Verified practitioners matching: 212 · active in the last 30 days: 141 · available ≥10 h/week: 63" (Ledger figures with definition: verified = primary-source check, C16). When a requirement shrinks the pool below what the volume needs, the panel says so and offers the relaxations that would fix it (e.g. "Allowing 'former practice within 5 years' adds 48").
4. **Volume and timeline (≈4 min).** Items total or per week; start date; deadline; ramp preference. **Forecast ramp chart** (line, weeks on x, practitioners and items/week on y) with a shaded confidence band and the method note. If the requested ramp exceeds our forecast, the chart shows the gap in `notice` amber and the copy direction is owned line L10: we would rather ramp slower than dilute the signal. Option: "Recruit to a new panel" (adds lead time; C7 work-first intake means we open panels for committed work, so the forecast is honest about intake).
5. **Quality targets (≈5 min).** Agreement target (agreement coefficient, α under the current method) with the expected expert ceiling shown beside it; whether the lab provides reference verdicts (gold set upload or "we'll build one with you in the pilot"); review depth (share of items receiving Referee review: 10–100%); dual-authoring share for agreement measurement; authenticity requirements (no-AI policy level; process evidence). Pattern: Labelbox's "Quality mode: Benchmarks / Consensus, cannot be changed later" radio (`alignerr/65`). **Different:** we do not force an irreversible either/or; both reference-verdict accuracy and agreement are measured on every project, and the lab sets the mix. A target above the measured ceiling triggers an inline note: "This target is above measured human–human agreement for this task type (0.71). We'll discuss it in scoping."
6. **Security tier (≈3 min).** Three tiers as comparison cards: Standard (segregated tenant, encrypted, in-browser workspace, no downloads), Restricted (+ named-practitioner allowlist, region pinning, watermarking of content, shorter retention), Isolated (+ client-hosted or VPC-peered environment, practitioner device posture checks). Each lists what changes for the practitioner (e.g. "Restricted adds a device check; disclosed on the brief before applying", C9) and the lead-time impact. Retention period selector with our default. Data residency selector.
7. **Review and send (≈2 min).** Summary of all answers in a document layout, editable inline; indicative price band and the pay-share disclosure preview ("Practitioner pay at this scope is estimated at 58–64% of the project price", gated by the C17/L-03 decision); expected SOW turnaround ("Your delivery lead will send a statement of work within 2 business days"). Primary button "Send for scoping review".

**Components and states.**
- Autosave every field (status text "Saved 10:42"); drafts list on L-01.
- Co-editing: avatars of editors on the current step; field-level lock while someone is typing.
- Validation: inline, plain language, never only a tooltip (contrast `alignerr/06b`, where the "Citizenship required" reason was hidden in a tooltip).
- Pool too small: not an error; an advisory in the right panel with options.
- Submission success: confirmation page with the delivery lead's name, the SLA, and what happens next (scoping call → SOW → panel → pilot) as a phase track.
- Error: submission failure keeps the draft; shows support contact.
- Edge: a lab selecting harmful-content categories (red-teaming, CSAM-adjacent classifiers, violent content) sees a Protected Assignments note: these briefs are opt-in for practitioners, paid at a premium, exposure-capped (C14), which affects ramp and price.

**Competitor patterns combined.** Labelbox project creation and "Project setup 1/2" (`alignerr/65`, `68`), managed-services vs self-serve workforce choice (`alignerr/70`), phase stepper on submit (`alignerr/69`); Mercor wizard grammar (`mercor/31`) and Handshake per-step time (`handshake/03`, `06`). **Different:** the right "What this means" panel answers ramp and pool truthfully while the lab is still choosing; Labelbox's flow returns "We are working on finding the right labelers" (`alignerr/69`) only after submission, with no pool size or ETA.

**Differentiators surfaced.** Verified pool counts (C16 credential checks), honest ramp (C7, L10), sector disclosure to practitioners (C13), Protected Assignments (C14), pay share (VL §6 "transparent contractor pay share"; we phrase it "we publish the practitioner share").

**Mobile.** Not a mobile task; at <768px the wizard renders single-column with the rail collapsed into a "Step 3 of 7" header and the "What this means" panel as a sticky bottom sheet summary. Allowed so a PM can review a draft on the move.

**Accessibility.** Step rail is an ordered list with `aria-current="step"`; the live panel is an `aria-live="polite"` region announcing pool changes at most once per field change; ramp chart has a data table.

**Instrument.** Step completion and drop-off per step; time per step vs estimate; how often the pool panel's relaxations are accepted; target-above-ceiling occurrences; security tier mix; draft-to-submission conversion; submission-to-SOW time.

**Open questions.**
1. Do we show an indicative price band in-product at all, or only in the SOW? (Sales vs credibility trade-off.)
2. Should the lab be able to upload example items with real model outputs at scoping, before a DPA is signed? Recommendation: only after S-16 DPA acceptance; the step shows a lock until then.
3. Taxonomy ownership: who maintains the field/credential taxonomy shared with E-03 and A-04?

---

## L-03 Statement of work and approval

| | |
|---|---|
| **Route** | `/projects/:id/sow` (version history at `/projects/:id/sow/v/:n`) |
| **Audience** | Lab PM, procurement, legal reviewer, budget holder (signer) |
| **Priority** | MVP |
| **Entry** | L-01 decision row "SOW ready to sign"; email (S-30); L-02 confirmation (once drafted) |
| **Exits** | Sign → L-04 (phase moves to Panel forming) and L-07; Request changes → comment thread; Download PDF |

**Goal.** Let the lab understand, negotiate and sign exactly what will be delivered, at what quality, under which labour and security terms. **Primary action:** "Sign" (for users with the Signer role), otherwise "Send to signer".

**Layout.**
1. **Header strip.** SOW title, version pill (`v3 · sent 6 Oct`), status (Draft / Sent / Changes requested / Signed), signers and their status, "Compare versions" toggle.
2. **Two-column document view (cols 1–8 document, cols 9–12 summary rail).** Left: the SOW in document typography (Source Serif headings, Public Sans body 16/1.6, 72ch). Each clause has a plain-language summary in a sunk well beside it (the M-12 pattern, Part 1 §2.2: "plain-language summary column next to the legal text"). Sections:
   - Scope (brief types, volumes, schedule)
   - Panel requirements (fields, credentials, verification method)
   - Quality (agreement target with ceiling, reference-verdict accuracy, review depth, acceptance criteria for a delivery, remedy if a batch fails acceptance: rework at our cost)
   - Standards governance (who can change the standard; notice and grace period to practitioners under C3; that changes during production carry a grace period that affects delivery dates)
   - Security and data (tier, segregation, retention and deletion date, subprocessors, breach-notification window)
   - Practitioner terms the lab is buying into: notice days, wind-down pay, rate lock, Work log policy (output-only; any proctoring disclosed), Protected Assignments if relevant
   - Commercials (price per item or per hour band, pilot price, minimums)
   - **Ending the project early**: notice the lab must give and the **wind-down pay** this triggers for practitioners, computed for this scope ("Ending with less than 10 days' notice costs up to `<amount>` in wind-down pay at current panel size"). This is where C2 becomes a lab-side cost, stated up front.
   - Provenance and IP (practitioner IP warranties forbidding former-employer material; authenticity attestation per item; dataset documentation delivered with each batch)
3. **Summary rail (sticky).** Terms chip row (client variant); price total and range; **pay-share disclosure** as a Ledger figure ("Practitioner pay: 61% of price · method: projected practitioner pay incl. qualification and calibration time ÷ SOW price"); key dates (pilot start, first delivery, end); Sign / Request changes buttons.
4. **Comments.** Clause-anchored threads (procurement asks, our delivery lead answers). Resolved threads collapse.
5. **Version compare.** Redline view between versions; changed clauses flagged in the summary rail.

**Components and states.**
- Signing: typed signature + SSO re-auth, or hand-off to the lab's e-sign tool (DocuSign envelope) when procurement requires it; status returns to this page.
- Changes requested: page locks the Sign button and shows "Delivery lead is revising · expected by `<date>`".
- Signed: document becomes read-only, PDF with signature certificate; a banner offers "Start panel" → L-07.
- Error: e-sign provider failure shows provider status and a retry; never loses comments.
- Edge: a signer outside the SSO domain (external counsel) gets a guest link with time-limited access logged in L-19.

**Competitor patterns combined.** Mercor offer layout "terms left, right rail with rate and signatures" (`mercor/29`, E-17) inverted for the buyer; inline PDF + plain summary (`mercor/30`, `32`). **Different:** no scroll-to-accept gate (the Alignerr contract viewer's greyed-out Accept until scrolled generated support tickets, `alignerr/16`); clause-level plain summaries; labour terms and pay share inside the commercial document.

**Differentiators surfaced.** Pay-share disclosure (VL §6; L13 "Labour terms and data provenance, documented for your diligence team"); C2 wind-down pay as a stated lab cost; C3 standards governance written into the SOW; C16 segregation and no-resale clause ("Built for you, kept for you, never resold", L5).

**Mobile.** Read and sign is allowed: single column, summaries as expandable rows under each clause, sticky bottom bar with Sign. Redline compare is desktop-only (message on mobile).

**Accessibility.** Document uses semantic headings for screen reader navigation; redline additions/deletions are announced ("inserted", "deleted"), not colour-only.

**Instrument.** Time from SOW sent to signed; number of versions; clauses with most comments (feeds template improvement); pay-share popover opens; "Ending early" clause expansions.

**Open questions.**
1. Pay-share disclosure is a strong differentiator but commercially sensitive. Finance must approve showing it per project vs only as a published range (Ledger). Gate: C17 decision.
2. Is wind-down pay billed to the lab at cost, or absorbed in our margin? Product must show whichever is true.

---

## L-04 Project overview

| | |
|---|---|
| **Route** | `/projects/:id` |
| **Audience** | Lab PM (primary), research lead |
| **Priority** | MVP |
| **Entry** | L-01 row; project switcher; notifications |
| **Exits** | Any project sub-page; L-15 latest delivery; L-14 open issues; L-25 |

**Goal.** One page that answers "Are we on track, is it good, and what's blocking?" **Primary action:** contextual by phase: "Review pilot results" (Pilot), "Open latest delivery" (Production), "Approve standard v3.3" (when pending).

**Layout.**
1. **Header.** Project name (serif 30px), phase badge, Standards version pill, Terms chip row (client variant), primary action button.
2. **Phase track (full width).** Scoping → Contracting → Panel forming → Pilot → Production → Winding down → Complete, with dates. Current phase panel underneath explains the next decision and who owns it (lab or us). Pattern from `alignerr/69`, which shows only a status sentence and "Edit instructions"; ours adds owner, ETA and the exit criteria for the phase.
3. **Headline row (4 Ledger/Quality figures).** Items accepted (to date / SOW total); Throughput (items/week, last 4 weeks vs plan); Agreement coefficient (α, with CI vs ceiling and target); Reference-verdict accuracy (% with n gold items). Each with "Inspect".
4. **Delivery schedule (cols 1–8).** Table/timeline of planned batches with date, size, status (Planned / In production / In QA / Delivered / Accepted / Rework). Late batches show the reason and the new date, never just red.
5. **Panel status (cols 9–12).** Active practitioners vs plan; credential mix bar (e.g. 62% board-certified, 38% fellows in training, by verified credential); Referees on project (count, all in-field: C10); churn this month (count of practitioners who left the project and why, by category: completed availability, standard change, ended by us after review). Low churn is a quality argument (owned line L9).
6. **Open issues (cols 1–8).** Top 5 from L-14 with state and age.
7. **Standards changes (cols 9–12).** Pending or recent standard versions with effective and grace dates (C3).
7a. **Record descriptions (v1, cols 9–12; per `35_integration_resolutions.md` R-159).** The engagement description proposed for practitioners' Practice Records (C11): **Approve**, **Edit**, **Decline**, backed by the Practice Record module's `ApproveRecordDescription`. The email link arrives from the notification type `record.description_approval_needed` (triggered by `record.description.proposed`, resolved when the description is approved, declined or lapses). Whether the client may be named comes from the SOW's client-name disclosure term. SOW Record clause default: "approve within [record description approval business days], else sector-only": if the lab does not act in time the description shows the sector only, never the client name.
8. **Activity log (collapsed by default).** Material events, linked to L-19 for full audit.

**States.** Setup phases replace sections 3–6 with the setup checklist (SOW signed ✓, Standard v1 drafted, Workflow configured, Panel ready 31/40, Pilot scheduled), each linking to its page. Paused project: banner with reason, who paused, and what it costs (practitioners on notice receive wind-down pay if the pause exceeds N days; C2). Error: modules fail independently.

**Competitor patterns combined.** Labelbox project overview with tabs and "Available work" stage banner (`alignerr/30`, labeler view) and data-row status counts To label / In review / In rework / Done (`alignerr/34`) → our delivery schedule statuses; phase stepper (`alignerr/69`); Mercor 3-stat strip (`mercor_core_1.md §9`) for the headline row. **Different:** quality and panel health side by side with throughput; churn shown with reasons.

**Differentiators surfaced.** Agreement vs ceiling (C16), in-field Referees (C10), standard changes with grace periods (C3), panel stability as a measured quantity (C2, C4 via L9).

**Mobile.** Header + primary action, phase track as a vertical list, headline figures 2×2, delivery schedule as cards. Tabs become a select menu.

**Accessibility.** Phase track is an ordered list; each figure has a text summary.

**Instrument.** Primary-action click-through per phase; "Inspect" from headline figures; time on page; issue opens.

**Open questions.** Should churn by individual reason be visible to labs (it might reveal practitioner-sensitive details on small panels)? Recommendation: suppress categories with n < 5.

---

## L-05 Standards (rubric) editor

| | |
|---|---|
| **Route** | `/projects/:id/standards` (`/projects/:id/standards/v/:version`, `/projects/:id/standards/draft`) |
| **Audience** | Lab researcher (author/approver), [Company] Standards Author (co-author, C18 level), Delivery lead |
| **Priority** | MVP |
| **Entry** | L-04 setup checklist; L-10 pilot result "Revise standard"; L-14 issue resolved as "standard unclear"; L-13 "Propose clarification" on an item |
| **Exits** | Publish → change notice workflow (A-09 on our side, E-24/E-25 on the practitioner side); L-10 re-pilot |

**Goal.** Write and version the standard that practitioners apply, so that it is precise enough to produce agreement and cannot be changed silently. **Primary action:** "Publish version" (with notice), or in draft "Save draft".

**Why this page matters to the buyer.** The standard is the lab's recipe (VL G2: datasets "reflecting nuanced instructions, edge cases, and evaluation criteria"). It is also the verifier the lab fears will be gamed (VL §1.4). So the page must look like a controlled document, and every view and change must be logged (L-19).

**Layout (three panes, desktop).**
1. **Left (cols 1–3): outline.** Clause tree: Purpose · Definitions · Criteria (numbered C1…Cn, distinct from commitment IDs in UI by prefix "§") · Scoring scale · Edge cases · Examples · Prohibited (e.g. AI-assisted drafting). Drag to reorder; each node shows a dot if it has unresolved comments or if it changed since the last published version.
2. **Centre (cols 4–9): clause editor.** Structured editor per clause: title, normative text (must/should/may styling), scoring options (for criteria: score chips 0/1/3/5 or custom, each with a descriptor), linked examples (good and bad items with reference verdicts), and "Applies to brief types". Rubric visualisation: criteria rows × score chips with a legend (Labelbox best 7). A **JSON/schema tab** for ML engineers mirrors the structure (pattern: Labelbox ontology Details/Instructions/JSON tabs, `alignerr/66`).
3. **Right (cols 10–12): live preview + impact.** Toggle between "Practitioner view" (the standards panel exactly as it renders in W-01, with search; `alignerr/32` instructions panel pattern and `alignerr/67` live editor preview) and "Change impact" for drafts: clauses changed, practitioners who will be notified, items in flight under the old version, the proposed grace period, and the expected effect on delivery dates.
4. **Version bar (top).** Version selector, status (Draft / In review / Published / Superseded), "Compare with…" redline, authors, approvers.

**Publish flow (modal, three steps).**
1. *What changed and why*: required reason text (shown to practitioners verbatim), change category (clarification / new criterion / scoring change / removal).
2. *Notice and grace*: effective date and grace period (minimum set by policy: C3 "notice, a reason and a grace period"); during grace, items are accepted under either version and reviewed against the version the practitioner used. Shows the downstream effect: "Items authored before 20 Oct are scored against v3.2."
3. *Re-calibration*: if a scoring change, offer a paid calibration round for the panel (C1: calibration is paid) and show its cost and time.
Confirm button "Publish v3.3 with 5 days' notice".

**States.** Draft autosave; co-editing with presence; comment threads per clause (lab researcher ↔ Standards Author). Published versions immutable. Empty (new project): template picker by brief type plus "Import from document" (parse a lab's existing guideline doc into clauses for review). Error: publish failure keeps the draft and the notice unsent (atomic).
Edge: an emergency safety change (harmful content found) can bypass grace via a "Safety change" category that requires a second approver and is flagged in the project Ledger (L-18) and in practitioner notices.

**Competitor patterns combined.** Labelbox ontology builder with live preview (`alignerr/67`) and tabbed Details/Instructions/JSON (`alignerr/66`); instructions panel with "last updated" date (`alignerr/30`, `32`); rubric visual (Labelbox best 7). **Different:** versioning with reason + notice + grace is enforced in the product (C3 Rule Lock); Labelbox shows only a last-updated date, which is exactly the "moving thresholds" pain practitioners report [VE §3.1 via playbook §4.1 table]. Instructions are first-class structured clauses, which lets L-13 and W-05 cite the clause a verdict relied on.

**Differentiators surfaced.** Rule Lock (C3); paid calibration (C1); Standards Author level (C18); access to the recipe logged (C16, G2).

**Mobile.** Read-only viewer with clause tree as an accordion; comment reply allowed; editing and publishing desktop-only.

**Accessibility.** Editor is keyboard-first (outline navigation with arrow keys, `Cmd+K` clause search); redline uses insert/delete semantics; score chips have text labels.

**Instrument.** Versions per project; median grace period; clarifications vs scoring changes; agreement before/after each version (joins with L-11, the key metric: do clarifications raise the agreement coefficient?); time from L-14 "unclear standard" issue to published clarification.

**Open questions.**
1. Minimum grace period: one number for all, or by change category? (Ops + Legal, C3.)
2. Can the lab edit directly, or only propose with our Standards Author publishing? Recommendation: lab can edit drafts; publishing needs one lab approver and one [Company] Standards Author, so practitioner notice is always issued by us.

---
## L-06 Workflow designer

| | |
|---|---|
| **Route** | `/projects/:id/workflow` |
| **Audience** | Lab PM, research lead; [Company] delivery lead co-configures |
| **Priority** | v1 (MVP projects use a fixed default workflow, shown read-only on this route) |
| **Entry** | L-04 setup checklist; L-11 "Increase review depth" recommendation |
| **Exits** | Save → version note in L-19; L-10 pilot re-run when routing changes before production |

**Goal.** Define how an item moves from authoring to acceptance (who reviews, how many authors, when it goes to rework, when it escalates) and see the cost and quality effect of each choice. **Primary action:** "Save workflow" (with change note).

**Layout.**
1. **Toolbar (top).** Workflow version, "Validate", "Simulate on pilot data", Save. Right: cost/time estimate per accepted item for the current graph.
2. **Canvas (cols 1–9).** Node graph on a sunk dotted canvas. Node types:
   - *Author* (single or N-way dual authoring for agreement measurement)
   - *Referee review* (sample rate 10–100%; constraint "Referee qualified in field" is locked on, shown with a seal glyph: C10)
   - *Reference check* (auto-score against reference verdicts where present)
   - *Rework* (returns to the same author with the Referee's evidence; max rework loops setting)
   - *Escalate* (second Referee or Standards Author; also the destination for practitioner challenges, C10)
   - *Authenticity check* (process-evidence review on flagged items)
   - *Accepted* (terminal)
   Edges carry labels (Approved / Rework requested / Escalated / Challenged). Default graph: Author → Referee review → (Approved → Accepted; Rework requested → Rework → Referee review); Challenged → Escalate → Accepted or Rework.
3. **Inspector (cols 10–12).** Properties of the selected node; for review nodes, the sampling rule and the expected effect ("At 30% review, expected detection of a 5% error rate within 2 batches: 92%"). Live counts per node when in production (items currently at each node, like `alignerr/34` status counts).

**Validation rules (blocking, with explanation).** Every path ends in Accepted; the challenge path exists and routes to a different Referee than the original (C10); rework loops are capped (default 2) and then escalate, so practitioners are not cycled indefinitely; no node routes items to a named individual (rule 0.4.2).

**States.** Read-only (MVP or locked during production; edits require a change request that the delivery lead approves); draft; validating (errors pinned on nodes); simulate (runs the graph over pilot items and shows predicted throughput and agreement); error saving.

**Competitor patterns combined.** Labelbox workflow canvas: Initial labeling → Initial review → Approved/Done, Rejected/Rework, "Rework (all rejected)" loop (`alignerr/64`). **Different:** semantic colour only (Part 1 §1.4 risk table: no saturated blue/purple/green/red node fills; nodes are surface cards with a coloured left rule from the status palette); sentence-case labels; a mandatory challenge path; in-field Referee constraint visible on the node; cost/quality effect shown in the inspector.

**Differentiators surfaced.** Peer review with challenge (C10); rework caps protecting practitioners' paid time (C1, rework is paid brief time); no individual routing (C20).

**Mobile.** Not supported for editing; shows a list rendering of the graph (nodes in order, with routing rules as text).

**Accessibility.** The canvas has an equivalent outline/list editor (add node, connect via selects); keyboard shortcuts to move between nodes; edges described in text ("Referee review, on Approved, goes to Accepted").

**Instrument.** Workflow edits per project; simulation runs; review rate chosen vs recommended; production effect of changes on the agreement coefficient and cost.

**Open questions.** Do labs want their own staff as a review node (lab-internal reviewer)? If yes, their verdicts must be logged and reported separately in L-11 so our Referee metrics stay clean.

---

## L-07 Expert sourcing: panel builder

| | |
|---|---|
| **Route** | `/projects/:id/panel` |
| **Audience** | Lab PM, research lead |
| **Priority** | MVP |
| **Entry** | L-03 signed → "Start panel"; L-04 Panel status; L-02 (fields step data carries over) |
| **Exits** | "Confirm panel spec" → our staffing (A-08) begins; L-10 when the pilot panel is ready |

**Goal.** Specify the panel the project needs and watch it form, without seeing or selecting individuals by default. **Primary action:** "Confirm panel spec" (before forming); afterwards the page becomes a status view with "Request change".

**Layout.**
1. **Spec column (cols 1–7).** Requirement rows, each editable: Field / sub-specialty; Credential (with the verification method shown: e.g. "Medical licence checked against the issuing board register"); Years in practice; Current practice required (y/n); Languages and locales; Availability (h/week); Region constraints (only where legally required, e.g. data residency; we do not price by region without the C17 method). "Must have" vs "Preferred" toggle per row.
2. **Live pool panel (cols 8–12, sticky).** Ledger figures: Matching verified practitioners · Active in last 30 days · With availability · Already qualified on a similar standard. A **funnel bar** showing how each requirement narrows the pool. A **forecast ramp chart**: practitioners ready by week (qualification → paid calibration → production), with a confidence band and method note. Credential mix preview (stacked bar by verified credential type).
3. **Panel composition targets.** Optional diversity of practice settings (academic vs community hospital; in-house vs private practice law), to improve task realism and reduce correlated errors (VL §1.3). Shown as targets, not quotas on individuals.
4. **Forming status (after confirmation).** Stages: Invited → Paid qualification → Calibration → Ready → Active, with counts and median days per stage; "Ready for pilot: 18 of 20 needed".
5. **Practitioner terms box.** What practitioners are offered on this project (rate as a band, notice days, wind-down pay, Rate Lock), so the lab sees the terms that keep the panel stable (L9).

**States.** Pool too small: amber advisory with the specific relaxations and their pool gain, plus "Open a new panel" (C7: we recruit when committed work exists; shows expected recruitment lead time from the Ledger). Pool large: no "millions" framing; just the number with its definition. Error loading pool: spec stays editable; figures show "unavailable" with retry. Edge: named-practitioner requests (lab wants specific people who opted into named credit): requires Restricted tier and the practitioner's consent; flows through L-09.

**Competitor patterns combined.** Labelbox's "Labeling services requested … finding the right labelers" status (`alignerr/69`) and managed vs self-serve choice (`alignerr/70`); Mercor 2024 client talent search with segmented filters (`mercor/82`), here applied to a spec, not to browsing people. **Different:** we show the pool and ramp before commitment and the verification method per credential; Labelbox gives no ETA; Mercor sells individual hires (staffing model) which we avoid (C20).

**Differentiators surfaced.** Credentials checked against primary records (C16, owned line L7); Work-First Intake (C7); paid qualification and calibration in the ramp (C1); terms that make panels stable (C2, C3).

**Mobile.** Status view only: forming funnel and ramp; spec read-only.

**Accessibility.** Funnel and ramp have tables; the pool panel announces changes politely.

**Instrument.** Spec edits before confirmation; relaxations accepted; forecast vs actual ramp (the core honesty metric: we publish forecast accuracy in the Ledger); time to "Ready for pilot".

**Open questions.** Do we let labs exclude practitioners who have worked for a named rival lab in the last N months (a neutrality ask some labs will make)? It conflicts with practitioners' interests and C13 naming. Needs a policy decision; until then, offer "no concurrent work for another frontier lab on the same task family", enforced on our side and invisible at individual level.

---

## L-08 Practitioner directory (anonymised)

| | |
|---|---|
| **Route** | `/network` |
| **Audience** | Lab PM, research lead (scoping, sanity-checking depth) |
| **Priority** | v1 |
| **Entry** | Left nav "Network"; L-02 and L-07 "See who matches" |
| **Exits** | L-09 profile; "Use this filter as a panel spec" → L-07 or L-02 |

**Goal.** Let a lab see the depth and shape of verified expertise in a field, at the level of credentials and track record, without exposing identities. **Primary action:** "Use these filters in a panel spec".

**Layout.**
1. **Search and filters bar.** Free text ("interventional cardiology, Spanish"), filter chips: Field, Sub-specialty, Credential type, Years in practice (range), Current practice, Languages, Agreement record (has ≥ N reviewed items), Availability. Grid/list toggle (pattern `alignerr/71`). Result count as a Ledger figure with definition ("verified practitioners, active in last 90 days").
2. **Aggregate strip.** Credential mix, years-of-experience distribution (histogram), practice setting mix, for the current filter (Labelbox best 4 credential-mix block, but computed live and defined).
3. **Results.** Grid of cards (3-up at 1440) or a dense list. Card: Pseudonym chip (`P-7Q2K`), field and sub-specialty, verified credentials with brass seal glyph and verification date, years in practice, languages, Practice Record summary (engagements completed, review-record agreement with n), level (Practitioner / Senior / Referee / Standards Author / Panel Lead). Multi-select checkboxes for "add to panel shortlist" (only where the lab's contract allows named panels).

**States.** Empty filter result: shows the nearest relaxations. Small-n protection: cells where fewer than 5 practitioners match show "Fewer than 5" instead of cards, to prevent re-identification. Loading skeletons; error retry.

**Competitor patterns combined.** Labelbox talent grid with search, grid/list toggle, multi-select, language and specialisation chips (`alignerr/71`); Mercor 2024 talent search with natural-language chips (`mercor/82`). **Different:** no initials avatars, no star ratings (all cards in `alignerr/71` show 5.0, which carries no information), no country of residence by default, no pastel decoration tints (Part 1 §3.4: tints are reserved for status); verification method and date on every credential; agreement record with n.

**Differentiators surfaced.** Verified credentials (C16, L7); Practice Record (C11) and levels (C18) as the track record; pseudonymity protecting practitioners (C15).

**Mobile.** List view only, filters in a sheet.

**Accessibility.** Cards are list items with headings; seals have text ("Licence verified 2026-08 via state board register").

**Instrument.** Filters used (feeds the field taxonomy and recruiting); filter-to-spec conversions; small-n suppressions hit.

**Open questions.** Is a browsable directory needed at all, or only the aggregate strip? Browsing individuals nudges labs toward picking people (staffing model, C20 risk). Recommendation: ship aggregates in MVP (inside L-07) and gate the card grid behind contracts that include named panels.

---

## L-09 Practitioner profile (client view)

| | |
|---|---|
| **Route** | `/network/:pseudonym` (drawer over L-08 or L-12; full page on direct link) |
| **Audience** | Lab PM, research lead |
| **Priority** | v1 |
| **Entry** | L-08 card; L-12 row; L-13 verdict author chip (if the lab's role permits) |
| **Exits** | Back to list; "Add to shortlist" (contract-gated); "Ask the Referee about this practitioner's work" → L-14 |

**Goal.** Show why this practitioner is qualified and how their work has held up, in a form that can be cited in a datasheet. **Primary action:** "Add to shortlist" where allowed; otherwise none (read-only).

**Layout (drawer 560px or page cols 3–10).**
1. **Header.** Pseudonym, level badge (seal), field and sub-specialty, availability band.
2. **Tabs.** *Credentials* · *Record* · *On this project* (only when viewed from a project).
   - Credentials: table of credential, issuer type (not name if identifying), verification method, verification date, status (verified / re-check due).
   - Record: Practice Record summary at NDA-safe detail (C11): engagements by brief type and field, review-record agreement rate with n, challenge outcomes (count upheld/reversed), qualifications held. No client names other than the viewer's own.
   - On this project: items accepted, agreement with Referees, reference-verdict accuracy (n), rework share. No hours by default (rule 0.4.2; see L-12 open question).
3. **Footer note.** "Identity is withheld by default. Named credit is shown only with the practitioner's consent."

**What we deliberately do not show.** The screening conversation recording or AI interview video. The Labelbox talent profile exposes the expert's Zara interview to the client (`alignerr/72`, Interview tab) and Mercor's 2024 profile embeds an "AI Interview" replay (`mercor/83`). Our C15 commitment keeps screening recordings for their stated purpose and deletes them on schedule; sharing them with clients would break that promise and the practitioner's trust.

**States.** Consent-named profile shows name and optional public Practice Record link (`/r/<handle>`). Practitioner has left the network: profile shows "No longer active" with historical record retained for datasheet provenance. Error: drawer shows retry.

**Competitor patterns combined.** Labelbox talent drawer with Experience tab, discipline and specialisation chips, work history and education tables (`alignerr/72`); Mercor tabs Interview / Experience / Education (`mercor/83`). **Different:** credentials with verification method instead of a skills chip cloud (the `alignerr/72` skills cloud lists "PC", "MAC", "Word", which signals generalist rather than verified depth); no interview video; no hire/price cards (`mercor/83` "Hire instantly", $/month).

**Differentiators surfaced.** C11 Practice Record, C15 data stays yours, C16 credential checks, C18 levels.

**Mobile.** Full-screen sheet; tabs as segmented control.

**Accessibility.** Drawer traps focus and returns it on close; tables have headers.

**Instrument.** Profile opens per lab; shortlist adds; Referee questions raised from a profile.

**Open questions.** Should practitioners see that a lab viewed their profile (as LinkedIn does)? It supports agency but may create anxiety. Recommendation: show aggregated "Your profile was viewed by 3 labs this month" in E-35.

---

## L-10 Pilot / calibration batch

| | |
|---|---|
| **Route** | `/projects/:id/pilot` (`/projects/:id/pilot/:round` for re-pilots) |
| **Audience** | Lab researcher (decision owner), Lab PM |
| **Priority** | MVP |
| **Entry** | L-01 decision row "Pilot results ready"; L-04 phase track; email (S-30) |
| **Exits** | Go → Production (L-04); Revise standard → L-05 then a new round; Stop → wind-down flow (practitioners paid for pilot and notice per SOW) |

**Goal.** Decide, with evidence, whether the standard and the panel produce the signal the lab wants. **Primary action:** the decision control "Go to production / Revise and re-pilot / Stop".

**Layout.**
1. **Header.** Pilot round, dates, items (e.g. 200), practitioners (20), Referees (3), standard version.
2. **Verdict summary (3–4 Quality figures).** Agreement among practitioners (agreement coefficient (α), CI) vs ceiling vs target; accuracy against the lab's reference verdicts (with n gold items); Referee reversal rate; median minutes per item vs estimate (feeds pricing and C1 estimates).
3. **Exit criteria checklist.** From the SOW: each criterion with met / not met / not measurable, and the evidence link.
4. **Disagreement map (cols 1–8).** Table of standard clauses × disagreement rate: which clauses produce the most disagreement among practitioners and with reference verdicts. Clicking a clause filters the item list. This tells the lab where its standard is ambiguous, which is the usual pilot finding.
5. **Items where practitioners disagree with your reference verdicts (cols 1–8).** List with item ID, practitioner majority verdict, reference verdict, Referee note, clause cited. Action per row: "Our reference is wrong" (updates gold set, logged) / "Clarify the standard" (→ L-05 draft with clause pre-selected) / "Practitioners are wrong" (adds to calibration examples).
6. **Realism review (cols 9–12).** Short report from practitioners outside the authoring loop: share of items rated realistic for practice, with comments (VL §1.3 "contrived, over-specified" critique). Shown as a Ledger figure + quotes (pseudonymous).
7. **Decision panel (sticky right or bottom).** Three options with consequences: Go (production starts on date X, first delivery Y); Revise and re-pilot (adds ~N days; pilot practitioners kept and paid for calibration, C1); Stop (pilot is paid in full; notice per SOW; L-03 clause cited). Required decision note.

**States.** Pilot in progress: progress bar with items done and expected completion; partial results with "preliminary, n = 63" labels. No reference verdicts provided: section 5 replaced by "Build reference verdicts" (Referees propose, lab approves). Error: decision submission failure keeps note.

**Competitor patterns combined.** Labelbox Calibration phase in the managed-services stepper (`alignerr/69`) and eval report charts with error bars (`alignerr/61`); Mercor master-detail inspector (`mercor_content.md` best 2). **Different:** the go/no-go is an explicit, logged decision with consequences; Labelbox shows a phase label only. Reverse-direction feedback ("our reference is wrong") is a first-class action, which respects practitioner expertise (Pillar 1).

**Differentiators surfaced.** Agreement vs ceiling (C16, L3); paid pilot and calibration (C1); stopping triggers notice/pay (C2); realism review (answers VL §1.3).

**Mobile.** Summary figures, exit criteria and decision panel; disagreement tables on desktop.

**Accessibility.** Decision options are radio cards with full consequence text; the disagreement map is a sortable table.

**Instrument.** Pilot rounds per project; decision distribution; reference-verdict corrections (how often practitioners were right); pilot-to-production time; estimate vs actual minutes per item.

**Open questions.** Standard pilot size by brief type, and whether pilots are priced or bundled. Who owns the realism review panel (fresh practitioners each round)?

---

## L-11 Quality dashboard

| | |
|---|---|
| **Route** | `/projects/:id/quality` |
| **Audience** | Lab researcher (primary), research lead, Lab PM |
| **Priority** | MVP (Part 1 §4 visualisation order #10) |
| **Entry** | L-04 headline figures; L-01 Agreement column / quality alert; S-30 quality alert email |
| **Exits** | L-13 (any chart point or flag "Inspect"); L-12; L-05 (clause-level issues); L-14 |

**Goal.** Give a researcher everything needed to judge, and cite, the quality of this project's data: agreement against the expert ceiling, accuracy against reference verdicts, review behaviour, and authenticity. **Primary action:** "Inspect" on any figure (drill to items). Secondary: "Export quality report" (PDF/CSV, the same content as the datasheet section of L-16).

**Layout (dark lab mood; Handshake research kit visual logic, `handshake_other.md` best 1–5).**
1. **Filter bar (sticky).** Date range, standard version, brief type, field/sub-specialty, delivery batch. "Compare to" (previous period or previous standard version).
2. **Headline Quality figures (4 across).**
   - Agreement among practitioners: "agreement coefficient (α)" with 95% CI, n items, n raters; ceiling and target markers. The label names the statistic the method version computes (`AGR-1`: Krippendorff's α); κ is shown only where Cohen's or Fleiss' κ is the statistic actually computed. A method change (D-60) is a new published method version, never a relabel (per `35_integration_resolutions.md` R-013).
   - Reference-verdict accuracy: % with n gold items, CI.
   - Referee reversal rate: share of Referee verdicts overturned on challenge or escalation (low is good; too low is also a flag that challenges are not being heard, so shown with challenge rate).
   - Authenticity: items flagged / reviewed / confirmed (counts, not a "score").
3. **Agreement over time (cols 1–8).** Line chart per week with CI band, ceiling band (shaded), target line (dashed), standard version changes as vertical annotations ("v3.2 effective"). This is the one chart a buyer will screenshot into an internal memo, so it carries title, n, method and as-of in the chart itself. Pattern: Mercor annotated decision chart with "your quality bar" line (`mercor_core_1.md §9`).
4. **Method card (cols 9–12).** Plain description: which statistic, how pairs are sampled, how the ceiling was measured, which items are excluded and why; link to M-33 (the Referee Standard). "Copy citation".
5. **Per-field / per-criterion breakdown (full width).** Small multiples: agreement per standard clause and per sub-field, sorted worst-first, with n per cell; cells with n < 30 marked "insufficient n" rather than coloured.
6. **Reference-verdict confusion (cols 1–6).** For categorical/preference tasks: confusion matrix (practitioner verdict vs reference), counts on hover/tap and in a table.
7. **Review activity (cols 7–12).** Review coverage (% reviewed vs workflow setting), rework rate, challenge rate and outcomes (C10).
8. **Authenticity panel (full width).** Flags by signal type (process evidence such as paste bursts and time-to-first-edit anomalies, style-similarity to model outputs, Referee suspicion), each with how many were confirmed after human review and the action taken (item reworked by another practitioner, practitioner account review under C4). Statement of method: detectors are never the sole basis (VL §1.6 notes the lab itself told workers not to use detectors as they are unreliable). Each flag opens an Evidence card in L-13.
9. **Model-comparison results (only for evaluation projects).** Rank/position charts per model config with deviation (pattern `alignerr/61`, `62`, `63`), but with CI rather than SD alone, n per bar, and click-to-filter as in `alignerr/62` ("Bar charts will apply filters when clicked").

**States.** Early project: figures display "Preliminary" with n until thresholds are reached (e.g. 200 dual-authored items). Below target for 3+ days: alert banner with our delivery lead's diagnosis and action plan (author: named staff, date), not just a red number. Data delayed: "Updated 2 h ago; next refresh 14:00" (Mercor's "Data refreshes every hour" pattern, `mercor/67`). Error: each chart fails independently with a data-table fallback.

**Competitor patterns combined.** Labelbox eval reports with deviation and click-to-filter (`alignerr/61`–`63`); Labelbox performance tables' Rework % and Approval % (`alignerr/60`, further in L-12); Mercor annotated chart with quality bar (`mercor_core_1.md §9`); Handshake research dark theme with method-first figures (`handshake_other.md`). **Different:** every number has a ceiling, CI and n; authenticity reported as counts with human confirmation; Referee reversal and challenge rates (nobody else reports reviewer quality to the buyer). Labelbox's charts use one saturated orange for all series (`alignerr/61`); ours use the validated categorical palette (Part 1 §3.3 dataviz rule).

**Differentiators surfaced.** C16 (per-project agreement and gold accuracy reported; authenticity controls "yours to inspect", L6); C10 (challenge path measured); C4 (authenticity actions go through account review, never automatic).

**Mobile.** Headline figures, agreement chart (simplified, with CI band), method card, authenticity counts. Breakdowns and matrices collapse to "View on desktop" plus their data tables.

**Accessibility.** Charts have keyboard-navigable points (arrow keys step through weeks with values announced); every chart has a data table toggle; ceiling/target lines distinguished by pattern (dashed vs shaded) as well as colour.

**Instrument.** Inspect drill-downs per figure (the trust behaviour); report exports; citation copies; time on method card; alert banners viewed; correlation between dashboard visits and renewal (account-level).

**Open questions.**
1. Ceiling measurement: per project (costly, needs dual expert authoring on gold) or per task family from our pooled data? Probably both, labelled.
2. Do we show the lab's own internal reviewers' agreement with ours (if they review)? It is a strong proof but can embarrass either side.

---

## L-12 Performance tables

| | |
|---|---|
| **Route** | `/projects/:id/quality/practitioners` |
| **Audience** | Lab PM, research lead |
| **Priority** | v1 |
| **Entry** | L-11 "By practitioner"; L-04 panel status |
| **Exits** | L-09 profile drawer; L-13 filtered by practitioner; L-14 "Raise with Referee" |

**Goal.** Let the lab see that quality is spread across the panel (or concentrated), pseudonymised, without turning the table into a tool for the lab to manage individuals. **Primary action:** "Raise with Referee" on a row (routes to L-14; never a direct message or remove action).

**Layout.**
1. **Segmented control.** Authoring · Reviewing (pattern `alignerr/60` Labeling/Reviewing tabs).
2. **Distribution header.** Histogram of practitioner-level agreement (or accuracy) with the project median and target, so the lab reads the shape before the rows.
3. **Table (Authoring).** Columns: Practitioner (pseudonym chip + level), Field, Items accepted, Agreement with peers (with n), Reference-verdict accuracy (n), Rework % (share of items sent to rework), Accepted on first review %, Challenges raised / upheld, Status on project (Active / Calibrating / Left). **No hours, average time or "total time" columns per individual by default.**
4. **Table (Reviewing).** Columns: Referee (pseudonym + field qualification), Items reviewed, Rework requested %, Reversal rate on challenge (n), Agreement with second Referee on blind double-review (n), Median review turnaround.
5. **Footer.** Cohort time statistics only: median minutes per item, IQR (needed for cost understanding, aggregated).

**States.** Small panels (<5): table hidden, distribution only, with "Shown when the panel has 5 or more practitioners to protect anonymity". Rows with n < 20 items show "insufficient n" in rate cells. Empty: "No accepted items yet".

**Competitor patterns combined.** Labelbox team performance columns: Data rows labeled, Labeling time, Avg labeling time, Reviews received, Avg review time, Avg rework time, Total time, Rework %, Approval % (`alignerr/60`). **Different, deliberately:** we drop per-person time columns. Per-person time metrics in client hands are both a surveillance signal (C9 "output, not keystrokes") and evidence of client control in misclassification claims, which cite "monitoring, automated scheduling and metrics" [VL §1.8]. We add Referee-quality columns, which `alignerr/60` lacks, and challenge outcomes.

**Differentiators surfaced.** C9, C10, C20, C16. The page copy explains in one line why time is aggregated.

**Mobile.** Distribution only plus a list of the top/bottom quartile counts; table on desktop.

**Accessibility.** Sortable table with `aria-sort`; distribution has table.

**Instrument.** Raise-with-Referee actions; sort columns used; requests for individual time data (via support), which tells us if the aggregate policy is a sales blocker.

**Open questions.** Some labs will insist on per-person time for billing audits on hourly projects. Option: an auditor role (L-21) gets per-pseudonym hours in an audit export only, logged in L-19, with Legal sign-off under C20.

---
## L-13 Sample inspector

| | |
|---|---|
| **Route** | `/projects/:id/samples` (list) and `/projects/:id/samples/:itemId` (detail) |
| **Audience** | Lab researcher (primary), ML engineer |
| **Priority** | MVP |
| **Entry** | "Inspect" from any figure in L-04, L-10, L-11, L-16, L-18; L-14 issue item link; search by item ID |
| **Exits** | L-14 "Raise an issue on this item"; L-05 "Propose clarification for this clause"; back to filtered list |

**Goal.** Make any number in the portal checkable down to the item: what was asked, what each practitioner concluded, what the Referee said, and which clause of the standard was applied. **Primary action:** on detail, "Raise an issue" (or "Mark as reviewed" for researchers doing their own spot-checks).

**Layout (master-detail; pattern `mercor_content.md` best 2, ranked list + inspectable sample with tabs and verdict banner).**
1. **Left list (cols 1–4).** Filter chips carried over from the source figure (e.g. "Disagrees with reference · Criterion §4 · Batch 12"); count; list rows: item ID (mono), brief type, status (Accepted / In review / Rework / Escalated), agreement glyph (all agree / split), flags (authenticity, issue). Keyboard j/k navigation. Status counts as in `alignerr/34` (To label / In review / In rework / Done), using our states.
2. **Detail (cols 5–12).**
   - **Verdict banner:** final accepted verdict, how it was reached (unanimous / majority / Referee decided / escalated), standard version.
   - **Tabs:** *Item* (prompt, context, model outputs rendered as in the workspace, e.g. side-by-side for preference: pattern `alignerr/37`, `38`, `39`) · *Verdicts* (each practitioner's verdict, rationale text, and the clauses they cited; pseudonym chips; time is not shown per person) · *Review* (Referee notes, issue pins, rework history thread: pattern `alignerr/40`–`44`) · *Provenance* (who touched it by role, timestamps, standard version, authenticity attestation per author, process-evidence summary if flagged).
   - **Clause panel (right side of detail, collapsible).** The text of every clause cited, at the version applied.
3. **Evidence card** (if flagged): reason, evidence excerpt, clause, decided by (role, level), outcome.

**States.** Item in progress: verdicts hidden until the item clears review (avoids the lab anchoring Referees). Item content restricted by tier (e.g. the lab's own staff without "content" permission see metadata only). Deleted per retention: "Content deleted on 2027-01-10 per retention schedule; metadata retained" (C15/L-20). Error: per-tab failure.

**Competitor patterns combined.** Mercor APEX master-detail with Task / Trajectory / Response tabs and pass/fail banner (`mercor_content.md` best 2); Labelbox data rows with status filter counts (`alignerr/34`), issue pins and threads (`alignerr/40`–`44`), and comparison layouts (`alignerr/37`–`39`). **Different:** clause citations link verdicts to the standard (made possible by L-05 structured clauses); provenance tab; rationale text shown, so the lab can see expert reasoning and not only labels.

**Differentiators surfaced.** Judgment you can audit (L1); authenticity attestations (C16, L6); retention honoured (C15).

**Mobile.** List → detail push navigation; tabs as segmented control; comparison panes stack vertically with sticky labels "Response A / B".

**Accessibility.** Master-detail uses landmark regions; keyboard shortcuts documented and remappable; long model outputs have "skip to verdicts" link.

**Instrument.** Items inspected per researcher per week; source of entry (which figure); issues raised from items; clarifications proposed from items.

**Open questions.** Should the lab see rationales from practitioners whose verdict was overturned? Recommendation: yes, labelled "not accepted", because disagreement is information; check with practitioner panel for comfort.

---

## L-14 Issues and feedback to practitioners

| | |
|---|---|
| **Route** | `/projects/:id/issues` and `/projects/:id/issues/:issueId` |
| **Audience** | Lab researcher, Lab PM; Referees and delivery lead respond |
| **Priority** | v1 (MVP: issues via L-25 support threads with project tag) |
| **Entry** | L-13 "Raise an issue"; L-12 "Raise with Referee"; L-04 open issues; L-01 decision row (when a Referee asks the lab to interpret a clause) |
| **Exits** | L-05 (resolution "clarify the standard"); L-13 items; resolved |

**Goal.** Give feedback that improves the data, routed through Referees so it reaches practitioners as professional review with evidence, not as a client complaint about a person. **Primary action:** "New issue" on the list; "Reply" / "Resolve" on detail.

**Layout.**
1. **List.** All / Open / Awaiting you / Resolved segmented filter; Category filter; search; export. Columns: Issue (title), Category (Standard unclear · Systematic error · Item-level error · Content problem · Delivery/format), Scope (items affected count), Status, Owner (role: "Referee, Cardiology" / "Delivery lead"), Latest reply, Age, Resolution. Pattern: Labelbox issues tab (`alignerr/42`), whose "Created By" column shows staff email addresses; ours shows roles.
2. **New issue form (side sheet).** Category; description; linked items (from L-13 selection or by ID); linked clause; "Is this about one practitioner's work?" If yes, the issue is routed to the Referee for that practitioner, and the lab cannot see the practitioner's identity or the outcome beyond "addressed" unless it affects delivered data. Pattern: `alignerr/41` New issue form with categories.
3. **Detail.** Thread (lab ↔ Referee/delivery lead), affected items with inline previews, proposed resolution with type: *Standard clarified* (links to L-05 version), *Items reworked* (count, batch), *Practitioner feedback given* (no individual detail), *No change: explained* (with reasoning), *Escalated*. Resolve requires a resolution type. Pattern: reply thread and Resolve menu (`alignerr/43`, `44`), in sentence case, without all-caps SUBMIT/CANCEL (Part 1 §1.4).

**States.** Awaiting the lab (Referee asked for a clause interpretation): shown on L-01 as a decision. SLA timer for our response (calm, not red; P5). Empty: "No open issues." Error on submit keeps the draft.

**Competitor patterns combined.** Labelbox issue pins, categories, issues list, threads and resolve (`alignerr/40`–`44`, `48`). **Different:** routing through Referees, resolution types that tie back to the standard and to rework counts, and no direct channel from the lab to a practitioner.

**Differentiators surfaced.** C10 (feedback via qualified Referees, with challenge rights preserved on the practitioner side, E-28); C4 (any account consequence follows reasons and review, never a lab request alone); C20 (lab directs work, not people). Meta's Llama 3 paper describes giving "systematic, actionable feedback to annotators" [VL §1.1]; this page is how a lab does that through us.

**Mobile.** Reply and resolve supported; new issue with item linking by ID.

**Accessibility.** Thread is a feed with timestamps; resolution menu is a labelled select.

**Instrument.** Issues per 1,000 items; time to first response; resolution type mix; issues leading to standard versions; repeat issues on the same clause.

**Open questions.** Should practitioners see the lab's original wording or the Referee's restatement? Recommendation: Referee restatement, with the lab's text available to the Referee only, to keep feedback professional.

---

## L-15 Data deliveries

| | |
|---|---|
| **Route** | `/projects/:id/deliveries` |
| **Audience** | Lab ML engineer (primary), Lab PM |
| **Priority** | MVP |
| **Entry** | L-04 delivery schedule; L-01 decision "Delivery ready for acceptance"; S-30 delivery-ready email/webhook |
| **Exits** | L-16 batch detail; download; API docs (L-17) |

**Goal.** Get the data out reliably, in the format and location the lab's pipeline expects, with verifiable integrity. **Primary action:** "Accept delivery" for the newest batch awaiting acceptance; otherwise "Download" / "Copy API path".

**Evidence note.** The alignerr manifest records no image of client data export or delivery. This page is designed from buyer criteria (VL §1.5 throughput, VL §1.8 provenance, VL G2 security), not from a competitor layout.

**Layout.**
1. **Delivery settings strip.** Destination (Download · API · Client bucket: S3/GCS/Azure with the role ARN or service account, verified status), Format (JSONL, Parquet, HF datasets layout), Schema version (with changelog), Notification (email, webhook). "Edit" opens a side sheet; changes are logged (L-19).
2. **Batches table.** Columns: Batch ID (mono), Date, Items, Brief types, Standard version(s), Quality summary (agreement coefficient (α) and reference accuracy for this batch, mini), Status (Preparing · Ready · Delivered · Accepted · Rework requested · Superseded), Checksum (SHA-256, copy), Size, Actions (Download, Copy path, Datasheet → L-16). Pattern: Mercor 2024 invoice table structure (`mercor/85`) applied to data batches.
3. **Cumulative panel (right or below).** Items delivered vs SOW total, on-time delivery rate (Ledger figure), next batch ETA.

**Acceptance flow (modal).** Shows the SOW acceptance criteria and whether this batch meets them (each with the measured value); options: Accept / Request rework (select failing criterion, items affected; our cost) / Accept with note. Auto-acceptance after N days if the SOW says so, with reminders.

**States.** Preparing: progress with expected time. Bucket write failure: error with the provider message, the fix (permissions), and "Retry"; batch stays downloadable. Superseded (after rework): old batch retained, marked, with a diff summary (items changed). Retention expiry: download disabled after the SOW retention date, with the deletion certificate link (L-20).

**Competitor patterns combined.** Labelbox's Export tab exists in the project nav (`alignerr/34`) but no layout is evidenced; Mercor billing table pattern (`mercor/85`). **Different:** quality and standard version per batch, checksums, acceptance tied to SOW criteria.

**Differentiators surfaced.** C16 (segregated delivery to the lab's own storage; never resold); C6/L-18 on-time delivery recorded; provenance per batch via L-16.

**Mobile.** List of batches with status and Accept; downloads disabled on mobile (security tier default) with explanation.

**Accessibility.** Checksums copyable with announced confirmation; table operable by keyboard.

**Instrument.** Time from Ready to Accepted; rework request rate per batch; API vs bucket vs download share; failed deliveries; schema version adoption.

**Open questions.** Do we support streaming (continuous) delivery for high-volume preference projects, or only batches? Batches are simpler for datasheets; streaming needs per-day manifests.

---

## L-16 Delivery detail and datasheet

| | |
|---|---|
| **Route** | `/projects/:id/deliveries/:batchId` |
| **Audience** | Lab ML engineer, research lead, compliance/governance (enterprise) |
| **Priority** | MVP |
| **Entry** | L-15 batch row; datasheet link inside the delivered files (`DATASHEET.md` / `datasheet.json` point back here) |
| **Exits** | Download datasheet (PDF/JSON); L-13 filtered to batch; L-11 filtered to batch |

**Goal.** Document who made this data, how, under what standard, with what measured quality and what authenticity and provenance assurances, in a form a lab can attach to its own model documentation (training-content summaries under the EU AI Act GPAI template; Article 10 data-governance documentation for enterprise high-risk systems [VL §1.8, §7]). **Primary action:** "Download datasheet".

**Layout (document-style page, serif headings; also the PDF layout).**
1. **Header.** Batch ID, project, date, items, checksum, status, standard version(s).
2. **Summary box.** Five Ledger figures: items; practitioners (n); Referees (n); agreement coefficient (α, CI, vs ceiling); reference-verdict accuracy (n).
3. **Who.** Credential mix of authors and Referees (stacked bar + table: credential type, verification method, count); years-in-practice distribution; languages; practice-setting mix. Pseudonymous; no individual rows (Labelbox best 4 credential-mix stat block, computed for this batch).
4. **How.** Standard version (link and hash), workflow version (review depth, dual-authoring share), brief types, tooling (workspace version; any AI assistance permitted by the standard, e.g. "Code runner allowed; AI critic disabled"), calibration rounds held.
5. **Quality.** Agreement by criterion (table), reference accuracy, rework rate, challenge outcomes, known limitations (e.g. "Criterion §6 agreement below target in weeks 3–4; clarified in v3.3").
6. **Authenticity.** Policy applied; per-item attestations signed (count / total); flags raised, reviewed, confirmed; actions taken (C16; "Human means human", L6).
7. **Provenance and rights.** Practitioner IP warranty in force (forbids former-employer material); content sources (lab-provided prompts / practitioner-authored / licensed sources with licence IDs); consent basis; no resale clause; retention and deletion date.
8. **Labour terms summary.** Practitioner classification basis (per C20 opinion), pay basis (Whole-Time Pay, C1), notice terms (C2), Work log policy (C9). Short and factual: for the lab's supplier-code audit, which labs use to "absorb" welfare risk onto vendors [VL §1.8].
9. **Files.** Manifest table (file, rows, schema, checksum).

**States.** Draft datasheet (batch preparing): sections marked "Final at delivery". Superseded batch: banner linking to the replacement. Error generating PDF: JSON and HTML still available.

**Competitor patterns combined.** None direct (manifest gap). Draws on Labelbox's credential-mix block (`labelbox.md` best 4) and Handshake research's method-forward dataset pages with Paper/Dataset/Code pills (`handshake_other.md` best 1, 3). **Different:** this artefact doesn't exist at any competitor in the evidence set; it is the buyer-side answer to "no major vendor publishes independent, audited quality metrics" [VL §6].

**Differentiators surfaced.** C16, C1, C2, C9, C19 (plain contract), C20.

**Mobile.** Readable document; downloads behind a desktop/security-tier check.

**Accessibility.** Tagged PDF (headings, table headers, alt text for charts); HTML is the canonical accessible version.

**Instrument.** Datasheet downloads per batch; which sections are expanded; datasheet link clicks from delivered files (shows pipeline usage).

**Open questions.** Should we publish a machine-readable schema for the datasheet (e.g. aligned with Croissant / Data Cards) so labs can ingest it? Recommendation: yes, v1.

---

## L-17 API keys and integrations

| | |
|---|---|
| **Route** | `/settings/api` |
| **Audience** | Lab ML engineer, lab admin |
| **Priority** | v1 |
| **Entry** | Settings; L-15 "Set up API delivery" |
| **Exits** | Developer docs (external docs site); L-19 key usage log |

**Goal.** Let engineers connect pipelines (upload items, pull deliveries, receive webhooks) with least-privilege credentials. **Primary action:** "Create key".

**Layout.**
1. **Keys table.** Name, scope (projects; permissions: items:write, deliveries:read, quality:read, standards:read), created by, created, last used (time + IP region), expiry, status; actions: rotate, revoke.
2. **Create key sheet.** Name, scope checkboxes with plain descriptions, project restriction, expiry (required; default 90 days), IP allowlist (optional). Key shown once with copy and "I have stored this key" confirm (pattern from `alignerr/04` recovery code: read-only field, copy, confirm checkbox).
3. **Webhooks.** Endpoints, events (delivery.ready, quality.alert, standard.published, issue.updated), signing secret, recent deliveries with status codes and retry.
4. **Integrations.** Bucket connections (verified status), SSO (link to L-21), SIEM log streaming for L-19 (v1).

**States.** No keys: short explanation plus "Create key" and link to docs quick-start. Key nearing expiry: notice-style banner 14 days before. Revoked: retained in table (greyed) for audit.

**Patterns.** No competitor client API settings are evidenced in the set; follows standard developer-console conventions. **Different:** mandatory expiry and scopes; last-used shown to support the lab's own security review (P6).

**Differentiators.** G2/C16 least privilege and supply-chain controls (VL §6 asks for pinned dependencies and SBOM; the docs link to our SBOM on L-20).

**Mobile.** View and revoke only.

**Accessibility.** One-time key display is announced and remains until confirmed.

**Instrument.** Keys created/rotated/revoked; webhook failure rate; time from org creation to first API call.

**Open questions.** OAuth client credentials in addition to static keys? Recommended for v1 for larger labs.

---

## L-18 Open Ledger: project view (audit)

| | |
|---|---|
| **Route** | `/projects/:id/ledger` |
| **Audience** | Lab researcher, lab diligence/vendor-management, procurement |
| **Priority** | v1 |
| **Entry** | Measure tab; L-26 diligence pack; footer link; quarterly email |
| **Exits** | M-20 public Ledger (for the network-wide figures); L-13 for quality items; export |

**Goal.** Give the lab its own slice of the Open Ledger (C6): the same metrics we publish publicly, computed for this project, so the lab can verify that the people working on its data were treated as we claim and that quality figures reconcile. **Primary action:** "Export project Ledger" (CSV + signed PDF).

**Layout.**
1. **Header.** Period selector (month / quarter / project to date), audit status of the figures ("Unaudited, internal" in year one; "Audited by `<firm>`" from year two, per C6).
2. **Quality (from L-11).** Agreement vs ceiling, reference accuracy, reversal rate.
3. **Practitioner terms delivered on this project.** Hours (median per practitioner per week), practitioner pay share of project spend, median realised hourly pay including all required time (qualification, calibration), notice-period compliance (engagements ended with full notice or wind-down pay / all endings), rate changes mid-project (target: zero, C3), standard changes with notice and grace (count; any safety changes listed), accounts restricted after review on this project (count only, n ≥ 5 rule), appeals and outcomes, on-time payment rate for this project's practitioners.
4. **Delivery.** On-time delivery rate, rework at our cost.
5. **Reconciliation.** Each figure shows how it ties to the public Ledger (project share of network figure) and the definition (same definitions as M-21).

**States.** Pre-v1 projects show "Ledger reporting starts `<date>`". Small n suppression. Error: per-section.

**Patterns.** Handshake research dark theme and figure captions (`handshake_other.md` best 5); Part 1 Ledger figure. No competitor provides a client-facing labour/quality ledger.

**Differentiators.** C6, C1, C2, C3, C4, C5 made auditable by the buyer (owned lines L11 "Ask for our quality numbers. You'll get them in writing." and L13).

**Mobile.** Read-only figures list.

**Accessibility.** Figures as a definition list with values; export as accessible PDF.

**Instrument.** Exports; diligence-pack inclusion; questions raised to support from this page.

**Open questions.** Pay share per project is commercially sensitive (see L-03 Q1). Finance to decide whether the project Ledger shows a value or a band.

---

## L-19 Audit log

| | |
|---|---|
| **Route** | `/audit` |
| **Audience** | Lab security reviewer, lab admin |
| **Priority** | MVP |
| **Entry** | Trust nav group; L-20; L-05 "View access history" for a standard; SIEM integration |
| **Exits** | Export; event detail drawer; L-21 to change access |

**Goal.** Let the lab's security team see every access to and change of its data and recipe (standards, prompts, items, deliveries), by anyone, including [Company] staff. **Primary action:** "Export" (CSV/JSON, or stream to SIEM).

**Layout.**
1. **Filters.** Date range, actor type (Lab user · API key · [Company] staff · Practitioner (aggregated) · System), action (view, export, download, edit, publish, permission change, login, key use), object (project, standard, item, delivery, settings), result (success/denied).
2. **Event table.** Timestamp (UTC + local), Actor (lab users by name; [Company] staff by name and role with a reason code for access, e.g. "Delivery lead · project support"; practitioners as "Practitioners on project (aggregated): 412 item views"), Action, Object (link), IP region, Result. Denied events highlighted with `restricted` icon + text.
3. **Event drawer.** Full event JSON, related events, and for staff access the ticket/justification ID (A-29 least-privilege policy).
4. **Summary strip.** Staff access events this month (count, by reason), exports, permission changes, denied attempts.

**States.** Empty filter result; streaming to SIEM status (connected / failing). Retention: log kept N years (stated) regardless of content deletion.

**Patterns.** Labelbox's security page lists policies but offers no access path (`labelbox.md §8` "plain text, not links or request buttons"); our approach is an operational log, not a policy list. **Different:** [Company] staff access is visible to the client with reasons, which is the strongest available answer to the recipe-leak fear (VL G2: Scale's public Google Docs; Mercor breach).

**Differentiators.** C16 segregation and access control; P6 "find the answer in two clicks".

**Mobile.** Read-only list with filters.

**Accessibility.** Large tables virtualised while staying keyboard and screen-reader navigable (row count announced).

**Instrument.** Audit log views per security reviewer; exports; SIEM connections; staff-access justification coverage (target: 100%).

**Open questions.** Do we show practitioner-level item views (pseudonymous) to the lab? It helps forensic investigations but edges toward monitoring individuals; recommendation: aggregated by default, pseudonymous detail released only within an incident investigation with Legal sign-off.

---
## L-20 Security and data handling

| | |
|---|---|
| **Route** | `/security` |
| **Audience** | Lab security reviewer, procurement, DPO |
| **Priority** | MVP |
| **Entry** | Trust nav group; footer line on every page; L-02 security tier step; L-26 |
| **Exits** | Attestation downloads; "Request document under NDA"; L-19; L-25 security contact |

**Goal.** The tenant-specific, authenticated counterpart of the public trust centre (M-32): show *this* lab's segregation status, retention schedule and live attestations, and give access paths to every document. **Primary action:** "Download security pack" (zip: attestations, pen-test summary, subprocessor list, SBOM, DPA).

**Layout.**
1. **Status header.** Security tier per project (chips); tenant ID; data region; last pen test date; open security findings affecting this tenant (count; normally 0); incident status ("No incidents affecting your data. Breach-notification window: 72 h", with the commitment gate).
2. **Data-plane diagram.** Coded diagram (Labelbox best 2; `labelbox.md §8` data plane / control plane card) specific to the tenant: where items, standards, deliveries and logs live; which systems can read them; practitioner access path (in-browser workspace, no downloads in Standard tier). Static SSR SVG with text equivalent.
3. **Segregation and retention table.** Per data class (items, model outputs, standards, verdicts, deliveries, logs, practitioner PII held about this project's panel): location, encryption, who can access, retention, deletion date, deletion certificate (link once executed).
4. **Attestations.** Cards with honest status: SOC 2 Type II (status and period, or "audit in progress, report expected `<quarter>`"), ISO 27001 (status), pen test (date, firm, summary download), SBOM and dependency policy (pinned packages, given the LiteLLM supply-chain compromise behind the Mercor breach [VL G2]). Each with "Download" or "Request under NDA" (fixing `labelbox.md §8`: policy list with no access path).
5. **Subprocessors.** Table with purpose, region, data classes; subscribe to changes.
6. **Policies.** Indexed list, each a link or request button.
7. **Contact.** Named security contact, response SLA, responsible disclosure link (S-21).

**States.** Attestation expired: status in `notice` with renewal date, never hidden. Deletion scheduled: countdown-free text ("Scheduled for 10 Jan 2027"). Error: diagram has text fallback.

**Competitor patterns combined.** Labelbox Privacy & Security page with architecture diagram and policy inventory (`labelbox.md §8`), compliance pills strip (`labelbox.md` best 9); Mercor enterprise security headline as objection handling (`mercor_core_1.md §7`, "your security team is going to ask"). **Different:** tenant-specific and live, not marketing; honest statuses; every document has an access path.

**Differentiators.** C16 (segregation, supply-chain controls, SOC 2 target), C15 (practitioner PII minimum and deletion), L5 "Built for you, kept for you, never resold".

**Mobile.** Readable; downloads allowed (documents, not data).

**Accessibility.** Diagram has a structured text description; status chips have text.

**Instrument.** Pack downloads; NDA requests; time from security-review start (first visit by a security-role user) to SOW signature.

**Open questions.** Which attestation will exist at launch? Copy must match A-27 status on day one.

---

## L-21 Access control (users, roles, SSO)

| | |
|---|---|
| **Route** | `/settings/members` |
| **Audience** | Lab admin, IT |
| **Priority** | MVP |
| **Entry** | Settings; L-19 "Change access"; onboarding of a new org |
| **Exits** | Invite sent; SSO configured; L-19 |

**Goal.** Control who in the lab can see what, with SSO and least privilege. **Primary action:** "Invite people" (or, once SSO/SCIM is on, "Configure SSO").

**Layout.**
1. **SSO and provisioning card.** SAML/OIDC status, domain verification, enforced SSO toggle, SCIM status, session length, MFA policy for non-SSO guests.
2. **Members table.** Name, email, role, project access (all / selected), last active, status (Active / Invited / Suspended), actions.
3. **Roles.** Built-in roles with a permissions matrix shown as a table: Admin, Project manager, Researcher (content access), Engineer (API, deliveries), Security reviewer (audit, security; no content), Finance (billing; no content), Signer (SOW), Guest (single project, time-limited). Custom roles v1.
4. **Content access note.** Roles without "content" see metadata only in L-13 (recipe protection inside the lab too).

**States.** First admin setup checklist; pending invites with resend; last-admin protection ("You can't remove the last admin"). Errors from IdP shown with the IdP's message and our troubleshooting link.

**Patterns.** Mercor 2024 "My team" table (`mercor/84`) for structure only; theirs manages contractors, ours manages the lab's own staff. Standard enterprise RBAC.

**Differentiators.** G2 recipe protection; P6.

**Mobile.** View, suspend and resend only.

**Accessibility.** Permissions matrix as a table with row/column headers.

**Instrument.** SSO adoption; roles distribution; guest links created/expired.

**Open questions.** Do we allow lab users to see [Company] staff accounts assigned to their tenant here (read-only list)? Recommended yes, mirrors L-19.

---

## L-22 Billing and invoices

| | |
|---|---|
| **Route** | `/billing` |
| **Audience** | Lab finance, budget holder, Lab PM (read) |
| **Priority** | MVP |
| **Entry** | Left nav; L-01 spend figure; invoice email |
| **Exits** | Invoice PDF; payment method; L-03 SOW commercial terms |

**Goal.** Show what the lab is paying for, by project and line type, against committed budget. **Primary action:** "Download invoice" (or "Pay invoice" where card/ACH is enabled).

**Layout.**
1. **Spend tiles (4).** This month spend · Committed (SOW total) · Remaining · Next invoice date and amount. Pattern: Mercor 2024 KPI tiles (`mercor/85`: Weekly spend / Total bonuses / Credit remaining); we drop "bonuses".
2. **Spend by project chart.** Stacked bars per month by project; toggle to line type.
3. **Invoices table.** Number, period, project(s), amount, status (Draft / Issued / Paid / Overdue), due date, PDF. Rows expand to line items by type: Production briefs (items or hours), Referee review, Pilot, Paid calibration, Standards authoring, **Wind-down pay** (if the lab ended or paused early, with the SOW clause), Rework at our cost (shown as zero-cost line for visibility).
4. **Billing details.** Entity, PO numbers per project, tax IDs, payment method, billing contacts.

**What we deliberately do not show.** Per-practitioner amounts or names. Mercor's 2024 invoice table lists each contractor by name with Salary/Bonus (`mercor/85`), which is a staffing-agency model and exposes practitioner pay to clients.

**States.** No invoices yet: "Your first invoice will be issued on `<date>` for pilot work." Overdue: notice banner with contact; never threatens practitioners' pay (our pay schedule to practitioners does not depend on client payment timing, C5).

**Differentiators.** C2 (wind-down pay line), C1 (calibration and qualification are billed, because we pay them), C5 (practitioner pay independent of client payment).

**Mobile.** Tiles and invoice list; PDFs viewable.

**Accessibility.** Amounts use tabular numerals and include currency codes.

**Instrument.** Invoice download; disputed invoices; time to payment.

**Open questions.** Is C5's "practitioner pay independent of client payment timing" financially safe at launch? Finance must confirm before the line is shown in UI copy.

---

## L-23 Ablation results

| | |
|---|---|
| **Route** | `/projects/:id/ablation` |
| **Audience** | Lab researcher, research lead |
| **Priority** | v2 |
| **Entry** | M-44 request; L-04 Measure tab; account lead |
| **Exits** | Download report; L-16 datasheet of batches used |

**Goal.** Show whether our data moved a model, measured blind, so the buyer has the proof format labs value most ("markedly different downstream model performance", Meta Llama 2 [VL §1.1]; the competitor proof format is Mercor's post-training preview [VL §6]). **Primary action:** "Download ablation report".

**Layout.**
1. **Design summary.** Base model (lab's or open-weights), conditions (A: our data; B: comparison data or no data; optionally C: another vendor's data provided by the lab, blinded to us), training budget, eval sets (held-out; lab-chosen), pre-registration date and hash (so the analysis plan predates results).
2. **Result figure.** Delta on each eval with CI, per condition; per-$ and per-item deltas (VL §6 "delta on held-out evals per $ and per task"). Annotated chart à la `mercor_core_1.md §9`.
3. **Method and caveats.** Who ran it (lab, us, or a third party), seeds, contamination checks.
4. **Status track.** Requested → Pre-registered → Training → Evaluating → Reported.

**States.** In progress per stage; null result displayed as is (pre-registered, published to the lab whatever it finds: same spirit as C22).

**Patterns.** Mercor annotated chart; Labelbox PSR case excerpts with hard numbers (`labelbox.md` best 5) inform the report layout.

**Differentiators.** C16 "Blind ablations offered to buyers".

**Mobile.** Summary and figure.

**Accessibility.** Figure with table.

**Instrument.** Ablations requested/completed; results distribution; renewal after ablation.

**Open questions.** Who pays compute? Can results (with consent) become M-39 case studies?

---

## L-24 Model-error findings ("where models agree and are wrong")

| | |
|---|---|
| **Route** | `/projects/:id/findings` |
| **Audience** | Lab researcher |
| **Priority** | v2 |
| **Entry** | L-11; account lead; S-30 "new findings" notification |
| **Exits** | L-13 items; "Commission a targeted project" → L-02 prefilled |

**Goal.** Surface cases where several models (or a model across samples) agree on an answer that qualified practitioners judge wrong: Pillar 1 proof, owned line L14 ("We look for the errors your models agree on"). **Primary action:** "Commission data for this failure mode".

**Layout.**
1. **Findings list.** Each finding is an Evidence card: failure mode title, field, n items, model agreement rate on the wrong answer, practitioner agreement on the correct verdict (agreement coefficient, α), severity (practitioner-rated, e.g. clinical harm potential), example items.
2. **Finding detail.** Examples with model outputs side by side, the practitioners' reasoning, the standard clause, and frequency in the lab's eval set.
3. **Coverage map.** Fields × failure modes heat grid, with n per cell (Labelbox coverage heat-grid diagram, `labelbox.md` best 2).

**States.** None found: stated plainly with the search method and n reviewed, not hidden.

**Differentiators.** C16 (method must exist before the claim is used, playbook §4.2).

**Mobile.** List and detail.

**Accessibility.** Heat grid has table with values.

**Instrument.** Findings viewed; findings converted to projects.

**Open questions.** Can findings from one lab's project inform others? No: data segregation (C16) forbids cross-client use. Only methodology generalises.

---

## L-25 Support and account team

| | |
|---|---|
| **Route** | `/support` |
| **Audience** | Every lab user |
| **Priority** | MVP |
| **Entry** | Left nav (pinned bottom); help icon in header; any error state's contact link |
| **Exits** | Ticket created; call booked; status page (S-12) |

**Goal.** Reach a named person who knows the project, quickly. **Primary action:** "Message your delivery lead" (pre-scoped to the current project if entered from a project).

**Layout.**
1. **Account team cards.** Delivery lead, research liaison (Standards Author or Panel Lead for the field), security contact, account executive. Each: name, role, working hours and timezone, response SLA, preferred channel (in-app thread, email, shared Slack channel if the lab requests one), "Book a call".
2. **Threads.** Open and recent support threads with status and SLA state.
3. **New request form.** Category (Delivery · Quality · Standard · Security · Billing · Access · Other), project, priority (with definitions: P1 = data exposure or production stopped), description, attachments.
4. **Service status.** Inline S-12 summary; incidents affecting this tenant.
5. **Help articles.** Contextual (L-page-specific) docs.

**States.** Out of hours: shows the P1 out-of-hours target rendered from the parameter `support.lab_p1_out_of_hours_target`, set at MVP to what one founder with email and push can meet ("next 8 hours, best effort"), and the next business hour for others. No "24×7" or 1-hour out-of-hours promise appears until the paging set-up supports it (responder-licence trigger); per `35_integration_resolutions.md` R-163. Contact on leave: deputy named. AI assistance (if any) is labelled as AI and offers a person at every step (E-53 precedent; Mercor's AI support reply email, `mercor/80`, is the pattern to label clearly).

**Patterns.** Labelbox/Alignerr use a floating Intercom bubble on every screen (`alignerr/05`, `06`, `65`); we use a named team page plus contextual entry points, no floating bubble over content.

**Differentiators.** Named contacts and SLAs (P2 "who decided" logic applied to service).

**Mobile.** Full support; call booking.

**Accessibility.** Form errors inline; SLA text not colour-only.

**Instrument.** First response time vs SLA; tickets per project by category; repeat contacts.

**Open questions.** Shared Slack/Teams channels: offer by default for MVP labs? They increase speed but move recipe discussions into a third-party tool (G2); recommendation: opt-in, with a warning about where content lives.

---

## L-26 Diligence pack

| | |
|---|---|
| **Route** | `/diligence` |
| **Audience** | Lab procurement, legal, vendor-risk, enterprise compliance |
| **Priority** | v1 (MVP: delivered as a document set by the account team) |
| **Entry** | Trust nav group; M-31 / M-32 "For customers: diligence pack"; account lead link |
| **Exits** | Downloads; "Request a document"; "Book a diligence call"; L-20, L-18 |

**Goal.** Answer the two gate questions (neutrality and security) and the labour/provenance questions in one place, with documents, not assurances. VL G1 is explicit that buyers judge neutrality by cap table and governance, and that a contractual promise does not settle it. **Primary action:** "Download diligence pack".

**Layout.**
1. **Checklist header.** The questions procurement asks, each answered with a status and a document: Ownership and control · Governance (board composition, observer rights) · Exclusivity policy · Security attestations · Data segregation and no-resale · Subprocessors · Insurance · Worker classification (C20 opinion summary per jurisdiction) · Practitioner agreement (C19, public) · IP warranties and provenance controls · Authenticity policy · EU AI Act support (dataset documentation, L-16) · Open Ledger (latest quarter, M-20) · Litigation disclosure (honest and current).
2. **Ownership card.** Cap-table summary: share held by founders/employees, financial investors, and "AI labs and hyperscalers: 0% equity, no board seats" (gated by C16, live data). Date of last change and a subscribe-to-changes option, because a future investment is exactly the event that triggered the Scale exodus [VL G1].
3. **Document library.** Each document: version, date, access (download / request under NDA / available on call), owner.
4. **Requests.** Track document requests and questionnaire uploads (the lab's own security questionnaire: upload, we return answered with links to evidence).

**States.** Document pending (e.g. classification opinion for a new jurisdiction): shown with expected date. Ownership change: banner on this page and notification to all org admins.

**Patterns.** Labelbox About fact strip and trust stack (`labelbox.md` best 8, 9); Mercor's security objection headline (`mercor_core_1.md §7`). **Different:** a live, versioned diligence room inside the product, with ownership change alerts. No competitor in the set exposes ownership to customers in-product.

**Differentiators.** C16 (independence by ownership, L4), C19, C20, C6, C22.

**Mobile.** Checklist and downloads.

**Accessibility.** Documents as tagged PDFs; checklist as a list with statuses.

**Instrument.** Pack downloads; questionnaires uploaded and turnaround; time from first diligence visit to SOW signature.

**Open questions.** Litigation disclosure scope and wording: Legal. Whether to let prospects (pre-contract, under NDA) access a read-only version via guest link.

---

## Appendix A. Coverage and priority check

| ID | Page | Priority | Lead pattern evidence | Primary action |
|---|---|---|---|---|
| L-01 | Organisation home | MVP | `alignerr/30b`, `30c`; `mercor/85` | Review top decision / Scope a project |
| L-02 | Scoping wizard | MVP | `alignerr/65`, `68`, `69`, `70`; `mercor/31` | Send for scoping review |
| L-03 | SOW and approval | MVP | `mercor/29`, `30`, `32`; avoid `alignerr/16` | Sign |
| L-04 | Project overview | MVP | `alignerr/30`, `34`, `69` | Phase-contextual |
| L-05 | Standards editor | MVP | `alignerr/32`, `66`, `67`; `labelbox.md` best 7 | Publish version (with notice) |
| L-06 | Workflow designer | v1 | `alignerr/64` | Save workflow |
| L-07 | Panel builder | MVP | `alignerr/69`, `70`; `mercor/82` | Confirm panel spec |
| L-08 | Practitioner directory | v1 | `alignerr/71`; `mercor/82` | Use filters in a panel spec |
| L-09 | Practitioner profile | v1 | `alignerr/72`; `mercor/83` | Add to shortlist (contract-gated) |
| L-10 | Pilot / calibration | MVP | `alignerr/69`, `61`; `mercor_content.md` best 2 | Go / Revise / Stop |
| L-11 | Quality dashboard | MVP | `alignerr/60`–`63`; `mercor_core_1.md §9`; `handshake_other.md` | Inspect |
| L-12 | Performance tables | v1 | `alignerr/60` (time columns removed) | Raise with Referee |
| L-13 | Sample inspector | MVP | `mercor_content.md` best 2; `alignerr/34`, `37`–`44` | Raise an issue |
| L-14 | Issues and feedback | v1 | `alignerr/40`–`44`, `48` | New issue / Resolve |
| L-15 | Data deliveries | MVP | none (manifest gap); `mercor/85` table form | Accept delivery |
| L-16 | Delivery datasheet | MVP | `labelbox.md` best 4; `handshake_other.md` best 1, 3 | Download datasheet |
| L-17 | API keys | v1 | `alignerr/04` (one-time secret pattern) | Create key |
| L-18 | Project Ledger | v1 | `handshake_other.md` best 5 | Export project Ledger |
| L-19 | Audit log | MVP | contrast `labelbox.md §8` | Export |
| L-20 | Security and data handling | MVP | `labelbox.md §8`, best 9; `mercor_core_1.md §7` | Download security pack |
| L-21 | Access control | MVP | `mercor/84` (structure only) | Invite / Configure SSO |
| L-22 | Billing | MVP | `mercor/85` | Download invoice |
| L-23 | Ablation results | v2 | `mercor_core_1.md §9`; `labelbox.md` best 5 | Download report |
| L-24 | Model-error findings | v2 | `labelbox.md` best 2 | Commission data |
| L-25 | Support and account team | MVP | contrast `alignerr/05`, `06` Intercom bubble | Message your delivery lead |
| L-26 | Diligence pack | v1 | `labelbox.md` best 8, 9 | Download diligence pack |

Totals: 26 pages; 16 MVP (L-01–05, 07, 10, 11, 13, 15, 16, 19, 20, 21, 22, 25), 8 v1, 2 v2, matching Part 1 §2.8.

## Appendix B. Cross-cutting decisions this part needs from other teams

1. **Classification review (C20) of every lab-facing control.** L-06, L-12, L-14 and L-19 were designed so labs direct work, not people. Legal should confirm before v1.
2. **Pay-share disclosure (L-03, L-18).** Finance: value, band, or Ledger-only.
3. **Expert ceiling methodology (L-02, L-10, L-11).** Research: per-project vs pooled ceilings, and the default statistic per brief type.
4. **Screening data never shown to clients (L-09).** Confirms C15. Sales will be asked for interview videos because competitors offer them (`alignerr/72`, `mercor/83`); the answer is credentials and record, not recordings.
5. **Commitment gating.** Every C# string in this part renders its interim honest state until A-27 marks it live.
