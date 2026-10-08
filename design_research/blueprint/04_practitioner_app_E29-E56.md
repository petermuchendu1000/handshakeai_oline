# [Company] Product Design Blueprint, Part 4: Practitioner app page specs, E-29 to E-56

*Senior Product Design · 8 October 2026 · Internal working document · Stage 2 page specifications*

**Scope.** Pay (E-29 to E-34), Practice Record (E-35 to E-38), Good Standing and appeals (E-39 to E-43), Grow (E-44 to E-46), Settings and support (E-47 to E-56).

**Scope note: E-57 to E-62 do not exist.** The agreed sitemap in `blueprint/01_recommendation_and_architecture.md` §2.4 stops at **E-56** (Protected Assignments settings). Its size table (§2.8) also counts "E-01–E-56: 56 pages". I have not invented pages E-57 to E-62, because the brief says page IDs must not change. Section 7 lists six candidate pages that came up while writing these specs and may deserve IDs. Assigning them is the architecture owner's decision. **This document covers 28 pages: E-29 to E-56.** *(File renamed from `04_practitioner_app_E29-E62.md` to `04_practitioner_app_E29-E56.md` on 8 Oct 2026; BP1 §2.4 heading corrected to E-01 … E-56 and now lists the §7 candidates.)*

**Inputs.**
- Architecture, verdict and design direction: `blueprint/01_recommendation_and_architecture.md` (cited as **[BP1 §x]**).
- Teardowns: `teardowns/mercor_work.md`, `handshake_ai.md`, `outlier.md`, `alignerr.md`, `labelbox.md`, `mercor_core_1.md`.
- Logged-in evidence: `app_screens/mercor/_manifest.md`, `app_screens/handshake/_manifest.md`, `app_screens/alignerr/_manifest.md`. **The alignerr manifest now exists**; BP1 had marked it missing. `app_screens/outlier/` still has no manifest, so its images are cited by file name and marked *(no manifest)*.
- Positioning: `competitor_research/Positioning and messaging playbook.md` (cited as **[PB §x]**, commitments as **C1–C22**), `analysis/voice_experts.md` (**[VE §x]**) and `analysis/voice_labs.md` (**[VL §x]**).

**Images opened for this part:**
- `mercor/64_contract_onboarding_doc_payout_table.png`, `67_earnings_over_time_desktop.png`, `76_settings_communications_preferences.png`
- `handshake/60_payments_dashboard_total_paid.png`, `65_account_under_review_transcript.png`
- `alignerr/51_account_removed_timer_misuse.jpg`

Every other image is cited from its manifest description.

**Citation convention** (as in BP1):
- `mercor_work.md §5` means teardown file and section.
- `mercor/67` means `app_screens/mercor/67_…`.
- `screenshots/mercor/work_mercor_com_account_delete__desktop.jpg` means the public capture set.

All paths are relative to `/home/user/handshakeai_oline/design_research/`.

**Ground rules repeated from BP1.**
- We adopt patterns and layouts only. We never copy competitor copy, programme names, logos, illustration or trade dress.
- Placeholder copy uses the playbook lexicon only: Practitioner, Brief, Engagement, Panel, Referee, Good Standing, Practice Record, Open Ledger, Work log, Pay sheet, Notice, Reasons, Review, Paid in full.
- Banned in UI strings [PB §5.2]: contributor, tasker, fellow, elite, "up to $X", offboard, deactivate, "final decision", "no appeal", "transparent" as an adjective, task (to practitioners), gig, "empty queue".
- "Payout" is industry jargon [PB §5.3]. UI strings say **pay** ("pay date", "pay run", "pay method"). Routes keep the sitemap names.
- **Any line that states a commitment carries a `gated by C#` annotation** until the Commitment Register (A-27) marks that commitment live [BP1 §4 hand-off note]. Every commitment string in this document is a placeholder for gated copy.

---

## 0. Shared conventions for every page in this part

### 0.1 Shell (inherited from E-15 Home, BP1 §4 item 3)

**Desktop (1440)**
- A 72px left rail: Home · Briefs · Engagements · Pay · Record · Standing.
- At the bottom of the rail: Help (?) · Notifications bell · avatar menu (Settings, Referrals, sign out).
- Content area: max 1440 including the rail, a 12-column grid, 24px gutters, 32px top padding.
- The page header is fixed in this order: breadcrumb (if deeper than level 1), H1 in Source Serif 4 30/600, a one-line lede in Public Sans 16 ink-700, and a right-aligned slot for the page's single primary action.

**Mobile (390)**
- A 56px top bar: back chevron or logo, page title, bell.
- A 5-tab bottom bar, 64px plus safe area: **Home · Briefs · Pay · Record · Standing**.
- Engagements are reached from Home and from the top-bar switcher. Settings, Help and Referrals sit behind the avatar in the top bar.
- This tab selection is a proposal. BP1 says "mobile 5-tab bar" but doesn't list the tabs. See open question Q-0.1.

**Help entry on every screen** [BP1 §2.1]
- A "?" in the rail opens a right-side contextual help drawer (E-52 articles for this route), with "Contact a person" at the bottom.
- There is no floating chat bubble. Mercor's "Ask Maven" edge tab (`mercor/67`) and Alignerr's Intercom launcher (`alignerr/05`, `06`) both cover content. Ours lives in chrome.

### 0.2 Signature components used in this part (defined in BP1 §3.3)

| Component | Where used here | Contract |
|---|---|---|
| **Ledger figure** | E-29, E-30, E-34, E-35, E-39, E-44 | Value, unit, a definition popover (tap or hover, also reachable by keyboard), as-of timestamp, and n where relevant. The source link goes to M-21 when the figure is a public Ledger metric. Personal figures link to their line items instead |
| **Pay statement table** | E-30, E-31, E-32, E-34 | Line types: Brief · Paid qualification · Standards training · Calibration · Wind-down · Late-pay credit · Adjustment (with reason) · Held aside. Tabular JetBrains Mono for amounts and hours |
| **Work log meter** | E-31 | Estimate (range) vs actual. Never shows active/inactive time |
| **Evidence card** | E-41, E-43, E-32 | Reason · evidence excerpt · standard clause or policy cited · decided by (role, level, name where policy allows) · "Ask for a review" |
| **Standing timeline** | E-39 to E-43 | Notice → Reasons → Review → Paid in full, with each node dated and an SLA |
| **Record entry + seal** | E-35 to E-38 | Brass seal (icon or ink-on-fill only, because brass text on the brass fill is 3.6:1) plus verify code |
| **Honest empty state** | E-29, E-35, E-39, E-44, E-55 | States what is true, the next expected event and its date, and one useful action |
| **Step rail wizard** | E-33, E-42, E-51 | Every row labelled "paid / unpaid · est. time" (C1) |

### 0.3 Status colour = Standing state (BP1 §3.3)

| Token | Means in this part |
|---|---|
| `standing` (green) | Paid · Verified · Good Standing · Review upheld in your favour |
| `notice` (amber) | Pending pay · Notice period running · Standards change in grace period |
| `review` (blue) | Open dispute · Open account review · Challenge in progress |
| `restricted` (red) | A restriction in force · A failed pay attempt · Destructive actions |

Colour is never the only carrier. Every status pill has an icon and a text label.

### 0.4 Data, freshness and SSR

- Pay figures, statement lines and Standing notices are **server-rendered** (P7). The chart is enhancement on top of a table that holds the same numbers.
- Every pay figure shows "Updated hh:mm" with its definition. If the data is stale by more than 2 hours, an amber "These figures may be behind; last updated …" strip appears. There is no silent refresh.
- Every page specifies its **analytics events** as `area.page.event` (for example `pay.overview.view`). Commitment-relevant metrics also name their **Ledger metric ID** (L-xx placeholder) so the Ops console can reconcile them.

### 0.5 Accessibility baseline (applies to all pages; each spec lists only the extras)

- WCAG 2.2 AA. Text contrast is at least 4.5:1, including meta.
- Focus ring: 2px `action` at a 2px offset. Hit targets are 44×44 on mobile.
- Charts always have an adjacent data table or a "View as table" toggle. Numbers are announced with their unit and status ("$1,240.00, pending, expected 16 October").
- Every live region (timers, upload progress, status changes) uses `aria-live="polite"`. Nothing in this part uses `assertive` except a failed money action.
- Dates are written out in full ("Wednesday 16 October 2026"), with the time zone shown wherever a cutoff matters.
- `prefers-reduced-motion` turns off every transition.

---
## 1. Pay (E-29 to E-34)

Pay is the top motive [VE §6.6] and the place where Whole-Time Pay (C1) and Paid in Full, On Time (C5) become checkable line by line. BP1 §4 puts E-29 and E-30 sixth in design order, because they set the chart and table styles for all data viz.

**Area-wide rules**
- Every amount on these pages comes from a statement line. A total is never a number you can't open.
- Pay is grouped by **pay cycle**, and each cycle has a published cutoff and pay date. The schedule is set by Finance. BP1 doesn't fix it, so see Q-1.1.
- A **held-aside** amount (C5) is shown as its own line. It is never deducted silently, and it always links to the dispute (E-32) or account review (E-41) that holds it.
- No referral or upsell banner appears inside any pay page. Contrast: the referral cross-sell banner inside Mercor's earnings page (`mercor/70_earnings_mercor_intros_banner.jpg`).

---

### E-29 Pay overview

| | |
|---|---|
| **Route** | `/pay` |
| **Audience** | Signed-in practitioner with at least one engagement, past or present. Applicants who have finished only a paid qualification also see it, because qualification time is paid (C1) |
| **Priority** | MVP |
| **Entry points** | Rail "Pay" · E-15 Home "This week" tile (hours, pay pending) · the "Paid" and "Statement ready" emails (S-27) · the W-06 submission confirmation ("Pay credited, see Pay") · notifications (E-55, Pay group) |
| **Exits** | E-30 statement (per cycle) · E-31 Work log · E-32 disputes · E-33 pay method and tax · E-34 late-pay log · E-52 help drawer ("How pay works") · M-10 Pay sheet and method (public) |

**Goal.** Answer three questions in under five seconds:
1. How much have I been paid?
2. How much is coming, and when exactly?
3. Is anything wrong (held, failed, late)?

**Primary action.** "View this cycle's statement" (to E-30, current cycle). When something needs the practitioner, the primary action switches to that fix ("Add a pay method", "Update tax details", "Review held amount"). There is only ever one.

**Layout (desktop, 12-col)**

1. **Page header** (cols 1–12)
   - H1 "Pay". Lede: "Every hour we ask for is paid. Here is what you've earned, what's coming, and when." *(gated by C1)*
   - Right slot: the primary action button. Next to it, a secondary text link "Download pay history (CSV)".

2. **Action strip** (cols 1–12, conditional, at most one strip)
   - Uses the colour of the issue. Examples:
     - restricted: "Your last pay attempt to your bank was returned. Update your pay method by Tue 15 Oct to be included in the next run."
     - notice: "Tax details needed before your first pay date."
   - One button.
   - Pattern: Handshake's red-outlined "Set up payout method · Required" row (`handshake/25_payout_setup_payout_method.png`), lifted from a checklist into a page-level strip.

3. **KPI row**: four Ledger-figure tiles (cols 1–3, 4–6, 7–9, 10–12)
   - **Next pay**: amount + date + rail ("$1,240.00 · Wed 16 Oct · to bank ••4421"). Subline "Cycle closes Fri 11 Oct, 17:00 UTC". Status pill notice "Scheduled".
   - **Pending**: accepted work not yet in a pay run. Definition popover: "Briefs accepted by a Referee, plus paid qualification and training time, not yet scheduled."
   - **Paid this year**: calendar or tax year, which is a settings choice. Subline: "n pay runs, all on time" or "1 of 14 late, compensated". Links to E-34.
   - **Hours this cycle**: Work log total, with "estimate vs actual" as a micro-bar. Links to E-31.
   - Pattern: Handshake KPI tiles (Awaiting payout / Total paid / Tasks / Hours with info icons, `handshake/60`). We swap "Tasks this week" for **Next pay date**, the number practitioners most need and the one Handshake's tiles leave out.

4. **On-time pay status band** (cols 1–12, slim, 48px)
   - Standing-green check: "Every pay run for you this year arrived on schedule." *(gated by C5)*
   - Alternate: "1 pay run arrived late. We credited $X automatically (E-34)."
   - Right: "Our on-time rate across all practitioners: 99.2% · Q3 2026", a public Ledger figure linking to M-21 *(gated by C6; until the first Ledger, the text reads "We'll publish our on-time rate from [quarter]")*.

5. **Earnings chart card** (cols 1–8)
   - Header: "Pay over time". Segmented control **$ / hours**. Period chips: 4 weeks · 3 months · 12 months · Custom. Engagement filter (multi-select). **Line-type filter**: Briefs · Qualification · Training · Calibration · Wind-down · Credits.
   - Chart: stacked bars per cycle (weekly or bi-weekly, matching the schedule) with **Paid** (solid `action`) and **Pending** (hatched `action` at 40%). Held-aside amounts are a separate outlined `review` cap on the bar, never merged into Pending.
   - Hover or focus on a bar shows a tooltip: cycle dates, paid, pending, held, and "Open statement →".
   - Footer: "Updated 14:05 · Figures refresh hourly · View as table".
   - Pattern: Mercor "Earnings over time" (paid vs pending legend, $/clock toggle, Billing Date / Contracts / Type filter chips, "Data refreshes every hour", `mercor/67`, `mercor/69` hours variant).
   - What we change:
     - Mercor's pending colour is a lighter tint of the same indigo, so the two are hard to tell apart (seen in `mercor/67`). Ours uses **pattern plus tint**, and the dataviz validator must pass it.
     - The total is in the KPI row, not floating beside the chart.
     - The chart is an enhancement over an SSR table.

6. **Right rail** (cols 9–12, stacked cards)
   - **Pay method**: rail logo-free text ("Bank transfer · ••4421 · USD → EUR at pay date"), status pill standing "Verified", "Change" link to E-33. Pattern: Mercor's "Stripe payments: Connected" pill (`mercor/68`) and Alignerr's connected Wallet card (`alignerr/19`). We name the rail and currency conversion, not only the vendor.
   - **Tax**: form type on file ("W-8BEN · valid to 31 Dec 2028") with an "Update" link.
   - **Pay schedule**: the published schedule in two lines plus "See the Pay sheet" (M-10). Pattern: Mercor payout-policy schedule card (`mercor/53`).
   - **Open disputes**: count plus the top item, linking to E-32. Empty: "No open disputes."

7. **Recent statements table** (cols 1–12)
   - Columns: Cycle · Pay date · Status (Paid / Scheduled / Processing / Late, credited / Returned) · Hours · Gross · Held aside · Net · ⋯ (download PDF, open).
   - 6 rows, then "All statements".
   - Pattern: Mercor's per-contract payout-cycle table (Payout Cycle / Payout Day / Hours Worked / Max Weekly Hours / Earned, `mercor/64`), lifted from contract level to account level, with status and held columns added.

8. **Footnote block** (cols 1–8): plain-language definitions of Paid / Pending / Held aside / Credit, plus a link to the Work log policy (M-11).

**Components and states**

| State | Behaviour |
|---|---|
| **First visit, nothing earned** | The KPI tiles show "—" with labels kept (no $0.00 wall, unlike `alignerr/52_earnings_overview_mobile_chart.jpg`). The chart area becomes an honest empty state: "No pay yet. Your first paid item will be your qualification time, which we pay at $X/hr whether or not you're accepted." *(gated by C1)* The action strip prompts pay setup only if a pay date is within 14 days |
| **Pay method missing** | Action strip (notice) with "Add a pay method". The next-pay tile shows "Ready to pay once you add a method". Money is never shown as forfeitable |
| **Loading** | Skeleton tiles keep their sizes. SSR means numbers usually arrive with the HTML; skeletons show only for client filter changes. No toast errors on a blank skeleton (contrast `mercor/79_error_fetching_user_data_home.png`) |
| **Error (pay service down)** | An inline card in the chart area: "We can't load your pay history right now. Your pay schedule is not affected." Includes Retry, a status page link (S-12) and the last good snapshot with its timestamp |
| **Pay run in progress** | Next-pay tile pill "Processing" with a progress note ("Sent to your bank 09:12 UTC. Most banks show it within 1 business day") |
| **Returned or failed pay** | restricted strip, plus `aria-live="assertive"` once per session. The tile keeps the amount and says "We'll retry on [date] or as soon as you update". Money is never "lost" |
| **Late pay** | KPI subline and band switch to "late · credited". Links to E-34 |
| **Account under review with pay held** | `review` strip: "$X is held aside while your account review is open. It will be released if the review finds in your favour." Links to E-41 *(gated by C5)*. All other pay continues to show normally |
| **Engagement ended** | A wind-down line type shows in the chart filter and statement. The tile notes "Includes wind-down pay for [engagement]" |
| **Multi-currency** | Amounts are shown in the pay currency, with the contract currency in the tooltip. The FX rate source and date appear on the statement |

**Competitor patterns combined, and why**
- Mercor's chart, $/hours toggle and refresh note (`mercor/67`, `69`): the most legible over-time view in the set.
- Mercor's payout-cycle table (`mercor/64`): the only per-cycle accounting any competitor shows.
- Handshake's KPI tiles with info icons (`handshake/60`): scannable on mobile.
- Mercor's schedule card (`mercor/53`): a published pay day.

**What we deliberately do differently**
- **No pay-adjacent upsell** (`mercor/70`).
- **No third-party dashboard as the source of truth**. Mercor leans on the Stripe Express dashboard for balance and arrival (`mercor/56`), and Alignerr tells labelers to "visit Alignerr" for exact earnings from inside Labelbox (`alignerr/_manifest.md`, two-app split). In our app, every figure is ours and every figure can be opened.
- **Held-aside is visible**. Competitors' enforcement withholds pay invisibly [VE §4].
- **The next pay date is the hero**, not lifetime earnings, which avoids the "$10k Milestone!" earnings-as-trophy framing (`alignerr/53`, P4).

**Differentiators surfaced (as commitments)**
- C1: qualification, training and calibration lines appear as pay.
- C5: on-time status, held aside not clawed back, automatic late credit.
- C2: wind-down pay shown as a line type.
- C6: the network-wide on-time rate as a Ledger figure.

**Mobile (390)**
- Order: header (H1, single primary button full-width) → action strip → **2×2 KPI grid** (Next pay spans 2 columns on top, then Pending / Paid this year / Hours) → on-time band (wraps to 2 lines) → chart (horizontal scroll disabled; period chips scroll; bars capped at 8 cycles with "Older →") → pay method card → recent statements as a **card list** (cycle, pay date, net, status pill; tap opens E-30).
- The bottom tab "Pay" shows a dot only when an action is needed, never for "money arrived".

**Accessibility**
- The chart has `role="img"` with a generated summary ("Last 12 weeks: $9,420 paid, $1,240 pending, $0 held") and a "View as table" toggle that swaps to an equivalent `<table>`.
- Paid vs pending is distinguished by hatch and label, not by colour alone.
- Currency is read with the code, and amounts use `font-variant-numeric: tabular-nums`.

**Instrumentation**
- Events:
  - `pay.overview.view`
  - `pay.overview.toggle_unit {usd|hours}`
  - `pay.overview.filter {type}`
  - `pay.overview.open_statement {cycle}`
  - `pay.overview.action_strip.click {reason}`
  - `pay.overview.download_csv`
  - `pay.overview.view_as_table`
- Metrics:
  - Time-to-first-pay (Ledger: time to first engagement and first pay)
  - Share of sessions that open a statement (comprehension proxy)
  - Support contacts tagged "pay" per 1,000 active practitioners (target: down quarter on quarter)
  - Practitioner-level on-time rate (feeds Ledger metric L-on-time)

**Open questions**
- Q-1.1: Pay cadence (weekly or bi-weekly), cutoff day and time zone. Finance must publish it before copy (M-10).
- Q-1.2: Is "Pending" shown at submission, or only after Referee acceptance? Recommendation: two sub-states, "Submitted (awaiting review)" and "Accepted (will be paid)". Only Accepted counts toward "Pending" in the KPI, and C5's "accepted work is never clawed back" attaches to it.
- Q-1.3: Calendar year or tax year for "Paid this year", per jurisdiction.

---

### E-30 Pay statement (per cycle)

| | |
|---|---|
| **Route** | `/pay/statements/:cycle` (also `/pay/statements` as the index list) |
| **Audience** | Practitioner. Also downloadable for accountants. The PDF is a document with no app chrome |
| **Priority** | MVP |
| **Entry points** | E-29 table row, chart bar or primary action · "Statement ready" email (S-27) · E-31 Work log "See on statement" · E-34 credit line |
| **Exits** | Line item → E-31 Work log entry or W-06 submission record · "Query this line" → E-32 new dispute (prefilled) · Download PDF / CSV · Previous / next cycle |

**Goal.** Make every amount in a cycle traceable to a piece of work, a rate, and a rule. This fills a gap: no competitor shows per-cycle line items (`mercor/_manifest.md` journey step 14 "Gap: downloadable payment report table … and per-cycle line items").

**Primary action.** "Download statement (PDF)". The secondary action is "Query a line".

**Layout (desktop, 12-col; document-like, max reading width 960 centred in cols 2–11)**

1. **Statement header** (cols 2–11)
   - Eyebrow (small caps): "Pay statement".
   - H1 serif: "1–14 October 2026".
   - Meta grid, 3 columns:
     - Statement no. (mono) · Pay date · Status pill
     - Paid to (rail ••4421, currency) · Contracting entity · Practitioner ID
     - Cycle cutoff (date + time + zone) · Generated (timestamp) · Pay sheet version (C17; links to M-10)
   - Right: Download PDF (primary) · CSV · Print.
   - Prev / next cycle arrows in the breadcrumb row.

2. **Summary block** (cols 2–11): a 4-cell row of Gross · Held aside · Credits · **Net paid**. Net is in serif 38, the rest in sans 20. Each cell is a Ledger figure with a definition.

3. **Line items, grouped by engagement** (cols 2–11). Each engagement group has:
   - **Group header**: engagement name (NDA-safe), client sector chip (C13), Rate Lock chip with the locked rate (C3), and the group subtotal.
   - **Table columns**: Date · Line type (pill) · Item (brief ID mono + short title, or "Calibration round 2") · Estimate (range) · Logged · Paid time · Rate · Amount · ⋯ (Query this line).
   - **Line-type pills** use neutral ink, not status colours, so status colour stays reserved for Standing meaning. Types: Brief · Paid qualification · Standards training · Calibration · Wind-down · Late-pay credit · Adjustment · Held aside.
   - **Paid time** has a rule annotation. When Logged exceeds the estimate, a small note reads "Paid actual time (estimate 40–50 min; logged 72 min; cap 90 min)" *(gated by C1)*.
   - An **Adjustment** row always shows its reason and who made it ("Edited time, by you, 3 Oct: 'timer left running over lunch'"). Pattern: Handshake's scoped time-edit modal ("Adjust the time spent for this submission only", `handshake/24`).
   - A **Held aside** row is styled `review`, with the linked dispute or review ID and "Releases if the review finds in your favour".
   - Non-engagement time (qualifications before acceptance, cross-engagement standards training) sits in a group called "Qualification and training".

4. **Rules applied** (cols 2–11, collapsible, open on first view)
   - "How this statement was calculated", with 3–5 bullets generated from the rules that fired: actual-time rule, cap, wind-down formula (notice days × expected hours × rate), late credit formula.
   - Each bullet links to the clause in the agreement (M-12) or the Pay sheet (M-10).

5. **Tax and compliance footer** (cols 2–11): tax form on file, withholding (if any), entity address, currency conversion (rate, source, timestamp), and "This statement is your record; keep it for your tax filing." The footer is document-styled and prints cleanly.

6. **Query panel** (right slide-over, 480px): opens from ⋯. The line is prefilled. "What's wrong?" is a radio group (time is wrong / rate is wrong / work missing / held amount / other) plus a free text field. Submitting creates an E-32 dispute and shows its ID inline.

**Index variant** (`/pay/statements`): a filterable table (year, engagement, status) with the same columns as E-29 §7, and "Download all (ZIP of PDFs) for tax year".

**States**

| State | Behaviour |
|---|---|
| Current open cycle | Header pill notice "Open, closes Fri 17:00 UTC". Amounts are labelled "so far". PDF download is disabled with a reason ("Available once the cycle closes on …") |
| Processing | Pill "Processing". Net is shown, rail confirmation is pending |
| Paid | Standing pill with "Paid Wed 16 Oct 09:12 UTC" and a rail reference (mono, copyable) |
| Late | Header shows "Paid 2 days late". A credit line appears automatically in the *same* statement or the next one, with a link to E-34 |
| Returned | restricted pill. The amount carries into the next statement as "Carried forward from [cycle]" |
| Held amount released | The original statement shows "Released on [date] in statement [no.]" under the held row. Both statements link to each other |
| Error loading lines | The summary renders (SSR). The lines area shows a retry and "Download PDF", which is generated server-side and still works |
| Very long cycle (>200 lines) | Groups collapse after 20 lines with "Show all 214". A search filter by brief ID |

**Competitor patterns combined**
- Mercor's payout-cycle table (`mercor/64`) is the skeleton.
- The Alignerr weekly invoice email reports hours, amount and client-approval period ("34:37 hrs … $1,038.57 … for 0 unit of work", `alignerr/56_email_invoice_pending_track_payment.png`). We keep the hours-plus-period structure and fix the "0 unit of work" string bug with typed line items.
- The Alignerr withdrawal summary (method, amount, estimated arrival, `alignerr/54`) informs the header meta.

**Different**
- **Line types make C1 auditable.** A competitor statement can't show that a qualification was paid, because it isn't.
- The "rules applied" block explains the arithmetic.
- Each line can be queried in place.

**Differentiators surfaced**
- C1: actual time paid, with the cap.
- C2: the wind-down formula is visible.
- C3: the Rate Lock chip with the locked rate on each engagement group.
- C5: held aside, release, automatic late credit.
- C13: the client sector on the group.
- C17: the Pay sheet version.

**Mobile**
- The header meta stacks.
- The summary becomes a 2×2 grid with Net full-width on top.
- Each line becomes a **two-row card**: line 1 is type pill · item · amount; line 2 is date · logged vs estimate · rate. Tapping expands the rules note and "Query this line".
- A sticky bottom bar holds "Download PDF".
- The PDF is A4/Letter responsive and never a screenshot of the app.

**Accessibility**
- Real `<table>` elements with `<caption>` per engagement group and `scope` headers. On mobile, the cards keep a hidden table for screen readers.
- The PDF is tagged (PDF/UA), with reading order header → summary → groups → rules.
- Mono IDs have `aria-label`s that spell out the characters.

**Instrumentation**
- Events:
  - `pay.statement.view {cycle,status}`
  - `pay.statement.download {pdf|csv|zip}`
  - `pay.statement.rules.expand`
  - `pay.statement.query.open/submit {line_type,reason}`
- Metrics:
  - Share of statements with ≥1 query (quality of pay calculation)
  - Share of queries resolved without staff (the explanation was enough)
  - Count of lines where Logged > Estimate, as Ledger input for "estimate vs actual time" (C1 proof metric [PB §4.1 pain-point table])

**Open questions**
- Q-1.4: Does the contracting entity vary by country (EOR or contractor)? That affects statement legal text per jurisdiction (C20).
- Q-1.5: Should we show the **client-side pay-share** per engagement on the statement (VL §6 "transparent contractor pay share")? Recommendation: v1, on E-23 rather than here, once L-03's disclosure policy is settled.

---

### E-31 Work log

| | |
|---|---|
| **Route** | `/pay/work-log` (filterable: `?engagement=…&cycle=…`) |
| **Audience** | Practitioner |
| **Priority** | MVP |
| **Entry points** | E-29 Hours tile · E-30 line "Logged" value · W-06 submission confirmation ("Time logged vs estimate") · E-23 engagement Work log summary |
| **Exits** | Entry → W-06 submission record (read-only) · "Edit time" modal · E-30 statement for that cycle · M-11 Work log policy (public) |

**Goal.** Show, for every brief and every paid non-brief item, the estimate against the actual time, and let the practitioner correct a mistake on one submission with a reason. It replaces surveillance timers with a record (P5, C9).

**Primary action.** "Edit time" on a specific entry, while the cycle is open. At page level there is no primary button. The page is a ledger, so the primary action is per row.

**Layout (desktop)**

1. **Header**
   - H1 "Work log".
   - Lede: "We log time per brief from when you open it to when you submit, minus pauses you take. We don't record your screen, keystrokes or audio." *(gated by C9)*
   - Right: a "What we log" link that opens a drawer with M-11's table "Captured / not captured".

2. **Filter bar**: Cycle (default: current) · Engagement · Item type (Brief / Qualification / Training / Calibration) · "Only entries over estimate".

3. **Summary strip**: 3 Ledger figures:
   - Hours this cycle
   - **Over-estimate hours paid** ("6.5 h above our estimates, paid in full")
   - Median actual vs estimate ratio ("Your briefs take 1.1× our estimate")
   - The third figure is private to the practitioner. Its definition explains that it is used to fix estimates, not to rate the practitioner (see Q-1.7).

4. **Log table**
   - Columns: Date · Item (brief ID + title) · Engagement · **Work log meter** (a horizontal bar: estimate range shaded, actual as a marker; within range = ink, above = notice amber with "paid") · Logged · Pauses (count, total) · Paid time · Status (Submitted / Accepted / In review / Edited) · Edit.
   - The Work log meter replaces Handshake's "active/inactive" activity bar (`handshake/23_time_tracking_task_timer.png`). There is no activity segmentation.

5. **Edit time modal** (480px)
   - Title: "Correct the time for this submission".
   - Shows the logged time. Hours and minutes fields (no seconds; contrast `handshake/24`). A **required reason** (short text, 10–280 chars).
   - Note: "Edits apply to this submission only. You can edit until the cycle closes on [date]. Edits over [cap] go to your engagement lead."
   - Buttons: Cancel · Save correction.
   - Pattern: Handshake's scoped edit modal (`handshake/24`) and its "confirming time is a formal submission" legal note (`handshake/23`). We keep the scoping and the formality, and add the reason and audit trail.

6. **Audit trail drawer** per row: the original logged value, each edit (who, when, reason), and any staff adjustment with its reason. Staff edits are never invisible (C4 spirit).

**States**
- **Empty**: "No time logged this cycle. Time appears here as soon as you open a paid brief, qualification or training module." Includes a link to Briefs.
- **Timer still running** (brief open in another tab): a row pill notice "In progress", which auto-updates.
- **Session expired mid-brief**: the row shows "Time preserved after sign-out", matching S-10 and S-09 (no lost time).
- **Over cap**: the paid time is capped, and the row says so. The note reads "Above the [90-min] cap for this brief type. If the brief took longer because it was broken or unclear, report it and we'll review." It links to W-08.
- **Edit window closed**: the Edit button is replaced by "Query this line" (to E-32).
- **Edit rejected by engagement lead**: the row shows the lead's reason and links to "Query this line".
- **Loading or error**: as E-29.

**Patterns combined**
- Handshake's per-submission time confirm and edit (`handshake/23`, `24`).
- Mercor's "Hours" chart as an alternative view (`mercor/69`): a toggle to "Chart" shows hours per cycle.

**Deliberately different**
- No desktop tracker install. Contrast Mercor's Insightful (`mercor/50`–`52`) and Alignerr's Hubstaff (`alignerr/25`, account creation failure). Time is logged in-browser per brief.
- No idle-time deduction ("pauses you take" are logged as pauses, not inferred idleness).
- No "activity %".

**Differentiators surfaced**
- C1: the estimate is shown before work and actual time is paid.
- C9: output, not keystrokes.
- C20: the controls are designed to match the contractor classification model. No scheduling or minimum activity requirements appear here.

**Mobile**
- Filter bar → a "Filters" sheet. Summary → horizontally stacked figures.
- Rows → cards: item and meter on top, then logged vs estimate and status. Edit opens as a full-screen sheet with a sticky Save.

**Accessibility**
- The meter has a text equivalent: "Estimate 40 to 50 minutes. Logged 72 minutes. 22 minutes over; paid."
- The amber "over" colour always comes with the word "paid", so it doesn't read as a warning about the practitioner.

**Instrumentation**
- Events: `pay.worklog.view` · `pay.worklog.edit.open/submit {delta_min, reason_len}` · `pay.worklog.filter_over_estimate` · `pay.worklog.policy_drawer.open`
- Metrics:
  - Distribution of actual / estimate per brief type, which feeds A-07 estimate recalibration and the Ledger C1 proof metric "estimate vs actual time"
  - Edit rate per 100 submissions
  - Staff-adjustment rate (target: low, every one reasoned)

**Open questions**
- Q-1.6: How are pauses captured: an explicit Pause button in W-01, tab visibility, or both? Recommendation: explicit pause plus automatic pause after N minutes with no input in the brief. The rule must be published in M-11. Legal must check this against C9's "no keystroke logging", because input-presence detection is not keystroke content capture but must be disclosed.
- Q-1.7: Can "your briefs take 1.1× our estimate" ever be used in staffing decisions? If yes, it must be disclosed and becomes C4-reviewable. Recommendation: no, it is used only to fix estimates.

---

### E-32 Pay disputes

| | |
|---|---|
| **Route** | `/pay/disputes` (list), `/pay/disputes/:id` (detail), `/pay/disputes/new?line=…` (create) |
| **Audience** | Practitioner |
| **Priority** | MVP |
| **Entry points** | E-30 "Query this line" · E-31 closed-window "Query this line" · E-29 open-disputes card · E-41 (pay held during account review links here for the money part) · S-27 email |
| **Exits** | Linked statement line · E-41 account review (if the hold originates there) · E-53 contact a person · E-43-style outcome view (shared component) |

**Goal.** Give money disagreements a tracked, time-bound process, with the disputed amount **held aside, not lost**, and undisputed pay flowing on schedule (C5).

**Primary action.** List: "Start a pay query". Detail: "Add information" while the dispute is open.

**Layout**

*List (desktop)*
1. Header: H1 "Pay queries". Lede: "Questions about an amount. Undisputed pay keeps going out on schedule while we look." *(gated by C5)*
2. Tabs: Open · Resolved.
3. Table: ID · Raised · Line (statement no., line type) · Amount in question · Status (Received / With finance / Needs your input / Resolved, paid / Resolved, no change) · Respond by (SLA date) · Owner (role).

*Detail (desktop, 8 + 4 columns)*
- **Left (cols 1–8)**
  1. Title "Query PQ-2041 · Calibration round 2 time". Status pill.
  2. **Standing timeline** variant for money: Raised → Acknowledged (≤1 business day) → Decided (≤N business days) → Paid (next pay run). Each node is dated, and future nodes show the SLA date.
  3. **Your query**: the original text, attachments, and the statement line rendered as in E-30.
  4. **Thread**: messages from the finance owner (named role and first name, never "the team") and from the practitioner. Pattern: Labelbox issue thread with reply box (`alignerr/43`), in sentence case, without the all-caps SUBMIT.
  5. **Decision** (when resolved): an **Evidence card** with what we found, the calculation, the rule cited, and the amount released. "If you disagree, ask for a review", which routes to a second person (the same C4 mechanism as E-42, lighter).
- **Right rail (cols 9–12)**
  - **Amount held aside** card (`review`): "$84.00 held aside since 3 Oct. Releases in the next pay run if this resolves in your favour."
  - **Everything else is paid** card (standing): "Your other $1,156.00 for this cycle is scheduled for 16 Oct."
  - Contact card.

*Create (slide-over or page)*
- Line selector (prefilled) · Category radio · "What should it be?" (optional expected amount) · Description · Attachments (≤5 files, 10 MB each, PDF/PNG/JPG) · Submit.
- Copy beside Submit: "You'll get an answer by [date]."

**States**
- **Empty list**: "No pay queries. If an amount looks wrong, open the statement and choose 'Query this line'." Links to E-30.
- **SLA breached**: the timeline node turns `notice` with "Overdue by 2 days. We've escalated this to [role]." The breach is counted in the Ledger.
- **Needs your input**: a notice strip at the top of the detail page, and an E-55 action item.
- **Resolved in favour**: a standing banner, "Released: $84.00 added to statement [no.] paying [date]."
- **Resolved, no change**: the Evidence card plus the review route, which is always present. The page never says "closed" without an action available.
- **Fraud-related hold**: if the hold is part of an account review, the detail page says so and points to E-41. The money detail stays here, so the practitioner always sees the amount.

**Patterns combined**
- Labelbox issue list and thread (`alignerr/42`, `43`) for the list and thread mechanics.
- The Handshake KPI "Awaiting payout" concept (`handshake/60`) for the held amount.
- Mercor's payout-delay email (`mercor/71`) is the counter-example. It says "you don't need to do anything" but gives no amount trail or date.

**Different**
- Competitors have no in-product pay dispute flow at all (`handshake/_manifest.md` gap "reviewer/QA feedback and dispute flow"). Disputes there happen by email or Discord.

**Differentiators surfaced**
- C5: held aside, released on success, everything else paid on time.
- C4: a written reason and a route to a second reviewer.
- C6: dispute counts and outcomes feed the Ledger.

**Mobile**
- The list becomes cards. The detail shows the timeline vertically, then the held-amount card pinned under the title, then the thread. A sticky reply composer sits at the bottom.

**Accessibility**
- The timeline is an ordered list with the current step marked `aria-current="step"`. Attachments have text names and file sizes. The SLA date is read as a date, not "in 3 days".

**Instrumentation**
- Events: `pay.dispute.create {category, from}` · `pay.dispute.reply` · `pay.dispute.view_decision` · `pay.dispute.request_review`
- Metrics:
  - Disputes per 1,000 statement lines
  - Median time to decision vs SLA
  - Share resolved in the practitioner's favour
  - Held-aside dollar-days (target: low)
  - These feed Ledger C6 "on-time payment" and an internal pay accuracy metric

**Open questions**
- Q-1.8: N for the dispute SLA. Is a pay dispute review by "a second person in Finance" enough, or must it be outside Finance (C4 says "not involved in the original decision")? Recommendation: second-line Finance plus an escalation to the A-24 appeals pool.

---

### E-33 Pay method and tax

| | |
|---|---|
| **Route** | `/pay/setup` (sub-steps `/pay/setup/country`, `/tax`, `/method`, `/review`) |
| **Audience** | Practitioner. The first run happens inside E-20's "Pay setup" step; later visits come from Pay |
| **Priority** | MVP |
| **Entry points** | E-20 onboarding wizard step · E-29 action strip and pay method card · E-15 Home action needed · tax-form expiry email |
| **Exits** | Back to origin (E-20 next step or E-29) · E-52 article "Pay methods by country" · vendor-hosted step (bank verification) with a return URL |

**Goal.** Get the practitioner payable in under 10 minutes, with the country deciding the rail and the tax form embedded (no context switch), and with every vendor hand-off announced.

**Primary action.** "Continue" (wizard). At the end: "Save pay method".

**Layout (Step rail wizard, BP1 §3.3)**
- **Left rail (cols 1–3)**, with each row labelled "unpaid · est. time":
  - Country of residence (1 min)
  - Tax details (5 min)
  - Pay method (3–5 min)
  - Review (1 min)
  - Pattern: Handshake's "Let's get started" 2-row card with time estimates and padlocked later rows (`handshake/26`), and Mercor's left step rail (`mercor/31`).
  - **C1 note**: pay setup is administrative, not "required work", so it is labelled unpaid with its time. If Legal decides required compliance time counts under C1, the label flips (Q-1.9).
- **Centre card (cols 4–9)** has one step per screen:
  1. **Country**: select with search, prefilled from E-08 work authorisation. Below it: "In [country] we pay by: bank transfer (local currency) or [rail]. Fees: none from us; your bank may charge." Pattern: Mercor's "Where do you live and work?" (`mercor/54`). We drop its generic trust row (Secure / Fast / 190+ countries) and show the actual options and fees for *that* country.
  2. **Tax details (embedded)**: the form is rendered in our tokens, with name, address and tax residency prefilled. It shows the form type with a one-line plain summary ("W-8BEN: confirms you're not a US taxpayer, so we don't withhold US tax"). An e-sign happens in place. A **processing state** shows a spinner row: "Checking your tax details, usually under a minute." Pattern: Handshake's embedded tax form "without leaving" plus the processing row (`handshake/27`, `28`).
  3. **Pay method**: radio cards per available rail. Each card shows speed, currency, fees and what the vendor will ask for. If a vendor hand-off is needed, an **interstitial** appears first: "Next, [vendor] will ask for your bank details. You'll come back here automatically." It shows the prefilled fields they'll receive (name, email, country locked), with "Continue to [vendor]". Pattern: Handshake's "Continue to Stripe setup" confirmation with prefilled data (`handshake/29`).
  4. **Review**: a summary with edit links. "Your next pay date is [date]." Save.
- **Right column (cols 10–12)**: "Why we ask" for each step, with data use and retention (C15) and a link to the privacy page (E-49).

**Return state**: after setup, the page shows the **pay method card** (as E-29 rail) with Change / Add backup method / Remove. Removal is blocked if it is the only method and pay is owed, with the reason given. There is also a tax card with the form, expiry and Update.

**States**
- **Vendor verification pending**: a notice row, "Your bank is verifying a test deposit. This can take 1–2 business days. You can still start briefs; pay will wait for you." Pattern and contrast: Alignerr's "Stripe may still be verifying your profile" (`alignerr/17`), where we add the date and the fact that pay isn't forfeited.
- **Vendor failure or return error**: a cause, a fix and two exits: retry, or choose another rail, plus Contact a person. Contrast: Alignerr's Deel "not connected" with no CTA (`alignerr/18b`) and the Hubstaff failure modal (`alignerr/25`), which had a good cause list we keep.
- **Country not supported for any rail**: an honest state with a waitlist link (M-13) and a named date for review, never a dead end (contrast `alignerr/02` "Location Denied").
- **Rail changed by us** (provider migration): a notice strip 30 days ahead, with a reason and what the practitioner must do. Provider churn is a documented pain (Deel → Stripe → PayPal, `alignerr/_manifest.md` pain points; Deel → Stripe at Handshake, `handshake/64`).
- **Tax form expiring**: notice 60 and 14 days ahead.

**Patterns combined**
- Mercor's country-first rail matching (`mercor/54`, `55`).
- Handshake's embedded tax form, processing row and prefilled hand-off confirmation (`handshake/26`–`29`).
- Alignerr's per-country provider assignment (`alignerr/18`, `19`).

**Different**
- Fees and speed are stated per rail.
- Vendor names appear as plain text, not lockups. We avoid the "[us] partners with [vendor]" co-brand lockup (`alignerr/18`).
- Pay is never framed as blocked until setup. It accrues and waits (C5).

**Differentiators surfaced**
- C5: "pay waits for you", and an account never closes with pay owed.
- C15: the minimum PII and why we ask.
- C17: a link to the pay-setting method (location differences, if any).

**Mobile**
- The rail becomes a top progress bar ("Step 2 of 4 · Tax details · 5 min"). There is one card per screen with a sticky Continue.
- Vendor hand-off opens in the same tab, with a return deep link.

**Accessibility**
- Form fields have visible labels (no placeholder-only fields) and error summaries at the top with anchor links. Tax legalese is expandable but announced. The processing spinner has a text status.

**Instrumentation**
- Events: `pay.setup.step_view {step}` · `pay.setup.step_complete {step, duration_s}` · `pay.setup.vendor_handoff {rail}` · `pay.setup.vendor_return {status}` · `pay.setup.error {code}`
- Metrics: median completion time per step vs the stated estimate (keeps estimates honest), drop-off by step, vendor failure rate per rail, and share of practitioners payable before their first pay date.

**Open questions**
- Q-1.9: Is pay setup "required time" under C1? Legal and Finance must decide.
- Q-1.10: Which rails per country (bank, Wise-type, PayPal-type)? Can practitioners hold a backup method?
- Q-1.11: Do we require a tax form before first pay or before the first cycle closes? Recommendation: before first pay date, never before work starts [BP1 §1.4 "Before payout" split].

---

### E-34 Late-pay compensation log

| | |
|---|---|
| **Route** | `/pay/late` |
| **Audience** | Practitioner |
| **Priority** | v1 |
| **Entry points** | E-29 on-time band ("1 late, credited") · E-30 late statement header · S-27 "Pay delayed + compensation" email |
| **Exits** | E-30 statement holding the credit · M-10 Pay sheet (compensation rule) · M-21 Ledger on-time metric |

**Goal.** Prove C5's "compensation for late payment" by listing every late pay run, the cause, and the automatic credit. The practitioner never has to ask.

**Primary action.** None needed (by design). The secondary action is "View credit on statement".

**Layout**
1. Header: H1 "Late pay". Lede: "When a pay run misses its date, we credit you automatically. You don't need to ask." *(gated by C5)*
2. **Rule card** (cols 1–8): the published formula ("X% of the late amount per business day, minimum $Y"), with a link to the Pay sheet. Right (cols 9–12): Ledger figure "On-time pay rate, all practitioners, last quarter".
3. **Log table**: Scheduled date · Paid date · Days late · Amount affected · Cause (plain category: "our processing error", "bank rail delay", "returned by your bank: not compensated, see why") · Credit · Statement link.
4. **Explainer** (accordion): "When we don't compensate" (the practitioner's bank details were wrong; a sanctions or fraud hold with a human finding, C5), each with an appeal route.

**States**
- **Empty** (expected for most): a standing-green honest state, "No late pay for you. Every pay run arrived on time." Plus the network on-time figure.
- **Late but not yet paid**: the row shows "Still pending, credit accrues daily" with the live accrued amount.
- **Disputed cause**: a link to "Query this" (E-32).

**Patterns.** No competitor has this. The counter-examples are `mercor/71` (delay email with no amount, date or compensation) and Alignerr's "unpaid weeks" complaints [VE §4 payment delays]. The structure borrows the E-30 table.

**Differentiators.** C5, plus C6 (the on-time payment rate is a Ledger metric).

**Mobile.** The rule card collapses to two lines with "How it's calculated". Rows become cards.

**Accessibility.** Day counts are given as text ("2 business days late").

**Instrumentation**
- Events: `pay.late.view` · `pay.late.open_statement`
- Metrics: late runs per quarter, total credits paid, median days late. These reconcile with A-16 pay runs and the Ledger.

**Open questions**
- Q-1.12: The compensation formula and cap (Finance).
- Q-1.13: Do rail-side delays (bank holidays, vendor outages) count as "late"? Recommendation: yes if the published date was missed, because the promise is about the date we published.

---
## 2. Practice Record (E-35 to E-38)

The Practice Record is Pillar 3's tangible artefact [PB §1.3] and credential value is the most concrete non-cash motive [VE §6.1]. BP1 §4 item 8 asks for the Record entry, Brass seal and print/PDF style here. The only precedent is the Mercor Learn certificate, which has a verify URL and a QR code (`mercor/75_learn_certificate_of_recognition.png`). We make ours NDA-safe, cover real engagements rather than courses, and make it portable.

**Area-wide rules**
- **NDA-safe by construction.** Every engagement has two descriptions: an internal one, and a **Record description** written at the level the client contract allows (C11, C13). The Record only ever shows the Record description. When the client permits named credit, an opt-in toggle per item adds the client name.
- **Verified means a verify code.** Each entry has a short code that resolves at `company.com/r/verify/:code` to the same facts, signed and dated.
- **P4 Professional, not gig.** No streaks, confetti, earnings totals or leaderboards. Pay is **never** on the Record, not even privately on this page.

---

### E-35 My Practice Record

| | |
|---|---|
| **Route** | `/record` |
| **Audience** | Practitioner (owner view). A public view lives at `company.com/r/<handle>` (see E-36) |
| **Priority** | v1. **MVP subset:** a basic engagement list (sections 1, 3 and 6 only) |
| **Entry points** | Rail "Record" · E-15 Home ("New entry added to your Record") · an engagement ending (E-40: "Your Record now includes …") · E-14 qualification result ("Added to your Record") · E-26 review record (link) |
| **Exits** | E-36 share · E-37 reference letter · E-38 level and progress · E-26 review record · entry → engagement summary (E-23, read-only after end) |

**Goal.** Show the practitioner a dignified, verifiable account of their professional work with us, one they would put on a CV.

**Primary action.** "Share your Record" (to E-36).

**Layout (desktop; document-grade, centred measure 880px in cols 3–10, with a 3-col right rail for owner tools)**

1. **Record masthead** (cols 3–10)
   - Serif display (38/600): practitioner's name as on their verified identity.
   - Line 2: current **level** with brass seal (icon on brass fill, ink text) · primary field(s) · "Practitioner since March 2026".
   - Line 3: **verified credentials** as chips (licence or degree + "Verified with [registry] · Jun 2026", standing-green check), linking to E-07 method.
   - Right edge: Record ID (mono) and "Last updated".

2. **Summary figures** (cols 3–10, 4 Ledger-figure cells, personal not public)
   - Engagements completed
   - Briefs accepted
   - Review agreement rate with Referees (with n), linking to E-26
   - Fields
   - Hours are optional and off by default (Q-2.1). Each has a definition.

3. **Engagements** (cols 3–10, reverse chronological). Each **Record entry** has:
   - Title (Record description, e.g. "Clinical reasoning evaluation, emergency medicine").
   - Client sector chip (C13) ("Frontier AI lab").
   - Dates. Role on the engagement (Practitioner / Referee / Standards Author).
   - Standards version(s) worked to.
   - Outcome line ("Completed · ended as planned" or "Ended early by client with 14 days' notice". The reason category is shown only if the practitioner opts in, Q-2.2).
   - Review outcome summary ("94% agreement with Referees, n = 212").
   - Verify code with copy button.
   - Brass seal for completed and verified entries.
   - Per-entry **visibility toggle** (Private / Shared link / Public). The default is set in E-36.

4. **Levels and qualifications** (cols 3–10, two sub-lists)
   - Level history: date, level, criteria met. Links to E-38.
   - **Paid qualifications passed**, reusable across engagements, with "Used by N engagements" (pattern from Mercor's CORE assessments "used by N roles", `mercor/21`, minus the "paying up to $X" anchor).

5. **Reference letters** (cols 3–10): issued letters with signer (Panel Lead name, level), date and verify code, plus "Request a letter" (to E-37).

6. **Owner rail** (cols 11–12, sticky)
   - Share (primary) · Download PDF · "What's on my Record and why" (help article) · "Something's wrong on my Record", which creates a support ticket (E-54) categorised Record.
   - Pattern: the Mercor certificate's verify URL and QR (`mercor/75`) generalised to the whole record.

**States**

| State | Behaviour |
|---|---|
| **New practitioner, nothing yet** | Honest empty state. Masthead and credentials show (identity and verified credentials are already Record-worthy). Engagements: "Your first entry appears when you complete a paid qualification or an engagement. Entries are written so they're safe to share under your NDA." Links to Briefs |
| **MVP subset** | Masthead + engagements list (title, sector, dates, outcome) + PDF. Seals, verify codes and per-item visibility come in v1. The page says "Shareable links coming in [quarter]" only if the date is committed |
| **Engagement in progress** | Entry in `notice` style "In progress · started 3 Sep". Not shareable until it ends |
| **Entry under challenge** (an E-28 review challenge affects the agreement figure) | The figure shows "Under review: may change" in `review` blue |
| **Account review open** (E-41) | The Record stays visible to the owner. Public sharing of new entries pauses only if the review concerns authenticity, and the page says exactly that. Levels are **not withdrawn** except through C4 (C18) |
| **Record description pending client approval** | Entry shows "Description awaiting client approval (usually 5 business days). Shown as 'Expert evaluation engagement, [sector]' until then" |
| **Error** | Masthead SSR. Sections fail independently with retry |

**Patterns combined**
- Mercor's verifiable certificate (`mercor/75`): verify URL, number, date.
- Labelbox's labeler "My performance" (Rework %, Approval %, `alignerr/30`), reframed as a **review outcome** rather than a performance metric, with n.
- Handshake's profile "showcase" badge idea (`handshake/36`, Share to Showcase).

**What we do differently**
- A record of real professional engagements, not course badges.
- No gradient certificate art (contrast `mercor/75`). The Record is typeset like a professional register: serif masthead, hairline rules, brass seal.
- No earnings anywhere.

**Differentiators surfaced**
- C11: Practice Record, NDA-safe, reference letters, opt-in named credit.
- C13: sector disclosed.
- C18: levels not withdrawn except through C4.
- C10: review outcomes from qualified Referees.

**Mobile**
- The masthead stacks. Summary figures become a 2×2 grid.
- Entries become full-width cards with the seal top-right; the visibility toggle sits in the card's ⋯ menu.
- The owner rail becomes a sticky bottom bar: Share (primary), ⋯ (PDF, report a problem).

**Accessibility**
- The seal is decorative (`aria-hidden`) with a text equivalent ("Verified entry").
- Verify codes are read character by character.
- The print stylesheet keeps full contrast with no background fills, and the PDF is tagged.

**Instrumentation**
- Events: `record.view` · `record.entry.visibility_change {from,to}` · `record.download_pdf` · `record.share.open` · `record.problem_report`
- Metrics:
  - Share rate (share of practitioners with ≥1 shared link)
  - Verify-code lookups per shared Record (proof that it's used externally)
  - Share of engagements with an approved Record description at end (C11 operational health)

**Open questions**
- Q-2.1: Show hours on the Record? Some professionals want effort recorded; others see it as gig-coding. Recommendation: off by default, owner opt-in.
- Q-2.2: How do we record an early ending without stigma? Recommendation: neutral facts only ("ended by client, notice given"). Never a "performance" label unless upheld through C4, and even then shown only on the owner view.
- Q-2.3: The client approval workflow for Record descriptions (L-03 SOW clause).

---

### E-36 Record sharing and verification

| | |
|---|---|
| **Route** | `/record/share`. Public outputs: `company.com/r/<handle>` and `company.com/r/verify/:code` |
| **Audience** | Owner (settings). The public page's audience is employers, licensing bodies and anyone with the link |
| **Priority** | v1 |
| **Entry points** | E-35 Share · E-37 letter issued ("Share with your Record") · E-47 profile (public handle) |
| **Exits** | Public page preview · copy link · PDF · E-35 |

**Goal.** Let the owner choose exactly what is shared, with whom, and for how long, and let a third party verify it without an account.

**Primary action.** "Copy link" (for the selected scope).

**Layout (desktop: 5-col controls + 7-col live preview)**

1. **Controls (cols 1–5)**
   - **Link type** radio: Public profile (`/r/<handle>`, indexable toggle default off) · Private link (unguessable URL, optional expiry 7 / 30 / 90 days / none, optional view count) · PDF only.
   - **Include** checklist: Masthead (always) · Verified credentials · Levels · Engagements (each listed with its own checkbox, defaults from E-35 visibility) · Review outcomes · Reference letters · Paid qualifications.
   - **Named credit** per engagement where the client permits: "Show client name ([client])", with an info note on what the client allowed (C11, C13).
   - **Active links** table: link, scope summary, created, expiry, views, Revoke.
2. **Live preview (cols 6–12)**: the exact public page as a viewer would see it, in the light paper mood, minimal chrome, and printable. A toggle switches to "Preview as PDF".
3. **Verification panel** (below controls): "How others verify this" shows the verify URL pattern and a QR for the PDF. The **verify page** shows: Name · entry facts · issued date · status (valid / revoked / superseded) · issuer [Company] · a cryptographic signature fingerprint (mono, collapsible "What is this?").

**Public page spec** (`/r/<handle>`, BP1 §2.1 shell "Public Practice Record")
- Header: logo small, "Practice Record", "Verify" link.
- Masthead and selected sections as in E-35, read-only.
- Footer: "This Record is issued by [Company]. Each entry can be verified at …", with as-of date.
- No CTA to join on the record body. A single quiet footer link "About the Practice Record" (M-09) is the only marketing.
- SSR, no JS needed.

**States**
- **No public handle yet**: the handle picker (3–30 chars, availability check).
- **Revoked link**: the visitor sees "This link was withdrawn by its owner", with no details leaked.
- **Expired link**: the same pattern with "expired".
- **Verify code invalid**: "We couldn't find this code. Check for typos (codes look like R7K-2QM-9XD)."
- **Superseded entry** (corrected after a challenge): verify shows the current version and "Updated on [date]; earlier version superseded".
- **Account deleted**: verify returns "Record no longer available at the owner's request". Whether issued letters stay verifiable is in Q-2.5.

**Patterns.** The Mercor certificate verify URL and QR (`mercor/75`) is the precedent. The Labelbox client talent profile exposes interview video and ratings to clients (`alignerr/72`, Interview tab). That is our **counter-pattern**: nothing is shared without per-item consent.

**Differentiators.** C11 (portable, verified, NDA-safe), C15 (the owner controls exposure; revocable).

**Mobile.** Controls come first, then a "Preview" button opens the full-screen preview. The Active links table becomes cards.

**Accessibility.** Each checkbox's label shows exactly what will be visible. The preview has an `aria-live` region announcing changes ("Engagement removed from shared view"). The QR always has the URL as text beside it.

**Instrumentation**
- Events: `record.share.link_create {type, scope_count, expiry}` · `record.share.revoke` · `public.record.view` · `public.record.verify {result}`
- Metrics: verifications per month, external referrer domains (aggregate), and revocation rate.

**Open questions**
- Q-2.4: Should the public page be indexable by default? Recommendation: no, opt-in.
- Q-2.5: Do reference letters remain verifiable after account deletion? Recommendation: verify returns "issued [date], valid at issue". Legal must check this against C15 and GDPR erasure.

---

### E-37 Reference letter request

| | |
|---|---|
| **Route** | `/record/references` (list), `/record/references/new`, `/record/references/:id` |
| **Audience** | Practitioner with at least one completed engagement (or 3 months active) |
| **Priority** | v1 |
| **Entry points** | E-35 Reference letters · E-40 engagement ending ("Request a reference letter") · E-38 level page |
| **Exits** | Letter view → download PDF / add to Record / share (E-36) |

**Goal.** Turn "reference letters on request" (C11) into a predictable 3-step process with a named signer and a date.

**Primary action.** "Request a letter".

**Layout**
- **New request (Step rail wizard, 3 steps, each "unpaid · 2 min")**
  1. **Purpose and addressee**: radio (job application / licensing or CPD body / academic / general) plus an optional addressee name and organisation.
  2. **What to cover**: checkboxes per engagement and level, with an emphasis field ("Highlight my rubric authoring work").
  3. **Review generated draft**: the system drafts a letter **from Record facts only**, shown in a document frame. Each claim links to its Record entry. The practitioner can request edits in a note to the signer. They can't directly edit the signer's text.
  - Submit → status "With [Panel Lead name], [field] Panel Lead · usually signs within 5 business days".
- **List**: table of Requested · Purpose · Signer · Status (Drafting / With signer / Signed / Declined with reason) · Actions.
- **Letter view**: a document page (letterhead, body, signature block with signer name, level and date, verify code and QR).

**States**
- **Not yet eligible**: "Letters are available once you've completed an engagement. Your first one ends around [date]."
- **Signer unavailable**: auto-reassigns to another Panel Lead in the field, and the practitioner is told who.
- **Declined**: always with a reason ("We can't describe [engagement] beyond its sector under the client's terms"), plus an alternative (sector-only letter).
- **Signed**: added to the Record automatically, private by default.

**Patterns.** None of the four competitors offers reference letters. The certificate document style draws on `mercor/75`, with our serif letterhead instead of gradient art. The wizard is BP1's Step rail.

**Differentiators.** C11 (reference letters on request), C18 (signed by a level holder: Panel Lead), and P2 (each claim traceable to evidence).

**Mobile.** The wizard runs one step per screen. The draft opens in a full-screen reader with pinch-zoom disabled (reflowable text, not an image).

**Accessibility.** The letter is HTML first, with the PDF generated from it. The signature is text plus an image with alt text "Signature of [name]".

**Instrumentation**
- Events: `record.letter.request {purpose}` · `record.letter.signed {days_to_sign}` · `record.letter.declined {reason}` · `record.letter.share`
- Metrics: median days to sign vs the 5-day promise, and letters per 100 completed engagements.

**Open questions**
- Q-2.6: Does the signer need to have personally reviewed the practitioner's work? Recommendation: signer must be a Panel Lead or Referee in the same field and may rely on Referee records. The letter says so.

---

### E-38 Levels and progress

| | |
|---|---|
| **Route** | `/record/level` |
| **Audience** | Practitioner |
| **Priority** | v1 |
| **Entry points** | E-35 masthead level · E-15 Home "Standing status" area · level-up notification · M-08 public Levels page (signed-in deep link) |
| **Exits** | M-08 criteria (public) · E-45 Referee workspace (if Referee) · E-46 Standards authoring (if Standards Author) · E-37 letter |

**Goal.** Show where the practitioner is on the published ladder (Practitioner → Senior Practitioner → Referee → Standards Author → Panel Lead), which criteria they meet, what the next step needs, and **the pay step attached** (C18).

**Primary action.** Depends on state: "Apply for Referee review" when the criteria are met and the step is application-based, otherwise "See what counts". There is only ever one.

**Layout**
1. **Ladder** (cols 1–12): a horizontal 5-node track. The current node has the brass seal, past nodes are dated, and future nodes are outlined. Under each node: the **pay step** ("+$X/hr on briefs" or "Referee rate $Y/hr") from the Pay sheet (C17, C18). Pattern: Handshake's 3-step horizontal "on the way to earning" progress (`handshake/06`), reframed from "earn more" to professional standing.
2. **Next step card** (cols 1–8): criteria as a checklist with evidence. For example: "200 accepted briefs in field ✓ (212)", "Referee agreement ≥ 90% over last 100 ✓ (94%, n = 100)", "Standards training: Refereeing ✓", "Calibration round: Referee (paid, est. 45–60 min) ☐". Each criterion is a Ledger figure with a definition. Unmet criteria show what would meet them, never a vague "keep going".
3. **Decision route** (cols 9–12): who decides promotion (role), the SLA, and "You'll get reasons either way" (C8 style), plus a link to the public criteria (M-08).
4. **History** (cols 1–8): a level timeline with dates and decision-makers.
5. **"Levels aren't withdrawn"** footnote: "A level can only be changed through an account review with reasons and a review route" *(gated by C18, C4)*. Links to E-39.

**States**
- **Criteria met, awaiting decision**: a `review` pill "With [role], decision by [date]".
- **Promotion declined**: an Evidence card with the reasons and the criteria not met, plus "Ask for a review".
- **Top level (Panel Lead)**: the next-step card becomes "Your responsibilities" with links.
- **Level change through C4**: shown in history with a link to the E-43 outcome.

**Patterns.** Handshake horizontal progress (`handshake/06`). The Alignerr "Achievements" nav item (`alignerr/06`) shows that status exists in that product, but it is gamified. **Different**: criteria with evidence and pay, no badges or points.

**Differentiators.** C18 (levels with pay, not withdrawn except through C4), C17 (pay step from the published method), C10 (Referees qualified in field).

**Mobile.** The ladder becomes a vertical stepper with the current node expanded. Criteria cards are full-width.

**Accessibility.** The ladder is an ordered list with "current level" announced. Checkmarks have text ("met", "not yet met").

**Instrumentation**
- Events: `record.level.view` · `record.level.apply` · `record.level.criterion.expand`
- Metrics: time-in-level distribution, promotion decisions within SLA, and share of promotions challenged and reversed (C10/C18 health).

**Open questions**
- Q-2.7: Is promotion automatic on criteria or application-based? Recommendation: automatic for Senior Practitioner; application plus calibration for Referee and above.

---
## 3. Good Standing and appeals (E-39 to E-43)

This is the Good Standing core and the lead expert promise (Pillar 2). BP1 §4 item 7 puts it seventh in design order, describing it as "the flow no competitor has designed". The market's most damaging pattern is removal with no reason, no appeal and withheld pay [VE §4; PB §4.1 fear #1].

**What competitors show instead (counter-patterns):**
- Alignerr: a full-screen dead-end "account removed due to timer misuse or bad labeling", with only a support widget or an email address as recourse (`alignerr/51_account_removed_timer_misuse.jpg`, viewed). It gives no specific reason, no evidence, no pay status and no review route.
- Handshake: a modal "account is under review… irregular activity" that asks for documents by email and ends with a "Got it" button (`handshake/65_account_under_review_transcript.png`, viewed). It has no specific reason, no restriction scope, no timeline and no in-product response path.
- Mercor: an offboarding email citing "scope changes, shifting team needs, or performance" (`mercor/81_email_project_concluded_offboarding.png`). It has no notice, no pay and no in-app page.

**Area-wide rules**
- **The Standing timeline is the spine of every page here.** Notice → Reasons → Review → Paid in full. Each node has a date and an SLA, and the current node is highlighted. The same component appears on M-07, so the promise and the product look identical [BP1 §3.3].
- **Banned strings on these pages** (lint enforced by A-30): final, no appeal, decision is final, deactivated, removed (as a status), offboard, purge, violation (without a cited clause), "quality" (without evidence).
- **Every decision page is an Evidence card** (P2): (a) the reason, (b) the evidence item(s), (c) who decided and at what level, (d) the route to a review.
- **Pay first, always.** Each page shows the pay status (owed, scheduled, held aside) above the fold. C5: accounts are never closed before pay owed is paid.
- **Email only points here** (S-28). Every Standing email carries a link to the page and states the key facts (dates, days, amounts). The page holds everything else.
- **Copy tone.** Plain, specific, adult. No apology theatre and no corporate passive voice. Name the human.

---

### E-39 Standing centre

| | |
|---|---|
| **Route** | `/standing` |
| **Audience** | Every signed-in practitioner and applicant |
| **Priority** | MVP |
| **Entry points** | Rail "Standing" (always present) · E-15 Home "Standing status" tile · S-26/S-28 emails · E-55 notifications (Standing group) · E-38 footnote · M-07 public page ("See your Standing") |
| **Exits** | E-40 engagement ending notice · E-41 account review notice · E-42 request a review · E-43 outcome · E-28 review challenges (from E-26) · E-32 pay disputes · M-07 Good Standing explainer |

**Goal.** One place that answers "Am I in Good Standing? Is anything open about me? What happened before?" It should be reassuring when everything is fine and precise when it isn't.

**Primary action.** No open items: none (by design), with a secondary "How Good Standing works". Open items: "Open [notice / review]" for the most urgent item.

**Layout (desktop)**

1. **Status hero** (cols 1–12, 160px). A large status glyph (our own Standing-state icon) plus serif H1:
   - standing: "You're in Good Standing".
   - review: "An account review is open".
   - notice: "An engagement is ending".
   - restricted: "Some access is restricted while a review is open".

   Subline: one specific sentence ("Your Machine-Learning Evaluation engagement ends on 28 Oct with 14 days' notice. Wind-down pay: $1,120.").

   Right: the four terms as small labelled icons (Notice · Reasons · Review · Paid in full), each linking to its M-07 section *(gated by C2, C4, C5)*.

2. **Open items** (cols 1–8): cards in urgency order. Each card has:
   - Type pill (Engagement ending / Account review / Review challenge / Pay query)
   - Title and opened date
   - **Next date** ("Your response window closes Tue 22 Oct")
   - A mini Standing timeline with the current node
   - One button ("Open")
   - Account reviews always sort first.

3. **Right rail (cols 9–12)**
   - **Pay status**: owed, scheduled and held aside, mirrored from E-29.
   - **Your rights in one card**: 4 lines, one per term, with numbers ("At least 7 days' notice or wind-down pay", "A person not involved decides within N business days") *(gated)*.
   - **Talk to a person**: a named Practitioner Advocate role (Q-3.1), the SLA, and "Contact".

4. **History** (cols 1–12): a table of Date · Event (notice issued / review opened / review outcome / challenge outcome / level change) · Engagement · Outcome · Link. Practitioners can filter it. Nothing is ever deleted from their own history.

5. **Network figures** (cols 1–12, slim): Ledger figures for "Notice-period compliance last quarter", "Account reviews opened / outcomes in practitioners' favour", and "Median days to review decision", linking to the Ledger (M-20) *(gated by C6)*.

**States**
- **Default (clean)**: a calm hero, no open items card. Instead an honest empty state: "Nothing open. If anything ever changes, you'll get notice, reasons and a person to talk to before it takes effect." *(gated)* History shows "No events yet" or the past events.
- **Multiple open items**: all listed, and the hero states the most severe.
- **Applicant (not yet a practitioner)**: the hero reads "Your application" with the decision route (C8) and a link to E-05. The terms apply from acceptance, as stated.
- **Loading**: the status hero is SSR and always arrives. History can lazy-load.
- **Error**: the hero still renders the last known status with a timestamp, plus "We couldn't load the latest. If you got an email about your Standing, its link works too."

**Competitor patterns combined**
- Handshake's "Spot suspicious activity" card shows that Trust and Safety can be surfaced in the dashboard (`handshake/62`). We keep the idea of a standing surface, but about the practitioner's *rights*, not a warning to them.
- Alignerr's single "Next step" hero card (`alignerr/09`, `26`) supplies the one-status hero pattern.
- **Deliberately different**: no competitor has a standing or rights page at all.

**Differentiators.** C2, C4, C5 (the four terms live in product), C6 (the network figures), C8 (applicants see the decision route).

**Mobile**
- The Standing tab is in the bottom bar.
- The hero becomes 2 lines plus the terms row as 4 icons with labels. Open items are full-width cards. The rail cards move below them. History becomes a list.
- The tab badge shows a dot only when an item needs action. It is `review` blue, never red, unless a restriction is in force.

**Accessibility**
- The status glyph is not the only cue: the H1 states the status.
- The mini timeline is an ordered list.
- Dates are absolute.
- For users who are anxious or scanning, the first focusable element after the H1 is the most urgent "Open" button.

**Instrumentation**
- Events: `standing.view {state}` · `standing.open_item {type}` · `standing.rights_card.expand` · `standing.contact_person`
- Metrics: share of practitioners visiting Standing per month (a too-high rate on clean status may indicate anxiety triggers), time from notice issued to first view (are notices reaching people?), and Standing-tagged support contacts.

**Open questions**
- Q-3.1: Do we staff a named "Practitioner Advocate" role, distinct from the decision-maker? Recommendation: yes for MVP, even as 1 FTE. Without one, the "Talk to a person" card falls back to E-53.

---

### E-40 Engagement ending notice

| | |
|---|---|
| **Route** | `/standing/notices/:id` |
| **Audience** | A practitioner whose engagement is being ended by us or the client (planned end, early end, scope change) |
| **Priority** | MVP |
| **Entry points** | S-26 ending notice email · E-55 notification · E-39 open item · E-23 engagement overview banner · E-15 Home action needed |
| **Exits** | E-30 statement (wind-down line) · E-35 Record (entry added) · E-37 reference letter · E-16 Briefs board / E-19 Panel outlook (what's next) · E-42 "Ask for a review" (only if the ending is performance-related or the practitioner disputes the facts) · E-53 contact |

**Goal.** Tell the practitioner, in one screen, when the work ends, how many days' notice they're getting, **how much wind-down pay they'll receive**, why it's ending, and who to talk to. Then help them land the next thing.

**Primary action.** "Acknowledge notice". It records receipt, not agreement, and the button says so: "I've read this notice". Secondary: "Request a reference letter".

**Layout (desktop, 8 + 4)**

1. **Header**
   - Eyebrow "Engagement notice".
   - H1 serif: "[Engagement] ends on Monday 28 October 2026".
   - Subline: "Issued 14 October · 14 days' notice · by [Name], Delivery Lead".
2. **Standing timeline** (cols 1–12), engagement variant: Notice issued (14 Oct) → Last day of briefs (28 Oct) → Wind-down pay (in the statement paying 6 Nov) → Record updated (28 Oct). Reasons and Review appear as nodes only if the reason category is performance (see 4).
3. **Key facts panel** (cols 1–8), a 2×3 grid of facts:
   - End date
   - Notice days (vs contract minimum: "Your agreement guarantees at least 7")
   - **Wind-down pay amount** (Ledger figure, formula in the popover: "Expected 10 h/week × 2 weeks × $56/hr = $1,120")
   - Briefs still available until the end ("You can keep working until 28 Oct; that work is paid as normal")
   - Reason category
   - Contact person
   - Pattern: the Mercor contract page's onboarding letter + pay table with project length and hours/week (`mercor/64`), inverted for the end of the engagement.
4. **Reason** (cols 1–8). Categories: Client project complete · Client scope reduced · Client paused the programme · Panel rebalanced · Performance (rare, triggers C4).
   - **Non-performance**: a plain paragraph from the Delivery Lead, written specifically. Templates require at least one specific sentence (A-30 lint). "This isn't about your work" is stated explicitly when true.
   - **Performance**: the page embeds the **Evidence card** (as E-41) and the Reasons and Review nodes activate. This flows into E-41/E-42, because a performance-based ending is an account-level decision under C4.
5. **What happens to your work and pay** (cols 1–8), checklist-style:
   - "Accepted work: paid in full, never clawed back" *(C5)*
   - "Work in review: will be reviewed and paid on acceptance by [date]"
   - "Wind-down pay: $1,120 on 6 Nov"
   - "Access to standards and engagement materials ends [date]"
6. **What's next** (cols 1–8): the Record entry preview (E-35 entry card), "Request a reference letter", "Briefs you're already qualified for" (3 cards from E-16 with Terms chip rows), and Panel outlook with the expected next work in the field from E-19, honest about "no briefs this week" if so.
7. **Right rail (cols 9–12)**: Acknowledge (primary, sticky), contact card, "Download notice (PDF)", and "Your rights" mini card.

**States**
- **Pay in lieu of notice** (immediate end): the timeline merges the nodes. Key facts reads "Ending today with wind-down pay in lieu of 14 days' notice: $1,120" *(C2)*.
- **Planned end** (engagement ran its stated length): a lighter tone, "Your engagement is ending as planned". The wind-down section reads "Not applicable: this engagement reached its planned end date (stated in your offer)" with the offer link.
- **Acknowledged**: the button becomes a standing check "Acknowledged 15 Oct". The page remains available.
- **Notice changed** (date extended): a version banner, "Updated 20 Oct: end date moved to 4 Nov", with a diff of the old and new values.
- **Not acknowledged after 3 days**: a reminder by the practitioner's chosen channel. Acknowledgement is never required for pay to flow.

**Patterns combined**
- Mercor's onboarding document letter (`mercor/64`), letter-style but inverted.
- BP1 §1.4 mitigation: "Ending an engagement is a first-class in-app flow: notice → reasons → review → wind-down pay; the email only points to that page."
- Counter-pattern: `mercor/81`.

**Differentiators.** C2 (notice and wind-down pay with the formula), C5 (accepted work paid), C4 (a performance ending triggers reasons and review), C11 (the Record entry), C13 (the client reason category).

**Mobile**
- The H1 wraps to 3 lines max.
- Key facts become a single-column list with the wind-down amount first after the end date.
- A sticky bottom bar holds "I've read this notice".

**Accessibility.** Amounts and formulas are read in full. The PDF is tagged. Body text has a reading level target of grade 8, with professional vocabulary allowed.

**Instrumentation**
- Events: `standing.notice.view {category}` · `standing.notice.acknowledge {hours_to_ack}` · `standing.notice.next_brief_click` · `standing.notice.letter_request`
- Metrics (Ledger): notice-period compliance (C6), share of endings with pay in lieu, median notice days, re-engagement within 30 days (did "what's next" work?), and Standing support contacts after notice.

**Open questions**
- Q-3.2: The value of N (notice days) by engagement length [PB C2 recommendation: ≥7 days for >4 weeks].
- Q-3.3: How is "expected hours" computed for wind-down: the offer's stated hours, or the trailing 4-week average? Recommendation: the higher of the two.

---

### E-41 Account review notice

| | |
|---|---|
| **Route** | `/standing/reviews/:id` |
| **Audience** | A practitioner whose account is subject to a restriction or account review (authenticity, policy, credential mismatch, quality pattern, fraud suspicion) |
| **Priority** | MVP |
| **Entry points** | S-28 account review email · E-55 notification · E-39 hero and open item · an in-context banner on any page while a restriction is in force · sign-in interstitial if access is restricted |
| **Exits** | E-42 request a review · E-32 held pay details · E-53 contact the advocate · M-12 agreement clause · E-43 outcome (when decided) |

**Goal.** Tell the practitioner **exactly** what we think happened, what evidence we have, what is restricted (and what is not), what happens to their pay, and how to respond and by when. The page must answer "why?" and "what can I do?" without leaving it (P2 test).

**Primary action.** "Ask for a review" (to E-42). Secondary: "Talk to a person".

**Layout (desktop, 8 + 4)**

1. **Header**
   - Eyebrow "Account review · AR-1182".
   - H1 serif: "We're reviewing your account for [specific category]". Example: "We're reviewing two submissions for possible AI-generated text", never "irregular activity" (counter-pattern `handshake/65`).
   - Subline: "Opened 9 Oct by [role, level]. You have until Wed 16 Oct to respond. A decision will follow by Fri 25 Oct."
2. **Standing timeline**: Notice (9 Oct) → **Reasons** (now: you're here) → Review (respond by 16 Oct; decided by a person not involved, by 25 Oct) → Paid in full (held amount releases on a decision in your favour).
3. **What's restricted / what's not** (cols 1–8, two-column table, `restricted` vs `standing` headers):
   - Restricted: "New briefs on [engagement]", "Referee assignments".
   - Not restricted: "Your other engagements", "Pay for accepted work", "Your Practice Record (private view)", "Help and support".
   - If nothing is restricted: "Nothing is restricted while we review" in a standing banner.
4. **Reasons and evidence** (cols 1–8): one **Evidence card** per reason (usually 1–3). Each card holds:
   - **Reason**: one specific sentence, with the policy clause cited and linked (M-12 §x, M-11).
   - **Evidence**: the excerpt (e.g. the two brief IDs, timestamps, the passages flagged, side by side with a reference), and the **method** ("flagged by our authenticity check, then examined by [role]; detector output alone is never enough", C16 published authenticity controls).
   - **What would resolve it**: "If you drafted these with an AI tool permitted in the brief, tell us which. If you wrote them yourself, drafts or notes help."
   - Pattern: Labelbox issue category + description + thread (`alignerr/41`, `43`), elevated to an account-level evidence card.
5. **Your pay** (cols 1–8, prominent card):
   - "$420.00 for the two submissions is held aside. Everything else ($1,860.00) pays on schedule on 16 Oct." *(gated by C5)*
   - "If the review finds in your favour, the held amount is released in the next pay run. Your account will not be closed while pay is owed." *(gated by C5)*
   - Links to E-32 for line detail.
6. **Respond** (cols 1–8): a two-option block. "Ask for a review" (primary, to E-42, which carries the statement and evidence) and "Accept the finding" (secondary, a confirm dialog that explains what accepting means: "Held pay is decided with the review; only a fraud finding can stop it being paid." Accepting a finding never forfeits pay by itself; other pay is unaffected (per `35_integration_resolutions.md` R-107, R-164; C5, D-05). Below it: "Not sure? Talk to [Advocate name] first."
7. **Right rail (cols 9–12)**: key dates card · who decided (role, level, with the name where policy allows) · who will review (role only: "a senior reviewer from Trust & Safety not involved in this decision") · contact the advocate · "Your rights" mini card · Download (PDF of this notice and its evidence).

**States**
- **Information request only** (no restriction, e.g. a credential re-check): the hero is `review` blue with "We need to confirm your [licence]". Evidence is replaced by "What we found" plus an upload form inline (this avoids an email-based flow, the counter-pattern in `handshake/65`).
- **Interim restriction in force** (C4 permits a restriction pending review only with reasons): a restricted banner on every app page: "Some access is restricted while account review AR-1182 is open. See why →".
- **Fraud with a human finding**: C5's only exception. The page must name the human finding (role, date) and the evidence. A review route still exists.
- **Response window passed**: "You can still ask for a review. Late requests are considered; tell us why it was late." The page never shuts the door.
- **Decision made**: the page redirects to E-43, and this notice remains in history.
- **Legal hold or law-enforcement limits on disclosure**: the evidence card says "We can't share [item] because [legal category]. A reviewer will see it." Rare, with a copy template from Legal.

**Patterns combined.** Evidence card (BP1 §3.3, new). Labelbox issue category/description (`alignerr/41`) for the evidence structure. Handshake's list of acceptable documents (`handshake/65`) is useful for the information-request variant, but moved in-product with upload.

**Deliberately different from all four.** A specific reason, evidence, scope of restriction, pay status, dates, and a named review route. No dead-end full-screen states (contrast `alignerr/51`).

**Differentiators.** C4 (written reasons, evidence, review by an uninvolved human within N days), C5 (held aside, not clawed back, never closed with pay owed), C16 (published authenticity controls, not detector-only), C9 (if evidence came from the Work log, it is output data, never surveillance).

**Mobile**
- Header, then the timeline (vertical), then "What's restricted" as two stacked lists, then evidence cards (excerpts truncated with "Show evidence"), then pay, then respond.
- A **sticky bottom bar**: "Ask for a review" (primary) and "Talk to a person".

**Accessibility**
- No timers. Dates only.
- Evidence excerpts are text, not screenshots. Where an image is evidence, it has a description.
- Copy is available in the practitioner's account language. If translation is machine-assisted, that is labelled, and the English legal text is linked.
- Content is chunked under clear headings for readers in distress (cognitive load).

**Instrumentation**
- Events: `standing.review_notice.view {category}` · `standing.review_notice.evidence_expand` · `standing.review_notice.ask_review` · `standing.review_notice.accept_finding` · `standing.review_notice.contact_advocate`
- Metrics (Ledger C6): account reviews opened by category, share with a specific reason and evidence (target 100%, A-22 enforces), appeal rate, time to decision vs SLA, outcomes in favour, and held-aside value and duration.

**Open questions**
- Q-3.4: N business days for the review decision, and the response window length. Recommendation: a 7-day response window and a 10-business-day decision.
- Q-3.5: Do we show the deciding person's name or role only? Recommendation: role + level, with the name for non-T&S decisions. T&S names are withheld for safety.
- Q-3.6: Interim restrictions: which are allowed before review (C4 wording)? Legal and T&S must list them.

---

### E-42 Request a review (appeal)

| | |
|---|---|
| **Route** | `/standing/reviews/:id/appeal` (also used for performance-based engagement endings via E-40, and as the second-level route from E-32 pay query outcomes) |
| **Audience** | A practitioner with an open account review notice or a decision they disagree with |
| **Priority** | MVP |
| **Entry points** | E-41 "Ask for a review" · E-43 "Ask for a further review" (if the policy allows a second level) · E-40 performance reason |
| **Exits** | Submitted state (on this page) → E-41 (status updated) → E-43 when decided |

**Goal.** Let the practitioner make their case in writing, with attachments, against each specific reason, and know exactly who will read it and by when.

**Primary action.** "Send for review".

**Layout (Step rail wizard, 3 steps; each labelled "unpaid · est. 10–20 min")**

1. **Respond to each reason**: for every Evidence card from E-41 (shown collapsed above its response box), a text area (no minimum; 5,000 char max) plus "I agree with this reason" / "I disagree" / "Partly". Guidance on the side: "Facts help most: dates, drafts, sources. You don't need legal language."
2. **Attach evidence**: drag-and-drop (≤10 files, 20 MB each; PDF, images, DOCX, TXT, ZIP for code), each with an optional caption. "Ask us to look at something we have": a checklist of system records the practitioner can point to (Work log entries, brief drafts autosaved in W-01, prior review outcomes).
3. **Review and send**: a summary of the statement and attachments. **Who reads this** card: "A [Trust & Safety Senior Reviewer] who was not involved in the original decision. They'll decide by Fri 25 Oct." *(gated by C4)* An optional checkbox: "I'd like a call before the decision" (Q-3.7). Send.

**After sending (same route, success state)**
- A standing check: "Sent 12 Oct 14:22. Reference AR-1182-R1."
- The timeline is updated with the Review node active.
- "What happens next" in 3 lines: confirmation within 1 business day, the reviewer may ask questions here, a decision by the date.
- "You can add information until a decision is made." This keeps an **Add information** thread (reply composer) on the E-41 page.

**States**
- **Draft autosave**: "Saved 14:20" (polite live region). Drafts are kept 30 days.
- **Upload failure**: a per-file retry with the reason (size, type).
- **Review already requested**: the route shows the submitted appeal read-only with an "Add information" composer.
- **Past window**: as E-41, a late request is allowed with a reason field.
- **Second-level review** (if policy allows): the same wizard, with "Why the first review got it wrong" prompts. The reviewer is again someone uninvolved.

**Patterns combined**
- BP1's Step rail wizard (Mercor `mercor/31` + Handshake time estimates `handshake/06`).
- Labelbox threaded reply (`alignerr/43`) for "Add information".
- Mercor's issue triage grid with a structured category (`mercor/17`) informs the agree/disagree/partly control.
- **Different**: competitors route appeals to email or support widgets (`alignerr/51`, `handshake/65`), or state that no appeal exists [VE §4].

**Differentiators.** C4 (an uninvolved human, N-day SLA, a written response), C10 (where the decision rests on reviews, the second reviewer is qualified in the field).

**Mobile.** The wizard runs one step per screen. Evidence cards collapse with a "Show reason" toggle above each response box. Attachments use the system file picker plus camera for documents.

**Accessibility.** Long-form text areas resize, show a character count announced every 500 chars, and support spellcheck. The error summary sits at the top. No time limit in session; autosave protects against session expiry (S-10).

**Instrumentation**
- Events: `standing.appeal.start` · `standing.appeal.step_complete {step}` · `standing.appeal.attach {count, types}` · `standing.appeal.submit {reasons_disputed}` · `standing.appeal.add_info`
- Metrics: appeal start → submit conversion (drop-off may mean the form is too hard), median time to submit, and decisions within SLA (A-24 timers).

**Open questions**
- Q-3.7: Offer an optional call or video hearing? Recommendation: v1 for account reviews that could lead to account-level restriction.
- Q-3.8: How many levels of review? Recommendation: one independent review at MVP. A further review only on new evidence, so the UI never implies the process is closed.

---

### E-43 Review outcome

| | |
|---|---|
| **Route** | `/standing/reviews/:id/outcome` |
| **Audience** | A practitioner whose account review (or appeal) has been decided |
| **Priority** | MVP |
| **Entry points** | S-28 review outcome email · E-55 notification · E-39 history · E-41 redirect after decision |
| **Exits** | E-30 statement (released pay) · E-35 Record (if any entry is affected) · E-42 further review (on new evidence) · E-53 contact · E-15 Home |

**Goal.** Deliver the decision with its reasoning verbatim from the reviewer, its effect on access and pay, and what the practitioner can still do. Never use the words "final" or "no appeal" (playbook §5.2).

**Primary action**
- In favour: "Back to briefs".
- Not in favour: "Read the full reasoning" is the first action, then "Ask for a further review" (on new evidence) and "Talk to a person".

**Layout (desktop, 8 + 4)**

1. **Outcome hero**. Serif H1 by outcome:
   - In favour (standing): "The review found in your favour".
   - Partly (review): "The review changed part of the decision".
   - Upheld (restricted, but calm, no alarm iconography): "The review upheld the decision".

   Subline: "Decided 23 Oct by [role, level], who was not involved in the original decision."
2. **Standing timeline**: all four nodes completed with dates. "Paid in full" shows the release date or "Pay owed: $X paid on [date]".
3. **Decision and reasoning** (cols 1–8): the reviewer's reasoning **published verbatim** (A-25 writes it, BP1 §2.6), per original reason: "Reason 1: not upheld because …" / "Reason 2: upheld because …", each with the evidence considered (practitioner's and ours).
4. **What changes now** (cols 1–8): access (restrictions lifted or kept, with scope), Record effect (entries unchanged, or the specific change), level effect (C18, with a level change only through this process), and future monitoring (none, unless stated and policy-based).
5. **Your pay** (cols 1–8):
   - In favour: "$420.00 released, paid on 6 Nov in statement [no.]."
   - Upheld: "The $420.00 for the two submissions is not payable because [reason]. All other pay owed ($X) has been paid. Your account remains open until all pay owed is settled." *(C5)*
6. **What you can still do** (cols 1–8): "Ask for a further review if you have new evidence", "Request your data" (E-49), "Request a reference letter for past work" (E-37, still available unless the finding concerns that work), and "Close your account" (E-51) as a quiet text link, never pushed.
7. **Right rail**: contact the advocate · download outcome PDF · "Was this explained clearly?" (a 1–5 scale plus an optional comment; feeds quality of reasoning, never the decision).

**States.** In favour / Partly / Upheld as above. **Reversed after further review**: a version banner with both decisions shown. **Account restricted permanently** (upheld fraud): the page remains reachable via a limited-access shell (Standing, Pay, Help, Settings → data and deletion only). The practitioner is never locked out of their pay or their outcome (contrast `alignerr/51`).

**Patterns.** Evidence card per reason (BP1 §3.3). Labelbox "Resolve" thread closure (`alignerr/44`) is the mechanic for closing each reason. **Different**: competitors show no outcome page; decisions arrive by email if at all.

**Differentiators.** C4 (reasoning published, decided by someone uninvolved), C5 (pay released or paid, never closed with pay owed), C18 (levels changed only through this), C6 (outcomes counted in the Ledger).

**Mobile.** The hero is 2 lines. Per-reason decisions are accordions with the first one open. Pay sits second after the hero (pay first).

**Accessibility.** The outcome is stated in text in the H1, not only by colour or icon. The reasoning is HTML with headings per reason.

**Instrumentation**
- Events: `standing.outcome.view {outcome}` · `standing.outcome.reasoning_expand` · `standing.outcome.feedback {score}` · `standing.outcome.further_review`
- Metrics (Ledger C6): removals, appeals and appeal outcomes, the clarity score distribution (internal), and the re-engagement rate after an in-favour outcome.

**Open questions**
- Q-3.9: Publish anonymised reasoning samples in the Ledger (M-21) as proof of C4 quality? Recommendation: yes from v1, with consent and redaction.

---
## 4. Grow (E-44 to E-46)

### E-44 Referrals

| | |
|---|---|
| **Route** | `/referrals` |
| **Audience** | Practitioner (active for at least 30 days, or with ≥1 accepted brief; Q-4.1) |
| **Priority** | v1 |
| **Entry points** | Avatar menu "Referrals" (secondary nav only, BP1 §1.4) · a labelled "Refer a colleague" text link on M-05/E-16 listings that have a referral bonus · E-15 Home footer card (not hero) |
| **Exits** | Copy link / email invite · S-20 referral terms · M-18 invite landing preview · E-30 statement (bonus lines) |

**Goal.** Let practitioners invite qualified colleagues to specific open panels, with honest terms and a clear trail of status. This is never the product's growth billboard.

**Primary action.** "Copy invite link" (for a chosen panel or brief).

**Layout**
1. **Header**: H1 "Refer a colleague". Lede: "Invite people you'd trust to review your own work. We only invite to panels that have work." *(gated by C7)*
2. **Choose what to refer to** (cols 1–8): a list of **open panels and briefs** with the Terms chip row and **labelled bonus** ("Referral bonus: $150 after their first 10 accepted briefs"). A panel with no forecast work shows "Not accepting referrals: panel full" rather than hiding it.
3. **Your link** (cols 9–12): link + copy + email invite (prefilled, editable, sent from our system under the practitioner's name) + QR. "Know them well?" self-rating (Mercor pattern, `mercor_work.md §4`) as an optional quality signal.
4. **Status tiles** (cols 1–12): Invited · Applied · Qualified · Started · Bonus paid. Pattern: Mercor's referral funnel tiles (Signed Up / Application Started / … / Hired, `mercor/72`). Each tile is a Ledger figure. Clicking filters the table.
5. **Referrals table**: name (as given), panel, status, date, bonus status (Pending / Scheduled [date] / Paid / Not eligible: reason).
6. **Terms** (accordion): eligibility, bonus conditions, payment timing, what disqualifies (self-referral, spam), and a link to S-20.

**States**
- **Empty**: "No referrals yet. Referrals are optional and never affect your Standing or briefs." *(policy statement)*
- **No open panels in your field**: "There's no forecast work to refer people to right now. We'll show panels here when they open." *(C7)*
- **Bonus not eligible**: the reason is always given.
- **Link usage cap**: shown as a fact ("Your link can be used 20 times a month"), never hidden. Mercor's 100-per-30-days cap is shown in a tile (`mercor/72`).

**Patterns combined**
- Mercor's funnel tiles (`mercor/72`).
- The Handshake invite variant with an "Accept invite" CTA and trust-focused FAQ (`handshake_ai.md §6`), on the receiving side (M-18).
- The privacy-reassurance modal before any import (`mercor_work.md §4`). We do **not** import contacts (see "different").

**Deliberately different**
- No bounty leaderboard (`mercor/73` "Top Referral Reward" board, P4).
- No referral CTA as the board's primary button (`mercor_work.md §1`).
- No unlabelled bounty numbers on cards (`mercor_work.md §8.4` #2).
- No LinkedIn connection import ranked by "potential earnings" (`mercor_work.md §4`).
- No "Refer and earn up to $700" ceiling copy (`handshake/62`), because "up to" is banned.

**Differentiators.** C7 (referrals only into panels with work), labelled bonus terms [BP1 M-18 note], and P4.

**Mobile.** Panel list as cards. "Copy invite link" and Share (native share sheet) in a sticky bar. The tiles become a horizontal scroll of 5 with a visible scroll affordance.

**Accessibility.** Copy-to-clipboard confirmation in a polite live region. The QR has the URL as text.

**Instrumentation**
- Events: `grow.referrals.view` · `grow.referrals.copy_link {panel}` · `grow.referrals.email_invite` · `grow.referrals.funnel_filter`
- Metrics: referred applicant qualification rate vs non-referred (referral quality), bonus paid on time, and spam reports.

**Open questions**
- Q-4.1: Eligibility to refer: tenure-based or Standing-based?
- Q-4.2: Does a referral bonus fit the C20 classification model in each jurisdiction (Legal)?

---

### E-45 Referee workspace entry (level-gated)

| | |
|---|---|
| **Route** | `/referee` |
| **Audience** | Practitioners at Referee level and above, in their qualified fields (C10) |
| **Priority** | v1 |
| **Entry points** | Rail item "Referee" (appears only for Referees, placed after Engagements) · E-38 level page · E-15 Home "Reviews waiting" card |
| **Exits** | W-05 Referee review mode (per item) · E-28/A-14 challenge assignments (as second Referee) · E-24 standards viewer · E-26 (own reviews received) |

**Goal.** A calm queue home for Referees: what's waiting, at what rate, under which standard version, plus their own refereeing record. It must start a review in one click.

**Primary action.** "Start next review" (opens W-05 on the oldest item in the selected queue).

**Layout (desktop; "compact" density available, BP1 §3.3)**
1. **Header**: H1 "Refereeing". Lede: "You review work in [Emergency medicine, Toxicology]: fields you're qualified in." *(C10)* Right: Start next review.
2. **Queue cards** (cols 1–12, one per engagement): engagement name, standards version (with a notice chip if a change is in its grace period, C3), items waiting, oldest item age, estimated minutes per review (range), **Referee rate** (Rate Lock chip), Start.
3. **Challenge assignments** (cols 1–8): items where they are the **second qualified Referee** on an E-28 challenge, with the SLA date. These are prioritised and visually distinct (`review` blue).
4. **Your refereeing record** (cols 9–12): agreement with gold or reference verdicts (Ledger figure, n), share of your reviews challenged, and share reversed. Definitions make it clear these feed calibration, not punishment, and any action on them goes through C4.
5. **Calibration** (cols 1–8): upcoming paid Referee calibration rounds (time, rate) (C1).

**States**
- **Queue empty**: an honest empty state, "No reviews waiting in your fields. The next batch for [engagement] is expected Thu 17 Oct." *(C6/C7 tone)*
- **Conflict of interest**: items from someone the Referee referred, or from their own work, are auto-excluded, with a note "N items excluded to keep reviews independent".
- **Not qualified in a field**: those queues don't appear. A link to "Add a field" leads to qualification.
- **Standard changed**: a notice banner, "Standard v4 applies from 21 Oct. Review the changes (5 min, paid)." Links to E-24.

**Patterns.** Labelbox's labeler project overview with an Available work table and rate (Task Labeling, 78 rows, 15 $/hr, Start; `alignerr/30`) for queue cards. Mercor's QA score card (average vs target, distribution, `mercor/66`) inverted for the Referee's own record. **Different**: a qualified-in-field statement up front, conflict-of-interest exclusion, and challenge assignments as first-class items.

**Differentiators.** C10 (qualified reviewers; second Referee on challenges), C18 (Referee rate as a pay step), C1 (paid calibration), C3 (standards version and grace period).

**Mobile.** Read-only queue overview plus "Start next review" if W-05 supports mobile for that brief type. Otherwise: "Reviews in this engagement need a larger screen", with a "Remind me on desktop" option.

**Accessibility.** Keyboard: `N` starts the next review from this page (documented, can be turned off). Queue cards are a list with counts in text.

**Instrumentation**
- Events: `referee.home.view` · `referee.start_next {engagement}` · `referee.challenge.open` · `referee.calibration.start`
- Metrics: queue age by engagement (SLA to practitioners), Referee agreement vs gold, challenge and reversal rate per Referee (A-12), and conflict exclusions count.

**Open questions**
- Q-4.3: Can Referees still take briefs as practitioners in the same engagement? Recommendation: yes, but never review their own work, enforced by exclusion.

---

### E-46 Standards authoring (level-gated)

| | |
|---|---|
| **Route** | `/standards-author` (list), `/standards-author/:standardId` (editor), `/standards-author/:standardId/versions/:v` |
| **Audience** | Standards Authors and Panel Leads; collaborators from the client (lab researchers via L-05) |
| **Priority** | v2 |
| **Entry points** | Rail item "Standards" (Standards Authors only) · E-38 · L-05 client invitation · A-09 release manager request |
| **Exits** | L-05 client view (shared draft) · A-09 release manager (publish requires notice text + reason + grace date) · E-24 practitioner-facing viewer (preview) |

**Goal.** Draft and version standards (rubrics) with clients, and prepare the practitioner-facing change notice at the same time, because a standard change is a C3 event.

**Primary action.** List: "New draft". Editor: "Send for release". The author can't publish directly; A-09 publishes.

**Layout**
- **List**: table of Standard · Engagement · Current version · Draft status · Last edited · Collaborators.
- **Editor (desktop, 3 panes)**
  - Left (cols 1–3): the outline of criteria, each with a score scale.
  - Centre (cols 4–9): the criterion editor. Fields: definition, score anchors with **examples**, the reference verdict(s) linked from the gold set (A-13), and an "Applies to brief types" selector. It reads in serif 17/1.65 like the practitioner sees it in W-01.
  - Right (cols 10–12): tabs Comments (threaded, issue-pin style from `alignerr/43`) · **Change notice** (an auto-built diff vs the current version plus the required fields: plain-language summary, reason, grace period end date, and whether paid re-training is needed) · Preview as practitioner.
  - Pattern: Labelbox ontology builder with live preview (`alignerr/67`) and the Model Chat Evaluation config with Details/Instructions/JSON tabs (`alignerr/66`). Rubric criteria × score chips (W-03; `labelbox.md` best 7).
- **Version view**: a side-by-side diff, highlighted, as practitioners will see it in E-24.

**States.** Draft / In client review / Sent for release / Scheduled (grace period running) / Live / Superseded. "Send for release" is disabled until the change notice fields are complete, with the reason shown.

**Patterns.** As above. **Different**: the change notice is written alongside the standard. It is never an afterthought, because practitioners' Rule Lock depends on it (C3).

**Differentiators.** C3 (Rule Lock: notice, reason, grace period), C18 (Standards Author level), C10.

**Mobile.** Read and comment only. Editing requires desktop, and the page says so.

**Accessibility.** The editor is keyboard-navigable (outline ↔ editor ↔ comments with F6). The diff is announced as added and removed text, not colour only.

**Instrumentation**
- Events: `standards.author.draft_create` · `standards.author.send_for_release` · `standards.author.comment`
- Metrics: time from draft to live, the share of changes with a grace period ≥ policy, and IAA before and after a version change (L-11).

**Open questions**
- Q-4.4: Do client researchers edit directly or only comment? Recommendation: comment plus suggest, with the Standards Author accepting.

---
## 5. Settings and support (E-47 to E-56)

### 5.0 Settings shell (shared by E-47 to E-51 and E-56)

- **Desktop.** A left sub-nav inside the content area (cols 1–3) with these items:
  - Profile
  - Notifications
  - Privacy and data
  - Security
  - Protected Assignments (v1)
  - Delete account
- Delete account sits at the bottom, separated by a hairline and drawn in ink, not red.
- Content sits in cols 4–10 as a **section-label-left / controls-right** layout. Each section has its title and a one-line explanation on the left (cols 4–5) and its controls on the right (cols 6–10).
- This layout comes from Mercor's settings pattern: "Communications · Choose the opportunities…" on the left, toggles on the right (`mercor/76`, viewed). We keep the two-column structure but make each section explain *why* it exists.
- **Mobile.** The settings index is a list of cards, each with an icon, title and subtitle (pattern from Handshake's settings index, `handshake/32_settings_personal_info_entry.png`). Tapping a card opens that page full-screen with a back chevron.
- **Saving.** Every page has explicit save behaviour, either autosave or an explicit Save button, never both on the same page:
  - Toggles autosave and show a polite "Saved" confirmation.
  - Forms have a sticky Save bar that appears only once a field has changed.

---

### E-47 Settings: profile

| | |
|---|---|
| **Route** | `/settings/profile` |
| **Audience** | Practitioner |
| **Priority** | MVP |
| **Entry points** | Avatar menu → Settings · E-15 Home "Update your profile" · E-16 fit reason ("Add [credential] to see more briefs") |
| **Exits** | E-03 credentials (add / re-verify) · E-07 verification status · E-04 availability · E-36 public handle |

**Goal.** Keep identity, contact details, fields, credentials, availability and private minimum rate accurate. The practitioner should always know which changes need re-verification.

**Primary action.** "Save changes" (sticky, shown only when something has changed).

**Sections** (label left, controls right)

1. **Identity**
   - Legal name: locked once identity is verified, with "Change requires re-verification (about 5 minutes)".
   - Preferred name: shown in the app and to Referees.
   - Pronouns: optional.
   - Language of the app.
   - Pattern: Handshake's preferred name and language fields (`handshake/33`).
2. **Contact**
   - Email: change requires a code sent to the new address.
   - Phone: links to E-09.
   - Time zone: used for every deadline in the app.
3. **Fields and credentials**
   - A list of fields and credentials, each with a verification pill: Verified · Checking · Needs attention. Uses Standing colours.
   - "Add credential" opens E-03.
   - Each item says how it was verified, e.g. "Checked with [registry], Jun 2026".
4. **Availability and preferences**
   - Hours per week.
   - Preferred engagement types.
   - Private minimum rate per engagement type. Helper text: "We won't offer you briefs below this. It stays private and never lowers an offer." Pattern from Mercor's private minimum pay (`mercor/76`, viewed).
   - "Pause new offers" shortcut, which links to E-48.
5. **Professional links**
   - LinkedIn, ORCID, bar or registration number, portfolio.
   - Each has a visibility setting (Private / Referees and staff / Record).
6. **Optional demographics**
   - Off by default.
   - Note: "Used only for aggregate fairness reporting in the Ledger; never shown to clients or Referees." *(gated by C6/C15)*
   - Pattern from Handshake's "Hidden from employers" demographics (`handshake/33`).

**States**
- **Incomplete required field.** Inline notice text with the reason, e.g. "Needed to match you to briefs in your country". No red "Incomplete" pills without a reason (contrast `alignerr/05`, `06b`).
- **Change triggers re-verification.** A confirm dialog lists what will pause and for how long, e.g. "Briefs requiring this licence pause until re-checked, usually 1 business day".
- **Save error.** A field-level message plus a summary at the top of the page.

**Patterns combined**
- Mercor tabbed settings with private minimum pay (`mercor/76`).
- Handshake settings cards and personal info form (`handshake/32`, `33`).

**What we do differently**
- Verification status sits next to each credential.
- Each locked field states the reason it is locked.

**Differentiators surfaced**
- C15: minimum PII, with the purpose stated per field.
- C8 and C16: verified credentials show the method used.

**Mobile.** One section per card. The sticky Save bar sits above the tab bar.

**Accessibility.** Locked fields use `aria-readonly` and announce their reason. Visibility selectors are labelled with the audience that will see the field.

**Instrumentation**
- Events: `settings.profile.save {sections_changed}` · `settings.profile.reverify_trigger`
- Metric: profile completeness linked to brief match rate (internal only).

**Open questions**
- Q-5.1: Do we allow multiple preferred names, e.g. a professional name that differs from the legal name, on the Record? Recommendation: yes. The Record masthead uses the verified legal name or a verified professional name.

---

### E-48 Settings: notifications

| | |
|---|---|
| **Route** | `/settings/notifications` |
| **Audience** | Practitioner |
| **Priority** | MVP |
| **Entry points** | Settings sub-nav · E-55 notifications centre ("Notification settings") · unsubscribe links in emails (deep link to one category) |
| **Exits** | E-55 · E-09 phone verification (to enable SMS or WhatsApp) |

**Goal.** Let practitioners choose how they hear about each category of message, without ever letting them switch off messages that carry their rights.

**Primary action.** None. Toggles autosave.

**Layout**

1. **Availability.** A "Looking for new engagements" toggle with snooze options: Until next week · 1 month · 3 months · Until I turn it back on. Copy: "Pausing stops new offers and brief invitations. It never affects your Standing, active engagements or pay." Pattern from Mercor's "Looking for work" snooze (`mercor/77`).
2. **Channels × categories matrix** (cols 6–10).
   - Rows (categories):
     - Action needed
     - Pay (statement ready, paid, delayed)
     - Standing (notices, account reviews, outcomes)
     - Engagements (standards changes, briefs available)
     - Offers and new briefs
     - Referrals
     - Product news
   - Columns (channels): In-app · Email · SMS · WhatsApp · Push (v1).
   - Pattern from Mercor's per-channel toggles (`mercor/76`) and Handshake's separate informational vs promotional SMS opt-ins (`handshake/02`).
3. **Required messages.**
   - Standing notices and Rule Lock change notices (C3) are **always on** for in-app and email. Those cells are locked, with the explanation "We're required to tell you about changes to your terms. You can choose extra channels."
   - Pay "delayed" notices are also always on.
4. **Quiet hours and digest.**
   - Quiet hours in the practitioner's time zone.
   - Digest frequency for non-urgent categories: off / daily / weekly.
5. **Marketing.** Kept separate and off by default.

**States**
- **SMS or WhatsApp not verified.** The column is disabled, with a "Verify phone" link.
- **Unsubscribe deep link.** The page opens with that category highlighted and a confirmation reading "Turned off email for Offers".
- **Paused.** A banner shows the date pausing ends and a "Resume now" button.

**Patterns combined**
- Mercor's channel toggles and snooze (`mercor/76`, `77`).
- Handshake's opt-in separation (`handshake/02`).

**What we do differently**
- Required rights messages are locked on, with the reason stated.
- Pausing explicitly has no effect on Standing.

**Differentiators surfaced**
- C3: change notices cannot be missed.
- C2 and C4: Standing notices.
- P5: no artificial urgency in notifications.

**Mobile.** The matrix becomes one card per category, each with that category's channel toggles.

**Accessibility.** The matrix is a table with row and column headers. Each toggle has a full label, e.g. "Pay messages by SMS".

**Instrumentation**
- Events: `settings.notifications.toggle {category, channel, on}` · `settings.notifications.pause {duration}`
- Metrics: pause rate, opt-out rate per category (high rates mean we are sending noise), and Standing notice view time.

**Open questions**
- Q-5.2: WhatsApp at MVP or v1?

---

### E-49 Settings: privacy and data

| | |
|---|---|
| **Route** | `/settings/privacy` |
| **Audience** | Practitioner |
| **Priority** | MVP |
| **Entry points** | Settings sub-nav · E-06 and E-13 retention notes ("See what we hold") · E-51 delete account ("Download your data first") · S-14 privacy notice |
| **Exits** | Data export download · E-51 · S-14 · E-53 (privacy request to a person) |

**Goal.** Show the practitioner what we hold about them, why, who can see it, and when it is deleted. Let them download it.

**Primary action.** "Download my data".

**Layout**

1. **What we hold.** A table with columns: Data category · Example · Why we hold it · Who can see it · **Deleted on / after**.
   - Example categories: identity documents, biometric template, screening conversation recordings, qualification answers, brief submissions, Work log, pay and tax records, messages.
   - Retention values come from the published schedule (C15). Example: "Screening recording · deleted 90 days after decision · 14 Jan 2027".
   - Pattern from Handshake's up-front statement of biometric retention (`handshake/_manifest.md` strengths, "3 years") and its Skills Studio recording deletion disclosure ("deleted within 30 days", `handshake/35`).
2. **Our promises on your data** *(gated by C15)*:
   - Never sold.
   - Never licensed.
   - Never used to train models.
   - Breach notification within [N] hours.
3. **Sharing controls**:
   - Practice Record defaults (links to E-36).
   - Whether named credit is allowed (per client).
   - "Allow clients to see my pseudonymous profile" for the L-08 directory.
   - Note: "Clients never see your name, video or interview by default." This is a deliberate contrast with Labelbox's talent profile, which exposes the interview to clients (`alignerr/72`) and is enabled by an opt-in toggle in the onboarding wizard (`alignerr/07`).
4. **Download my data.** Shows the last export date. "Request export" prepares a ZIP (JSON + PDFs) within 48 hours, and the practitioner is notified when it is ready.
5. **Requests.** Correct something · Restrict processing · Object. Each request becomes a tracked ticket (E-54) with a statutory SLA.

**States**
- **Export preparing.** Progress shown as a status, not a percentage, e.g. "Preparing, ready by [time]".
- **Export ready.** A link valid for 7 days. Downloading requires a recent re-authentication.
- **Scheduled deletion passed.** The row reads "Deleted on 14 Jan 2027" with a deletion receipt ID.

**Patterns combined.** Mercor's deletion explainer pattern ("what's deleted / what's kept and why", `mercor_work.md §5`), extended to the whole data lifecycle.

**Differentiators surfaced**
- C15: Your Data Stays Yours.
- C9: the Work log captures output only, linked to M-11.

**Mobile.** The data table becomes one accordion per category, with the deletion date visible in the collapsed row.

**Accessibility.** Each retention date is given as an absolute date, plus the rule that produces it.

**Instrumentation**
- Events: `settings.privacy.view` · `settings.privacy.export_request` · `settings.privacy.request {type}`
- Metric: export SLA compliance.

**Open questions**
- Q-5.3: Exact retention periods per category (Legal). These values are pending.

---

### E-50 Settings: security

| | |
|---|---|
| **Route** | `/settings/security` |
| **Audience** | Practitioner |
| **Priority** | MVP |
| **Entry points** | Settings sub-nav · S-04 MFA setup prompt · "New sign-in" email · engagements that require MFA (client security tier) |
| **Exits** | S-04 MFA challenge · recovery codes download |

**Goal.** Keep accounts secure. Account sharing and account sales are a known market problem: the `handshake/_manifest.md` patterns note "account sales on Reddit".

**Primary action.** "Turn on two-step sign-in", shown only if MFA is off. Otherwise there is no primary action.

**Sections**

1. **Sign-in method.** Magic link or Google (S-01) and the linked accounts.
2. **Two-step sign-in.**
   - Authenticator app (QR plus a manual key) or a passkey.
   - SMS is offered only as a fallback.
   - **Recovery codes** are shown once. The "Continue" button is gated by "I've stored these codes" and a Copy / Download option. Pattern from the Labelbox MFA QR and recovery-code gate (`alignerr/03`, `04`).
3. **Active sessions.** Device, location (city-level), last active, "Sign out" per session, and "Sign out everywhere else".
4. **Recent security events.** New devices, MFA changes, export requests, and pay method changes. A pay method change also triggers an email to the previous address.

**States**
- **MFA required by an engagement.** A notice strip reads "Required before you start [engagement]". The requirement is disclosed on the listing in advance (M-05).
- **Lost device.** A "Use a recovery code" route, then "Contact a person" with identity re-verification.
- **Suspicious sign-in.** A restricted banner with "Was this you?" and Yes / No. "No" signs out all sessions and starts a reset.

**Patterns combined.** The Labelbox MFA flow (`alignerr/03`, `04`), with sentence-case labels and our own tokens.

**Differentiators surfaced**
- C16: the security programme.
- C5: pay method changes are protected with notification and a hold (Q-5.4).

**Mobile.** Passkeys are preferred. The QR step is replaced by a "Set up on this device" option.

**Accessibility.** The manual key is shown in groups of four characters. Recovery codes can be read out character by character.

**Instrumentation**
- Events: `settings.security.mfa_enable {method}` · `settings.security.session_revoke` · `settings.security.suspicious_flag`
- Metrics: MFA adoption, and account-takeover incidents per 10,000 accounts.

**Open questions**
- Q-5.4: Hold pay for 48 hours after a pay method change, as fraud protection? This conflicts with "pay on time" unless the published schedule says so. Recommendation: yes, stated in the Pay sheet.

---

### E-51 Delete account

| | |
|---|---|
| **Route** | `/settings/delete` (a public explainer twin at `company.com/account/delete` for app-store compliance) |
| **Audience** | Practitioner |
| **Priority** | MVP |
| **Entry points** | Settings sub-nav (last item) · E-49 · E-43 outcome (quiet link) · public twin |
| **Exits** | E-49 data download · E-29 pay (if blocked by pay owed) · confirmation email · signed-out confirmation page |

**Goal.** Explain plainly what deletion does and doesn't do. Protect the practitioner from losing pay. Then let them delete, without guilt-trips or dark patterns.

**Primary action.** "Delete my account", only after the blockers are clear.

**Layout (narrow document column, cols 4–9)**

1. H1 "Delete your account".
2. **What gets deleted.** A bulleted list.
3. **What we keep, why, and for how long.** Pay and tax records for [N] years, required by law and never used to contact you. Issued reference letters stay verifiable only if the practitioner chooses (Q-2.5).
4. **Before you delete.** A live check list with status:
   - Pay owed: "$1,240.00 scheduled 16 Oct". **Deletion waits until paid.** *(C5)*
   - Open account reviews with a hold: "Pay held aside while AR-1182 is open, review by [date]." **Deletion waits until the review is decided**, because held pay is still owed and deletion must never forfeit pay (C5; per `35_integration_resolutions.md` R-114, R-164).
   - Open disputes or account reviews without a hold: "Deleting won't close AR-1182. You can still receive its outcome by email." These do not block deletion.
   - Active engagements: "You'll need to end or hand over [engagement]" with a link.
   - Pattern from Mercor's "deletion is blocked while an active contract, pending payout or open offer is outstanding" (`mercor_work.md §5`; `screenshots/mercor/work_mercor_com_account_delete__desktop.jpg`).
5. **Download your data first.** Links to E-49.
6. **Confirm** (step rail, 2 steps):
   1. An optional reason, as multiple choice plus free text, labelled "Optional, helps us improve". Answering never delays deletion.
   2. Type "delete" to confirm, then the button.
   - Copy: "Deletion starts after [cooling-off period] days. You can cancel by signing in before [date]."

**States**
- **Blocked by pay owed.** The button is replaced by "We'll delete your account automatically once your last pay lands on [date]", with a "Schedule deletion" option.
- **Scheduled.** A banner on every page shows the date and a "Cancel deletion" button.
- **Completed.** A signed-out page with a deletion receipt ID and a summary of what was kept.

**Patterns combined**
- Mercor's deletion explainer: what's deleted / what's kept and why / what blocks deletion / support fallback (`mercor_work.md §5`, scored Clarity 5, Credibility 5).
- Mercor's modal with reason textarea and the 7-day window (`mercor/78`). We take the cooling-off window but drop the all-caps red DELETE ACCOUNT button.

**What we do differently**
- "Schedule deletion when paid" turns the blocker into a path forward.
- Larger, higher-contrast type, fixing the one flaw in Mercor's page (gray-500 body text at 14px).

**Differentiators surfaced**
- C5: never closed with pay owed.
- C15: the deletion schedule.

**Mobile.** A single column with the confirm step as a full-screen sheet.

**Accessibility.** The destructive button uses the `restricted` colour plus a text label. Its focus does not land automatically.

**Instrumentation**
- Events: `settings.delete.view` · `settings.delete.blocked {reason}` · `settings.delete.schedule` · `settings.delete.confirm` · `settings.delete.cancel`
- Metrics: reason distribution, and deletions after a Standing event, which is a C4 health signal.

**Open questions**
- Q-5.5: Length of the cooling-off period (Mercor uses 7 days)?

---

### E-52 Help centre (in app)

| | |
|---|---|
| **Route** | `/help`, `/help/:category`, `/help/articles/:slug`. Also the contextual drawer on every page (0.1) |
| **Audience** | Practitioner and applicant |
| **Priority** | MVP |
| **Entry points** | "?" in the rail · help drawer on every page · error states ("Learn more") · M-16 public FAQ (signed-in deep link) |
| **Exits** | E-53 contact a person · article deep links into the app (e.g. "Open your Work log") · S-12 status page |

**Goal.** Let practitioners answer their own questions in under a minute, using articles that refer to their actual state, and make a person reachable from every article.

**Primary action.** Search.

**Layout**

1. **Search hero.** "How can we help?" above a search field. Below it, "Popular for you" chips generated from the practitioner's state, e.g. "When will I be paid?" when a pay date is near, and "How account reviews work" when an account review is open.
2. **Categories grid** (3 × 3):
   - Getting started
   - Qualifications
   - Briefs and the workspace
   - Reviews and challenges
   - Pay and tax
   - Good Standing
   - Practice Record
   - Account and security
   - Protected Assignments
3. **Candid questions** section. Answers to what people actually ask, e.g. "I haven't been offered work, what now?", "What happens if I'm accused of using AI?", "Why was my time capped?". Pattern from Handshake's ticket-derived FAQ ("I applied a while ago and haven't been staffed", `handshake_ai.md §5`) and Outlier's operational specifics: pay day, rails, onboarding duration (`outlier.md §4`).
4. **Article template.** TL;DR box · steps · "In your account" live panel (e.g. "Your next pay date: Wed 16 Oct") · "Was this helpful?" · "Still stuck? Contact a person" with the SLA.
5. A **status strip** at the top when an incident is open (S-12), e.g. "Pay run delayed for some banks: updated 10:40".

**States**
- **No search results.** Suggests related articles and shows "Contact a person" with the SLA.
- **Article out of date.** Articles have owners and review dates, and an "Updated [date]" line on each.

**Patterns combined**
- Handshake's search plus jump-to-section above grouped accordions (`handshake_ai.md §5`).
- Outlier's operational FAQ specifics (`outlier.md §4`).

**What we do differently**
- Server-rendered articles (Handshake's FAQ is client-only).
- A contact route on every article (Outlier's FAQ has no contact path).
- Personalised "In your account" panels.

**Differentiators surfaced.** Articles state commitments in operational terms: C1, C2, C4, C5, C9.

**Mobile.** The drawer becomes a full-height sheet. The category grid becomes a list.

**Accessibility.** Articles use proper headings, and the search results count is announced.

**Instrumentation**
- Events: `help.search {query, results}` · `help.article.view` · `help.article.helpful {y/n}` · `help.contact_from_article`
- Metrics: self-serve resolution rate, and the top searches with no results (content backlog).

**Open questions**
- Q-5.6: Is the public FAQ (M-16) the same content source as the in-app help? Recommendation: yes, one CMS, with personalised panels only in the app.

---

### E-53 Contact a person

| | |
|---|---|
| **Route** | `/help/contact` |
| **Audience** | Practitioner and applicant (signed in). A signed-out variant appears in M-16 |
| **Priority** | MVP |
| **Entry points** | E-52 articles · help drawer · every error state · E-39/E-41/E-43 "Talk to a person" · E-32 |
| **Exits** | E-54 ticket created · S-12 status page |

**Goal.** Reach a human, with the response time stated before submitting. AI help is optional and clearly labelled as AI.

**Primary action.** "Send to our team".

**Layout**

1. H1 "Contact a person". Lede: "A member of our team replies within [1 business day]. Standing and pay issues within [4 business hours]." *(SLA from Ops)*
2. **Topic picker** (radio cards): Pay · Good Standing / account review · Briefs and workspace · Qualifications · Account and security · Something else.
   - The topic sets the SLA, the routing, and the **context attachments**, e.g. linking the relevant statement or review automatically.
   - **Safety and welfare** is a separate, prominent option with an immediate route for Protected Assignments (C14).
3. **Message**: a text field plus attachments, with the context items shown as removable chips.
4. **Optional AI answer.** Before sending, a collapsible "Get an instant answer from our AI assistant (labelled as AI; a person still gets your message if you send it)". The suggested answer is labelled "Answer drafted by AI" and links to sources. Pattern from Mercor's labelled AI email reply ("This answer was put together by … AI Assistant", `mercor/80`) and the Handshake help-centre chatbot with sources (`handshake/75`).
5. **What happens next**: a reference number, the SLA date, and the channel the reply will come by.

**States**
- **Outside hours.** The SLA updates live, e.g. "Reply by Mon 09:00 your time".
- **Incident in progress.** An S-12 banner reads "Many people are asking about the pay delay. Here's the latest", but contact is still allowed.
- **Sent.** Success state with a link to the ticket (E-54).

**Patterns combined**
- Mercor's AI labelling (`mercor/80`).
- Handshake's chatbot with source links (`handshake/75`).

**What we do differently**
- AI is optional and **never** a gate in front of a human, consistent with C8 "AI assists, a person decides".

**Differentiators surfaced.** A named SLA. C14 welfare route. P2 (a person is reachable).

**Mobile.** The topic cards become a list, and the message field is full-screen.

**Accessibility.** The SLA is given as text with a time zone, and the AI section is announced as AI-generated.

**Instrumentation**
- Events: `help.contact.start {topic}` · `help.contact.ai_answer_view/helpful` · `help.contact.submit`
- Metrics: first-response time vs SLA per topic, share resolved by the AI answer without sending, and CSAT.

**Open questions**
- Q-5.7: Live chat at MVP? Recommendation: no. Use asynchronous tickets with tight SLAs and add chat in v1.

---

### E-54 Support tickets

| | |
|---|---|
| **Route** | `/help/tickets`, `/help/tickets/:id` |
| **Audience** | Practitioner |
| **Priority** | v1. At MVP, email replies carry the ticket thread |
| **Entry points** | E-53 sent · email reply links · E-55 notifications |
| **Exits** | Linked items (statement, review, brief) |

**Goal.** One thread per issue, with its status, owner and SLA visible.

**Primary action.** "Reply".

**Layout**
- **List.** A table with columns: Reference · Topic · Subject · Status (Open / Waiting on you / Resolved) · Last update · Reply by (SLA).
- **Detail.** The thread (staff shown by first name and role), a context chip row, the reply composer, and a "Mark as resolved" button.
- **After resolution.** A 1–5 rating, and a 14-day window to reopen.

**States**
- **SLA breached.** The ticket shows a notice-coloured "Overdue, escalated to [role]".
- **Waiting on you.** Shows a reminder.

**Patterns combined.** The Labelbox issues list and thread (`alignerr/42`, `43`), applied to support. **What we do differently:** the SLA is shown per ticket.

**Differentiators surfaced.** SLA honesty, with SLA metrics feeding the internal Ledger.

**Mobile.** A chat-like thread with a sticky composer.

**Accessibility.** New messages are announced politely.

**Instrumentation**
- Events: `help.ticket.view` · `help.ticket.reply` · `help.ticket.reopen` · `help.ticket.rate`
- Metric: time to resolution.

**Open questions.** Q-5.8: Do Standing items appear as tickets as well as on the Standing pages? Recommendation: no. Standing items live only on the Standing pages, and tickets link to them, to avoid two sources of truth.

---

### E-55 Notifications centre

| | |
|---|---|
| **Route** | `/notifications` (also a bell popover on desktop) |
| **Audience** | Practitioner |
| **Priority** | MVP |
| **Entry points** | Bell in the rail or top bar · push and email deep links |
| **Exits** | The target page of each notification · E-48 settings |

**Goal.** One list of what has happened and what needs action, grouped as BP1 specifies: **Action needed / Pay / Standing / Engagements**.

**Primary action.** Open the first "Action needed" item.

**Layout**
- **Desktop popover** (400px): tabs for those four groups plus "All".
- **Full page.** A list with group headers. Each item shows an icon, a title stating the fact (e.g. "Statement ready: 1–14 Oct, $1,240.00"), a time, and a status. "Action needed" items stay pinned until they are resolved, not merely read.
- **Mark all as read** applies to every group except "Action needed".

**States**
- **Empty.** "You're up to date."
- **Standing item.** Uses the `review` or `notice` colour, never red unless a restriction is in force.
- **Notification for a deleted target.** Shows "This item is no longer available" with the reason.

**Patterns combined.** Mercor shows a bell in the rail but its notifications drawer is not captured (`mercor/_manifest.md` gaps). We take Mercor's rail placement and Handshake's bell with a badge (`handshake/17`). **What we do differently:** grouping by the rights-relevant categories, and pinning "Action needed" items until resolved.

**Differentiators surfaced.** Standing notices cannot be lost in the noise.

**Mobile.** A full page from the bell in the top bar, with groups as tabs.

**Accessibility.** The badge count is in the bell's accessible name. The list is a feed (`role="feed"`).

**Instrumentation**
- Events: `notifications.open {group}` · `notifications.item_click {type}` · `notifications.mark_all`
- Metric: time from a notice being issued to it being opened.

**Open questions.** None beyond Q-5.2.

---

### E-56 Protected Assignments settings

| | |
|---|---|
| **Route** | `/settings/protected` |
| **Audience** | Practitioners eligible for sensitive or harmful-content work (C14) |
| **Priority** | v1 |
| **Entry points** | Settings sub-nav · E-04 onboarding opt-in · a Protected brief listing ("Requires Protected Assignments opt-in") · W-08 report (harmful content) · E-53 welfare route |
| **Exits** | Counselling booking (vendor) · E-52 articles · briefs board filtered to Protected |

**Goal.** Make Protected Assignments explicitly opt-in, show the premium, caps and support, and let practitioners step away **without penalty** at any time.

**Primary action.**
- If not opted in: "Opt in to Protected Assignments", after reading.
- If opted in: none. "Step away" is always available and carries equal visual weight.

**Layout**

1. **What this is.** Content categories in plain language with severity levels. The practitioner can pick categories individually rather than all at once.
2. **Terms.** The premium rate (e.g. "+X% on Protected briefs"), the **exposure cap** (hours per day and per week, with a shared Work log meter showing usage this week), mandatory breaks, and **paid counselling**: number of sessions, the vendor, and "Confidential: we never see what you discuss" *(gated by C14)*.
3. **Your settings.** Category checkboxes · personal cap (lower than the default if wanted) · "Warn me before each Protected brief" toggle.
4. **Step away.** A button that removes the practitioner from Protected work immediately. Copy: "No penalty to your Standing, level or other briefs." *(gated by C14)* There is an optional "Talk to someone" path.
5. **Support.** Book counselling (paid time, C1) · crisis resources by country.

**States**
- **Cap reached.** Protected briefs are hidden until the cap resets, and the page states the reset date.
- **Not eligible.** The reason is given, e.g. required training not yet done, with the paid training linked.
- **Opted out.** A confirmation, and the practitioner can opt back in later.

**Patterns combined.** No competitor has an equivalent page; this is new to us. The "warn me before" pattern draws on content warnings in research editors. Mercor's sensitive-role clusters on its board (`mercor_work.md §1`, explosives and chemical defence) show what happens without opt-in.

**Differentiators surfaced**
- C14: Protected Assignments.
- C1: counselling time is paid.

**Mobile.** Full parity, because stepping away must work everywhere.

**Accessibility.** Content-category descriptions avoid graphic detail. The "Step away" control carries the same visual weight as "Opt in".

**Instrumentation**
- Events: `settings.protected.opt_in {categories}` · `settings.protected.step_away` · `settings.protected.counselling_book`
- Metrics: exposure hours per practitioner vs cap, counselling uptake, and step-away rate. These feed A-23 welfare.

**Open questions**
- Q-5.9: Clinical advisor sign-off on caps and categories before launch.

---
## 6. Cross-page summary for design and engineering

### 6.1 Flow map

```
E-15 Home ─▶ E-29 Pay ─┬─▶ E-30 Statement ─▶ "Query this line" ─▶ E-32 Dispute ─▶ (second review) ─▶ E-43-style outcome
                       ├─▶ E-31 Work log ─▶ edit (open cycle) / query (closed cycle)
                       ├─▶ E-33 Pay method & tax (also E-20 step)
                       └─▶ E-34 Late-pay log
E-39 Standing ─┬─▶ E-40 Ending notice ─▶ (performance reason) ─▶ E-41
               └─▶ E-41 Account review notice ─▶ E-42 Request a review ─▶ E-43 Outcome ─▶ E-30 (released pay)
E-35 Record ─┬─▶ E-36 Share / verify ─▶ public /r/<handle>, /r/verify/:code
             ├─▶ E-37 Reference letter
             └─▶ E-38 Level ─▶ E-45 Referee / E-46 Standards
Settings (E-47–E-51, E-56) · Help (E-52 ─▶ E-53 ─▶ E-54) · E-55 Notifications (entry to everything)
```

### 6.2 Components introduced or extended in this part

| Component | First full spec | Reused on |
|---|---|---|
| Pay statement table, with line types and a rules-applied block | E-30 | E-29, E-31, E-32, E-34, A-17, A-18 |
| Work log meter, text equivalent included | E-31 | W-01, W-06, E-23 |
| Held-aside card | E-32 | E-29, E-41, E-43 |
| Standing timeline: engagement, account review and money variants | E-40, E-41, E-32 | E-39, E-42, E-43, M-07 |
| Evidence card, per-reason response variant | E-41, E-42 | E-43, E-40, E-32, E-38 |
| "What's restricted / what's not" table | E-41 | Restricted banner on all pages |
| Record entry + brass seal + verify code | E-35 | E-36, E-37, public Record |
| Level ladder with pay steps | E-38 | M-08 |
| Channel × category matrix with locked rights rows | E-48 | — |
| Data lifecycle table (what / why / who / deleted on) | E-49 | E-51, M-11 |
| "Contact a person" card with SLA | E-53 | E-39, E-41, E-43, every error state |

### 6.3 Ledger and commitment metrics this part must emit (for A-26 and A-27)

| Commitment | Metric emitted | Pages |
|---|---|---|
| C1 Whole-Time Pay | Estimate vs actual time by brief type. Qualification, training and calibration hours paid | E-30, E-31 |
| C2 Notice and Wind-Down Pay | Notice-period compliance. Share of endings with pay in lieu. Median notice days | E-40 |
| C3 Rate Lock and Rule Lock | Mid-engagement rate changes (target 0). Standards changes with a grace period | E-30 (Rate Lock chip), E-46 |
| C4 Reasons and Review | Account reviews by category. Share with specific reasons and evidence. Appeal rate. Decisions within SLA. Outcomes in favour | E-41 to E-43 |
| C5 Paid in Full, On Time | On-time pay rate. Late credits. Held-aside value and duration. Accounts closed with pay owed (target 0) | E-29, E-32, E-34, E-51 |
| C11 Practice Record | Share of engagements with an approved Record description. Shares. Verifications | E-35 to E-37 |
| C14 Protected Assignments | Exposure vs cap. Counselling uptake. Step-away rate | E-56 |
| C15 Your Data Stays Yours | Export SLA. Deletion schedule adherence | E-49, E-51 |
| C18 Levels with Pay | Promotions within SLA. Level changes made only through C4 | E-38 |

### 6.4 Copy lint list specific to this part (add to A-30)

The UI must never contain:
- "final", "no appeal", "decision is final"
- "removed" or "deactivated" as an account status
- "violation" without a cited clause
- "irregular activity"
- "quality" without attached evidence
- "up to" in a pay context
- "earn more" as a level or referral headline
- "payout" in UI strings (use "pay")

---

## 7. Note on E-57 to E-62: candidate pages (proposals only, no IDs assigned)

The launch brief named the range E-29 to E-62, but the agreed sitemap ends at E-56 (BP1 §2.4, §2.8). Writing these specs turned up six surfaces that are referenced but have no page ID. If the architecture owner wants to fill the range, these are the candidates. **Until BP1 is updated, they are not page IDs.**

| Candidate | Route | Why it needs its own page | Currently specified inside |
|---|---|---|---|
| Settings index (mobile-first) | `/settings` | Mobile entry into the settings card list (`handshake/32` pattern) | §5.0 |
| Public Practice Record | `company.com/r/<handle>` | Its own shell in BP1 §2.1 but no ID. SEO and print behaviour need their own spec | E-36 |
| Record verification page | `company.com/r/verify/:code` | Public, unauthenticated, used by third parties. Revoked, expired and superseded states | E-36 |
| Reference letter document view | `/record/references/:id` | Printable document template with a signature block | E-37 |
| Limited-access shell (restricted account) | (shell state) | Keeps Standing, Pay, Help and Data reachable when access is restricted. This is how the product avoids the dead end in `alignerr/51` | E-43 states |
| Annual tax documents and pay summary | `/pay/tax-documents` | Year-end forms and annual summary per jurisdiction. Different retention and legal text from cycle statements | E-30 index variant |

---

## 8. Consolidated open questions (owner in brackets)

| ID | Question | Owner |
|---|---|---|
| Q-0.1 | Mobile 5-tab selection (proposed: Home · Briefs · Pay · Record · Standing) | Design + Product |
| Q-1.1 | Pay cadence, cutoff and time zone | Finance |
| Q-1.2 | Does "Pending" count only accepted work? (recommended: yes, with a "Submitted" sub-state) | Product + Finance |
| Q-1.3 | Calendar year or tax year in pay summaries | Finance |
| Q-1.4 | Contracting entity per country | Legal (C20) |
| Q-1.5 | Show client pay share to practitioners? | Product + Commercial |
| Q-1.6 | Pause detection method, and its disclosure under C9 | Legal + Eng |
| Q-1.7 | Is the actual/estimate ratio ever used in staffing? (recommended: no) | Ops |
| Q-1.8 | Dispute SLA, and who reviews a second time | Finance + Ops |
| Q-1.9 | Does pay setup count as required paid time under C1? | Legal + Finance |
| Q-1.10 | Rails per country; backup methods | Finance |
| Q-1.11 | Tax form timing | Finance + Legal |
| Q-1.12, Q-1.13 | Late compensation formula; whether rail delays count | Finance |
| Q-2.1 to Q-2.7 | Record hours, early-ending wording, client approval of descriptions, indexability, retention after deletion, letter signer rules, promotion mechanism | Product + Legal + Ops |
| Q-3.1 | Practitioner Advocate role | Ops |
| Q-3.2 to Q-3.9 | N values for notice and reviews, wind-down basis, naming decision-makers, interim restrictions, hearings, review levels, publishing reasoning samples | Legal + T&S + Ops |
| Q-4.1 to Q-4.4 | Referral eligibility and classification risk, Referee self-review exclusion, client editing rights on standards | Product + Legal |
| Q-5.1 to Q-5.9 | Professional name, WhatsApp timing, retention periods, pay-method-change hold, cooling-off length, CMS source, live chat, tickets vs Standing items, clinical sign-off on caps | Various |
