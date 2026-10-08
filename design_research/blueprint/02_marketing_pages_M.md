# [Company] Product Design Blueprint, Part 2: Public marketing site page specs (M-01 to M-44)

*Senior Product Design · 8 October 2026 · Internal working document · Builds on `01_recommendation_and_architecture.md` (page IDs, routes and priorities unchanged)*

**Scope.** All 39 public marketing pages: practitioner side M-01 to M-24 (24 pages) and lab side M-30 to M-44 (15 pages). Templates (M-03, M-05, M-15, M-40, M-42) are specified once, with their variable slots.

**Inputs used.** Part 1 (verdict, sitemap, design direction §3); teardowns `mercor_core_1.md`, `mercor_core_2.md`, `mercor_content.md`, `mercor_work.md`, `handshake_ai.md`, `handshake_other.md`, `alignerr.md`, `labelbox.md`, `outlier.md`; `app_screens/*/_manifest.md` (used for the "show the real screen" devices); `design_tokens/computed_styles.json` (summarised in Part 1 §3.2); public screenshots under `screenshots/<company>/` (key slices viewed: Mercor `/experts`, Labelbox Terra, Alignerr Process, among others); `competitor_research/Positioning and messaging playbook.md` [PB]; `analysis/voice_experts.md` [VE]; `analysis/voice_labs.md` [VL].

**Citation convention.** Same as Part 1. `mercor_core_1.md §10` = teardown file and section. `screenshots/mercor/www_mercor_com_experts__desktop.jpg` = public capture. `app_screens/mercor/31_…` = logged-in image. C# = Commitment Register item [PB §3.4]. E#/L#/M#/P#/S# = owned line numbers [PB §7.2].

**Ground rules repeated (they bind every block below).**
1. We adopt **patterns and layouts only**. No competitor copy, programme names, illustration styles, logos or trade dress. Placeholder copy below is *direction*, written in our lexicon; final copy is owned by Brand and linted against [PB §5.2].
2. **Banned in all strings** (marketing and UI): contributor, tasker, labeler, annotator, fellow/fellowship, elite, top X%, "up to $X", gig, side hustle, extra cash, offboard, deactivate, "final decision", "no appeal", "transparent" (adjective), "millions of experts", data factory/foundry, "shape the future of AI" as a lead, "no experience needed". In practitioner copy also avoid: hiring, promotion, performance review, dismissal, severance, our team / our people / work for us (counsel flag, [PB §10.2]).
3. **Commitment gating.** Every line that states a commitment carries a `gated: C#` annotation. Until the Commitment Register (A-27) marks that commitment live, the CMS serves the **pre-live variant** written for each block below (usually "what we will publish / how it will work, and when"). Designers wireframe both variants.
4. **Every number is a Ledger figure** (Part 1 §3.3): value, unit, definition popover, as-of date, n where relevant, link to M-21. No number is typed into page copy.

---

## 0. Shared conventions for all M-pages

### 0.1 Global chrome

**Header (all M-pages except M-43's focus mode).**
- 64px bar on `paper` (light mood) or `paper`-dark (lab mood). Sticky after 120px scroll, with a solid background (no translucent header that overlaps content, the failure in `alignerr.md §5`, `§10` AR/ES/IT/ZH captures).
- Left: [Company] wordmark (placeholder) → `/`.
- Centre, desktop: **audience fork as a two-segment control** "Practitioners | AI labs" (the selected segment persists per session, `localStorage` with a try/catch fallback). The segment swaps the nav items beside it:
  - Practitioners: Open briefs · How it works · Good Standing · Pay · Ledger · Help
  - AI labs: Services ▾ (Evaluations, Expert data, Environments) · Quality · Trust · Network · Research · Cases
- Right: "Sign in" (text link to S-01) + **one** solid `action` button whose label is fixed per audience: Practitioners → **"Join a panel"** (→ M-04 with the panel-picker open, or M-19 when the visitor's field has no open briefs); AI labs → **"Scope a project"** (→ M-43). On a brief listing (M-05) the header button becomes **"Apply"**. No page invents another verb (fixes CTA drift: `mercor_core_1.md §12.4` #3; `handshake_ai.md §12.4` #8; `labelbox.md` worst 8).
- Mobile: wordmark + audience switch (compact two-letter-free segmented control, full labels, 13px/500) + hamburger. The menu sheet lists the current audience's items, then "Switch to AI labs" / "Switch to practitioners", then Sign in.

**Footer (all M-pages).**
- Four columns: Practitioners (Open briefs, Fields, How it works, Good Standing, Pay sheet, Work log policy, Agreement, Can I work from…?, Help) · AI labs (Services, Referee Standard, Trust centre, Network, Cases, Research, Scope a project) · The Ledger (Latest report, Metric definitions, Method, Download CSV) · Company (About and independence, Press, Careers, Status, Legal hub).
- A **Ledger strip** above the columns: three Ledger figures (LG-ACTIVE, LG-PAY-MED, LG-ONTIME) with as-of date and "See the full Ledger" (pre-live: "First Open Ledger publishes [quarter]. What it will contain →" to M-20 interim).
- Legal row: Terms · Privacy · Practitioner agreement · Cookies (preferences) · Accessibility · Subprocessors · © · registered entity name (one name everywhere; contrast `outlier.md §5` entity drift).
- Mobile: columns become accordions (pattern from `handshake_ai.md §1` mobile footer), Ledger strip stays open.
- No oversized wordmark, no social-icon wall. Social links are a single text row.

**Cookie consent.** Compact bottom bar, max 72px desktop / 30% of viewport mobile, equal-weight "Accept" and "Reject", "Choose" link. It **never covers the hero CTA** (the hero CTA sits above the 70% line on 390×844) and never renders as a full sheet on first view (failure in `mercor_core_1.md §12.4` #4, `outlier.md` caveats).

### 0.2 Shared components used on M-pages (defined once)

| Component | Anatomy | States | Used on |
|---|---|---|---|
| **Ledger figure** | Value (Source Serif 4 at display sizes, JetBrains Mono in tables) + unit + label + ⓘ definition popover + "as of DD Mon YYYY" + n (when a rate) + link to M-21 | loading (skeleton bar the width of the value, label visible); live; **pre-live** ("Publishing [quarter]" with the definition still shown); stale (> 120 days: amber `notice` tag "Older than one quarter"); error ("Figure unavailable. See the last published Ledger") | Everywhere |
| **Terms chip row** | Chips: Notice N days · Rate Lock · Paid qualification · Work log: output only · Client: [sector] · (optional) Protected Assignment | Each chip has a tooltip with the definition and a link to its policy page. If a term is absent for an engagement the chip renders in `notice` style ("Notice: 7 days (shorter than standard)") rather than disappearing | M-02, M-03, M-04, M-05, M-06 |
| **Brief card** | Title (2 lines max, no truncation of specialist terms) · rate + unit (line 2) · Terms chip row (max 3 chips + "+2") · field tag · hours/week · length · eligibility (countries, visa) · posted date + status ("Open · 12 places" / "Closing 14 Oct") | default, hover, visited, "already qualified" (signed-in only), closed (greyed, kept 30 days for SEO with "Closed" pill and "Similar open briefs"), skeleton | M-01, M-02, M-03, M-04, M-15, M-22 |
| **Standing timeline** | Horizontal 4-stop track: Notice → Reasons → Review → Paid in full, each stop with icon glyph, one-line rule, SLA value (Ledger-fed where it is a measured figure) | static; interactive (each stop expands below); vertical on mobile | M-01, M-02, M-07, M-16 |
| **Step rail (marketing version)** | Numbered steps; each row shows step name · what you do · est. time · **paid / unpaid** · third party involved (named) · real-screen thumbnail | collapsed / expanded; conditional step shown as "Only if the brief requires it" inside the numbering, never outside it | M-02, M-05, M-06 |
| **Real-screen frame** | A rendered (coded) mock of the actual product page at reduced scale, with a caption naming the screen and its ID ("Your application status page, E-05") | Static SSR image fallback with alt text describing the screen; coded version enhances; no autoplay | M-02, M-06, M-07, M-09, M-10 |
| **Evidence card** (marketing variant) | Reason · evidence excerpt · standard clause · decided by (role, level) · "Ask for a review" | illustrative only on marketing; labelled "Example" | M-07, M-08, M-33 |
| **Section header** | Small-caps eyebrow (13px, +4% tracking, `ink-700`) → H2 (Source Serif 4, 38/30) → one-line lede (18px) | — | All |
| **Closing CTA band** | H2 restating the page promise + the audience's single CTA + one secondary text link | — | Every page (fixes hero-only CTAs, `mercor_core_2.md` worst 8) |
| **FAQ block** | Grouped accordion; one icon style (chevron down, rotates); first item open; deep-link anchor per question; "Still unsure? Ask a person" link with stated human SLA | collapsed, expanded, deep-linked (auto-open + scroll), search empty state | Most pages |
| **Honest empty state** | "No open briefs in [field] this week. Expected next: week of DD Mon." + LG-WAIT figure + "Get notified" | — | M-03, M-04 |

### 0.3 Layout and type defaults
- 12-column grid, max content 1200, gutters 24 desktop / 16 mobile; section gaps 96 desktop / 64 mobile (Part 1 §3.3).
- Light "paper" mood for M-01 to M-19, M-22, M-24. Dark "lab" mood for M-20, M-21, M-41, M-42 and as the default for the lab-side pages M-30 to M-44 except forms (M-43, M-44 use paper for form legibility). M-23 Press uses paper.
- H1 Source Serif 4 600 at 60/48 (desktop) and 38/32 (mobile). Body Public Sans 18 on marketing, 16 minimum anywhere. Meta never below 12/500 `ink-700`.
- Buttons rectangular (6px radius), one solid `action` button per viewport. Secondary = outline. Tertiary = text link with arrow.
- Imagery: documentary practitioner portraits (consented, named) with the navy/paper duotone; coded product frames; no 3D, glass, isometric, aura gradients, doodles (Part 1 §3.4).

### 0.4 States every page must specify (baseline, not repeated per page)
- **No-JS / slow-JS:** all copy, figures (last cached value + as-of), lists and steps are server-rendered. Motion and interactive enhancements only. Tested with JS off and a 3G profile (P7).
- **Ledger service down:** figures render the last published snapshot from the static build with its as-of date; if none exists, the pre-live state. Never an empty box, never a spinner that never resolves.
- **Commitment not yet live:** pre-live copy variant (§0 rule 3).
- **Locale:** v1 ships English only. If a locale ships later, the decision path (hero, briefs, pay, steps, FAQ) is translated first, glossary-locked brand terms (never translate Practitioner, Referee, Good Standing, Open Ledger as free words), and a visible locale switcher in the footer (lessons from `alignerr.md §10`).
- **404 inside a template** (retired field, closed brief, retired case): 301 to a stub that explains the change and links to the successor (contrast silent aliasing, `mercor_content.md §2`).

### 0.5 Instrumentation baseline (all pages)
*Replaced by the architecture's analytics taxonomy (`docs/architecture/34_data_lifecycle_analytics.md` §7.3–§7.4; `35_integration_resolutions.md` R-128, R-164; ADR-0008). The registered event list there is binding; the earlier list here asked for events the architecture refuses.*
- Event names are `marketing.<page_or_component>.<past_tense_verb>` with `page_id` (for example `marketing.cta.clicked`, `marketing.ledger_figure.opened`, `marketing.faq.opened`, `marketing.faq_search.performed`).
- Marketing pages use cookieless Cloudflare Web Analytics for page views (no banner). Registered marketing events are forwarded `aggregate_only` (no cookie, no ID); person-level events only after consent through S-17's single consent store.
- **Not collected:** scroll depth, search query text (search reports result-count and query-length buckets only; zero-result terms go to the content team's search-miss counter, not analytics), per-answer timing, shortcut or key telemetry. Domain facts are measured from the database through the Open Ledger, not from page events.
- Core Web Vitals per template and JS-error rate come from Cloudflare Web Analytics and Sentry, not from per-person events.
- No session replay on any page (consistent with C9's stance, and with how we ask practitioners to trust us).

### 0.6 Ledger metric IDs referenced below
(Definitions live in A-26 and render on M-21. Names here are working IDs.)

| ID | Metric (C6) |
|---|---|
| LG-ACTIVE | Practitioners paid in the last 30 days (the one network number) |
| LG-OFFERED | Share of active practitioners offered work in the week / quarter |
| LG-HRS-MED | Median paid hours per active practitioner per week |
| LG-PAY-MED | Median realised hourly pay, including all required time (by field where n ≥ 30) |
| LG-PAY-RANGE | Interquartile range of realised hourly pay, by field |
| LG-TTFE | Median days from application to first paid engagement |
| LG-WAIT | Expected wait to first brief, per panel (C7 forecast, not a measured figure; labelled "forecast") |
| LG-ONTIME | Share of pay runs paid on the published date |
| LG-LATE-COMP | Late-payment compensation paid (count, amount) |
| LG-QUAL-PAID | Share of required qualification / training / calibration hours paid (target 100%) |
| LG-EST-ACT | Median actual time ÷ estimated time on required steps |
| LG-NOTICE | Notice-period compliance (share of ended engagements with full notice or wind-down pay) |
| LG-REMOVALS | Account restrictions and removals (count, rate) |
| LG-APPEALS | Reviews requested, decided within SLA, and reversal rate |
| LG-RATE-CHG | Mid-engagement rate reductions (target 0) |
| LG-IAA | Project-level inter-rater agreement (κ), median and distribution, vs expert ceiling |
| LG-GOLD | Gold-set accuracy, median by project |
| LG-REF-REV | Referee review challenge rate and reversal rate (C10) |
| LG-SECTOR | Share of engagements with client sector disclosed at start (C13) |
| LG-CRED-VER | Share of listed credentials verified against a primary record (C16) |

---
# Part A. Practitioner side (M-01 to M-24)

## M-01 Home (audience fork)

| | |
|---|---|
| **Route** | `/` |
| **Audience** | Everyone: practitioners, lab buyers, press, sceptics |
| **Priority** | MVP (design order #11, after the product surfaces it shows) |
| **Mood** | Paper (light). The lab proof module below the fork switches to the lab mood inside its own panel |
| **Entry points** | Direct, brand search, press links, social, footer logo from any page |
| **Exits** | Practitioners → M-02, M-04, M-07, M-20. Labs → M-30, M-43, M-32. Press → M-23, M-20 |
| **Primary action** | Depends on the selected segment: "Join a panel" (practitioners, default) or "Scope a project" (labs) |

**Goal.** In one screen, tell a visitor what [Company] is (verified expert judgment, on professional terms, measured in public), let them self-route by audience, and show one hard proof that is not a network-size boast: a Ledger figure. Success = a visitor reaches their audience hub or the Ledger within one click.

**Layout (desktop, 1440, 12-col, top to bottom).**
1. **Header** (§0.1).
2. **Hero, text-first, cols 1–7.** No art in the hero.
   - Eyebrow (small caps): "Expert judgment for AI, on professional terms".
   - H1 (Source Serif 4, 60, 2 lines). Direction: the core idea [PB §1.2] compressed. Working options from the tagline set, e.g. "Judgment, held to a standard." Must not open with "Expert judgment" as the H1 head phrase (competitor signature, [PB §1.2]).
   - Lede (18, 2–3 lines): one sentence for each side, e.g. "Verified for the labs that depend on it. Paid and protected for the practitioners who supply it. Measured in numbers anyone can check." (boilerplate [PB §2.6], gated: C1–C6, C16).
   - **Audience segmented control** (large, 56px tall, two segments with a one-line sublabel each): "I'm a practitioner — find briefs in my field" | "I work at an AI lab — scope a project". Pattern: Labelbox hero fork (`labelbox.md §1`, best 1; `screenshots/alignerr/labelbox_com__desktop.jpg`). Selecting a segment swaps block 3 below and the header CTA, without a page load (`aria-controls` region). Default: practitioner (supply-side traffic dominates); if the visitor arrived from a lab-side URL or `?for=labs`, default to labs.
3. **Right column (cols 9–12): the "proof card"** that sits beside the hero. Three Ledger figures stacked, separated by hairlines, each with its definition visible as a one-line caption (not only in a popover):
   - Practitioner segment: LG-ACTIVE ("practitioners paid in the last 30 days"), LG-PAY-MED ("median realised hourly pay, all required time included"), LG-ONTIME ("pay runs on the published date").
   - Lab segment: LG-IAA (median κ across projects vs the expert ceiling), LG-CRED-VER, and an ownership fact ("No lab or hyperscaler holds equity", gated: C16).
   - Footer of the card: "As of DD Mon YYYY · Method →" to M-21.
   - **Pre-live state:** the card becomes "What we will publish" with the four headline metric names and the first publication date, plus "Hold us to it." (direction from [PB §8.4] "What do people actually earn?"). This replaces a vanity stat-pill bar (contrast `mercor_core_1.md §10` stat pill-bar; `alignerr.md §1` stat pills; `handshake_ai.md §1` proof chip). We keep the *position* (proof before the fold) and change the *content* (realised, defined, dated).
4. **Segment panel (full width, swaps with the fork).**
   - **Practitioner panel:**
     - Left (cols 1–5): "What you can count on" as the **Standing timeline** (Notice → Reasons → Review → Paid in full) with one line each (E4, E6, E8 direction; gated: C2, C4, C5). Link "How Good Standing works" → M-07.
     - Right (cols 7–12): **"Open now"**: 3 live brief cards (server-rendered, freshest first within the visitor's inferred field if a field cookie exists, otherwise a mix across 3 fields) plus a ghost 4th card "See all N open briefs →" occupying a grid cell (pattern: `handshake_ai.md §1` "View all" card; `mercor_core_1.md §1` latest-roles ticker, but static, not a pager). If fewer than 3 briefs are open, show what exists plus the honest empty state for the rest.
   - **Lab panel (lab mood inset, 12px radius):**
     - Left: three gate statements in buyer order (Pillar 5 → 1 → 4, [PB §1.3]): "Independent by ownership" (L4, gated: C16) · "Every score comes with its agreement rate" (L3, gated: C16) · "Credentials checked against the record" (L7, gated: C16). Each links to M-31, M-33, M-37.
     - Right: a coded **rubric-and-agreement frame**: one sample item, three Referee verdicts, the κ for that item set and the clause cited (real-screen frame of L-13 Sample inspector). Pattern: Labelbox rubric visual (`labelbox.md §18`, best 7) and Mercor master-detail sample task (`mercor_content.md §4`).
5. **"Why this work, why now" (both audiences, short).** Two-column text band, cols 2–11: left a 3-sentence version of the narrative "Answers are abundant. Trustworthy verdicts are scarce." (L12/P1, usable now); right three citations as small reference cards (PP1, PP4, PP6 with source and year, [PB §3.3]). This is Pillar 1, deliberately placed *after* the terms block for practitioners (weighting rule, [PB §1.3]).
6. **"Judge us by how we treat people when the work ends."** (M3, usable now as belief). A single row of four link tiles into the commitment pages: Good Standing (M-07) · Pay sheet (M-10) · Work log policy (M-11) · The full agreement (M-12). Each tile shows its commitment name, one line, and "Live" / "Launching [date]" status pulled from A-27 (so the page never claims a commitment that is not live).
7. **Open Ledger teaser (lab mood band, full bleed).** Eyebrow "The Open Ledger" → H2 "We publish the numbers this industry doesn't." (M1, gated: C6) → a 4-up of Ledger figures (LG-OFFERED, LG-HRS-MED, LG-NOTICE, LG-APPEALS) → "Read the latest Ledger" → M-20.
8. **Practitioner voices (only once M-14 exists, v1).** Two named story cards (portrait, name, field, one line on what the work made possible, "includes a hard week" tag where applicable) → M-14. MVP: section omitted rather than filled with placeholders (avoid the faceless-quote failure, `mercor_core_2.md §A` issue 4).
9. **Closing CTA band** (two equal cards, pattern from `labelbox.md §1` dual closing CTA): "For practitioners: Join a panel" | "For AI labs: Scope a project".
10. **Footer** (§0.1).

**Components and states.**
- Segmented control: default, hover, focus, selected; keyboard arrows switch segments; selection announced via live region ("Showing practitioner view").
- Proof card: live / pre-live / stale / error per Ledger figure rules.
- Brief cards: skeleton (3 grey cards with real title widths), loaded, fewer-than-3, zero (honest empty state with next expected date per field).
- Commitment tiles: Live (standing-green dot + "Live since DD Mon") / Launching (notice-amber dot + date) / Not scheduled (tile hidden).
- Edge: visitor from an embargoed country (IP hint) → no blocking; a quiet inline note under the brief cards "Check where we can engage practitioners" → M-13. We never geo-block marketing content.

**Competitor patterns combined, and why.**
- Text-only hero + audience router from Mercor (`mercor_core_1.md §1`, best 1) for instant self-routing, but implemented as Labelbox's tactile segmented fork (`labelbox.md §1`) because it also swaps the proof below; Mercor's router list cannot carry proof.
- Live briefs in the fold from Handshake (`handshake_ai.md §1`, best 2) because concrete inventory converts better than claims; we add terms chips and freshness, which their cards lack.
- Dual closing CTA from Labelbox (`labelbox.md §1`).
- **Deliberately different:** no stat pills of network size, payouts-per-day or "average contracted rate" (those are the drift-prone numbers in `mercor_core_2.md` worst 1, `alignerr.md` worst 2, `outlier.md §6.4` #1). No video band (Mercor's broken player, `mercor_core_1.md §1`). No logo wall or uncaptioned university wall (`alignerr.md §1`). No press tiles on the home page in MVP (we have no earned press yet; empty proof is worse than none).

**Differentiators surfaced (as commitments).** Good Standing timeline (C2, C4, C5); realised pay median (C6); one defined network number (C6); independence statement (C16); commitment status tiles (the Commitment Register made public).

**Mobile (390).**
- Hero H1 at 38/32 over 3 lines max; lede 16/24; segmented control full width, stacked as two 64px rows (not side by side) so each label stays legible.
- Proof card moves directly under the segmented control and **collapses to one figure** (LG-PAY-MED for practitioners, LG-IAA for labs) with "2 more figures" disclosure (pattern: Mercor stat bar collapsing to its best stat, `mercor_core_1.md §10` mobile).
- Brief cards become a vertical list of 3 (not a carousel), then the "See all" row.
- Standing timeline goes vertical.
- **Sticky bottom CTA bar** after the hero scrolls out: "Join a panel" or "Scope a project" (matches the segment). 56px, safe-area aware, hides when the closing CTA band is in view.

**Accessibility.**
- One H1. Segmented control implemented as a tablist with two tabs and one tabpanel; not a pair of links that look like tabs.
- All figures expose their definition as visible text or `aria-describedby`, not tooltip-only.
- Colour is never the only status signal on commitment tiles (dot + word).
- Reduced motion: the segment swap is an instant cross-fade at 0ms.

**Instrumentation.** Segment selection rate and which segment converts; proof-card definition opens per metric; brief-card CTR by position; commitment-tile clicks (which promise draws attention); Ledger teaser click-through; share of sessions that reach M-07 within the visit (a leading indicator that the due-process message lands).

**Open questions.**
1. Default segment: practitioner for all, or inferred from referrer and UTM? Proposal: infer, fall back to practitioner.
2. Which three practitioner figures, if one is unflattering at launch (for example LG-OFFERED in a quarter of thin demand)? Proposal: the set is fixed by policy, not chosen per quarter; the page shows whatever is true (E13 "We'd rather tell you there's less work than pretend there's more", paired with LG-OFFERED per [PB §7.4]).
3. Do we show lab-side κ on the home page before we have ≥ 3 projects? Proposal: no; pre-live state until n ≥ 3 projects.

---

## M-02 For practitioners (hub)

| | |
|---|---|
| **Route** | `/practitioners` |
| **Audience** | Practising professionals (physicians, lawyers, engineers, scientists, linguists, finance), advanced students only where a panel's bar allows |
| **Priority** | MVP (design order #9) |
| **Mood** | Paper |
| **Entry points** | M-01 practitioner segment; paid and organic search ("AI training work for [profession]"); referral links (via M-18); footer; M-03 breadcrumb |
| **Exits** | M-03 field pages, M-04 board, M-05 listing → E-01 apply; M-07, M-10, M-11, M-12 for diligence; M-19 notify |
| **Primary action** | "Join a panel" (opens the field picker → M-03 for that field, or straight to M-04 filtered) |

**Goal.** Persuade a sceptical professional that this is professional work on professional terms, in the playbook's lead order: fair endings (Good Standing) → respect for expertise (peer review) → career value (Practice Record) → status (levels) → pay mechanics → mission last [PB §1.3]. Then hand them a concrete brief in their field.

**Layout (desktop, top to bottom).**
1. **Header.**
2. **Hero (split, cols 1–6 text / cols 8–12 live briefs).**
   - Eyebrow: "For practitioners".
   - H1 direction: E1 "Your judgment is the work. We treat it that way from your first assessment to your last day." shortened to two lines (gated: C1, C4). Subline E10 ("Good standing means something here…") per [PB §7.3] landing-page pairing.
   - Primary "Join a panel" + secondary text link "See open briefs (N)" with the live count as a Ledger-style figure (pattern: Mercor CTA with live count badge, `mercor_core_1.md §10`, best 3; ours is a text count, not a badge).
   - Microline under the CTAs: "Every required step is paid. Read the full agreement before you apply." with links (gated: C1, C19).
   - **Right: "Open in your field" panel**: a field selector (combobox, defaults to "All fields") above 3 brief cards. Choosing a field re-queries server-side and updates the URL (`?field=medicine`) so the state is shareable and crawlable. Pattern: Handshake briefs in the hero fold (`handshake_ai.md §1`), Alignerr domain tabs over job cards (`alignerr.md §1`, best 3). Difference: a combobox for 12+ fields instead of 4 tabs, and Terms chips on every card.
3. **"What you can count on" (Good Standing, the lead message).**
   - Section header: eyebrow "Good Standing" → H2 direction E6 "No one leaves an engagement in silence." (gated: C4).
   - **Standing timeline**, interactive: four stops, each expanding to a two-sentence rule, the SLA, and the Ledger figure that proves it (Notice → LG-NOTICE; Reasons and Review → LG-APPEALS; Paid in full → LG-ONTIME and "accepted work never clawed back", E8).
   - Right rail (cols 9–12): a **real-screen frame of E-40 "Engagement ending notice"**: end date, notice days, wind-down pay amount, reason category, named contact. Caption: "This is the screen you would see. Every ending looks like this." The point (Part 1 §4 logic) is that the promise and the product look identical.
   - Link "Read how Good Standing works" → M-07.
4. **"Reviewed by peers who know your field" (respect).**
   - H2 direction E11 "Reviewed by a peer, not a quota." (gated: C10).
   - Two columns: left, three short statements (Referees are qualified in the field they review; every review shows its evidence; you can challenge any review and a second Referee reads it, E12). Right, the **marketing Evidence card** (labelled "Example"): a verdict, the Referee's verdict, the standard clause applied, "Challenge this review". Pattern: Labelbox review issue thread (`app_screens/alignerr/43_review_issue_reply_thread.png`) restyled; Mercor QA score card (`app_screens/mercor/66_qa_review_score_breakdown.jpg`) for the score layout.
5. **"Leave with a record of your work" (career value).**
   - H2 direction E22 (gated: C11).
   - A **Practice Record specimen** (real-screen frame of the public record `/r/:handle`, with a fictional, clearly labelled specimen practitioner): engagement entries with NDA-safe descriptions, level, review outcomes, brass seal, verify code. Link → M-09.
   - Three bullet facts: what it records, what NDAs allow, how a third party verifies it.
6. **"Levels with pay at every step" (status).**
   - Horizontal ladder: Practitioner → Senior Practitioner → Referee → Standards Author → Panel Lead. Each rung: one-line criterion and the pay step as a Ledger-fed figure or "published on the Pay sheet" link (E25, gated: C18; counsel review per [PB §7.2] E25 note). Link → M-08 (v1; until then the ladder links to the Pay sheet section on levels).
7. **"How you get to your first paid brief" (process).**
   - **Step rail with synced real screen**, the Mercor how-it-works device (`mercor_core_1.md §10`, best 4) using our own screens: left, 5 steps (Start an application · Profile and credentials · Paid qualification · Offer and agreement · First brief), each with est. time, **paid/unpaid**, and named third parties (ID vendor, payout rail). Right, the frame changes per step (E-05 status, E-07 credential verification, E-12 paid qualification with the Work log running, E-17 offer, W-01 workspace).
   - Under the rail: Ledger line "Median time from application to first paid engagement: LG-TTFE" and "Required time we paid for: LG-QUAL-PAID".
   - Link "See every step in detail" → M-06.
8. **"Pay: what people actually earned" (pay mechanics, after the above).**
   - Left: a small **pay-by-field table** (field · median realised hourly · interquartile range · n · as of), 6 rows, fed by LG-PAY-MED / LG-PAY-RANGE, with "All fields →" M-10. No ceilings, no "up to" (E16, gated: C6).
   - Right: three pay facts as list rows: payout schedule (weekly/biweekly, day), rails available by country, late-payment compensation (gated: C5).
9. **"What the work is" (fields and brief types).** A compact 4-verb taxonomy adapted from Mercor's Evaluate/Create/Test/Review (`mercor_core_1.md §11`, best 6) but in our vocabulary: **Judge** (compare and rank model answers), **Author** (write reference verdicts and prompts), **Set the standard** (write and refine standards and rubrics), **Referee** (review peers). Each with one example brief title per field and a link to M-03 field pages. Under it, a field grid of 12 tiles (Medicine, Law, Finance, Software, Sciences, Languages, …) each showing open-brief count and median pay figure.
10. **Mission, last and short.** One paragraph: P2 direction ("Every model is optimised against a standard. Practitioners help check that the standard is right.") with S2 honesty ("We won't tell you this work replaces lost jobs.") placed next to E31 ("When it isn't steady, we'll tell you so") per backfire watch-list [PB §7.4]. No "shape the future of AI" phrasing.
11. **FAQ teaser** (6 questions tuned to first-visit objections, pattern `handshake_ai.md` best 7): Is every step paid? What happens if an engagement ends early? Who reviews my work? Will a person decide my application? Do you record my screen? Can I see the contract first? → "All questions" M-16.
12. **Closing CTA band**: "Join a panel in your field" + field combobox inline + button; secondary "Get notified when your field opens" → M-19.

**Components and states.**
- Field combobox: type-ahead over fields and sub-specialties ("oncology" resolves to Medicine › Oncology); empty result → "We don't run a panel for that yet. Tell us your field" (captures demand, routes to M-19 with free-text field).
- Brief cards in hero: loading skeleton, populated, 1–2 only (fill with "Expected next in [field]" card), zero (honest empty state).
- Step rail: each step's frame lazy-loads as a static image first; coded frame is enhancement.
- Pay table: rows with n < 30 show "Not enough data yet (n = 12)" instead of a median (P3).
- Pre-live: sections 3, 4, 5, 6 show "How it will work" variants with the launch date per commitment; section 8 shows the published Pay sheet method (M-10) without medians.

**Competitor patterns combined, and why.**
- Mercor `/experts` structure (`mercor_core_1.md §10`): hero with live roles, step accordion with synced product mock, FAQ with a support contact. It is the best-converting expert hub in the set (Clarity 5).
- Handshake's briefs-in-fold and mobile adaptation (`handshake_ai.md §1`).
- Alignerr's annotated task illustration showing what the work is (`alignerr.md §2`, best 7) informs block 9.
- **Deliberately different:** order of argument (terms, respect, record, levels, then pay; Mercor and Handshake lead with "get paid" in the H1); no illustrated benefit cards ("work remotely / earn competitively"), which carry no information and cost a screen each on mobile (`mercor_core_1.md §10` mobile); no initials avatar stacks or "N hired recently" (`mercor_work.md §8.4` #8); one CTA verb.

**Differentiators surfaced.** Good Standing (C2, C4, C5), Peer Review (C10), Practice Record (C11), Levels with Pay (C18), Whole-Time Pay (C1), realised pay medians (C6), Plain Contract (C19), Output-only Work log (C9) in the FAQ teaser.

**Mobile.**
- Hero: H1, subline, CTA, then the field combobox and 2 brief cards (third behind "See all").
- Standing timeline vertical; the E-40 frame moves below it at full width, cropped to the facts block (re-cropped, not shrunk; pattern from Mercor mock re-cropping, `mercor_core_1.md §7` mobile).
- Step rail: accordion with the active step's frame inline under it (as Mercor mobile does).
- Pay table becomes stacked rows (field name, then median and range on one line).
- Sticky "Join a panel" bar after the hero.
- Target length ≤ 12 screens at 390×844 (competitor hubs run 15–29).

**Accessibility.** Step rail as a disclosure list (not a carousel); each frame has a text alternative listing the fields shown. Pay table is a real `<table>` with headers and caption including the as-of date. Ladder rungs are an ordered list.

**Instrumentation.** Field combobox usage and unmatched queries (demand signal for C7 panel planning); section-view for blocks 3–6 (did they read the terms before pay?); step-rail step opens; pay-table "All fields" click; CTA by position; conversion to E-01 start within session, by entry field.

**Open questions.**
1. Student panels: does M-02 speak to advanced students at all? [PB §7.4] says use "practitioner" only where the bar is current practice. Proposal: a single line under the field grid, "Some panels admit advanced graduate students; each brief states its bar", linking to filtered M-04.
2. Do we show LG-TTFE before we have a full quarter? Proposal: no, pre-live state.
3. Level pay steps: published as absolute amounts or as percentages over base? Needs Finance and counsel (C18).

---
## M-03 Field landing (template)

| | |
|---|---|
| **Route** | `/practitioners/fields/:field` (MVP: medicine, law, software; v1: finance, sciences, languages, plus others as panels open) |
| **Audience** | Professionals searching by profession ("AI training work for physicians", "legal AI evaluation contract") |
| **Priority** | MVP (3 fields), v1 (all) |
| **Mood** | Paper, with one dark "how your field's judgment is used" band |
| **Entry points** | Organic search (primary SEO surface after M-05); M-02 field grid; M-04 field filter "About this panel"; M-14 story chips |
| **Exits** | M-05 listings (per card), M-04 filtered, M-19 notify (if no open briefs), M-10 pay by field |
| **Primary action** | "Apply" on a brief card, or "Join the [field] panel" when the field has open briefs but the visitor has not chosen one. "Get notified" replaces both when the panel is closed |

**Goal.** Make a specialist feel the page was written by someone in their field, prove that the work uses their judgment specifically, and show the real state of the panel (open briefs, realised pay, expected wait) without inflation.

**Template slots (CMS fields).** `field_name`, `field_voice_lede` (written with a practitioner of the field), `subspecialties[]` (each: name, 2-line description of how that judgment is used, tag list linking to filtered M-04), `example_brief` (task preview with Why/How), `field_referee` (named, consented, credential), `panel_bar` (the actual qualification bar: e.g. "Board-certified or licensed, practising within the last 3 years"), `credential_checks[]` (which primary registries we check), `faq[]`, `hero_image` (documentary photograph of a real practitioner at work, consented, duotone).

**Layout (desktop).**
1. **Header.**
2. **Breadcrumb**: Practitioners › Fields › Medicine.
3. **Hero (split).**
   - Left (cols 1–7): eyebrow "Medicine panel"; H1 that names the profession plainly ("AI evaluation work for practising clinicians"); **profession-voiced lede** (3 lines, in the field's own vocabulary; pattern `mercor_core_1.md §11` and `mercor_core_2.md §A`, best 1). Then the **panel bar** as a bordered fact line ("Who this panel is for: licensed physicians, practising within 3 years. We verify licences against [registry]."), then CTAs.
   - Right (cols 9–12): **Panel status card**: state pill (Open · N briefs / Closed · next intake [date]); Ledger figures for the field: LG-PAY-MED with LG-PAY-RANGE (n), LG-HRS-MED, LG-WAIT (labelled "forecast"); "Field Referee: Dr [Name], [credential]" with a small portrait. When the panel is closed this card leads with "No open briefs in Medicine this week. Expected next: week of DD Mon." (honest empty state, E13 + LG-OFFERED per [PB §7.4]).
   - Hero image: a documentary photo strip below the hero text (not abstract art; contrast the identical glass art on every Mercor vertical, `mercor_core_2.md §A` issue 5).
4. **Open briefs in this field.** Section header with the count. 2×3 brief cards (SSR), sorted by posted date; "See all N in Medicine" → M-04 `?field=medicine`. Under the grid, the pay sentence above the cards is replaced by the field's Ledger pay line (pattern: pay range in the subhead above roles, `mercor_core_2.md` best 2, but realised medians instead of posted ranges).
5. **"How your field's judgment is used" (dark band, full bleed).** Rows separated by hairlines, one per sub-specialty: title + 2–3 line description on the left; outline tags on the right that **link to filtered M-04** (pattern: Mercor dark capability matrix, `mercor_core_1.md §11` best 5; their tags are dead labels, ours are filters). Tags sentence case, not uppercase tracked micro-type (contrast and legibility).
6. **"What a brief looks like" (task preview).** A coded **example brief** in a real-screen frame of W-01/W-03 for this field (e.g. a clinical case with two model answers and a 5-criterion standard), with **Why** and **How** captions underneath (pattern: Outlier task preview with Why/How, `outlier.md §1`, best 1; `screenshots/outlier/outlier_ai__desktop.jpg`). Static by default; a "Step through" control advances through 3 states (read the case → apply the standard → write the reason). Labelled "Example. Real briefs are under NDA; this one was written for this page by [Field Referee]."
7. **"Who reviews your work"**: the Field Referee profile (portrait, name, credential, years in practice, a two-sentence quote about what a good verdict looks like) plus the rule "Referees are qualified in the field they review" (gated: C10). If no consenting Referee exists yet, the block shows the qualification rule only (no placeholder face).
8. **"How we check credentials in [field]"**: a short table: credential type · registry or primary source · what we store · deletion schedule (gated: C15, C16). Pattern: Labelbox credential mix (`labelbox.md §14`) inverted for the practitioner's point of view: "here is exactly how you will be checked".
9. **Practitioner story chip row** (v1, when M-15 stories exist for the field): up to 3 story cards → M-15.
10. **Field FAQ** (5–7 questions, structured answers; pattern `mercor_core_1.md §11` domain FAQ): "Is this prompt engineering?", "Do I need to stop practising?", "How does malpractice or professional-conduct exposure work?" (field-specific legal note reviewed by counsel), "How many hours a week is typical?" (LG-HRS-MED), "What if there are no briefs when I'm admitted?" (C7).
11. **Closing CTA band**: "Join the Medicine panel" (or "Get notified" when closed) + "Read the full agreement" link.

**Components and states.**
- Panel status card: Open / Limited (≤ 3 briefs) / Closed with forecast / Intake capped ("Panel full for now; we only admit as many practitioners as forecast work supports", gated: C7) with notify CTA.
- Ledger figures with n < 30: "Not enough data yet" message; field pages never fall back to the network median (that would misrepresent a field).
- Sub-specialty tags: active (has open briefs, shows count), inactive (no open briefs, still links to the filtered board, which shows its own empty state).
- Retired field: 301 to M-02 with a banner "We no longer run a [field] panel. Briefs closed on DD Mon."

**Competitor patterns combined, and why.**
- Mercor vertical template backbone (profession-voiced lede, capability band, field FAQ) because it is the strongest "find yourself" pattern (`mercor_core_2.md` best 1).
- Outlier task preview (`outlier.md §1`) because "what will I actually do" is the top unanswered question on vertical pages.
- Named domain credibility from Mercor APEX-1 ("Advised by…", `mercor_content.md §3`) and Handshake's named expert provenance (`handshake_other.md` best 2), applied here as a named Field Referee.
- **Deliberately different:** live state of the panel (open/closed/forecast) instead of a perpetual "apply"; realised pay, not posted ranges (`mercor_core_1.md §11` pay conflicts); no faceless quote cards; no hero-only CTA; briefs server-rendered (the carousel failed on 3 of 4 Mercor verticals, `mercor_core_1.md §11`).

**Differentiators surfaced.** Work-First Intake and expected wait (C7), realised pay by field (C6), Peer Review by a field-qualified Referee (C10), credential checks against primary records and deletion schedule (C15, C16), client sector disclosure on each brief card (C13).

**Mobile.** Hero: H1, lede (clamped at 5 lines with "Read more"), panel bar, CTA, then panel status card as a compact 2×2 of figures. Capability band rows stack title → description → tags (wrapping, 44px tag height). Task preview becomes a vertical 3-step sequence (no horizontal swipe). Sticky CTA bar mirrors the primary action (Apply / Join / Get notified).

**Accessibility.** Tags are links with accessible names ("Show oncology briefs (3 open)"). The example brief frame has a text transcript of the case, the answers and the standard. Portrait alt text names the person and role.

**Instrumentation.** Search landing → apply start rate per field (the template's core KPI); tag clicks per sub-specialty (demand mapping); task-preview step-through completion; notify sign-ups when closed (C7 demand forecast input); FAQ opens per field.

**Open questions.**
1. Who writes the field lede? Proposal: commissioned from the Field Referee, paid, credited.
2. Do we name client sectors per field on this page ("Most Medicine briefs this quarter came from frontier labs and health-system AI teams")? Needs C13 policy and an n threshold.
3. Professional-conduct notes (medicine, law) need per-jurisdiction review; which jurisdictions ship at MVP?

---

## M-04 Open briefs board (public)

| | |
|---|---|
| **Route** | `/briefs` (filters in the query string: `?field=&commitment=&country=&basis=&sort=`) |
| **Audience** | Practitioners browsing; search engines |
| **Priority** | MVP |
| **Mood** | Paper |
| **Entry points** | Header "Open briefs"; M-02/M-03 "See all"; M-01 brief cards; email digests; search |
| **Exits** | M-05 listing (card click); M-19 notify (empty filter); M-13 eligibility (country filter "not eligible"); S-01 sign-in (signed-in twin E-16) |
| **Primary action** | Open a brief (card) → M-05 "Apply". Board-level CTA when nothing matches: "Get notified" |

**Goal.** Let a practitioner find a brief they can actually take (field, eligibility, commitment, pay basis, terms) in under a minute, with every decision fact on the card and no fake urgency. Also tell the truth about volume: "panel opens when work exists" (C7).

**Layout (desktop).**
1. **Header.**
2. **Title row**: H1 "Open briefs" + live count as a figure ("142 open across 9 fields · updated 12 min ago"). Right: "How briefs work" text link → M-06.
3. **Explainer strip** (one line, dismissible per session): "We only open a panel when we have work for it. Every brief shows its notice terms, whether its qualification is paid, and how your work is logged." (E14, gated: C7, C1, C9).
4. **Filter bar (sticky under the header on scroll).**
   - Search input ("Search briefs, fields or skills").
   - Facet buttons with counts: Field (multi-select, grouped by field › sub-specialty) · Commitment (≤ 10 h/wk, 10–20, 20+) · Can I take it from (country combobox: shows only briefs eligible for that country, with a visa/work-authorisation note) · Pay basis (hourly, per brief) · Length (< 4 weeks, 1–3 months, 3+ months) · Terms (Protected Assignment opt-in only; client sector).
   - Sort: Newest (default) · Closing soonest · Highest rate. There is **no "priority" or "trending" sort** (contrast `mercor_work.md §1` default Priority sort surfacing clusters of sensitive roles; `handshake_ai.md §2` emoji "Trending").
   - **Active-filter chips** row under the bar with "Clear all"; result count updates live (missing at Handshake, `handshake_ai.md §2` issues).
5. **Results (list/grid toggle; default grid 3-up at 1440, list for ≥ 1 filter set and on narrow viewports).**
   - **Brief card** (§0.2) content order: title (2 lines) → rate + unit, large → field tag + hours/week + length → **Terms chip row** (notice days, Rate Lock, Paid qualification) → eligibility line ("US, UK, CA · work authorisation required") → footer: posted date ("Posted 3 Oct") and status ("Open · 12 places" / "Closing 14 Oct" / "Limited intake"). No referral bounty on the card. No initials avatars. No "early applicant" badge.
   - Momentum, only computed: "New" if posted < 7 days; "Closing soon" if ≤ 5 days to close. Both rules published in "How briefs work" (P3; contrast `mercor_work.md §8.4` #1).
   - Similar briefs grouped: if a client posts the same brief for several countries, it renders **once** with the countries listed (contrast geo-cloned duplicates, `alignerr.md §4`).
6. **Pagination**: numbered, 24 per page, with "Showing 1–24 of 142"; each page is a crawlable URL. Mobile uses "Load 24 more" that also updates the URL.
7. **Field panel teaser rail** (right column at ≥ 1280px when a single field is filtered): the field's panel status card from M-03 (pay median, hours median, forecast wait, Field Referee), linking to M-03.
8. **No-results state** (honest empty state): "No open briefs match these filters." Then, per filter: "In Medicine, the next briefs are expected the week of 19 Oct (forecast)." CTA "Get notified for Medicine" → M-19; secondary "Remove 'Commitment: 20+'" (one-tap relax suggestions).
9. **Closing band**: "Don't see your field? Tell us what you practise." → M-19 with free-text field.
10. **Footer.**

**Components and states.**
- Loading: SSR first page always; filter changes show skeleton cards over the old results at 50% opacity for ≤ 300ms, then swap. Never a blank grid.
- Error (search service down): keep the last results, banner "Filters are temporarily unavailable. Showing all open briefs, newest first."
- Closed brief (direct URL hit from an old link): listing page handles it (M-05); the board never shows closed briefs except under a "Recently closed (30 days)" toggle, off by default.
- Country filter set to a non-eligible country: board shows 0 results and a callout "We can't engage practitioners in [country] yet. See where we can, or join the waitlist." → M-13.
- Signed-in visitor: S-05 pattern turns cards into the E-16 variant ("Already qualified ✓" ticks and a stated fit reason).

**Competitor patterns combined, and why.**
- Mercor board grammar (`mercor_work.md §1`): pay as line 2 with unit; engagement-type separation (we use the Commitment facet rather than jargon tabs).
- Handshake's search + facets + sort in one bar (`handshake_ai.md §2`), plus the result count and filter chips they lack.
- Alignerr's "Showing 60 of N" count and search tray (`alignerr.md §4`).
- Mercor implication list (`mercor_work.md §8.5`): title, pay, domain/commitment/location chips, posted date, honest momentum.
- **Deliberately different:** Terms chips on every card (P1); one card per brief across countries; computed badges with a published rule; no referral CTA on the board (Mercor's only solid button was "Refer & earn"); SSR everything (Alignerr's 42/60 blank cards).

**Differentiators surfaced.** Work-First Intake (C7) in the strip and empty states; terms on every card (C2, C3, C1, C9); client sector disclosure (C13); country eligibility up front (C17 method link from the rate tooltip: "How this rate is set").

**Mobile.**
- Filter bar collapses to Search + "Filters (2)" button opening a full-height sheet with the facets and a sticky "Show 38 briefs" button.
- Cards in a single column, full width; card height driven by content (no 40% empty space, `mercor_work.md §1`).
- Sort as a select in the sheet.
- No horizontal carousels.

**Accessibility.** Each card is one link with an accessible name built as "[Title], [rate] per hour, [hours] hours a week, notice [N] days, posted [date]"; chips inside are not separate focus stops unless they open a tooltip (then they are buttons with `aria-describedby`). Live region announces result count changes. Sort and filters are reachable before the results in tab order.

**Instrumentation.** Filter usage frequency and combinations; zero-result rate by filter (C7 demand input); card CTR by position and by Terms chip present/absent (tests P1: do terms chips affect click-through?); time to first card click; notify sign-ups from empty states.

**Open questions.**
1. "Highest rate" sort: does it pull attention to pay over terms (P1 tension)? Proposal: keep it, it is the most-requested sort; test whether chips still get read.
2. Do we show the client sector on the card or only on the listing? Proposal: on the card as a Terms chip (C13), sector only.
3. Indexing: should "Limited intake" briefs be indexable? Proposal: yes, with honest status.

---

## M-05 Engagement listing (public, template)

| | |
|---|---|
| **Route** | `/briefs/:slug` |
| **Audience** | Practitioners deciding whether to apply; search engines; people sharing a link |
| **Priority** | MVP (**design order #1**; signed-in twin E-17 Offer is a variant) |
| **Mood** | Paper |
| **Entry points** | M-04 card; M-03 card; search ("[role] AI training contract"); referral and share links; email digest |
| **Exits** | **E-01 start application (inline)**; Save (requires sign-in, S-05 pattern); M-12 agreement; M-11 work-log policy; M-13 eligibility; similar briefs; M-03 field page |
| **Primary action** | **"Apply"** (starts E-01 inline: 3 fields) |

**Goal.** Give a practitioner every fact they need to decide, *above the description*: rate and unit, hours, length, notice days, Rate Lock, whether qualification is paid and for how long, eligibility (country, visa), monitoring policy, client sector, status and posting date. Then show the whole application as a checklist with time and pay per step before they start. Then let them start in three fields.

**Layout (desktop, 1440; main column cols 1–8, sticky right rail cols 9–12).**
1. **Header** (the header button reads "Apply" and scrolls to / focuses the rail form).
2. **Back link + breadcrumb**: "← Open briefs" · Fields › Medicine › Oncology.
3. **Title block (main column).**
   - Status line first (small, above H1): "Open · 12 places · Posted 3 Oct 2026 · Closes 24 Oct" (freshness first; Mercor buried it as the last line of the page, `mercor_work.md §2`).
   - H1: brief title in sentence case, Source Serif 4 38 (never all caps, contrast `handshake_ai.md §3`).
   - One-line summary written to a fixed formula: "[What you'll judge] for [client sector], about [N] hours a week for [length]."
4. **Facts header (full width of the main column, bordered card, the signature component).** Two rows of labelled facts, each with an icon and a definition tooltip:
   - Row 1: **Rate** (large, JetBrains Mono, "$95 per hour", with "How this rate is set" → M-10 C17 method) · **Hours** ("10–15 a week") · **Length** ("About 8 weeks") · **Notice** ("14 days, or wind-down pay") · **Rate Lock** ("This rate cannot go down during the engagement").
   - Row 2: **Qualification** ("Paid: 90 min at $95/hr, actual time paid, capped at 2.5 h") · **Eligibility** ("US, UK, CA, AU · work authorisation required · visa sponsorship not offered") · **Work log** ("Output only. No screen, audio or keystroke capture") · **Client** ("Frontier lab (name shared once contracts allow)") · **Protected Assignment** (only if applicable: "Opt-in. Contains sensitive material. Premium rate. Step away without penalty.").
   - Any fact that is *worse than our standard* renders in the `notice` style with the reason ("Notice: 7 days. This client's project is under 4 weeks.") and any client-required proctoring renders here, in the header, with its scope (gated: C9: "disclosed before the practitioner applies").
   - Pattern sources: Handshake JD key-facts rail (`handshake_ai.md §3`, best 4) moved to a header; Mercor contract-terms boilerplate (`mercor_work.md §2` #7) lifted into chips (`mercor_work.md §8.5`). Part 1 §3.3 "Facts header".
5. **Application checklist (main column, directly under the facts).**
   - Title "Your application: 4 steps · about 2 h 10 min total · 1 h 30 min of it paid".
   - **Step rail** rows: name · what you do · est. time · **Paid at $X/hr / Unpaid (under 2 min)** · third party if any ("ID check by [vendor]") · **"Reused"** tag where a completed step carries over between briefs ("Done once, reused for every brief": the Mercor reuse note, `mercor_work.md §2` pattern 2, `app_screens/mercor/09_job_listing_detail_application_steps.jpg`).
   - Under the rail: "A person decides your application, usually within 5 business days. You'll get a reason or a score band either way." (E17/E18, gated: C8) and LG-EST-ACT ("On required steps, actual time has run 1.1× our estimate; we pay the actual time").
   - Signed-in twin: completed steps show ✓ "Already done (reused)".
6. **Description (main column, fixed structure, never free-form).** Sections in a set order with fixed headings: What you'll do · What a good verdict looks like here (with the standard's summary) · Who this brief is for (the actual bar) · How you'll be reviewed (Referee level and field) · Timeline · What happens when it ends (notice + wind-down pay + Practice Record entry). The fixed structure fixes the "commitment and duration never in a predictable spot" problem (`mercor_work.md §2` issues).
7. **Contract summary (main column).** A two-column table: plain-language summary (left) and the clause reference (right) for 6 items: classification and status, payment schedule and rails, rate lock, notice and wind-down, IP and confidentiality (what the NDA does and does not stop you saying, e.g. your own pay and terms), data handling. Link "Read the full agreement before you apply" → M-12 (gated: C19).
8. **Similar open briefs** (main column): 3 cards that share the field or sub-specialty (computed by taxonomy, never unrelated; contrast `mercor_work.md §2` "Similar opportunities"). Plus "All [field] briefs" → M-04.
9. **Field panel strip** (main column, end): Field Referee mini-profile and "About the [field] panel" → M-03.
10. **Sticky right rail (cols 9–12), the conversion panel.**
    - Card 1: rate (repeat, smaller) + Terms chip row (compact) + **inline start form**: Full name · Email · LinkedIn URL (with checkbox "I don't use LinkedIn" which reveals "Upload a CV instead later") · primary **"Apply"** full width · "Save" (outline, bookmark) · microline "By applying you agree to the [Practitioner agreement] (read it first) and [Privacy notice]. Starting takes about 1 minute." Pattern: Mercor 3-field inline start (`mercor_work.md §2` pattern 4). The form is **fully opaque and enabled** at all times (contrast the 20–35% opacity rail in `mercor_work.md §2`).
    - Card 2: "Share this brief" (copy link) and, labelled and secondary, "Know someone for this? Referral terms" (v1, links to M-18 terms; never a bounty number larger than the role's own pay, never above the Apply button; contrast `mercor_work.md §8.4` #2).
    - The rail sticks within the main column's height; it never covers the footer.
11. **Footer.**

**Components and states.**
- Facts header: complete; partial (a fact is "To be confirmed" → that brief cannot be published; CMS validation blocks publishing a listing without rate, hours, length, notice, eligibility, monitoring, client sector).
- Status variants: Open; Limited intake ("We're admitting 12 practitioners. 9 places left." computed); Closing soon (≤ 5 days); **Closed** (H1 keeps, facts greyed, rail replaced by "This brief closed on DD Mon. 4 similar briefs are open." + notify for the field; page stays live 30 days then 301 to M-03); **Paused by client** (amber banner: "The client paused intake on DD Mon. Applications in progress are kept; nothing you've done is lost." plus notify).
- Start form: idle, focus, inline validation (email format; LinkedIn URL pattern), submitting (button spinner + "Creating your application"), success (rail swaps to "Check your email to continue" with the address shown and "Wrong email?" edit; continues into E-01/E-02), error (keep values, plain message, retry), existing account (system recognises the email and sends a sign-in link instead: no separate Login/Sign up fork, fixes `mercor_work.md §3`).
- Country mismatch: if the visitor's selected country (from M-13 or the board filter) is not in Eligibility, the rail shows "Not available in [country]" above the form and the form is replaced by "Join the waitlist" (still truthful, not hidden).
- Protected Assignment: an additional consent line in the rail ("I understand this brief contains sensitive material and that I can step away without penalty") required before Apply (C14).

**Competitor patterns combined, and why.**
- Mercor listing as the backbone (`mercor_work.md §2`): checklist before start, reusable steps, pay in the title area with unit, 3-field start, Save, honest talent-pool copy.
- Handshake JD facts rail and 4-step application strip and explicit work-authorisation block (`handshake_ai.md §3`, best 4–5).
- Alignerr's naming of every third party up front (`alignerr.md §5`, best 6) inside the step rail.
- Mercor's paid assessment callout ("paid $100 for completion", `mercor_work.md §2` pattern 8) generalised to every step (C1).
- **Deliberately different:** facts and status *above* the description; terms with equal weight to rate (P1); time and pay per step; fixed description structure; no universal urgency badge; referral demoted; sticky enabled rail; a person-decides SLA; contract summary in plain language before applying.

**Differentiators surfaced.** Whole-Time Pay per step (C1); Notice and Wind-Down Pay (C2); Rate Lock and Rule Lock (C3); Human-Decided Screening with SLA (C8); Output-only Work log and proctoring disclosure (C9); Client Clarity (C13); Protected Assignments (C14); Plain Contract (C19); Pay-Setting Method link (C17); Practice Record entry on completion (C11).

**Mobile (390).**
- Order: status line → H1 → summary → **facts header as a 2-column grid of the 6 most decisive facts** (Rate, Hours, Length, Notice, Qualification, Eligibility) + "4 more terms" disclosure → checklist (accordion, collapsed showing totals) → description sections (accordions, first open) → contract summary (stacked rows) → similar briefs.
- **Sticky apply bar** (no competitor has one, Part 1 §1.3 Mobile row): left "$95/hr · 14-day notice"; right "Apply" button. Tapping opens a bottom sheet with the 3-field form; the sheet is a real dialog with focus trap and a close control.
- The bar hides when the keyboard is open and when the sheet is open.

**Accessibility.**
- Facts header is a description list (`<dl>`), not a grid of divs; each tooltip is reachable by keyboard and exposed via `aria-describedby`.
- Step rail is an ordered list; "Paid"/"Unpaid" is text, not colour.
- Form labels above inputs, never placeholder-only (contrast `labelbox.md §20`); errors linked with `aria-describedby`; the checkbox for "I don't use LinkedIn" toggles the requirement and announces it.
- `JobPosting` structured data with `baseSalary` as the actual rate and unit, `validThrough`, `applicantLocationRequirements`, `employmentType: CONTRACTOR`.

**Instrumentation.** Facts-header tooltip opens per fact (which terms matter); checklist expand; contract-summary view; agreement link click before apply (C19 interest); apply-start rate (view → start), start-complete rate (start → E-02); Save rate; share rate; sticky-bar tap rate on mobile; drop-off when a Protected Assignment consent appears; status-variant impact (Limited vs Open).

**Open questions.**
1. Public "places left" counts: computed from intake caps (C7). Is that commercially sensitive for clients? Proposal: show "Limited intake" without the number when a client objects.
2. Do we show the Referee level reviewing this brief, or a named Referee? Proposal: level and field only (named only in the field page with consent).
3. Proctored briefs: do we allow them on the public board at all at MVP? Proposal: yes, flagged in the facts header and filterable out.

---
## M-06 How it works (process)

| | |
|---|---|
| **Route** | `/how-it-works` |
| **Audience** | Practitioners weighing the effort and the risk of applying |
| **Priority** | MVP |
| **Mood** | Paper |
| **Entry points** | Header nav; M-02 "See every step"; M-04 "How briefs work"; M-05 checklist "What each step involves"; FAQ answers |
| **Exits** | M-04 / M-05 apply; M-07 (what happens when it ends); M-11, M-12; E-05 "Check your application" for people mid-funnel |
| **Primary action** | "Join a panel"; secondary for returning applicants: "Check your application" (→ S-01 → E-05) |

**Goal.** Remove fear of the funnel by showing every step from first click to first payout: what you do, how long it takes, whether it is paid, who sees your data, which third parties are involved, the real screen you'll see, and what happens if the answer is no.

**Layout (desktop).**
1. **Header.**
2. **Hero (centred, narrow).** H1 direction "From application to your first paid brief." Lede: "Every step below shows its time, whether it's paid, and who is involved. Nothing is hidden behind sign-up." Under it a **totals bar** with three Ledger figures: LG-TTFE (median days to first paid engagement), LG-QUAL-PAID, LG-EST-ACT.
3. **Overview stepper (horizontal, 7 numbered stops in one bordered card).** Start → Profile and credentials → Identity → Paid qualification → Decision → Offer and agreement → Onboarding to the engagement → First brief and first pay. Conditional steps (background check, screening conversation) are *inside* the numbering as "4b Only if the brief requires it" (contrast Alignerr's Zara step outside the 5-step stepper, `alignerr.md §5`). Each stop shows est. time and a paid/unpaid dot with the word. Clicking a stop scrolls to its card.
4. **Step cards (one per step, full-width two-column cards).** Left: step chip, H3, "What you do", "How long" (range), "Paid?" (rate or "Unpaid, under 2 minutes"), "Who is involved" (named vendor and the data it receives), "What you'll get back" (e.g. a score band and reason after the decision), "If something goes wrong" (one line + link). Right: **real-screen frame** of the product screen (E-01/E-02, E-07, E-06 with QR handoff, E-12 with Work log, E-05 decision with reviewer and SLA, E-17 offer with Rate Lock badge, E-20 onboarding wizard, W-01 and E-29 pay overview). Pattern: Alignerr Process step cards with real UI mocks (`alignerr.md §5`, best 5; `screenshots/alignerr/alignerr_com_en_process__desktop.jpg`). Every right-hand panel must be populated: a card without its frame does not ship (Alignerr's half-empty cards).
5. **"If the answer is no" card (between Decision and Offer).** What a decline looks like (score band, reasons, reviewer role, "ask for a review" route, when you can reapply), and that unpaid time was never asked of you (gated: C8, C1). This is the step competitors omit (`alignerr.md §5` issues: "no 'what happens if rejected'").
6. **"Tools you'll touch" row.** Named third parties as text cards (ID verification vendor, payout rails by country, e-signature, tax form), each with: purpose, data shared, retention. No Discord/Hubstaff-style tool sprawl; if a client requires an extra tool it is disclosed on the brief (C9). Pattern: Alignerr's "key tools" row (`alignerr.md §5`), made into a data-handling disclosure.
7. **"What happens after your first brief"**: three short link cards: reviews and challenges (→ M-16 section), pay schedule (→ M-10), endings and Good Standing (→ M-07).
8. **Contextual FAQ subset** (6 questions: length of wait, what if I fail qualification, can I redo it, do you keep my screening recording and for how long, can I apply to several briefs, what if I'm already mid-application).
9. **Closing CTA band** with both actions (new: "Join a panel" · returning: "Check your application").

**Components and states.** Stepper: default, current-anchor (scroll-spy highlight), conditional stops visually dashed with label. Step cards: static image fallback for frames. Pre-live: Decision SLA and LG figures show the pre-live variant ("We will publish the median time from application to first engagement after our first full quarter").

**Competitor patterns combined.** Alignerr's stepper + deep step cards + real UI (`alignerr.md §5`); Handshake's per-step time estimates and padlocked future steps (`app_screens/handshake/05_…`, `06_idv_verify_identity_entry.png`) shown publicly; Outlier's in-page preview of onboarding step 1 (`outlier.md §1`, best 4) as an honest static frame rather than a fake form with a pre-checked consent box (`outlier.md §1` issues). Labelbox careers' numbered process accordion with one-line summaries (`labelbox.md §5`).
**Deliberately different:** a decline path; paid/unpaid on every step; data and retention per vendor; a returning-applicant CTA (Alignerr's "Check status" idea, `alignerr.md §5`).

**Differentiators surfaced.** C1 (paid steps, actual time), C8 (person decides, reason or score band), C9 (no surveillance tools), C15 (screening recordings never sold or used for training, deletion schedule), C19 (agreement before applying).

**Mobile.** Overview stepper becomes a vertical list with ↓ connectors (pattern `mercor_core_2.md §E` mobile stepper). Step cards stack text then frame (frame cropped to the decisive area). Sticky "Join a panel".

**Accessibility.** Stepper is an ordered list of in-page links; scroll-spy uses `aria-current="step"`. Frames have text alternatives.

**Instrumentation.** Step-card dwell time (which step causes anxiety); "If the answer is no" views; returning-applicant CTA use; FAQ opens; conversion to apply-start.

**Open questions.** Which ID vendor and how long it retains biometrics (must be stated, `app_screens/handshake/_manifest.md` strengths); whether to show the decision SLA as a number at MVP before we have volume.

---

## M-07 Good Standing

| | |
|---|---|
| **Route** | `/good-standing` |
| **Audience** | Practitioners (the lead expert promise), press, sceptics, lab diligence teams |
| **Priority** | MVP (copy gated by C2/C4/C5 sign-off) |
| **Mood** | Paper, contract-document styling |
| **Entry points** | Header nav; M-01 timeline; M-02 block 3; M-05 "What happens when it ends"; E-39 Standing centre "Read the policy"; press links |
| **Exits** | M-20 Ledger metrics (LG-NOTICE, LG-APPEALS, LG-REMOVALS); M-12 agreement clauses; M-04/M-02 to apply |
| **Primary action** | "Join a panel" (secondary: "See the numbers" → M-20) |

**Goal.** State the four terms (Notice · Reasons · Review · Paid in full) as a readable contract with a worked example, show the actual screens a practitioner would see, and prove it with Ledger figures. This page is the playbook's "media playbook narrative #2/#7" made concrete [PB §8.1].

**Layout (desktop).**
1. **Header.**
2. **Hero.** Eyebrow "Good Standing". H1 direction E10 "Good standing means something here. It's written down, and it's yours." (gated: C2, C4, C5). Lede: "Four terms apply to every engagement, from its first day to its last." Under the lede: status line "In force since DD Mon YYYY · Policy version 1.2 · Changes are announced 30 days ahead" (this is itself a commitment, with a changelog link).
3. **The four terms (four columns, document style).** Each column: number, term name (serif), the rule in one sentence, "What you'll see" (the screen name), "What we publish" (Ledger metric). Copy direction:
   - **Notice**: no engagement ends without N days' notice, or wind-down pay for the expected hours in that period (E4, C2).
   - **Reasons**: any restriction or removal comes in writing with the specific reason and the evidence (E6, C4).
   - **Review**: you can ask for a review; a qualified person who was not involved decides within N business days (E7, C4, C10).
   - **Paid in full**: accepted work is never clawed back; we never close an account while we owe you money; disputed pay is held aside and released if the review succeeds (E8, E9, C5). The one exception (proven fraud, decided by a person) is stated **here, in the same paragraph**, not in a footnote ([PB §10.2]: absolute words must carry their exceptions).
4. **Worked timeline (the Standing timeline, large).** A fictional, labelled example engagement: "An 8-week engagement ends early in week 5." Track: Day 0 notice sent (screen E-40 frame) → Days 1–14 notice period, briefs continue or wind-down pay accrues (amount shown) → Day 14 engagement ends, final pay statement (E-30 frame with "Wind-down pay" line) → Practice Record entry written (E-35 frame). A second, shorter track below: "An account review" (E-41 notice with reason and evidence → E-42 request a review → E-43 outcome, pay released). Each node has its SLA.
5. **"What this doesn't mean" (candour block).** Plain statements: engagements end, and work isn't guaranteed; we can't promise briefs every week (E31, E13 paired with LG-OFFERED per [PB §7.4]); Good Standing is a set of engagement terms, not employment (counsel flag, [PB §10.2]). This prevents the "guarantee" overclaim ([PB §7.1] note on not calling it a guarantee until counsel confirms).
6. **The numbers (lab-mood inset panel).** Ledger figures: LG-NOTICE, LG-APPEALS (requested, decided in SLA, reversal rate), LG-REMOVALS, LG-ONTIME, accounts closed with pay outstanding (target 0). Each with definition and as-of. "Full method" → M-21. Pre-live: "These figures publish with the first Open Ledger on [date]."
7. **"Read the clauses"**: the four terms mapped to the exact agreement clauses (clause number, link to M-12 anchored), with the plain summary beside each.
8. **Changelog** (collapsed): policy version history with dates and what changed.
9. **FAQ** (6): Can you end my engagement with no reason? Who reviews my review? What if I disagree with the review outcome? Do I keep my Practice Record if my account is restricted? What counts as fraud and who decides? Does this apply to every client?
10. **Closing CTA band**: "Professional terms, from the first day." + "Join a panel".

**Components and states.** Term columns: static; each has an anchor (`#notice`, `#reasons`, `#review`, `#paid-in-full`) used by emails, E-39 and press. Worked timeline: interactive on desktop (hover/focus reveals each node's detail), fully expanded in print and with JS off. Pre-live page variant: whole page renders as "Good Standing: how it will work" with the launch date and no Ledger panel; the H1 changes to the non-claim form.

**Competitor patterns combined.** No competitor has this page; the closest structural precedents: Mercor's account-deletion explainer ("what's deleted / kept / what blocks it", `mercor_work.md §5`, the most trust-building page on their subdomain) for the plain, sectioned document tone; Labelbox Terra's eyebrow-led question rhythm (`labelbox.md §17`) for the section order; Mercor Frontier Summit's facts definition list (`mercor_core_1.md §8`) for the term columns.
**Deliberately different:** this is a first-class page in the top nav, not FAQ answers about deactivation buried in a 32-item list (`alignerr.md §3`), and it uses the same component (Standing timeline) as the product so promise and product match.

**Differentiators surfaced.** C2, C4, C5, C10, C11 (record kept), C6 (Ledger proof), policy versioning (C3's Rule Lock logic applied to our own policy).

**Mobile.** Term columns become four stacked cards with anchors; worked timeline goes vertical with frames inline (cropped); Ledger panel becomes a 2×2 grid. Sticky "Join a panel".

**Accessibility.** The four terms use a heading per term (H2) so screen-reader users can jump between them. Timeline nodes are an ordered list with times as text. Print stylesheet renders the page as a clean 2-page document (press and legal teams print it).

**Instrumentation.** Anchor-entry counts (which term people are sent to, from emails and E-39); time on page; candour-block view; clause-link clicks; Ledger panel opens; share/print events.

**Open questions.** Values for N (notice days, review SLA days) by engagement length (Ops and Finance); whether to publish anonymised "anatomy of a fair exit" cases here (playbook §8.2) once we have them; counsel wording for "Paid in full" exception.

---

## M-08 Levels and Referees

| | |
|---|---|
| **Route** | `/levels` |
| **Audience** | Practitioners (status and progression); prospective Referees |
| **Priority** | v1 |
| **Mood** | Paper |
| **Entry points** | M-02 ladder; M-09; M-03 Field Referee block; E-38 "How levels work" |
| **Exits** | M-04 (start as Practitioner); M-09; M-10 (level pay steps); M-16 levels FAQ |
| **Primary action** | "Join a panel" |

**Goal.** Publish the ladder Practitioner → Senior Practitioner → Referee → Standards Author → Panel Lead with entry criteria, what changes in the work, the pay step, and the rule that levels are only withdrawn through Good Standing review. Status that is earned and can't vanish silently (E26).

**Layout (desktop).**
1. **Header.**
2. **Hero.** H1 direction E25 "Grow from Practitioner to Referee to Standards Author, with pay that rises at every step." (gated: C18; counsel review). Lede on how levels are decided (by evidence in your review record, decided by a person, recorded on your Practice Record).
3. **Ladder (horizontal, five columns, one per level).** Each column: level name, seal glyph (brass, `seal` token; level 1 has the outline seal), "Who it's for", "Entry criteria" (e.g. "20 accepted briefs, review record at or above the panel target over the last 60 days, one paid calibration round"), "What changes" (brief types available, review duties), "Pay step" (Ledger-fed: median rate uplift or the published step from the Pay sheet), "How many practitioners hold it" (Ledger: count by level, n).
4. **"How a level is decided"**: a three-step flow (evidence accrues in your review record → a Panel Lead reviews the evidence → decision with reasons, recorded) with a marketing Evidence card example (labelled). Statement: "Levels are not withdrawn except through a Good Standing review" (E26, C18, C4) → M-07.
5. **"Referees: who reviews whom"**: rules for Referee eligibility (qualified in the field, calibrated against reference verdicts, reversal rate monitored), what a Referee does in W-05 (real-screen frame of the review mode with issue pins, `app_screens/alignerr/40_review_issue_tool_in_editor.png` layout restyled), and that every review can be challenged (C10, E12). Ledger: LG-REF-REV.
6. **Standards Authors and Panel Leads**: two short cards describing the work (authoring standards with clients; leading a panel's calibration and level decisions), with "These roles are paid at [rate basis]".
7. **FAQ** (5): Do levels carry across fields? Can I decline Referee duties? What if a client's project ends, do I lose my level? How often are levels reviewed? Is a level a job title I can put on my CV (yes; it's on your Practice Record).
8. **Closing CTA band.**

**Components and states.** Ladder columns: current level highlight not used on public page (that's E-38). Counts below n = 10 show "Fewer than 10". Pre-live (C18 not live): "Levels launch in [quarter]. This is the ladder we will publish." with criteria marked "Draft".

**Competitor patterns.** Labelbox About's numbered "chapters" with the current chapter emphasised (`labelbox.md §4`, best 8) informs the ladder's rhythm; Mercor Evals' "three questions" numbered columns (`mercor_core_1.md §9`). The motive comes from [VE §6.2] (reviewer promotion as pride).
**Deliberately different:** no prestige tier names that could later be withdrawn ("elite", "oracle"-style, [VE §7.2]); criteria and pay are published; no leaderboards of earnings (P4).

**Differentiators surfaced.** C18, C10, C4 (levels only withdrawn via review), C11 (levels on the record).

**Mobile.** Ladder becomes a vertical stepped list, each level an expandable card (criteria collapsed). Sticky CTA.

**Accessibility.** Ladder as an ordered list; seal glyphs decorative (`aria-hidden`) with level names as text.

**Instrumentation.** Level-column expands; Referee section dwell; conversion from M-08 to apply (does status messaging recruit senior practitioners?).

**Open questions.** Counsel on employment-indicator risk of pay steps (C18/C20); whether Panel Lead is a staff or practitioner role in each jurisdiction.

---

## M-09 The Practice Record

| | |
|---|---|
| **Route** | `/practice-record` |
| **Audience** | Practitioners (career value); employers and third parties verifying a record (secondary) |
| **Priority** | v1 (MVP shows a short section on M-02 instead) |
| **Mood** | Paper with certificate-grade print styling |
| **Entry points** | M-02 block 5; M-08; E-35 "About your record"; a third party arriving from a shared record's "What is this?" link |
| **Exits** | Apply (M-04); **Verify a record** (inline tool); M-12 NDA clauses |
| **Primary action** | Practitioners: "Join a panel". Verifiers: "Verify a record" (code entry) |

**Goal.** Show exactly what a Practice Record contains, what NDAs allow it to say, how a practitioner controls it, and how anyone can verify it, so it reads as real career capital (the most concrete non-cash motive, [VE §6.1]).

**Layout (desktop).**
1. **Header.**
2. **Hero (split).** Left: H1 direction E22/E23 "Every engagement adds to a record that's verified, portable and yours." (gated: C11). Lede: "Written at the level of detail NDAs allow. Shared only when you choose." Right: a **specimen record** (full real-screen frame of `/r/:handle`, labelled "Specimen"): name, fields, level with brass seal, engagement entries ("Clinical reasoning evaluation for a frontier lab · 9 weeks · 214 briefs · review record above target"), qualifications, Referee duties, verify code and QR.
3. **"What's on it, and what isn't"**: two-column table. On it: engagement type and client sector, duration, volume, level, review outcomes summary, qualifications passed, named credit where the client permits. Not on it: client names under NDA, brief content, your pay (unless you choose to show it), any account-review details unless you choose to.
4. **"You control who sees it"**: three cards: private by default; share a link (per-item visibility toggles); download a signed PDF. Real-screen frame of E-36 sharing settings.
5. **"How a third party verifies it"**: an **inline verify tool**: input "Verification code" → result card (valid: name, issue date, entries count, last updated; invalid: "We couldn't find this code. Codes are not case-sensitive; check with the practitioner." (per `35` R-015: codes are Crockford base32, case-insensitive on input); revoked by owner: "The holder has withdrawn this record from sharing"). Precedent: Mercor certificate verify URL (`app_screens/mercor/75_…`, Part 1 §2.1).
6. **"Reference letters on request"** (E24, gated: C11): what a reference contains, who signs it (Panel Lead), turnaround.
7. **"Credit where clients allow it"**: how opt-in named credit works (M5 direction), with an example of a credited line.
8. **FAQ** (5): What if a client forbids any mention? Can I delete my record? (yes, with consequences explained) Does it survive if I leave? Can employers contact you? Is my level shown?
9. **Closing CTA band.**

**Components and states.** Verify tool: idle, checking, valid, invalid, revoked, rate-limited ("Too many attempts. Try again in 10 minutes."). Pre-live: specimen and description stay; verify tool hidden; "Practice Records launch [quarter]".

**Competitor patterns.** Handshake mission detail's "what you'll learn / build / requirements" split (`handshake_other.md §6`) informs the "on it / not on it" clarity; Mercor brand page's label-rail + preview + format chips (`mercor_core_1.md §2`) for the share/PDF formats block. The record itself is new (Part 1 §3.3 signature component).
**Deliberately different:** NDA-safe by design; verification is public and works without an account.

**Differentiators surfaced.** C11 (record, references, named credit), C15 (data control and deletion), C18 (levels shown).

**Mobile.** Specimen appears below the H1 at full width; table becomes stacked "On it / Not on it" lists; verify tool full width. Sticky CTA.

**Accessibility.** Specimen has a text equivalent; verify result announced via live region; PDF is tagged and accessible.

**Instrumentation.** Verify-tool use (third-party demand is a proof of value), valid/invalid ratio; specimen expands; apply conversion from this page.

**Open questions.** Signature technology for PDFs (cryptographic signature vs hosted verification only); default visibility of level and review summaries.

---

## M-10 Pay sheet and method

| | |
|---|---|
| **Route** | `/pay` |
| **Audience** | Practitioners (money is the top motive, [VE §6.6]); press checking pay claims |
| **Priority** | MVP |
| **Mood** | Paper; the medians table uses the Ledger figure table style |
| **Entry points** | Header nav "Pay"; M-05 "How this rate is set"; M-02 pay block; M-03 panel card; press |
| **Exits** | M-04 filtered by field; M-20 Ledger; M-12 payment clauses; E-29 (signed in) |
| **Primary action** | "Join a panel" (secondary: "See briefs by rate" → M-04 `sort=rate`) |

**Goal.** Publish how pay is set (C17), what people actually earned by field (C6), when and how pay arrives (C5), and what Whole-Time Pay covers (C1). No ceilings anywhere.

**Layout (desktop).**
1. **Header.**
2. **Hero.** H1 direction E16 "Don't judge us by posted rates. Judge us by what people actually earned." (gated: C6). Lede: "Here's the method, the medians and the schedule." Three Ledger figures below: LG-PAY-MED (network), LG-ONTIME, LG-QUAL-PAID.
3. **Realised pay by field (the core table).** Columns: Field · Median realised hourly (all required time included) · Interquartile range · Median hours/week · n practitioners · As of. Toggle: "This quarter / Last 4 quarters". A row-level link "Open briefs in [field]". Footnote: definition of "realised" and of "required time". Rows with n < 30 → "Not enough data yet". No row is hidden because it looks bad.
4. **"How a rate is set" (C17 method).** A short, numbered method: (1) the field and level base rate, (2) brief complexity bands, (3) location policy: **either** global parity for identical work **or** the published location method with its table (decision pending, open question 1), (4) Protected Assignment premium (C14), (5) what never changes a rate mid-engagement (Rate Lock, C3). An annotated **decision chart** shows how one brief's rate was built (pattern: Mercor Evals' annotated cost-vs-quality chart, `mercor_core_1.md §9`, best 8; repurposed for pay).
5. **"Every hour we ask for is an hour we pay for" (Whole-Time Pay).** (E2, E3, gated: C1). A table of required activities and how each is paid: qualification brief, screening conversation, standards training, calibration rounds, onboarding paperwork (unpaid only if under the stated 2-minute threshold), and the overrun rule ("if a step takes longer than our estimate, we pay actual time up to [cap]") with LG-EST-ACT.
6. **"When and how you're paid" (schedule).** A calendar-style strip showing a pay cycle: work period → statement ready → pay run date → funds arrive by rail. Rails by country as a searchable list (country → rail(s), fees, currency). Late-payment compensation rule (gated: C5) and LG-LATE-COMP. Pattern: Outlier's operationally specific pay FAQ (pay day, window, rails, `outlier.md §4`) moved from FAQ into a first-class block (Mercor's robotics page hid the rate in an FAQ, `mercor_core_2.md` worst 5).
7. **"What your pay statement looks like"**: real-screen frame of E-30 with line types (brief time, qualification time, calibration, wind-down, late compensation).
8. **Disputes**: how a pay dispute works (amount held aside, SLA, a person decides; link to M-07 Paid in full).
9. **Equipment and costs disclosure**: anything a practitioner must pay for (none by default; if a brief requires equipment it is stated on the brief) (FTC gig-work guidance, [PB §10.2]).
10. **Optional earnings estimator (v1)**: field × hours/week → realised range from the Ledger (IQR × hours), with the disclaimer "Based on what practitioners in this field earned last quarter. Not an offer. Work availability varies (LG-OFFERED)." Pattern: Handshake data-partnership estimator (`handshake_ai.md §8`, best 3) without false precision (ranges rounded to $10).
11. **FAQ** (6) and **closing CTA band**.

**Components and states.** Medians table: live, pre-live ("We'll publish realised pay by field after our first full quarter, [date]. Until then, here's the method and the rates on open briefs."), stale. Country rail search: match, no match ("We can't pay to [country] yet. See where we can engage practitioners"). Estimator: disabled when the field's n < 30.

**Competitor patterns.** Handshake estimator (`handshake_ai.md §8`); Mercor annotated chart (`mercor_core_1.md §9`); Outlier pay specifics (`outlier.md §4`); Mercor payout policy acknowledgement and weekly schedule (`app_screens/mercor/53_payout_policies_acknowledge.png`).
**Deliberately different:** realised medians and IQR instead of averages and "up to"; method published; overrun rule; no referral earnings on this page.

**Differentiators surfaced.** C1, C3, C5, C6, C14, C17.

**Mobile.** Medians table becomes field cards (median large, IQR and n underneath) with a field filter at top; method steps as an ordered list; rails search full width. Sticky CTA.

**Accessibility.** Real tables with captions and as-of; chart has a data table alternative; estimator inputs labelled, output in a live region.

**Instrumentation.** Table row clicks to briefs; method section dwell; estimator usage and chosen fields; rails search queries (unmet countries); press downloads of the table (CSV).

**Open questions.** (1) Parity vs location method (C17, needs cost modelling); (2) overrun cap value; (3) whether to show medians by level as well as by field (C18 dependency).

---
## M-11 Monitoring policy ("Output, not keystrokes")

| | |
|---|---|
| **Route** | `/work-log-policy` |
| **Audience** | Practitioners worried about surveillance; journalists; counsel (classification) |
| **Priority** | MVP |
| **Mood** | Paper, policy-document styling |
| **Entry points** | M-05 facts header "Work log: output only"; M-06 tools row; M-02 FAQ; footer |
| **Exits** | M-12 clauses; M-05/M-04; M-16 |
| **Primary action** | "Join a panel" (low emphasis; this is a policy page) |

**Goal.** State in plain language what the Work log records and what it never records, with a table anyone can check, and explain how client-required proctoring is disclosed, scoped and switched off.

**Layout.**
1. **Header.**
2. **Hero.** H1 direction E19 "We measure your output, not your keystrokes." (gated: C9). Status line: "Policy version, in force since, next review date".
3. **"Captured / never captured" table (the core).** Rendered from `work.GetWorkLogPolicy` so the published policy cannot drift from the schema (per `35` R-164). Two columns with row items: Captured: time a brief was open in the workspace, submissions and their timestamps, autosave events, the Work log start/pause/stop you control, estimate vs actual time. Never captured for routine work: screen recording, screenshots, webcam, microphone, keystrokes, mouse movement, other browser tabs, installed apps. Each row has a "Why" note. The table states **how pauses are captured** (the Work log event types the policy query returns: opened, focus gained or lost, paused, resumed, held after idle, time added, submitted, closed, outage credit) and that **paste logging is off** (paste-size logging stays switched off unless D-06 decides otherwise, and the page says so from the same policy query).
4. **"How the Work log works"**: real-screen frame of the Work log meter in W-01 (visible, pausable, calm, estimate vs actual) and E-31 (time per brief, edit-with-reason). Contrast the active/inactive bars and idle deductions in competitors (`app_screens/mercor/52_…`, `app_screens/handshake/23_…`).
5. **"When a client requires proctoring"**: the three rules (disclosed on the brief before you apply, scoped to that brief, switched off afterwards) with a frame of how it appears in the M-05 facts header; LG figure: count of proctored briefs this quarter.
6. **"Authenticity without spyware"**: how we check that verdicts are a person's own work using process evidence (draft history in the workspace, timing consistency, Referee review), not detectors alone and not screen capture ([PB §9] item 8; C16 tension acknowledged). Careful tone: this section speaks to practitioners as professionals, never "we assume you cheat" ([PB §7.4] L6 watch-list).
7. **"Your data"**: retention for Work log data, who can see it (you, Referees for quality, finance for pay; clients see aggregated time only), deletion schedule (C15).
8. **Changelog + FAQ (5)**: Can a client see my time per brief? What if I forget to pause? Can time be deducted? (No idle deductions; edit-with-reason flow) What about my camera for screening conversations? (separate, consented, deletion date shown).
9. **Closing band**.

**States.** Pre-live: "This is the policy that will apply from [date]"; proctoring count pre-live.
**Competitor patterns.** Alignerr disclosed screen logging only inside punitive rules copy (`alignerr.md §6`); we invert: a standalone, reciprocal policy. Outlier's "Flexible working guidelines" as a plain-language policy page format (`outlier.md §5`). Mercor deletion page tone (`mercor_work.md §5`).
**Differentiators.** C9, C15, C16 (process-evidence authenticity), C20 (classification-aware controls).
**Mobile.** Table becomes two stacked lists with check / cross glyphs plus words. **Accessibility.** Captured/not captured conveyed in text, not icons alone. **Instrumentation.** Section views; which FAQ questions open; arrivals from M-05 (does the chip drive policy reads?). **Open questions.** Exact retention period; whether time-per-brief is visible to clients at the individual pseudonymised level (L-12 implies yes for performance tables; must be consistent here).

---

## M-12 Practitioner agreement (plain contract)

| | |
|---|---|
| **Route** | `/agreement` (legal-only view: S-15 `/legal/practitioner-agreement`) |
| **Audience** | Practitioners before applying; counsel; journalists |
| **Priority** | MVP |
| **Mood** | Paper, document template |
| **Entry points** | M-05 rail microline and contract summary; M-07 clause links; M-02 microline; E-01 agreement link beside the button |
| **Exits** | Back to the brief (return URL preserved); download PDF; S-15 legal view |
| **Primary action** | "Back to the brief" when arrived from M-05 (return context); otherwise "Join a panel" |

**Goal.** Publish the full agreement before application (C19), readable: plain-language summary column beside each clause, a sticky table of contents, and a version and change log.

**Layout (desktop).**
1. **Header.** If `?from=/briefs/:slug`, a return banner: "You're reading the agreement for: [brief title]. Back to the brief →".
2. **Title block.** H1 "Practitioner agreement", version, effective date, "What changed since the last version" link, Download PDF, Print.
3. **Summary card ("In one page")**: 8 bullets: who you contract with (entity), your status (independent contractor, per jurisdiction note, C20), how you're paid and when, rate lock, notice and wind-down, review rights, IP and confidentiality (including that the NDA doesn't stop you discussing your own pay and terms, [PB §10.2] NDAs), data and likeness (no perpetual likeness licence, no data-protection liability passed to you, C19).
4. **Two-column document body.** Left (cols 1–3): sticky TOC with scroll-spy. Centre (cols 4–8): the legal text, left-aligned (never justified; contrast the rivers in `mercor_core_2.md §J1`), H2 per clause (not underlined; contrast `outlier.md §5`), numbered. Right (cols 9–12): **plain-language summary per clause**, aligned to the clause top, in a `surface-sunk` card, labelled "Plain summary (not legal advice; the clause governs)".
5. **Arbitration / dispute clause**: styled callout, sentence case, not an ALL-CAPS block (`mercor_core_2.md §J2` issues), with the opt-out route if offered.
6. **Change log** (version table).
7. **Footer.**

**States.** Version selector (view an older version; banner "You're viewing version 1.1, superseded on DD Mon"). Jurisdiction variants (selector at top if clauses differ by country; default from M-13 country choice). Print view: summary column becomes footnotes.
**Competitor patterns.** Handshake legal hub sidebar exposing the contractor agreement next to privacy (`handshake_other.md §7`); Mercor full-nav document template with "Last updated" under H1 (`mercor_core_2.md §J2`), plus the sticky TOC and summaries both lack.
**Differentiators.** C19, C20, C2–C5 clause links, C15.
**Mobile.** TOC becomes a "Contents" button opening a sheet; summary appears as a collapsible "Plain summary" under each clause. **Accessibility.** Proper heading hierarchy; skip-to-clause links; PDF tagged. **Instrumentation.** Arrivals from M-05 and return-to-brief rate; summary toggles; PDF downloads; dwell per clause (which clauses worry people). **Open questions.** One agreement per jurisdiction vs one agreement with schedules; counsel sign-off on summaries' disclaimer wording.

---

## M-13 Eligibility ("Can I work from…?")

| | |
|---|---|
| **Route** | `/eligibility` (deep link `/eligibility?country=xx`) |
| **Audience** | International practitioners checking before they invest time |
| **Priority** | MVP |
| **Mood** | Paper |
| **Entry points** | M-05 eligibility fact; M-04 country filter; S-11 region not supported; M-02 FAQ; footer |
| **Exits** | M-04 filtered by country (eligible); M-19 waitlist (not eligible); M-10 rails by country |
| **Primary action** | Country search → "See briefs open to you" or "Join the waitlist" |

**Goal.** Answer "can I work from here?" in one interaction, then branch to Apply or Waitlist (fixing the dead-end country list, `mercor_core_2.md §I`; `outlier.md §5` flexible-working table).

**Layout.**
1. **Header.**
2. **Hero with the checker.** H1 "Can I work from…?" + a large country combobox ("Start typing your country"). Optional second field: "Do you hold work authorisation where you live?" (help text explains why it matters).
3. **Result card** (renders in place, also SSR for `?country=`): 
   - Eligible: "Yes. We engage practitioners in [Country]." Then: payout rails and currency, tax form you'll complete, number of open briefs open to [Country] (live), any brief-level restrictions ("Some clients limit briefs to specific countries; each brief lists them"). CTA "See N briefs open to you" → M-04 `?country=`.
   - Not yet: "Not yet in [Country]." Reason category (payout rail not available / legal review in progress / sanctions, stated plainly). Expected date if known, or "No date yet". CTA "Join the waitlist" → M-19 with the country prefilled.
   - Not possible (sanctions): plain statement, no waitlist, link to the legal basis.
4. **Full list (below)**: left-aligned, **column-major A–Z** list with region grouping and an A–Z jump bar; each country shows status (Eligible / Waitlist / Not available) as text. Last-updated date.
5. **Policy notes**: location verification (government ID country), travel and relocation (what to do if you move), VPN rule stated politely, and the pay-setting method link (C17).
6. **FAQ (4)** and closing band.

**States.** Checker: empty, typing (suggestions), selected, unknown input ("We couldn't match that. Pick from the list"), service error (fallback to the static list). Location inferred from IP only as a *suggestion* chip ("Checking for United Kingdom?"), never auto-submitted.
**Competitor patterns.** Mercor supported-countries list (`mercor_core_2.md §I`, adopt-by-contrast: search → apply/waitlist); Outlier flexible-working guidelines content (`outlier.md §5`); Handshake work-authorisation block (`handshake_ai.md §3`).
**Differentiators.** C17 (pay method link), C7 (waitlist with honest expectations).
**Mobile.** Checker full width, result card full width, A–Z bar sticky. **Accessibility.** Combobox per ARIA pattern; result in a live region; list statuses as text. **Instrumentation.** Countries checked (demand by geography), eligible-to-board conversion, waitlist sign-ups by country. **Open questions.** Sub-national rules (e.g. state-level restrictions) at MVP or v1.

---

## M-14 Practitioner stories (index)

| | |
|---|---|
| **Route** | `/stories` |
| **Audience** | Hesitant practitioners; press looking for people to talk to |
| **Priority** | v1 |
| **Mood** | Paper, documentary photography |
| **Entry points** | M-01 voices; M-02; M-03 story chips; M-23 press ("talk to practitioners") |
| **Exits** | M-15 story detail; M-04 by field; M-23 Open Door for press |
| **Primary action** | "Join a panel" (repeated after the grid) |

**Goal.** Real, named, consented practitioners describing what the work made possible, including bad weeks, so the proof is about life outcomes not AI mission ([VE §6.6]; [PB §10.1] testimonials rule).

**Layout.**
1. **Header.**
2. **Hero.** H1 direction "Practitioners, in their own words." Lede: "Real names, with consent. Including the weeks that didn't go well." A disclosure line: "We pay practitioners for their time to be interviewed. We don't edit their opinions." (material connection disclosure, FTC guides [PB §10.2]).
3. **Filter row**: Field (multi) · Level · Region · Format (video / written). Count "Showing 18 of 18 stories".
4. **Story grid (3-up).** Card: documentary portrait (duotone), "Name, field, years in practice, country", a one-line outcome in their words ("Paid for my daughter's first term without extra clinic shifts"), meta chips: engagement count, typical hours/week, "Includes a hard week" when the story covers one. Cards with no consented photo use a **quote card** with the name in large serif, never a blurred gradient (contrast `mercor_content.md §11`).
5. **"Talk to them yourself" band (press)**: Open Door for press (C21): "Journalists can speak to practitioners without us in the room." → M-23 request form.
6. **Closing CTA band.**

**States.** < 6 stories: grid hides filters. Video unavailable: card falls back to written story; never a black player (`mercor_content.md §12`). **Competitor patterns.** Mercor stories documentary photography and "Meet [Name]: [role]" convention (`mercor_content.md §11`); Handshake segment filter pills and face/quote rhythm (`handshake_ai.md §4`, best 9). **Deliberately different:** outcome and hours chips; bad weeks; paid-interview disclosure; no auto-advancing hero carousel; no Trustpilot-style rating used as a CTA (`alignerr.md §1`). **Differentiators.** C21, C11 (named credit), honesty norms (S1, E31). **Mobile.** 1-up cards, filters in a sheet, sticky CTA. **Accessibility.** Every video has captions and a transcript (WCAG), portraits have alt text naming the person. **Instrumentation.** Filter usage; story opens by field; press band clicks. **Open questions.** Compensation rate for story interviews; editorial policy when a practitioner later wants to withdraw (remove within N days, no questions).

---

## M-15 Story detail (template)

| | |
|---|---|
| **Route** | `/stories/:slug` |
| **Audience** | Practitioners in the same field; press |
| **Priority** | v1 |
| **Mood** | Paper, editorial |
| **Entry points** | M-14; M-03 chips; search for a person's name; social |
| **Exits** | "Briefs in this field" chips → M-05/M-04; next story; M-23 |
| **Primary action** | "Apply as a [field] practitioner" (sticky on scroll) |

**Goal.** A long-form, accessible story that answers "what will I actually do and is it worth it?", with an "At a glance" fact card and live briefs in the same field.

**Template slots.** Name, portrait, field, years in practice, country, video (optional, with captions and transcript), narrative (600–1,200 words, H3 chapters), pull quotes, "At a glance" facts, consent date, interview date, "last reviewed with the practitioner" date.

**Layout.**
1. **Header.**
2. **Editorial header (centred, 680px column).** Meta line "Story · Medicine · Interviewed Sep 2026". H1 "[Name], [role]: [one-line angle]". Portrait or video (16:9, poster frame, captions on by default available).
3. **Two-column body (desktop).** Main column (680px): narrative with H3 chapter heads, short quote-led paragraphs (pattern `mercor_content.md §12` strengths). Right rail (sticky): **"At a glance" card** (field, sub-specialty, years in practice, engagements completed, typical hours/week, level, "realised pay band in this field" as the field Ledger figure, not the individual's pay unless they choose to share it), then **"Briefs in this field"** live chips (title + rate + terms chip), then the CTA (pattern: `mercor_content.md §12` recommendations: At a glance sidecard, roles-like-this rail, sticky apply; `mercor_content.md` best 5 content-to-job bridge).
4. **"The hard week" section** (when present): a chapter in the same template, not hidden.
5. **Disclosure footer**: "[Name] was paid for the time this interview took. They reviewed this text on DD Mon." and "Want to talk to [Name]? Press requests →" (C21, only if they opted in).
6. **Next / previous story** and "All stories in [field]".
7. **Closing CTA band.**

**States.** Video blocked or failed → transcript shown in place with a note (no single point of failure). Story withdrawn → 410 page "This story was withdrawn at the practitioner's request." **Competitor patterns.** Mercor story narrative (`mercor_content.md §12`); Handshake blog's sticky left rail with contextual CTA (`handshake_other.md §2`). **Differentiators.** C21, C11, honest outcomes. **Mobile.** At-a-glance card moves above the narrative (collapsed to 3 facts); briefs chips after the narrative; sticky apply bar. **Accessibility.** Transcript, captions, `article` semantics, pull quotes as `blockquote` with attribution. **Instrumentation.** Scroll depth; brief-chip clicks; apply conversion attributed to story; press request clicks. **Open questions.** Whether individuals can opt to show their own realised pay.

---

## M-16 FAQ (practitioners)

| | |
|---|---|
| **Route** | `/help/practitioners` (in-app help is E-52) |
| **Audience** | Prospective and current practitioners |
| **Priority** | MVP |
| **Mood** | Paper |
| **Entry points** | Header "Help"; FAQ teasers on M-02/M-03/M-05/M-06; search engines (FAQPage schema); E-52 links out |
| **Exits** | Answer pages' deep links (M-07, M-10, M-11, M-12, M-13); E-53 "Contact a person" |
| **Primary action** | Find an answer; fallback "Ask a person" (with human SLA) |

**Goal.** A searchable, grouped, server-rendered FAQ that answers the candid questions (removal, waiting, pay disputes, surveillance, AI screening) with operational specifics and links to the policy page that governs each answer.

**Layout (desktop).**
1. **Header.**
2. **Hero.** H1 "Questions practitioners ask us". Search input (instant results with highlighted matches) + "Jump to section" select. Under it: "Can't find it? A person answers within [N] business hours." → E-53/S-01.
3. **Two-column body.** Left (cols 1–3): sticky section TOC with counts. Right (cols 4–10): grouped accordions:
   - Applying (eligibility, bars, students, what a person decides, reapplying)
   - Paid qualification and time (what's paid, overruns, estimates)
   - Briefs and engagements (hours, length, client sector, NDAs)
   - Reviews and Referees (how reviews work, challenges, levels)
   - Pay (schedule, rails, tax, disputes, late compensation)
   - Good Standing (notice, account reviews, reasons, review SLA, pay held aside)
   - Work log and privacy (what's captured, screening recordings, deletion)
   - When there are no briefs (C7, expected wait, LG-OFFERED)
   - Your record and leaving (Practice Record, deleting your account)
   Each answer: 2–5 sentences, one specific number or rule where relevant (Ledger figure inline when it's a metric), and a "Governed by: [policy page § anchor]" link.
4. **"Still unsure?" card** with human contact and SLA (C-tagged support SLA, [PB §6.3] contrast line requires a staffed SLA).

**States.** Search: results, zero results ("No answers match 'xyz'. Try 'pay schedule' or ask a person"), many results (grouped by section). Deep link `#question-id` opens and scrolls. Pre-live commitments: answers carry the pre-live variant ("From [date], …").
**Competitor patterns.** Handshake FAQ search + jump-to-section + empty state + ticket-derived questions (`handshake_ai.md §5`, best 6); Outlier operational specifics (`outlier.md §4`); Alignerr audience tabs and candour (`alignerr.md §3`). **Deliberately different:** SSR with FAQPage schema (Handshake's was client-side only); grouped not flat; distress questions answered with a policy and an SLA rather than surfaced as unresolved worries (contrast `alignerr.md §3` issues); every answer links to the governing policy.
**Differentiators.** All C1–C15 answers, each linked to its page.
**Mobile.** TOC becomes the jump select; accordions full width with 56px rows; search sticky at top on scroll. **Accessibility.** Accordion buttons with `aria-expanded`; "Expand all" control; headings per section. **Instrumentation.** Search queries and zero-result terms (weekly review); top-opened questions; contact-a-person clicks after which question (support deflection quality). **Open questions.** One FAQ shared with E-52 (single CMS source) vs separate; proposal: single source, two templates.

---

## M-17 Open Floor (community)

| | |
|---|---|
| **Route** | `/floor` |
| **Audience** | Practitioners (members can post), press and the public (read-only) |
| **Priority** | v2 |
| **Mood** | Paper |
| **Entry points** | Footer; E-52 help; M-16 "Ask the community"; press |
| **Exits** | Thread pages; moderation log; sign-in to post |
| **Primary action** | Signed-in practitioner: "Start a thread". Public: "Read the moderation log" |

**Goal.** A practitioner community where criticism stays up unless it breaks published rules, staff answer publicly, and the moderation log is public (C12; answers alleged censorship at competitors, [VE §4]).

**Layout.**
1. **Header.**
2. **Hero.** H1 direction E27 "Criticise us in our own forum. The post stays up, and someone answers it." (gated: C12). Three figures: threads this month, median time to first staff reply, removals this month with link to the log.
3. **Rules strip**: the four removal grounds (legal, safety, confidentiality, harassment) in plain language; "Everything else stays up."
4. **Thread list** with filters (Field, Topic: Pay, Reviews, Briefs, Standing, Product feedback; Status: Answered by staff / Unanswered), each row: title, author (practitioner handle + level), replies, "Staff answered" tag with time, last activity.
5. **Moderation log (preview + full page)**: date, action, rule cited, short reason, whether appealed. Pattern: published log as a table.
6. **Closing band**: "Start a thread" (signed-in) / "Sign in to post".

**States.** Thread removed: placeholder in the list "Removed under rule 3 (confidentiality) · see log" (not silent disappearance). Unanswered > 72h: amber tag. **Competitor patterns.** None of the four runs this openly (competitors use Discord/Discourse, `app_screens/alignerr/23b_discourse_project_forum_render.png`, and moderated subreddits [VE §2]); list layout borrows Labelbox newsroom's filter-left list (`labelbox.md §7`). **Differentiators.** C12, C4-style reasons for removals. **Mobile.** Filters in sheet; list rows compact. **Accessibility.** Proper list semantics; tags as text. **Instrumentation.** Staff reply time; removal rate; thread topics trend (product input). **Open questions.** NDA leakage risk in public threads (moderation rule 3 workload); whether threads are publicly indexable.

---
## M-18 Referral invite landing

| | |
|---|---|
| **Route** | `/invite/:code` |
| **Audience** | Practitioners invited by a colleague |
| **Priority** | v1 |
| **Mood** | Paper |
| **Entry points** | A referral link shared by a practitioner (E-44) by email or message |
| **Exits** | M-05 (if the invite is for a specific brief) or M-03 (field) → E-01 with `ref` attribution; S-20 referral terms |
| **Primary action** | "Accept invite" (→ the brief's Apply or the field's Join) |

**Goal.** Turn a warm personal invitation into an application with trust intact: who invited you, for what, the terms of the brief or panel, and the referral terms stated plainly (including what the referrer receives).

**Layout.**
1. **Minimal header** (wordmark + Sign in; no audience switch, to keep focus).
2. **Invitation card (centred, 680px).** "[Referrer first name + last initial], [level], [field], invited you to [brief title / the Medicine panel]." Referrer's note if they wrote one (quoted, with "written by [name]"). Then the brief's **Terms chip row** and rate (or the panel status card).
3. **Primary "Accept invite"** + secondary "Look around first" → M-02.
4. **"About this invitation" disclosure** (always visible, not collapsed): "If you're admitted and complete your first paid engagement, [referrer] receives [bonus terms]. Your pay is not affected. You can apply without this link." (labelled bonus terms, `handshake_ai.md §6`; contrast Mercor's 20%-until-cap hidden in FAQ, `mercor_core_2.md §F`). Link to S-20.
5. **Trust-objection FAQ (5)**, tuned to cold referrals (pattern `handshake_ai.md §6`): Is my information safe? How long until I hear back? Do I have to pay anything? Will the referrer see my application? (No, only whether you were admitted, if you agree.) Is every step paid?
6. **Mini version of M-02 blocks 3 and 7** (Standing timeline, step rail summary), then footer.

**Components and states.** Valid code; expired code ("This invitation has expired. You can still apply"); code for a closed brief ("This brief closed. [Referrer] invited you to the [field] panel; here's what's open"); invalid code (generic landing, no error drama); self-referral detected after sign-in (handled in app). Referrer anonymity option: referrer can choose "a colleague in [field]" instead of their name.
**Competitor patterns.** Handshake referral variant with "Accept invite" and trust FAQs (`handshake_ai.md §6`, best 8), upgraded with the referrer's identity and the bonus terms as they recommend; Mercor referrals' mini UI mocks are not used here (that's E-44's job).
**Deliberately different:** referral money is never the headline; the invitee is told what the referrer gets (no hidden incentives).
**Differentiators.** C1 (steps paid), C8 (person decides), C19 (agreement link), honest incentive disclosure (FTC endorsement rules, [PB §10.2]).
**Mobile.** Invitation card full width, sticky "Accept invite". **Accessibility.** Referrer note in a `blockquote` with attribution. **Instrumentation.** Invite open → accept → E-01 completion by referrer; expired/closed code rates; FAQ opens. **Open questions.** Should the bonus amount be shown to the invitee (proposal: yes, exact amount); referral programme cap.

---

## M-19 Panel waitlist / notify me

| | |
|---|---|
| **Route** | `/panels/:field/notify` |
| **Audience** | Practitioners whose field, country or availability has no open briefs |
| **Priority** | MVP |
| **Mood** | Paper |
| **Entry points** | Empty states on M-03/M-04; M-13 not-yet countries; M-02 closing band; M-05 closed brief |
| **Exits** | Confirmation → email double opt-in; M-03 field page; M-07/M-10 to read while waiting |
| **Primary action** | "Notify me" |

**Goal.** Capture demand honestly: publish the expected wait (forecast) and how we decide when a panel opens (C7), take the minimum data, and never imply that joining the list means admission.

**Layout (single column, 680px).**
1. **Header.**
2. **Status card first.** "[Field] panel: not admitting new practitioners right now." Forecast: "Expected next intake: week of DD Mon (forecast, updated weekly)" or "No forecast yet". LG-WAIT and LG-OFFERED for the field. One sentence on why: "We only admit as many practitioners as forecast work supports" (E14, gated: C7).
3. **Form (minimal).** Email · Field (prefilled, with sub-specialty multi-select) · Country (prefilled from M-13) · "How many hours a week could you offer?" (optional select) · consent checkbox (unticked) for "email me when a brief in my field opens" and a separate unticked one for "occasional updates about [Company]" (informational vs promotional kept separate, `app_screens/handshake/02_…` precedent). "Notify me".
4. **What happens next** (3 rows): you'll get one email when briefs open in your field and country; we'll never tell you a panel is open when it isn't; you can leave the list with one click.
5. **While you wait**: links to M-07, M-10, M-12 ("Read the full agreement now; it saves time later").
6. **Footer.**

**States.** Submit success (inline: "You're on the [field] list. Check your inbox to confirm."); already on the list ("You're already on this list. Change your preferences →"); invalid email; rate-limited; field not recognised (free-text field accepted and routed to supply ops as demand signal). **Competitor patterns.** Mercor's honest talent-pool copy (`mercor_work.md §2` pattern 6); Handshake's FAQ "applied a while ago and haven't been staffed" candour (`handshake_ai.md §5`). **Deliberately different:** a published forecast instead of open-ended pools that admit thousands with no work ([VE §7.1] "We don't onboard more people than we have work for"). **Differentiators.** C7, C6 (LG-WAIT / LG-OFFERED), consent hygiene. **Mobile.** Single column natively; status card stays first. **Accessibility.** Form labels, error summary at top on submit failure. **Instrumentation.** Sign-ups by field × country (feeds A-05 capacity planner); confirm rate; notification → apply conversion when a panel opens; unsubscribe rate. **Open questions.** How far ahead forecasts are credible (proposal: show only ≤ 8 weeks out).

---

## M-20 Open Ledger (public report)

| | |
|---|---|
| **Route** | `/ledger` (archive: `/ledger/2027-q1`; interim MVP page at the same route: "What we will publish and when") |
| **Audience** | Practitioners, journalists, lab diligence, sceptics |
| **Priority** | v1 (first quarterly); interim MVP version |
| **Mood** | **Dark "lab"** (design reference: Handshake research dark theme, `handshake_other.md §12`) |
| **Entry points** | Header "Ledger"; footer Ledger strip; every Ledger figure's "Method" link; M-07; M-10; press |
| **Exits** | M-21 metric detail; CSV download; method PDF; previous quarters; M-23 press |
| **Primary action** | "Download the data (CSV)" (secondary: "Read the method") |

**Goal.** Publish, quarterly, the numbers the industry keeps private (C6), each with definition, method, n, as-of date and audit status, in a format a journalist can cite from the page alone (P3) and a sceptic can download.

**Layout (desktop).**
1. **Header** (dark).
2. **Report masthead.** Eyebrow "The Open Ledger · Q1 2027 · Published DD Mon 2027". H1 direction M1 "We publish the numbers this industry doesn't." Lede in two sentences on what's in it and what isn't yet. **Audit status chip**: "Unaudited (audit begins year two)" or "Audited by [firm]" (gated: C6). Buttons: Download CSV · Method (PDF) · Previous quarters.
3. **"Read this first" box**: three bullets on how to read it (definitions are fixed; we don't drop a metric because it's unflattering; changes to a definition are versioned).
4. **Headline grid (4×3 Ledger figures, large).** Grouped into four rows with eyebrows:
   - **Work**: LG-ACTIVE · LG-OFFERED · LG-HRS-MED
   - **Pay**: LG-PAY-MED (with IQR) · LG-ONTIME · LG-QUAL-PAID
   - **Fair endings**: LG-NOTICE · LG-REMOVALS · LG-APPEALS (requested / decided in SLA / reversed)
   - **Quality**: LG-IAA (vs expert ceiling) · LG-GOLD · LG-REF-REV
   Each tile: value, unit, change vs last quarter (arrow + delta, neutral colour, never green/red judgement on volume metrics), sparkline (last 4 quarters), n, "Definition" disclosure, "Detail →" M-21.
5. **"Where we fell short" section (mandatory, never empty in spirit).** Short written notes on any metric that missed its target, why, and what changes (e.g. "On-time payment was 97.2%. Two pay runs in February were a day late; we paid late compensation to 412 practitioners (LG-LATE-COMP)."). Candour pattern [PB §8.4] "If we got it wrong, we'll say so publicly."
6. **Breakdowns.** Tabs: By field · By country group · By level · By engagement length. Each tab: a sortable table plus a small-multiples chart (native, themed for dark, with in-segment labels and a source line "n = …, period …", pattern `handshake_other.md §9` Class of 2026 native charts and best 7).
7. **Method summary**: data sources, inclusion rules (e.g. active = paid in last 30 days), what counts as "required time", suppression rule (cells with n < 30 suppressed and marked), how κ is computed and the expert-ceiling reference, audit plan.
8. **Commitments status table**: C1–C22 with status (Live since / Launching / Not yet scheduled), owner function, and the metric that proves each (the public face of A-27).
9. **Previous quarters** list (date-left list layout, `handshake_other.md §8` adopt).
10. **Press box**: "Using these numbers? Cite as: [Company], Open Ledger Q1 2027, [URL], accessed [date]." with a copy button (cite-this pattern, `handshake_other.md §2`; `labelbox.md §10`).
11. **Footer.**

**Interim MVP version ("What we will publish and when").** Same masthead with "First edition: [date]". The headline grid shows the **metric names and definitions only** (no values), each tile with "Publishing [date]". Sections 7 and 8 are live (method draft and commitments status). Section 5 becomes "How we'll report shortfalls". The CSV button is replaced by "Get the first edition by email".

**Components and states.** Figure tiles: live, suppressed (n < 30 "Suppressed: fewer than 30 cases"), not applicable, restated (asterisk with a restatement note and link to the change log). Tables: sortable, keyboard accessible, CSV per table. Charts: SSR SVG with data table toggle. Quarter selector: current and archive. Error: if the data service fails, the static published snapshot renders (the report is a versioned, immutable build per quarter).

**Competitor patterns combined.** Handshake research dark theme, native charts with sample sizes, data-feature "jump to" rail (`handshake_other.md §9, §10, §12`; best 5, 7). Mercor research stat strip and "as-of" lesson (`mercor_core_2.md §D` avoid: charts without timestamps). Labelbox About fact strip (`labelbox.md §4`).
**Deliberately different:** nobody publishes these figures [PB PP10, PP11]; we include shortfalls and a commitment status table; numbers are immutable per quarter with restatements tracked.

**Differentiators surfaced.** C6 primarily; proof for C1, C2, C4, C5, C7, C10, C13, C16, C17 via metrics; commitment status for all.

**Mobile.** Masthead stacked; headline grid becomes one column per group with tiles 2-up; breakdown tables become field cards with a "Show table" toggle (horizontal scroll within the table container only, with a visible scroll cue; no page-level horizontal scroll). Sticky "Download CSV" not used; instead a sticky section jump bar (Work · Pay · Endings · Quality).

**Accessibility.** Dark theme contrast checked (ink-900 dark on paper-dark ≥ 12:1; all chart text ≥ 4.5:1); charts have tables; deltas described in words ("down 1.2 points from Q4"); no colour-only encoding.

**Instrumentation.** CSV downloads; definition opens per metric; time on "Where we fell short"; citation copy events; inbound referrers (press pickup); archive views.

**Open questions.** Audit partner and year-two scope; whether to publish per-client project agreement (only aggregated, unless the client consents); embargo process for an exclusive (playbook §8.2 suggests one outlet first).

---

## M-21 Ledger figure detail (template)

| | |
|---|---|
| **Route** | `/ledger/:metric` (e.g. `/ledger/realised-pay`) |
| **Audience** | Press, lab diligence, sceptical practitioners |
| **Priority** | v1 |
| **Mood** | Dark "lab" |
| **Entry points** | Every Ledger figure's "Method" / "Detail" link sitewide; M-20 tiles |
| **Exits** | M-20; related metrics; CSV for this metric |
| **Primary action** | "Download this metric (CSV)" |

**Goal.** One metric, fully explained: definition, history, method, breakdowns, caveats, and change log, so any number on the site can be traced to its source in one click.

**Layout.**
1. **Header**; breadcrumb Ledger › Realised pay.
2. **Metric masthead.** Name, one-sentence definition (bold), current value with as-of, n, audit status. "Which commitment this proves: C6, C1".
3. **History chart.** Quarterly line (or bars for counts) with the target line where a target exists (e.g. 100% for LG-QUAL-PAID), annotations for definition changes, hover/focus tooltips with exact values. Native SVG, themed.
4. **Definition card (full).** Numerator, denominator, inclusion/exclusion rules, data source system, refresh cadence, suppression rule.
5. **Breakdowns** (by field, country group, level) as tables with n.
6. **"Where this number appears on the site"**: list of pages using it (enforces one source of truth; contrast metric drift across competitors, `mercor_core_2.md` worst 1).
7. **Caveats and known issues.**
8. **Change log** (definition versions).
9. **Related metrics** and footer.

**States.** Metric not yet published (definition and planned first date only); metric suppressed this quarter; metric retired (reason, last value, successor). **Competitor patterns.** Mercor leaderboard detail template's metric label footer and stat strip (`mercor_content.md §3`), minus truncated axes (we always start counts at zero and mark axis breaks; `mercor_content.md` worst 4). Handshake research article TL;DR + figure captions (`handshake_other.md §13`). **Differentiators.** C6 traceability. **Mobile.** Chart full width with data table toggle; definition card first after masthead. **Accessibility.** Chart table alternative; axis labels ≥ 12px. **Instrumentation.** Arrivals by source page (which on-site numbers prompt checking); CSV downloads. **Open questions.** Whether to expose metric APIs publicly (JSON endpoint) for journalists; proposal: v2.

---

## M-22 Guides for practitioners (index + article)

| | |
|---|---|
| **Route** | `/guides`, `/guides/:slug` |
| **Audience** | Practitioners (new and current) learning how standards, reviews and challenges work; search traffic |
| **Priority** | v1 |
| **Mood** | Paper, docs-like reading layout |
| **Entry points** | Search ("how RLHF preference ranking works", "how to write a rubric"); M-16 answers; E-52 in-app help; M-06 |
| **Exits** | Live brief chips inside articles → M-05; related guides; M-03 |
| **Primary action** | In-article: "Briefs that use this skill" chips → Apply |

**Goal.** Teach the craft (how a standard is applied, how a Referee reviews, how to challenge a review, how calibration rounds work) in practitioner language, and bridge each guide to open briefs that use that skill.

**Index layout.** H1 "Guides" + search; category tabs (Getting started · Standards and verdicts · Reviews and challenges · Pay and admin · Your record); featured guide + grid of guide cards (title, 2-line summary, read time, "Updated DD Mon", author with field). No sales CTA on the index.

**Article layout.**
1. Breadcrumb; H1; byline (author name, field, level; reviewer name) + "Updated DD Mon"; read time.
2. **Key takeaways / Contents tab switcher** at the top (pattern `mercor_content.md §10`, best 4).
3. Two-column: sticky TOC with scroll-spy (left, desktop) and article column (68–75ch, 18/1.65).
4. Body furniture: worked examples in a **real-screen frame** (e.g. a W-03 rubric grading row), "Good verdict / weak verdict" pairs with the reason (avoid identical example pairs, `mercor_core_1.md §6` issues), callouts for the one-line takeaway, question-form H2s mirrored in an FAQ block (snippet-friendly).
5. **"Briefs that use this skill"** live chips (title, rate, terms chip) inside and at the end of the article (content-to-brief bridge, `mercor_content.md` best 5).
6. Related guides; closing card "Join a panel".

**States.** Outdated guide (> 12 months): banner "Reviewed DD Mon YYYY; some steps may have changed"; retired guide 301 to successor. No live briefs for the skill: chips replaced by "Get notified".
**Competitor patterns.** Mercor docs article furniture (comparison tables, bold-lead bullets, info callouts, `mercor_core_1.md §6`) and resource article template (`mercor_content.md §10`), plus Handshake mission detail's requirements/learn/build split for practical guides (`handshake_other.md §6`). **Deliberately different:** named, dated, reviewed authors (Mercor guides are anonymous and undated); sticky TOC (not dead sidebars); expert-first CTA (Mercor's content layer pushes sales CTAs, `mercor_content.md` worst 1). **Differentiators.** C10 (how challenges work), C3 (standards versioning), C1 (calibration is paid). **Mobile.** TOC as a "Contents" sheet; takeaways open by default; chips horizontal-wrap. **Accessibility.** Code and tables as text, never images (`mercor_content.md` worst 10). **Instrumentation.** Search entries; scroll depth; chip clicks to briefs. **Open questions.** Paid authorship rates for practitioner-written guides.

---

## M-23 Press / newsroom

| | |
|---|---|
| **Route** | `/press` |
| **Audience** | Journalists, analysts, podcast producers |
| **Priority** | v1 |
| **Mood** | Paper |
| **Entry points** | Footer; M-20 press box; M-14 "talk to them yourself"; search for the company name + press |
| **Exits** | Press email; Open Door request form (inline); fact sheet download; M-20; brand assets (S-23, v2) |
| **Primary action** | "Email the press desk" (secondary: "Request to talk to practitioners without us in the room") |

**Goal.** Give a reporter, in the first screen, a human contact, the current fact sheet (from the Ledger), our stance on the questions they will ask (classification, AI screening, monitoring, which labs), and a route to talk to practitioners unsupervised (C21).

**Layout.**
1. **Header.**
2. **Hero.** H1 "Press". First line: press email and phone with response window ("We answer press within one business day"). Pattern: press contact first (`handshake_other.md §11`, best 10).
3. **Fact sheet card (Ledger-fed).** Founded, HQ, ownership summary (C16, link M-24), LG-ACTIVE, LG-PAY-MED, LG-ONTIME, LG-NOTICE, fields served, countries; "as of"; Download PDF (generated from the same data; no hand-typed numbers; contrast `handshake_other.md §11` 18M vs 25M on one page).
4. **"Our positions" (honest answers).** Short Q&A cards adapted from [PB §8.4]: Are your practitioners employees? (C20 stance only once counsel approves) · Do you use AI interviewers? (C8) · Do you monitor screens? (C9) · Which labs do you work for? (C13) · Does this work replace lost jobs? (S2). Each links to the governing page.
5. **Open Door for press (C21).** Explanation (opt-in practitioners, no staff present, no quote review) + inline request form: name, outlet, beat, topic, field of practitioner wanted, deadline. Submission SLA.
6. **Announcements** (reverse chronological, true date order; contrast `mercor_core_2.md §C`): date, headline, 1-line dek. Includes incidents and corrections, framed with context (Mercor surfaced a security post unframed, `mercor_core_2.md §C` issue 4; we frame incidents with what happened, impact and remediation).
7. **Coverage** (once earned): outlet + headline + date (headline-led press cards, `mercor_core_1.md §1` adopt).
8. **Boilerplate (two-column)**: bold one-line thesis + factual paragraph, copy button (pattern `mercor_core_2.md §C`, adopt).
9. **Media assets**: logo files and leadership headshots (S-23 later).
10. **Footer.**

**States.** No coverage yet: section hidden (not "As seen in" placeholders). Open Door form: success with reference number and expected reply date. **Competitor patterns.** Handshake newsroom structure (`handshake_other.md §11`); Mercor 2-col boilerplate (`mercor_core_2.md §C`); Labelbox source-logo cards (`labelbox.md §7`). **Differentiators.** C21, C6 fact sheet, C13, C20, honesty lines S1–S2, M2. **Mobile.** Contact block sticky at top of page on first screen; Q&A cards accordion. **Accessibility.** Fact sheet as a `<dl>`; PDF tagged. **Instrumentation.** Open Door requests; fact-sheet downloads; boilerplate copy events. **Open questions.** Who staffs the press desk SLA; whether practitioners are compensated for press interviews (proposal: yes, at their rate, disclosed).

---

## M-24 About / independence

| | |
|---|---|
| **Route** | `/about` |
| **Audience** | Practitioners and labs doing diligence; press; candidates |
| **Priority** | MVP |
| **Mood** | Paper (lab-side visitors are offered "Independence detail for labs" → M-31) |
| **Entry points** | Footer; M-01; M-23 fact sheet; M-31 |
| **Exits** | M-31 (lab detail); S-22 careers; M-20; M-07 |
| **Primary action** | Audience-dependent CTA in the closing band ("Join a panel" / "Scope a project"); no hero CTA |

**Goal.** Say who we are, who owns us (C16), who leads us, where we are, and what we believe, with a signed letter that makes the commitments personal and accountable.

**Layout.**
1. **Header.**
2. **Hero.** Eyebrow "About". H1 direction: the core idea [PB §1.2] in one sentence. Lede: one sentence on independence.
3. **Fact strip (5-up, hairlines)**: Founded · HQ and offices · Ownership ("Founder and investor owned. No AI lab or hyperscaler holds equity", gated: C16) · LG-ACTIVE · Commitments live (count of C# marked live, linking to M-20 status table). Pattern: Labelbox About 5-up fact strip (`labelbox.md §4`, best 8).
4. **Ownership summary (the independence block)**: a simplified cap-table chart (founders, employees' option pool, named investors by category with percentage bands), governance facts (board composition, no lab board seats, no exclusivity agreements), "Last updated after the [Series] round on DD Mon". Link → M-31.
5. **CEO letter card**: signed letter (with signature), 6 short paragraphs: why the human layer matters, what we promise practitioners, what we promise labs, what we publish, and the honesty clause ("We won't tell you this work replaces lost jobs", S2 followed by P6 per [PB §7.4]). Pattern: Handshake CEO letter card with signature (`handshake_other.md §1`, best 9).
6. **Leadership grid**: portraits in the duotone treatment, name, role, one line of prior practice; board below (compact list on mobile; contrast the 10-screen board grid in `handshake_other.md §1`).
7. **What we believe** (3–4 principles mapped to pillars, each linking to its proof page).
8. **Offices** (text list with addresses; no stock skyline photos).
9. **Closing band (two CTAs by audience)** + careers link with the practitioner-deflection note ("Looking for paid expert work? That's not a staff job. Open briefs →"; pattern `mercor_core_1.md §3`, best 10).

**States.** Pre-live C16: ownership block shows the facts that are true now (e.g. "No lab holds equity") without the governance claims not yet in place. Leadership portrait missing: initials in serif on `surface-sunk`, not an empty gradient square (`handshake_other.md §1` issue). **Competitor patterns.** Labelbox About fact strip and chapters (`labelbox.md §4`); Handshake CEO letter and leadership grid (`handshake_other.md §1`); Mercor Mission awards table *not* used (no awards). **Deliberately different:** ownership is the headline fact (Pillar 5), not valuation or growth ([PB §4.3] never lead with valuation). **Differentiators.** C16, C6 counts, commitments status. **Mobile.** Fact strip 2-up wrapped; cap-table chart becomes a stacked bar with a table; board as a list. **Accessibility.** Signature image has the signer's name as text; chart with table. **Instrumentation.** Ownership block views from lab visitors; M-31 click-through; careers deflection clicks. **Open questions.** Granularity of cap-table disclosure (bands vs exact); whether to name investors before close of round.

---
# Part B. Lab side (M-30 to M-44)

**Lab-side conventions (in addition to §0).**
- Default mood is dark "lab" (Part 1 P8): same type, components and tokens, `paper`-dark ground. Forms (M-43, M-44) and the trust centre's document sections use paper for legibility; the header switch still reads "AI labs".
- Lead order everywhere: Pillar 5 (independent and secure) → Pillar 1 (verification is the bottleneck) → Pillar 4 (measured, published) [PB §1.3]; the two gates first, then measured signal [VL §0].
- One CTA verb: **"Scope a project"** → M-43. Secondary actions are named for what they deliver ("Request the diligence pack", "Request a blind ablation").
- Never: "cheapest", unnamed logo claims, "millions of experts", "data factory", implied knowledge of a rival lab's work, disparagement of crowd workers [PB §4.2]. No customer logo appears without written permission; NDA cases use a sector pill (pattern `labelbox.md §9`).
- Every quality number carries n, method and period (P3). Security claims state true status ("SOC 2 Type II: audit in progress, report expected [quarter]") [PB §10.1].
- Practitioner-deflection: every lab page footer row carries "Are you a practitioner looking for briefs? → For practitioners" (fixes Labelbox's sales-form toggle, `labelbox.md §20`).

## M-30 For AI labs (hub)

| | |
|---|---|
| **Route** | `/labs` |
| **Audience** | Post-training and evaluation leads at frontier labs; research engineers; procurement and security as secondary readers |
| **Priority** | MVP |
| **Mood** | Dark "lab" |
| **Entry points** | M-01 lab segment; header switch "AI labs"; outbound sales emails; research readers from M-41/M-42; conference links |
| **Exits** | M-31, M-32 (gates); M-33 (quality); M-34/35/36 (services); M-37 (network); M-39 (cases); M-43 scope |
| **Primary action** | "Scope a project" |

**Goal.** Pass the two gates on the first screen (independent ownership, secure handling of the lab's recipe), then show measured signal (agreement vs expert ceiling, gold accuracy, credential verification), then the services, then a low-friction scoping form.

**Layout (desktop).**
1. **Header** (dark; AI labs segment active; CTA "Scope a project").
2. **Hero (split).** Left (cols 1–7): eyebrow "For AI labs". H1 direction L12 "Answers are abundant. Trustworthy verdicts are scarce." (usable now) or L1 "Judgment you can audit." (gated: C16). Lede: one sentence each on independence, security and measured agreement. CTAs: "Scope a project" + text link "Request the diligence pack" (→ M-32 request). Right (cols 8–12): **the gates card**, two stacked rows, each with a status and a proof link: **Independent**: "No lab or hyperscaler holds equity. No exclusivity." (→ M-31, gated: C16). **Secure**: "Per-client data segregation. SOC 2 Type II: [true status]. Breach notification within [N] hours." (→ M-32). Under the card, a third row **Measured**: LG-IAA median vs expert ceiling, n projects (→ M-33).
3. **"Why expert verification is the bottleneck" (Pillar 1, short).** Two-column band: left 3 paragraphs (correlated machine-judge errors, reward hacking, hurried human checks get gamed) [PB §2.3]; right three evidence cards with citations (PP4, PP5, PP6). Honesty marker on uncertain claims (P7 "the mechanism is evidenced, the trend is uncertain").
4. **"What we deliver" (services row).** Three cards (Evaluations and rubrics → M-34; Expert preference and SFT data → M-35; Environments and verifiers → M-36, "v1" badge until live). Each: one-line outcome, brief types, typical turnaround range, "What ships" list (3 items), link.
5. **"How a project runs" (pipeline diagram, coded).** Four columns with arrows: **Scope** (objective, standards, security tier) → **Panel** (fields, credential checks, pseudonymous practitioners) → **Judge and referee** (author verdicts, Referee review, rework, gold checks) → **Deliver** (batches with datasheet: credential mix, standards version, κ, gold accuracy, authenticity attestations). Pattern: Handshake ATLAS pipeline diagram (`handshake_other.md §16`, best 4) and Labelbox input → engine → output diagram (`labelbox.md §1`, best "YOU DECIDE / WE RUN / YOU GET"). Each column links to the portal screen that implements it (L-02, L-07, L-11, L-16) as small real-screen frames.
6. **Quality proof panel.** A coded **sample inspector** (real-screen frame of L-13): one item, three practitioner verdicts, Referee note, standard clause cited, κ for the batch with n, and a "gold item" marker. Below: LG-IAA, LG-GOLD, LG-REF-REV with method links → M-33. Pattern: Mercor master-detail sample task with verdict banner (`mercor_content.md §4`, best 2), Labelbox rubric visual (`labelbox.md §18`).
7. **Network snapshot.** Credential-mix strip (verified counts by credential type and field, LG-CRED-VER share verified against primary records) → M-37. Pattern: Labelbox credential-mix stat block (`labelbox.md §14`, best 4), with a single network definition (LG-ACTIVE) so supply and demand sides never diverge (`alignerr.md §9` 100K vs 2.6M).
8. **Why fair terms make better data** (Pillar 2 for buyers, L9 "Stable panels make stable data."). Short band: practitioner retention and notice compliance figures (LG-NOTICE), with one line on why unhurried, unsurveilled experts produce more reliable verdicts (PP6, [PB §2.3]).
9. **Cases teaser** (v1 when M-39 exists): two case cards with sector pill, title in outcome form, 3-stat strip. MVP: section omitted.
10. **FAQ (buyer questions, 6)**: Who owns you? Where does our data live and who can see it? How do you stop practitioners using AI? Can we audit agreement and gold accuracy ourselves? Can we bring our own standards and gold set? How fast can you ramp a niche panel? (answer with an honest range and the "we'd rather ramp slower than dilute the signal" policy, L10).
11. **Closing CTA (split card)**: "Tell us what you need verified." + inline first field of M-43 (work email) + Continue.
12. **Footer** with practitioner deflection row.

**Components and states.** Gates card statuses must reflect A-27 (Live / In progress with date); if SOC 2 is in progress, the chip reads so in words (P6, [PB §10.1]). Quality panel pre-live (fewer than 3 delivered projects): "We report κ and gold accuracy per project from the first batch. Ask for a pilot." with the method visible. Diagram: static SVG fallback.

**Competitor patterns combined.** Labelbox Terra narrative arc and coded diagrams (`labelbox.md §17`, best 2–3); Mercor Evals case cards and annotated decision chart (`mercor_core_1.md §9`); Handshake research dark mood (`handshake_other.md` best 5); Mercor Enterprise's security headline as objection handling (`mercor_core_1.md §7` "Your security team is going to ask about us.") as a *pattern* (we write our own line).
**Deliberately different:** gates before features; no "used by N% of top labs" claims; no network-size headline; a pipeline that shows the human review loop explicitly; no autoplay demos.

**Differentiators surfaced.** C16 (ownership, segregation, SOC 2 status, credential checks, κ and gold per project, ablation offer, authenticity controls), C6 (public figures), C2/C4 (fair terms → stable panels), C13 (practitioners told the client sector, which buyers should know).

**Mobile.** Hero then gates card as two full-width rows; pipeline diagram becomes a vertical 4-step list with the frames dropped (text only, labelled); sample inspector cropped to the verdicts and κ; sticky "Scope a project". Target ≤ 14 screens (Labelbox home mobile ran ~27).

**Accessibility.** Diagram has an ordered-list equivalent; dark theme contrast ≥ 4.5:1 for all text including eyebrows (contrast Labelbox's near-invisible dark H1s, `labelbox.md §18–19`); charts with tables.

**Instrumentation.** Gates-card link clicks (which gate buyers check first); diligence-pack requests; service card CTR; sample inspector interaction; scope-form start from the closing card; account-based attribution (company domain) where consented.

**Open questions.** Whether to name current clients at launch (needs written permission); whether to show price ranges (labs rank cost below quality [VL §1]; proposal: no price on the hub, "pricing per scoped project" in FAQ).

---

## M-31 Independence and ownership

| | |
|---|---|
| **Route** | `/labs/independence` |
| **Audience** | Lab leadership, procurement, diligence teams; press |
| **Priority** | MVP |
| **Mood** | Dark "lab" with paper document cards |
| **Entry points** | M-30 gates card; M-24 ownership block; M-32 cross-link; diligence emails |
| **Exits** | "Request the diligence pack" (L-26 preview / form); M-32; M-43 |
| **Primary action** | "Request the diligence pack" |

**Goal.** Prove neutrality by structure, not by promise (L4): cap table summary, governance, exclusivity policy, conflict rules, and what would change if ownership changed.

**Layout.**
1. **Header.**
2. **Hero.** H1 direction L4 "Independent by ownership, not by promise." (gated: C16). Status line: "Ownership facts as of [date], after [round]. We update this page within 10 business days of any change in equity or board composition."
3. **Ownership chart** (coded stacked bar + table): categories (founders, employees, named investors with fund names, others), percentage bands, voting vs non-voting. Explicit row: "AI labs and hyperscalers: 0%" (gated: C16).
4. **Governance facts** (definition list): board composition and seats; observers; information rights (who can see client data: no investor); protective provisions relevant to neutrality.
5. **Our neutrality rules** (numbered policy): no exclusive ownership of the network by any client; no data from one client used for another; client work segregated by team and system (link M-32); staff conflict-of-interest rules; what happens if a lab seeks to invest (board-level process, client notification).
6. **"If this changes"**: notification commitment to clients (N days before close where legally possible) and the right to terminate.
7. **Diligence pack request card** (inline form: work email, company, role; NDA click-through; SLA for delivery). Pack contents listed: cap table summary, classification opinions (C20), practitioner IP warranties, SOC 2 report or bridge letter, subprocessor list.
8. **Footer.**

**States.** Pre-live (any element not yet true): the element is omitted, never stated as a plan in the present tense. Form success: "We'll send the pack to [email] within 2 business days after NDA." **Competitor patterns.** No competitor has this page (Scale's defence was a promise of process, [VL §1 G1]); layout from Labelbox About investor panel (`labelbox.md §4`) and the Frontier Summit facts list (`mercor_core_1.md §8`). **Differentiators.** C16 (ownership), C20 (in pack), C19. **Mobile.** Chart → table first; policy list stays numbered. **Accessibility.** Chart table; definition list semantics. **Instrumentation.** Pack requests by company domain; time on ownership chart; referrals from M-30. **Open questions.** Investor consent to be named; notification-before-close feasibility (counsel).

---

## M-32 Security and trust centre

| | |
|---|---|
| **Route** | `/trust` |
| **Audience** | Lab security reviewers, procurement, privacy and legal |
| **Priority** | MVP |
| **Mood** | Dark masthead, paper document body |
| **Entry points** | M-30 gates card; footer; security questionnaire links; L-20 (portal) "Public trust centre" |
| **Exits** | Request reports under NDA; subprocessor list (S-18); responsible disclosure (S-21); status page (S-12); M-43 |
| **Primary action** | "Request security documentation" |

**Goal.** Answer a security reviewer's questions in two clicks (P6): true compliance status, where data lives and who can touch it, supply-chain controls, incident and breach-notification commitments, and a request path for reports.

**Layout.**
1. **Header.**
2. **Masthead.** H1 "Trust centre". Status row of **compliance pills with true status** in words: "SOC 2 Type II: audit window open, report expected [quarter]" / "ISO 27001: not started" / "GDPR: DPA available" (pattern: Labelbox compliance pills, `labelbox.md §1`, best 9; plus the honesty rule [PB §10.1]; contrast Labelbox's ISO claimed but not badged, `labelbox.md §8`). Last reviewed date.
3. **Data-handling diagram (coded).** Data plane (per-client segregated workspace; client data never leaves it; practitioners work in a sandboxed browser workspace with copy/download controls) vs control plane (our identity, access, logging), with a band of controls (encryption at rest/in transit, SSO, access logging). Pattern: Labelbox data-plane/control-plane diagram (`labelbox.md §8`, best 9) redrawn in our style.
4. **Controls index (left sticky nav + sections).** Access control and least privilege; client data segregation (team, system, storage); practitioner workspace controls (no download of client content, watermarking where requested, NDA, per-brief access expiry); supply-chain security (dependency pinning, SBOM, package provenance; the threat class that hit the industry in 2026, [VL §1 G2]); vulnerability management and pen testing; incident response and **breach-notification SLA** (to clients and to practitioners, C15, C16); business continuity; data retention and deletion schedule; subprocessors (→ S-18).
5. **Practitioner data protections** (short section; buyers care that the people are protected too): minimum PII, identity documents retention, screening recordings never sold or used for training (C15).
6. **Policy library**: list of policies with "Request under NDA" buttons per item (Labelbox's list was plain text with no access path, `labelbox.md §8`).
7. **Security questionnaire**: "Send us your questionnaire" upload or "Request our pre-filled SIG / CAIQ".
8. **Contact**: security email, responsible disclosure link, status page link.
9. **Footer.**

**States.** Request form: success with SLA; NDA click-through required for reports. Status page link shows live incident badge if an incident is open ("1 open incident: see status"), never hidden. **Competitor patterns.** Labelbox security page (`labelbox.md §8`); Mercor's security strip as compact cards (`mercor_core_1.md §4`). **Deliberately different:** status in words; request paths per document; supply-chain section; practitioner protections. **Differentiators.** C16, C15. **Mobile.** Section nav becomes a select; diagram becomes a 2-row stacked diagram with labels. **Accessibility.** Diagram text alternative; pills with text. **Instrumentation.** Document requests by type; questionnaire uploads; time to first request from M-30. **Open questions.** Which audit firm and timeline; whether to offer a third-party trust-portal vendor or self-host.

---

## M-33 The Referee Standard (quality method)

| | |
|---|---|
| **Route** | `/labs/quality` |
| **Audience** | Research leads evaluating signal quality; data-quality engineers |
| **Priority** | MVP |
| **Mood** | Dark "lab" |
| **Entry points** | M-30 quality panel; M-34/35/36 "How we measure"; M-41 research; case studies |
| **Exits** | M-44 ablation request (v2; MVP: "Ask for a pilot" → M-43); M-37 network; M-42 method papers |
| **Primary action** | "Scope a pilot" (→ M-43 with `type=pilot`) |

**Goal.** Explain and evidence how verdicts are made trustworthy: qualified Referees, measured inter-rater agreement against an expert ceiling, gold sets, authenticity controls that don't rely on detectors alone, reward-hack hunting on rubrics, and a blind ablation offer.

**Layout.**
1. **Header.**
2. **Hero.** H1 direction L3 "Every score comes with its agreement rate." (gated: C16). Lede: "Here's how we measure it, and what we do when it falls short."
3. **The standard in five parts (numbered columns)**: (1) Qualified Referees (field-matched, calibrated; C10) · (2) Agreement measured (κ per project vs expert ceiling, reported per batch) · (3) Gold sets (client or ours, accuracy reported) · (4) Authenticity (process evidence, workspace controls, Referee review; detectors only as a weak signal; L6 lab-side line) · (5) Independent check (blind ablations offered; L14 "We look for the errors your models agree on", gated: method must exist).
4. **Agreement explained (annotated chart).** A distribution of project κ values with the expert-ceiling band marked (reference: GDPval human-human agreement 71% [VL §6]), annotated "what we do below the line" (rework, recalibration, Referee review). Pattern: Mercor Evals annotated decision chart (`mercor_core_1.md §9`, best 8).
5. **Rubric visual.** A coded standard (criteria rows × 0/1/3/5 score chips, legend), with how criteria are versioned (C3 Rule Lock applies to clients too: changes are noticed to practitioners with a grace period, which protects consistency). Pattern: Labelbox rubric table + rating legend (`labelbox.md §18`, best 7).
6. **Review loop diagram**: author → Referee → rework or approve → escalate → second Referee on challenge (C10), with LG-REF-REV.
7. **"When quality falls short"**: the actual protocol (alerts in L-11, pause and recalibrate, client notification thresholds) and a sample quality report page (real-screen frame of L-11 Quality dashboard with n and method on every chart).
8. **Evidence and limits**: what our numbers can and can't tell a buyer (κ measures consistency, not correctness; gold accuracy depends on gold quality); links to method papers (M-42).
9. **Ablation offer**: what a blind ablation is, what we need, timeline; CTA "Request a blind ablation" (v2 → M-44; MVP shows "Available from [date]; ask about a pilot").
10. **FAQ (5)** and closing CTA.

**States.** Pre-live: charts show method with illustrative (labelled) data, never presented as results. **Competitor patterns.** Handshake research credibility mechanics (IAA %, n, limitations, `handshake_other.md §13`, best 3); Mercor APEX CI whiskers and monospace numerals (`mercor_content.md §1`); Labelbox rubric visual (`labelbox.md §18`). **Deliberately different:** limits stated; reported per project not as a marketing average; authenticity without spyware (reconciles C9 and C16, [PB §9] item 8). **Differentiators.** C16, C10, C3, C9. **Mobile.** Five parts as stacked cards; chart full width with table toggle. **Accessibility.** Rubric visual is a real table. **Instrumentation.** Section dwell (agreement vs authenticity interest); pilot requests. **Open questions.** Which expert-ceiling reference per domain; publishing κ distributions across clients needs aggregation rules.

---

## M-34 Services: Evaluations and rubrics (service template, reference instance)

| | |
|---|---|
| **Route** | `/labs/evaluations` |
| **Audience** | Evaluation leads, research engineers building eval suites |
| **Priority** | MVP |
| **Mood** | Dark "lab" |
| **Entry points** | M-30 services row; M-41 research; search ("expert-written eval rubrics"); outbound |
| **Exits** | M-43 scope (prefilled `service=evaluations`); M-33; M-39 cases; M-42 |
| **Primary action** | "Scope an evaluation" (→ M-43, the same CTA verb family: "Scope a project" with service prefilled) |

**Goal.** Explain the service in the buyer's question order (Terra arc, `labelbox.md §17`, best 3): why this is hard → what ships → options table → how it works → samples → FAQ → CTA.

**Template sections (shared by M-34, M-35, M-36).**
1. **Header.**
2. **Hero (split).** Left: eyebrow "Evaluations and rubrics"; H1 direction for this service, e.g. "Expert-written evaluations your models can't game." (claim only with method, C16). Lede (2 lines). CTA + "See a sample" anchor. Right: **coded artefact hero** (the service's real artefact, e.g. a rubric-graded item with criteria chips, two model responses, Referee notes). Pattern: Labelbox Terra coded "episode viewer" hero (`labelbox.md §17`; `screenshots/alignerr/labelbox_com_products_terra__desktop.jpg`).
3. **Stat strip (4-up, Ledger-fed or project-aggregated)**: e.g. criteria authored, fields covered, median κ on rubric grading, median turnaround to first batch. Each with n and period.
4. **WHY THIS IS HARD** (eyebrow): left H2, right numbered list (01 Realism over difficulty, citing the over-specification critique [VL §1 #3]; 02 Verifiers that hold up under optimisation [PB PP5]; 03 Graders qualified in the field).
5. **WHAT SHIPS** card: 3 columns (Eval items · Rubrics/standards · Grading runs and reports), each with deliverable pills (formats: JSONL, rubric schema, grading logs, datasheet).
6. **OPTIONS (spec table)**: rows = engagement shapes (Pilot · Eval suite build · Ongoing grading · Rubric audit of your existing suite), columns = what you get · panel size · typical timeline · quality reporting · best for. Pattern: Terra spec table (`labelbox.md §17`, best "spec table for offering variants").
7. **HOW IT WORKS**: 4 numbered steps (Scope standards with your researchers → Author and referee → Grade and calibrate against gold → Deliver with datasheet), with a small coverage grid (fields × task types, dashed cells = panel forming; pattern Terra coverage heat-grid, `labelbox.md §17`).
8. **SAMPLES**: 2–3 inspectable sample items (Task / Rubric / Graded response tabs, pass/fail banner), labelled "Illustrative, written for this page" (pattern: `mercor_content.md §4`, best 2).
9. **SECURITY NOTE** (compact strip): segregation, NDA, no reuse across clients (L5), link M-32.
10. **FAQ** (left sticky H2, right accordion; pattern Terra FAQ `labelbox.md §17`): Do we own the suite afterwards? Can you use our standards? How do you prevent rubric gaming? What credentials do graders hold? How fast can you start? What does it cost? (honest: scoped per project).
11. **CTA**: "Tell us what you need evaluated." + inline email → M-43.
12. **Footer.**

**M-34 specifics.** Hero artefact = rubric-graded response; options include "Rubric audit"; samples = legal reasoning and clinical triage items.

**States.** Pre-live stat strip: hidden until ≥ 3 projects; replaced by "What we report on every project" list. Samples load statically. **Competitor patterns.** Labelbox Terra arc (`labelbox.md §17`), Mercor Evals (`mercor_core_1.md §9`: numbered "three questions", named case cards, delivery timeline in the closing CTA), Handshake benchmark rows (`handshake_other.md §14`). **Deliberately different:** realism stated as a design goal; quality reported per project; no "largest network" superlative (`mercor_core_1.md §9` issues). **Differentiators.** C16 (κ, gold, segregation, no reuse), C10 (field-qualified graders), C13 (practitioners know the sector). **Mobile.** Spec table becomes per-option cards; coverage grid becomes a field list with counts; samples as stacked tabs. Sticky CTA. **Accessibility.** Tabs per ARIA; tables real. **Instrumentation.** Options-table row interest (hover/expand), sample tab usage, CTA by section. **Open questions.** Which sample domains have consenting authors; whether to show indicative pricing bands.

## M-35 Services: Expert preference and SFT data

Same template as M-34, with these slots and differences:
- **Route** `/labs/expert-data`; **Priority** MVP; **Primary action** "Scope a data project".
- **Hero artefact**: a pairwise / ranked preference item (two or four model responses, rank control, practitioner reason, Referee agreement badge), from W-02 (`app_screens/alignerr/37_task_llm_preference_side_by_side_text.png` layout pattern, restyled).
- **Why this is hard**: 01 Preference signal is only as good as the judge's expertise; 02 Rushed judges get gamed (PP6); 03 Human means human (authenticity, L6).
- **What ships**: preference pairs and rankings with reasons; SFT reference responses; per-item metadata (credential, standard version, Referee outcome); datasheet.
- **Options**: Pilot batch · Ongoing preference programme · SFT reference set · Red-team / safety preference (Protected Assignment terms apply, C14).
- **Samples**: one clinical, one code-review, one legal ranking.
- **FAQ adds**: How do you handle sensitive content work? (C14, premium pay, step-away rule: this reassures buyers on welfare and reputational risk, [VL §1 #8]).
- **Mobile, a11y, metrics**: as M-34. **Open question**: volume tiers we can commit to per field without breaching C7 intake discipline.

## M-36 Services: Environments and verifiers

Same template, with:
- **Route** `/labs/environments`; **Priority** v1; **Primary action** "Scope an environment".
- **Hero artefact**: a coded environment card: task statement, tool list, verifier checks with pass/fail per check, practitioner-authored rubric criteria, a "reward-hack probe" row (pattern: Handshake ATLAS pipeline and grading gates, `handshake_other.md §16`; Labelbox environments collage, `labelbox.md §18`).
- **Why this is hard**: environments break and get reward-hacked [VL §1 #4]; realism; verifiers need domain judgment.
- **What ships**: environment specs, task sets, verifiers and rubric graders, meta-evaluation of verifiers against expert stack-ranks, compatibility with the lab's sandbox framework.
- **Options**: Verifier audit · Domain task set · Full environment build · Ongoing maintenance.
- **Pre-launch state (until v1)**: page renders a "Coming [quarter]" variant with the method and a "Register interest" CTA to M-43 (no promised delivery).
- **Open questions**: build vs partner for sandbox infrastructure; which domains first.

---

## M-37 Practitioner network (credential mix)

| | |
|---|---|
| **Route** | `/labs/network` |
| **Audience** | Research leads assessing depth of expertise; procurement |
| **Priority** | MVP |
| **Mood** | Dark "lab" |
| **Entry points** | M-30 network snapshot; M-34/35 "Who grades"; M-33 |
| **Exits** | M-43 (prefill fields); M-03 field pages (practitioner view, for credibility); M-33 |
| **Primary action** | "Scope a project" |

**Goal.** Show depth, not headcount (L15 "Built around the domain, not the headcount"): verified credential mix, years-of-experience distribution, fields and sub-specialties, verification method, and the one network definition.

**Layout.**
1. **Header.**
2. **Hero.** H1 direction L7 "Credentials checked against the record, not the résumé." (gated: C16). The **one network number** with definition directly under the H1: LG-ACTIVE "practitioners paid in the last 30 days". Secondary figure: LG-CRED-VER.
3. **Credential mix strip** (verified counts): licensed physicians, attorneys admitted to a bar, PhDs by field, chartered/certified finance professionals, senior engineers (≥ 8 years), professional linguists; each with "verified against [source type]". Pattern: Labelbox credential-mix block (`labelbox.md §14`, best 4) with verification method and a single definition.
4. **Experience distribution** chart (years in practice, histogram, n) and **field × sub-specialty coverage grid** (dashed cells = panel forming, with forecast dates) (Terra coverage grid pattern).
5. **Field cards** (9–12): field name, sub-specialties, verified count, example credentials, link to the practitioner-side field page (M-03) "See how we recruit for this field" (buyers see the same truth practitioners see).
6. **How we verify**: per credential type, the primary source (licensing boards, bar registries, degree verification services), what happens on mismatch, re-verification cadence.
7. **How we build a panel for you** (link to L-07 panel builder frame): required credentials, languages, years; pseudonymous by default; live pool size and ramp forecast.
8. **FAQ** and CTA.

**States.** Counts below 10 shown as "Fewer than 10". Panel forming cells show forecast and "Ask about this field". **Competitor patterns.** Labelbox Alignerr page (`labelbox.md §14`), Mercor APEX named advisors/firms beside domains (`mercor_content.md §3`, best 3), applied only with consent. **Deliberately different:** one definition shared with the practitioner site (contrast 100K vs 2.6M, `alignerr.md §9`); verification method stated; no "millions". **Differentiators.** C6, C16, C7. **Mobile.** Strip → 2-up grid; coverage grid → per-field list. **Accessibility.** Charts with tables. **Instrumentation.** Field card clicks (buyer demand by field → A-05). **Open questions.** Whether to show country distribution (data-residency buyers care).

---

## M-38 Enterprise (regulated industries)

| | |
|---|---|
| **Route** | `/enterprise` |
| **Audience** | Enterprise AI teams in regulated sectors (health, legal, finance, insurance) deploying or fine-tuning models |
| **Priority** | v1 |
| **Mood** | Paper (enterprise readers include compliance and legal; paper reads as document-grade) |
| **Entry points** | Search ("EU AI Act Article 10 data documentation"); M-30 footer link; outbound |
| **Exits** | M-43 (prefill `segment=enterprise`); M-32; "Download the Article 10 documentation sample" |
| **Primary action** | "Scope a project" |

**Goal.** Lead with provenance documentation and practitioner qualifications [PB §4.2 enterprise variant], show what an Article 10-style dataset documentation pack contains, and the IP-preservation model.

**Layout.**
1. **Header.**
2. **Hero.** H1 direction L13 "Labour terms and data provenance, documented for your diligence team." (gated: C16, C19, C20). Lede on regulated deployment needs.
3. **"What your auditors will ask"**: a checklist (data origin, collection process, annotator qualifications, QA process, error rates, bias checks, retention) mapped to the document section we provide. Pattern: Mercor Evals numbered questions (`mercor_core_1.md §9`).
4. **Documentation pack specimen**: real-screen frame of L-16 delivery datasheet (credential mix, standards version, κ and gold accuracy, authenticity attestations, provenance chain), with a downloadable redacted sample PDF.
5. **IP and environment options**: work inside your environment vs ours; no reuse of your data; practitioner IP warranties forbidding former-employer material ([VL §1 #8] provenance risk).
6. **Sector cards**: health (clinical practitioner panels, privacy), legal (bar-admitted panels, privilege-safe workflows), finance (licensed analysts), each with the credential checks and typical deliverables. Pattern: Mercor Enterprise function bento (`mercor_core_1.md §7`) as plain cards.
7. **ROI evidence** (v1, with permission): case excerpts → M-40.
8. **FAQ** and CTA.

**States.** Sample PDF gated behind work email (one field). **Competitor patterns.** Mercor Enterprise structure (`mercor_core_1.md §7`) minus decorative 3D; Handshake Enterprise qualifying select reused in M-43 (`handshake_ai.md §7`). **Differentiators.** C16, C19, C20, C11 (named credit where permitted). **Mobile.** Checklist → accordion; specimen cropped. **Accessibility.** PDF tagged. **Instrumentation.** Sample PDF downloads; sector card clicks. **Open questions.** Counsel review of any Article 10 claim language (we provide documentation that supports compliance; we don't certify compliance).

---

## M-39 Case studies index

| | |
|---|---|
| **Route** | `/labs/cases` |
| **Audience** | Buyers in diligence |
| **Priority** | v1 |
| **Mood** | Dark "lab" |
| **Entry points** | M-30 cases teaser; service pages; sales emails |
| **Exits** | M-40 case detail; M-43 |
| **Primary action** | Open a case; closing "Scope a project" |

**Goal.** A proof library of outcome-titled cases with hard numbers, named only with permission, sector-pilled otherwise.

**Layout.**
1. **Header.**
2. **Hero.** H1 "Cases" + lede "Named where clients allow. Numbers in every case."
3. **Filters**: Service (Evaluations / Expert data / Environments) · Sector (frontier lab, enterprise legal, health AI, …) · Field. Search.
4. **Featured case** (40/60 split): client wordmark or sector pill, outcome title, PROBLEM / SOLUTION / RESULT three-column excerpt, untruncated (pattern `labelbox.md §1`, best 5; contrast truncated PSR text).
5. **Case grid (3-up)**: sector pill or wordmark, outcome-formula title ("[Signal type] that [outcome]"), **3-stat strip on the card face** (e.g. 1,240 items · κ 0.78 vs ceiling 0.71 · 6 weeks), "Read case →". Pattern: Labelbox outcome-titled cards with sector fallback (`labelbox.md §9`) + Mercor 3-stat strip (`mercor_core_1.md §9`); Labelbox's cards lacked metrics on the face.
6. **CTA band.**

**States.** < 3 cases: page hidden from nav; M-30 shows nothing rather than one lonely card. **Differentiators.** C16 (κ and gold on every case), C13 (sector disclosure). **Mobile.** Filters in a sheet; 1-up cards keep the stat strip as 3 stacked rows (avoid orphaned stat, `mercor_core_1.md §9` mobile). **Accessibility.** Stats as text with units. **Instrumentation.** Filter usage; case opens by service. **Open questions.** Permission workflow and approval SLA with clients.

## M-40 Case study detail (template)

| | |
|---|---|
| **Route** | `/labs/cases/:slug` |
| **Audience** | Buyers |
| **Priority** | v1 |
| **Mood** | Dark "lab" |
| **Entry points** | M-39; service pages; sales follow-ups |
| **Exits** | Related cases; M-43 prefilled with the case's service |
| **Primary action** | "Scope a similar project" |

**Goal.** One case, told in the buyer's order, with verifiable numbers and named practitioner provenance where allowed.

**Layout.** Header → **case card hero** (wordmark or sector pill, outcome title, 3-stat strip) → "At a glance" sidebar (service, fields, panel size, duration, standards version count, delivery format) → sections: The problem · What we built (artefact frame) · The panel (credential mix for this project, e.g. "38 practitioners: 22 board-certified physicians, 16 clinical pharmacists, verified against [registries]"; named-expert provenance pattern `handshake_other.md` best 2) · Quality (κ over time vs ceiling, gold accuracy, rework rate, with n) · Results (client-reported outcome, labelled as such, or our measured ablation) · What we'd do differently (candour) · Client quote (named, permitted) → related cases → CTA band.

**States.** Client-reported vs measured results labelled distinctly ("Reported by [client]" vs "Measured by us, method →"). NDA case: no logo, sector pill, numbers still shown. **Competitor patterns.** Mercor Evals named case cards (`mercor_core_1.md §9`), Mercor blog before/after tables (`mercor_content.md §7`), Labelbox PSR (`labelbox.md`). **Differentiators.** C16, C11 (practitioners credited where allowed), C2 (panel stability as a quality factor). **Mobile.** At-a-glance after hero; charts with tables. **Accessibility.** Charts with tables; quotes with attribution. **Instrumentation.** Scroll depth; CTA conversion per case. **Open questions.** Who signs off case numbers (Data + client).

---

## M-41 Research hub

| | |
|---|---|
| **Route** | `/research` |
| **Audience** | Lab researchers, academics, technical press; also senior practitioners |
| **Priority** | v1 |
| **Mood** | Dark "lab" |
| **Entry points** | Header (lab nav "Research"); footer; social; citations |
| **Exits** | M-42 articles; Paper/Dataset/Code links; M-33; newsletter |
| **Primary action** | Read; secondary "Get new research by email" |

**Goal.** Establish research credibility (Pillar 1 proof) with dated, authored, reproducible work, and connect it to how practitioners' judgment is measured.

**Layout.**
1. **Header.**
2. **Hero.** H1 "Research"; lede "What we've measured about expert judgment, with the data where we can share it."
3. **Featured item (7/5 split)**: left a figure-as-hero (e.g. a κ distribution or a verifier failure trace), right title, authors (with roles: practitioners credited as co-authors where they contributed), date, abstract, artefact pills **Paper · Dataset · Code** (pattern `handshake_other.md §12, §14`, best 1).
4. **List**: arXiv-style rows (title, 2-line abstract, tags, authors, date) with a left filter rail (Topics: Agreement and calibration · Verifiers and rubrics · Authenticity · Labour and outcomes (the C22 outcomes study when published)); sort by date.
5. **Datasets** shelf (if any released): name, licence, size, card.
6. **Newsletter card** (dark inset, email + subscribe, consent line, cadence stated; contrast `mercor_content.md §5` missing cadence).
7. **Footer.**

**States.** Fewer than 4 items: list without filters. Retracted or corrected item: visible "Corrected DD Mon" tag. **Competitor patterns.** Handshake research hub and ATLAS rows (`handshake_other.md §12, §14`); Mercor research benchmark rows with artefact chips (`mercor_core_2.md §D`, best 4). **Deliberately different:** practitioners as credited authors; the outcomes study (C22) is listed even if unflattering ("published whatever it finds", M9). **Differentiators.** C22, C16 (methods), C11 (credit). **Mobile.** Filters → select; rows stack. **Accessibility.** Figures with alt text and data. **Instrumentation.** Artefact downloads; newsletter sign-ups. **Open questions.** Open-sourcing policy for datasets built with client data (default: never without consent).

## M-42 Research article (template)

| | |
|---|---|
| **Route** | `/research/:slug` |
| **Audience** | Researchers |
| **Priority** | v1 |
| **Mood** | Dark "lab" (charts themed natively for dark; no white raster plots, `handshake_other.md §13` issue) |
| **Entry points** | M-41; citations; social |
| **Exits** | Paper/Dataset/Code; related research; M-33; M-43 for labs |
| **Primary action** | "Cite this" (copy BibTeX); for labs a quiet end card "Discuss this with our research team" |

**Layout.** Header → centred title block (date, title, authors with roles and affiliations, artefact pills) → **TL;DR** with bold lead-ins → two-column body (sticky TOC with scroll-spy left; 68–75ch column) → figures with "Figure N." captions, sample sizes and CIs → collapsible evidence rows (`<details>` per example, pattern `handshake_other.md §13`) → Limitations (mandatory heading) → **Cite box** (BibTeX + plain citation, copy button; `handshake_other.md §2`) → author cards → related → footer.

**States.** Correction notice at top when applicable; versioned PDF. **Competitor patterns.** Handshake research article kit (`handshake_other.md` best 3), Mercor blog TL;DR "In one paragraph" and numbered notes with non-involvement disclaimers (`mercor_content.md §7`). **Differentiators.** C22/C16 honesty (limitations required), C11 credit. **Mobile.** TOC as sheet; figures full width with table toggles; tables scroll inside their container. **Accessibility.** Code as text, math as MathML/accessible SVG, figures with descriptions. **Instrumentation.** Cite copies, artefact clicks, scroll depth. **Open questions.** Peer review policy before publishing (internal + external reader).

---

## M-43 Scope a project (lead form)

| | |
|---|---|
| **Route** | `/labs/scope` (accepts `?service=&type=pilot&segment=enterprise` prefill) |
| **Audience** | Lab and enterprise buyers ready to talk |
| **Priority** | MVP |
| **Mood** | Paper (focus mode: header reduced to wordmark + "Back"; no footer columns) |
| **Entry points** | Every lab-side "Scope a project" CTA; M-01 lab segment; closing CTA cards with the email already typed |
| **Exits** | Confirmation with a booking link; M-32 / M-31 while waiting; practitioner deflection to M-02 |
| **Primary action** | "Continue" (step 1), "Send" (final) |

**Goal.** Start with one field (work email), qualify progressively, route experts away before they fill a sales form, and tell the buyer exactly what happens next and when.

**Layout (desktop, split card, cols 1–5 value / cols 7–12 form).**
1. **Reduced header.**
2. **First-step fork (above the form, full width)**: "I'm looking for paid expert work →" (→ M-02) as a quiet text link, so practitioners exit before step 1 (fixes Labelbox's bottom-of-form toggle, `labelbox.md §20`).
3. **Left value column** (kept on mobile as 3 bullets above the form; contrast Mercor `/partner` dropping all value on mobile, `mercor_core_2.md §G`): the three gates in one line each with links (independent, secure, measured), "What happens next" (a scoping call within 2 business days with a research lead, not only sales), and response SLA.
4. **Form (progressive, 4 short steps with a labelled progress indicator "Step 1 of 4")**:
   - Step 1: Work email (labelled field above input; domain enrichment for company name, editable) → Continue. Microline: "Takes about 2 minutes. We'll never share your details."
   - Step 2: Name · Role · Organisation type (select: Frontier lab / AI product company / Enterprise (regulated) / Research institution / Other) — the **qualifying select** (pattern `handshake_ai.md §7`).
   - Step 3: What do you need? (multi-select chips: Evaluations and rubrics / Expert preference or SFT data / Environments and verifiers / A pilot / A rubric audit / Not sure) · Fields needed (combobox, multi) · Timeline (select) · Security tier needed (select: standard / your environment / air-gapped request).
   - Step 4: "Anything we should know?" (optional textarea) · consent line · "Send".
   - No budget field at step 1–3 (friction for early leads, `labelbox.md §20`); budget asked on the call.
5. **Confirmation state**: "Thanks, [name]. A research lead will email you by [date]." + **calendar booking embed or link** (fixes the unfulfilled "instantly schedule" promise, `labelbox.md §20`) + links to M-31, M-32, M-33 "while you wait".

**States.** Validation inline per field; personal email domains accepted with a note "A work email speeds things up"; save progress in session (back/forward keeps values); network error keeps data and retries; duplicate submission recognised ("We already have your request from DD Mon; your contact is [name]"). **Competitor patterns.** Mercor `/partner` one-field progressive start with progress bar (`mercor_core_2.md §G`, best 5); Handshake qualifying select (`handshake_ai.md §7`); Labelbox nav-less split contact page (`labelbox.md §20`). **Deliberately different:** labelled fields (no placeholder-only labels), early practitioner fork, a named next step and SLA, value kept on mobile, one form (no duplicate Typeform shell, `mercor_core_2.md §H`). **Differentiators.** C16 gates restated; research-led scoping. **Mobile.** Single column; value bullets above step 1; buttons full width; progress indicator text. **Accessibility.** Each step a `fieldset` with legend; focus moves to the step heading on Continue; error summary. **Instrumentation.** Step completion funnel; organisation-type mix; service chips chosen; time to complete; practitioner-fork clicks (misrouted traffic volume). **Open questions.** CRM routing rules by organisation type; whether to offer instant booking for frontier labs only.

---

## M-44 Blind ablation request

| | |
|---|---|
| **Route** | `/labs/ablation` |
| **Audience** | Research leads who want independent proof that our data moves their model |
| **Priority** | v2 |
| **Mood** | Paper form with a dark explainer masthead |
| **Entry points** | M-33 ablation offer; M-35 FAQ; sales follow-up |
| **Exits** | Confirmation → L-23 Ablation results (portal) once run; M-33 method |
| **Primary action** | "Request a blind ablation" |

**Goal.** Offer the C16 blind ablation as a concrete, scoped request: what we need from the lab, what we deliver, who is blinded, timeline and cost basis.

**Layout.**
1. **Header** (reduced).
2. **Masthead.** H1 direction "Test our data blind, on your model." (gated: C16). Lede: what "blind" means here (your team trains with our data and a comparison set without knowing which is which; evaluation on your held-out suite).
3. **How it works (4 steps)**: agree protocol and held-out evals → we deliver labelled batches A/B (ours vs your baseline or another source) with blinding keys held by a neutral party → you train and evaluate → unblinding and joint report (L-23 frame).
4. **What we need / what you get** (two-column table).
5. **Request form**: work email, organisation, model family (optional, free text), domain(s), eval suite description, preferred baseline, timeline, confidentiality requirements; "Request".
6. **Commitment**: "We'll publish aggregate ablation outcomes in the Ledger only with your permission; we never publish a result you haven't approved, and we never hide one you want published."
7. **Footer** (reduced).

**States.** Form success with protocol call SLA; ineligible (e.g. no held-out suite) → offer a pilot instead. **Competitor patterns.** Proof format buyers expect [VL §6] ("Blind A/B ablations… delta on held-out evals"); form patterns from M-43. **Differentiators.** C16 (blind ablations), C6 (optional aggregate reporting). **Mobile.** Steps vertical; form single column. **Accessibility.** As M-43. **Instrumentation.** Requests; conversion to signed protocol. **Open questions.** Neutral key-holder (third party vs escrow); pricing basis (free pilot-sized ablation vs paid).

---

# Part C. Cross-page notes for the design team

1. **Build order inside the M-set** (following Part 1 §4): M-05 first (with E-17), then M-02 (order #9), then M-01 and M-20 (queue 11–12), then the remaining MVP pages: M-04, M-03 (3 fields), M-06, M-07, M-10, M-11, M-12, M-13, M-16, M-19, M-24 on the practitioner side; M-30, M-31, M-32, M-33, M-34, M-35, M-37, M-43 on the lab side. M-07 needs C2/C4/C5 definitions from Ops and Legal before visual design.
2. **One CMS model per signature component** (Ledger figure, Terms chip row, Brief card, Standing timeline, Step rail, Real-screen frame, Evidence card). Pages compose these; no page hand-types a number, a term or a step.
3. **Commitment gating is a build feature, not a copy task.** Each gated block reads its status from A-27 and renders the live or pre-live variant automatically; wireframes show both.
4. **QA checklist per page before visual sign-off:** JS off and 3G render; 390px and 1440px; reduced motion; one CTA verb; lexicon lint (§0 rule 2); every number traced to a Ledger metric ID (§0.6); every competitor-derived pattern re-skinned (no indigo/violet, Inter, glass/3D, aura, doodles, pastel tints as decoration; Part 1 §3.4).
5. **Page count covered: 39** (M-01 to M-24: 24 pages; M-30 to M-44: 15 pages). Templates M-03, M-05, M-15, M-21, M-34 (service template, with M-35 and M-36 as instances), M-40 and M-42 are specified once with slots.
