# [Company] Product Design Blueprint, Part 7: Ops / Admin Console (A-01 … A-30)

*Senior product design · 8 October 2026 · Internal working document · Stage 2 page specifications*

**Scope.** All 30 pages of the internal ops console, `ops.company.com` (sitemap §2.6 of `01_recommendation_and_architecture.md`; IDs, routes and priorities unchanged). 24 MVP, 5 v1, 1 v2.

**Why this part matters.** The practitioner app *shows* Good Standing (C2, C4, C5) and the Open Ledger (C6). The ops console is where those commitments are *made true or broken*. Each promise on E-39 to E-43, E-29 to E-34 and M-07 / M-20 has to map to a control on a staff screen, and that control has to:
1. be impossible to skip (system-enforced, not a policy PDF);
2. leave an immutable, attributable record; and
3. produce a number the Ledger can publish.

The working rule for this console is: **if a staff member can do something to a practitioner without a reason, evidence, notice and a review route, the console is wrong.**

**Inputs used.**
- `01_recommendation_and_architecture.md` (sitemap §2.6, principles P1–P8, tokens §3.3, signature components §3.3).
- Playbook (`competitor_research/Positioning and messaging playbook.md`): pillars §1.3, Commitment Register §3.4 (C1–C22), lexicon §5, guardrails §10.
- `analysis/voice_experts.md` [VE] §4 (themes) and §7.1 (promises that earn trust). `analysis/voice_labs.md` [VL] §1 G2, §1.6, §6.
- Logged-in evidence, viewed directly: `app_screens/alignerr/34_labelbox_project_data_rows_queue.png`, `60_client_performance_labeling_reviewing_tables.png`, `64_client_workflow_review_rework_nodes.png`, `app_screens/handshake/65_account_under_review_transcript.png`. Read from the manifests: `alignerr/31_labelbox_project_queue_settings.png`, `35_labelbox_labeler_view_authorized_rows.png`, `40_`–`44_` review issues, `51_account_removed_timer_misuse.jpg`, `69_client_labeling_services_requested_stepper.png`, `71_`/`72_` talent grid/profile; `mercor/53_payout_policies_acknowledge.png`, `64_contract_onboarding_doc_payout_table.png`, `66_qa_review_score_breakdown.jpg`, `71_email_payout_delayed.jpg`, `80_email_melvin_ai_support_reply.png`, `81_email_project_concluded_offboarding.png`, `82_`–`85_` 2024 client app; `handshake/23_time_tracking_task_timer.png`, `24_time_tracking_adjust_time.png`, `75_support_help_center_chatbot.png`. (The Alignerr manifest now exists, `app_screens/alignerr/_manifest.md`; Part 1 predates it.)
- Public: `screenshots/alignerr/alignerr_com_en_rules__desktop.jpg` and `teardowns/alignerr.md §6` (punitive rules page, monitoring disclosed only in rules copy); `teardowns/alignerr.md` worst-list #9 (deactivation disputes with no SLA).

**Evidence caveat.** No competitor's internal ops console is publicly visible. The closest evidence is Labelbox's *client/admin* project tooling (queue, data rows, workflow, performance, issues), which is what an ops team at a managed-service vendor would use. Everything else on these pages is designed from the commitments, and is marked as **new** where no competitor pattern exists. The competitor screens we *do* have for this area are mostly the **outputs** of bad ops tooling: the "account removed" screen (`alignerr/51`), the vague "irregular activity" modal (`handshake/65`), the generic project-concluded email (`mercor/81`) and the "payout delayed, you don't need to do anything" email (`mercor/71`). We design each ops page backwards from the practitioner-facing artefact it produces, so these outputs cannot happen.

---

## 0. Shared system for the ops console (read first)

Every A-page assembles from the parts below. Page specs refer to them by name instead of repeating them.

### 0.1 Shell

| Element | Spec |
|---|---|
| Host and access | `ops.company.com`, SSO-only (staff IdP), hardware-key MFA, device posture check. No practitioner or client account can authenticate here. Sessions expire after 8 h; an idle lock after 15 min blurs PII |
| Theme | Light "paper" mood, **compact density by default** (§3.3 "compact toggle for Referees and ops"). Body 14/20 is allowed *only* here, for tables; meta stays ≥12px at weight 500 in ink-600 or darker (P-floor 4.5:1). Status colours are the four Good Standing tokens (`standing`, `notice`, `review`, `restricted`), with the same meaning as in the practitioner app |
| Left nav (240px, collapsible to a 56px icon rail) | Groups in this order: **Queues** (A-01) · **Vetting** (A-02–A-05) · **Projects** (A-06–A-10) · **QA** (A-11–A-15) · **Pay** (A-16–A-20) · **Trust & safety** (A-21–A-23) · **Appeals** (A-24–A-25) · **Governance** (A-26–A-30). Each item shows its own queue count and a breach count in `restricted` when it is > 0. Items the role can't open are hidden, not greyed out |
| Top bar (56px) | Global search (practitioner ID / pseudonym / email, engagement, case, pay run, Decision Record ID) · **Role chip** ("Acting as: Vetting reviewer · Medicine") · environment badge (Production in `restricted`, Staging in `notice`) · notifications · profile |
| Right drawer (480px, on demand) | **Audit trail drawer** for the object in focus (§0.3). Opened with `A` or the clock icon on every detail page |
| Grid | 12 columns at max 1440, 24px gutters. Detail pages use 8 + 4 (work column + context rail) |
| Keyboard | `J`/`K` next/previous row, `Enter` open, `E` assign to me, `A` audit drawer, `/` search, `?` shortcut sheet. Every shortcut also has a visible control |

### 0.2 The Decision Record (the unit of accountability)

Every **consequential action** writes one Decision Record (DR). Consequential means anything that changes a practitioner's access, money, level, record, terms or notice, or changes a standard, rate, Ledger figure or staff permission.

| Field | Content | Rule |
|---|---|---|
| `dr_id` | e.g. `DR-2026-10-08-004417` | Shown on screen and quoted in the practitioner-facing notice, so the practitioner, support and the appeal reviewer can all cite one ID |
| Actor | Staff ID, name, role, field qualification (where relevant) | Never a shared account. Automated actions record the rule ID and version, plus the human who approved them |
| Second approver | Staff ID (where the two-person rule applies, §0.5) | Must differ from the actor; conflict check applied |
| Subject | Practitioner pseudonym + internal ID, engagement, item | |
| Action + reason code | From the controlled taxonomy (§0.6) | Free text alone is not accepted |
| Reasoning | Plain-language explanation, ≥ 1 sentence; minimum length set per action | This becomes the practitioner-facing "Reasons" text after the preview step |
| Evidence | Links to evidence-locker items (immutable copies, hashed) | Mandatory for C4 actions; minimum 1 item |
| Commitments touched | C-IDs (auto-suggested from the action type, editable only to add) | Feeds A-27 and the Ledger |
| Practitioner-visible snapshot | The exact rendered text of the notice/email the practitioner received, with its template version | Stored, so "what did we tell them?" never depends on today's template |
| Review route | Which appeal/challenge path is open, and its SLA clock ID | Must exist for every C4/C10 action; the console will not save a DR without one |
| Reversal link | DR that reverses or supersedes this one | DRs are never edited or deleted. A correction is a new DR that points back |

Storage: append-only, hash-chained per day, with a daily root hash written to an external timestamping service. This is what lets the Ledger audit (C6, "audited from year two") sample decisions and prove they were not rewritten.

### 0.3 Audit trail drawer (component)

- A chronological list of events on the object: DRs, views of masked PII (who, when, stated purpose), exports, assignment changes, SLA state changes, messages sent.
- Each row: time (UTC + staff local), actor and role, event, DR link. Filters: decisions only / access only / messages only.
- "Export audit (signed PDF + JSON)" for Legal, the auditor and appeal reviewers. Exports themselves are logged.
- Empty state: "No events yet. Every decision on this record will appear here." (Never empty on a closed case.)

### 0.4 SLA clock (component) and the SLA catalogue

- A pill showing the remaining time on a timer, in **business days** (with the jurisdiction's calendar) or hours where stated: `On track · 6 bd left` (`standing`), `Due in 1 bd` (`notice`), `Breached by 2 bd` (`restricted`).
- Calm style (P5): no flashing, no red until an actual breach. Breaches cannot be silenced; they can only be *explained* (a reason code + note that goes into the Ledger metric's footnote).
- A clock can be paused only for states defined in the catalogue (e.g. "waiting for practitioner's documents"). Every pause and resume is a DR.

**SLA catalogue (placeholders N are set by Ops and Finance per playbook §3.4; values in brackets are design recommendations, marked as such).**

| Clock ID | Starts | Stops | Target | Commitment | Shown to the practitioner on |
|---|---|---|---|---|---|
| `SLA-APP-DECIDE` | Application complete (all required steps) | Human decision DR | N bd [rec. 10 bd] | C7, C8 | E-05 |
| `SLA-CRED-VERIFY` | Credential submitted | Verified / unable to verify DR | N bd [rec. 5 bd; registry-backed 1 bd] | C16 | E-07 |
| `SLA-QUAL-RESULT` | Paid qualification submitted | Result DR with score band | N bd [rec. 5 bd] | C1, C8 | E-14 |
| `SLA-CHALLENGE` | Review challenge submitted | Second Referee's outcome DR | N bd [rec. 5 bd] | C10 | E-28 |
| `SLA-APPEAL` | Appeal (request a review) submitted | Independent reviewer's decision DR | **N bd** (published) [rec. 10 bd] | C4 | E-42, E-43 |
| `SLA-NOTICE` | Engagement end date set | End date | ≥ N calendar days, or wind-down pay in lieu [rec. ≥ 7 days for engagements > 4 weeks] | C2 | E-40 |
| `SLA-RULE-GRACE` | Standards change published | Change takes effect | ≥ N days grace [rec. 3 bd minor, 7 days threshold change] | C3 | E-24, E-25 |
| `SLA-PAY-RUN` | Scheduled pay date | Funds sent to rail | Same day as published schedule | C5 | E-29 |
| `SLA-HOLD-REVIEW` | Pay held aside | Release or human fraud finding | N bd [rec. ≤ the appeal SLA; no hold may outlive an open review] | C5 | E-32, E-41 |
| `SLA-RELEASE` | Successful review / dispute | Held funds in next pay run or ad-hoc payment | N bd [rec. 2 bd] | C5 | E-43 |
| `SLA-DISPUTE` | Pay dispute opened | Decision DR | N bd [rec. 5 bd] | C5 | E-32 |
| `SLA-WELFARE` | Protected Assignment step-away or counselling request | Acknowledged + referral made | N hours [rec. 24 h] | C14 | E-56 |
| `SLA-SUPPORT-HUMAN` | Contact-a-person ticket | First human reply | N hours [rec. 1 bd] | — | E-53 |

Every clock's on-time rate is a Ledger input (A-26). A clock definition can only change through A-27 with a commitment-owner sign-off, and the change is shown on M-20 as a method note.

### 0.5 Separation of duties, conflict checks and the two-person rule

- **Conflict check (system-enforced).** Before a case is assigned, the system excludes anyone who: made or approved any DR on the original decision; is the practitioner's Referee or Panel Lead on any current engagement; was the delivery lead who requested the action; has a declared personal conflict; or (for appeals) reports to the original decision-maker. The excluded people and the rule that excluded them are listed on the case so that the exclusion itself is auditable (C4 "not involved in the original decision"; C10 "second qualified reviewer").
- **Two-person rule** (actor + approver; approver from a different team where stated): account restrictions; any pay hold; fraud finding (approver from Legal or T&S lead); clawback of *accepted* work (only after a fraud finding; otherwise blocked by design, C5); rate change on an existing engagement (blocked: decreases are not possible, C3; increases need finance approval); standards publish; ending an engagement early; Ledger quarterly freeze; staff access grants above "read".
- **Field qualification gate.** Actions that judge the quality of expert work (vetting decisions, review challenges, quality-based endings) require the actor to hold a qualification in the same field (or the practitioner's field taxonomy parent), shown on the Role chip (C10).

### 0.6 Reason code taxonomy (controlled, versioned in A-30's sibling list)

Top-level families, each with sub-codes, a plain-language practitioner label and the evidence types it requires:
- `ENG-END` engagement ending: client scope reduced · client paused · engagement complete · quality (requires the review evidence, never alone) · practitioner request.
- `RESTRICT` account restriction: identity mismatch · account sharing · undisclosed AI use (requires non-detector evidence, C16) · confidentiality breach · harassment · payment fraud.
- `APP-DECLINE` application decision: credential not verifiable · field mismatch · qualification score band below threshold · panel at capacity (C7, practitioner is waitlisted, not declined) · eligibility/jurisdiction.
- `PAY-HOLD` pay hold: open fraud investigation · disputed time on a specific submission · rail failure.
- `REVIEW` review outcomes: upheld · revised · overturned.

Banned as stand-alone codes because playbook §5.2 identifies them as pretexts: "quality", "fit", "calibration drift", "irregular activity", "performance". The template linter (A-30) rejects these in practitioner-facing text unless an evidence block follows.

### 0.7 "What the practitioner will see" preview (mandatory)

Any action that sends something to a practitioner opens a **split confirm sheet**:
- Left: the form (reason code, reasoning, evidence, dates, amounts).
- Right: a live render of the exact practitioner page (E-40, E-41, E-14, E-43…) and its email (S-25 to S-28), at mobile width with a desktop toggle.
- A checklist that must pass before **Send**: reason is specific (not only a code) · evidence attached and viewable by the practitioner (or a redaction reason given) · review route and its SLA shown · pay effect stated (amount held, amount released, wind-down amount) · no banned words (linter) · DR ID present.
- This is the single most important control in the console. It prevents `handshake/65` ("irregular activity", no evidence, email-only route) and `alignerr/51` ("timer misuse or bad labeling", support widget only).

### 0.8 PII handling

- Names, emails, IDs, documents and payout details are masked by default; queues show pseudonym + internal ID.
- "Reveal" requires a purpose from a short list (verification, payment, legal request, safety) and is logged to the audit drawer. Bulk reveal does not exist.
- Client-segregated data (brief content, client names under NDA) is visible only to staff assigned to that client's projects (A-29). This mirrors, internally, the per-row authorisation Labelbox shows to labelers (`alignerr/35_labelbox_labeler_view_authorized_rows.png`) and answers labs' G2 gate [VL §1 G2].

### 0.9 Shared component inventory (ops-only)

Queue table · Saved view tabs · Filter rail with counts (pattern from `alignerr/34`, left status list with counts) · Decision Record card · Evidence locker panel · SLA clock · Practitioner preview sheet · Conflict panel · Two-person approval banner · Ledger figure (from the app) · Bulk-action bar (only for non-consequential actions such as assignment) · Diff viewer (standards, rate tables, templates) · Signed export button.

### 0.10 Global instrumentation (every page)

- Time on page per role, actions per session, DR count by type.
- **Control-bypass attempts**: any blocked action (e.g. trying to send without evidence) is logged as a product metric, not as a staff warning; a high rate signals bad defaults.
- SLA on-time rate per clock, per team, per field. Breach reasons distribution.
- Preview-sheet edits: share of sends where the reasoning text was edited after viewing the preview (a quality signal for templates).

---
## A-01 Ops home (queues overview)

| | |
|---|---|
| **ID / route** | A-01 · `ops.company.com/` |
| **Audience** | All staff (content scoped by role); ops leadership |
| **Priority** | MVP |
| **Entry** | SSO sign-in; logo; morning digest email (internal) |
| **Exits** | Any queue (A-02, A-04, A-14, A-19, A-21, A-24…); a breached item directly; A-27 for commitment status |

**Goal.** Show every staff member, in one screen, which promises to practitioners are at risk *today*, and send them to the oldest at-risk item. **Primary action:** "Open next item" (assigns the oldest item in the user's queues whose SLA is closest to breach, and opens it).

**Layout (desktop, 12-col).**
1. **Header row** (12 col). Greeting omitted; H1 "Queues" (Public Sans 600, 24). Right: date, role chip, primary button **Open next item** with the item's queue and SLA state as a sub-label ("Appeal · due in 1 bd").
2. **Commitment health strip** (12 col, 6 tiles). One Ledger-figure tile per live commitment family, computed on the last 30 days, each linking to its queue or A-27:
   - Applications decided within SLA (C8) · Appeals decided within SLA (C4) · Notices meeting the minimum (C2) · Pay runs on time (C5) · Holds older than the appeal SLA (C5; target 0) · Challenges decided within SLA (C10).
   - Each tile: value, target, n, as-of time, sparkline (8 weeks). A tile turns `notice` below target and `restricted` when a hard rule is broken (e.g. any hold older than its review).
3. **Queue table** (8 col). One row per queue the role can see: queue name · open items · assigned to me · unassigned · due today · breached · oldest item age · median time to decision (7 days). Sorted by breached, then due today. Row click opens the queue filtered to "at risk".
4. **Right rail** (4 col):
   - *Breaches needing an explanation*: items already breached without a breach reason (each breach must carry one before the Ledger freeze).
   - *Incoming load*: forecast of new items in the next 5 bd per queue (from applications in progress, scheduled endings, pay runs). Lets leads move staff before breaches.
   - *Upcoming irreversible events*: pay runs in the next 48 h, engagement end dates in the next 7 days, Ledger freeze date.
5. **Recent decisions feed** (8 col, below the table). Last 20 DRs in the user's scope with type, actor, subject pseudonym, commitment chips. For leads: a "sample for second look" button that pulls 5 random DRs into the QA-of-ops sample (a weekly internal audit of decision quality).

**Components and states.**
- Loading: skeleton tiles with labels visible (numbers load; the labels never pop in).
- Empty (a queue has nothing): "Nothing waiting in Appeals. Last decision 2 h ago." Never a celebratory illustration.
- Error (metrics service down): tiles show "Unavailable since 09:12, figures not shown rather than estimated" and the queue table still renders from the queue service. Ops never sees a stale number without its as-of time.
- Edge: a user with no queues (e.g. Legal) sees the commitment strip and A-27 link only.
- Edge: a breach on a commitment that marketing currently claims publicly is flagged with a "Claimed publicly" chip, linking to A-27, because a breach there is a credibility event, not only an ops event.

**Patterns combined.**
- Status list with counts from Labelbox data rows (`alignerr/34`, left rail To label 13 / In review 1 / In rework 1 / Done 0), promoted here to a cross-queue table.
- KPI tile row from Handshake's payments dashboard (`handshake/60_payments_dashboard_total_paid.png`) and the "Data refreshes every hour" stamp from Mercor earnings (`mercor/67_earnings_over_time_desktop.png`) — every tile gets its as-of time.
- **Different:** the home is organised by *commitment at risk*, not by throughput. Competitor admin views measure work done; ours measures promises kept.

**Differentiators surfaced.** C2, C4, C5, C8, C10 as SLA tiles; Open Ledger inputs visible to staff daily, so Ledger figures are never a quarterly surprise.

**Mobile.** Ops is desktop-first. At < 768px: a read-only view of the commitment strip (2-column tiles) and the "Open next item" button for on-call leads; detail actions that create DRs require ≥ 1024px except approvals (approve/decline with preview), which work on tablet.

**Accessibility.** Tiles are `<section>` with an `aria-label` that reads value, target and status ("Appeals decided within SLA, 96 percent, target 95, on track"). Status never relies on colour: each state has a glyph and a word. Table has sortable column headers with `aria-sort`.

**Instrument.** Time from sign-in to first item opened; share of "Open next item" use vs manual picking; breaches per queue per week; breaches with no reason at T-2 days before Ledger freeze.

**Open questions.** Who owns cross-queue rebalancing (a duty lead rota?) · Should the commitment strip be visible to *all* staff, including sales (we recommend yes: it keeps claims honest)?

---

## A-02 Applicant queue

| | |
|---|---|
| **ID / route** | A-02 · `/vetting` |
| **Audience** | Vetting team (field-qualified reviewers), vetting lead |
| **Priority** | MVP |
| **Entry** | A-01; nav; panel capacity alerts from A-05 |
| **Exits** | A-03 (review), A-04 (credential desk), A-05 (capacity), waitlist actions |

**Goal.** Decide applications in order of panel demand and SLA, never admitting beyond forecast work (C7). **Primary action:** "Review next" for the selected field.

**Layout.**
1. **Header**: H1 "Applicants", field selector (the reviewer's qualified fields first), **Review next** button.
2. **Panel demand banner** (12 col, one line per selected field, from A-05): "Clinical Medicine · open places 12 of 40 · forecast briefs next 4 weeks: 1,900 h · expected wait for new admits: 9 days". If places = 0: `notice` banner "Panel at capacity. Decisions continue, but 'admit' becomes 'admit to waitlist'" (C7).
3. **Filter rail** (3 col, Labelbox-style counts, `alignerr/34`): status (Ready for decision · Waiting for credential check · Waiting for applicant · Qualification under review · Decided last 7 days), field/sub-field, engagement applied to, country eligibility, SLA state, AI-assist summary available (y/n), accommodation requested.
4. **Queue table** (9 col): pseudonym · field · applied to (engagement or panel) · steps complete (e.g. 4/4, with the paid-step ticks) · credential state (verified / pending / unable) · qualification band (if done) · days in queue · SLA clock · assigned to. Default sort: SLA due, then demand of the applied engagement.
5. **Bulk bar** (only non-consequential): assign, reassign, request missing document (template), move to waitlist for a field at capacity (creates one DR per applicant with code `APP-DECLINE/panel-capacity` → waitlist, not decline).

**States.** Empty: "No applications ready for decision in Clinical Medicine. 14 are waiting on credential checks (A-04)." Loading: table skeleton with header. Error: queue service down → read-only cache with "as of" stamp, no actions. Edge: an applicant applied to two engagements → one row, both listed; one decision DR per engagement. Edge: an applicant waiting > SLA because *they* owe a document — the clock is paused with reason "waiting for applicant" and the row shows the pause, so the breach rate isn't gamed by silent pauses (pauses are themselves reported).

**Patterns combined.**
- Data-row queue with status counts and reservation/assignment (`alignerr/34`; `alignerr/31_labelbox_project_queue_settings.png` "Reserved by" and "Clear reservations"), applied to people instead of items.
- **Different:** demand is on the screen. Competitors over-admit ("added 1000 more people… haven't seen a single task", Alignerr; "190 people under review no one getting job", Mercor, [VE §7.1]). Our queue literally converts "admit" to "waitlist" when the panel is at forecast capacity.

**Differentiators.** C7 Work-First Intake (published expected wait is computed here and pushed to M-19/E-05); C8 (every row ends in a human DR); C1 (paid steps visible on the row so reviewers see the applicant already did paid work).

**Mobile.** Read-only list for leads.

**Accessibility.** Row status uses text pills; SLA clock has `aria-live="off"` (no ticking announcements). Filters are a fieldset with counts in the label ("Ready for decision, 23").

**Instrument.** Applications decided per reviewer-hour; median days in queue by field; share admitted vs waitlisted vs declined, by field and by country (feeds C6 "time to first engagement" and a fairness check by country, C17); pauses per 100 applications.

**Open questions.** Should "panel at capacity" decisions be automatic (rule) or human per applicant? C8 says a human makes or reviews every accept/decline — recommendation: rule proposes, a human confirms in bulk with a reviewed list, one DR each.

---

## A-03 Applicant review

| | |
|---|---|
| **ID / route** | A-03 · `/vetting/:applicantId` |
| **Audience** | Vetting reviewer qualified in the applicant's field |
| **Priority** | MVP (Part 1 §4, queue item 15: the staff-side pressure test of C8) |
| **Entry** | A-02 row or "Review next" |
| **Exits** | Decision sent → next applicant; A-04 (send a credential back for verification); escalate to vetting lead |

**Goal.** A human makes a reasoned accept / waitlist / decline decision with a score band and reason the applicant will see (C8). **Primary action:** "Decide" (opens the preview sheet, §0.7).

**Layout (8 + 4).**
1. **Sticky case header**: pseudonym · field · applied to · SLA clock · conflict status ("No conflicts found" / reviewer excluded) · assignment.
2. **Work column (8)**, in tab order:
   - **Summary**: years of practice, current role, licences, languages, availability (E-04). CV rendered as parsed fields with the original PDF one click away (mirrors E-02, `mercor/03` parse).
   - **Credentials**: each with method and state from A-04 ("Medical licence, GMC register lookup, verified 6 Oct, by system + J. Ortiz").
   - **Paid qualification results**: score per criterion vs threshold, the qualification's standard version, the qualification Referee's notes, time taken vs estimate (and whether actual time was paid, C1).
   - **Screening conversation** (v1, if any): transcript first, recording behind a reveal (purpose logged; C15 deletion date shown: "Recording deleted on 12 Jan 2027").
   - **AI-assist summary** in a bordered well labelled **"AI-generated summary. Check it against the evidence above. It does not decide."** Each claim in the summary is footnoted to the evidence item it came from; unsourced claims are not shown. The summary collapses by default for the first 3 decisions a reviewer makes each day (to avoid anchoring — open question below).
3. **Context rail (4)**: panel demand for this field (from A-05), similar decided applicants (counts only, for calibration: "Last 30 days in this sub-field: 41 admitted, 12 waitlisted, 9 declined"), applicant's accommodation requests, notes thread (internal).
4. **Decision panel** (bottom of the rail, sticky): outcome radio (Admit to panel · Admit to waitlist · Decline · Need more information) → reason code (filtered by outcome) → **score band** (auto-filled from qualification; reviewer can't change the band, only add a reason) → reasoning (≥ 2 sentences for decline) → "what would change this" field (mandatory for decline/waitlist: e.g. "A verified board certification", "the panel reopens, expected week of 19 Oct") → **Decide**.
5. **Preview sheet**: E-14/E-05 and S-25 rendered with the band, reasons and the "ask for a review" route.

**States.** Loading: header first, tabs lazy. Missing evidence: Decide disabled with "Credential check pending (A-04). Decide when it completes or send back." AI summary unavailable: the well shows "No AI summary for this applicant", which is normal, not an error. Edge: reviewer's own decision disagrees with the AI recommendation → no friction, but the disagreement is logged as calibration data for the assist tool (not for the reviewer). Edge: applicant flagged by T&S (A-21) → a `restricted` banner with the case link; the reviewer cannot decide until T&S clears or a T&S lead co-signs.

**Patterns combined.**
- Talent profile drawer with Experience/Interview tabs (`alignerr/72_client_alignerr_connect_talent_profile.png`) and Mercor's 2024 candidate profile with embedded interview replay (`mercor/83_client_candidate_profile_ai_interview.jpg`) → structure of the evidence tabs.
- **Different:** competitors expose the AI interview to *clients* (`alignerr/72` Interview tab) and hide the score from candidates (Mercor's hidden matchScore, [VE §4]). We do the reverse: the AI output is staff-only, labelled, sourced, and never decides; the candidate gets the band and the reason.

**Differentiators.** C8 Human-Decided Screening (the decision panel cannot be submitted by an automated actor); C1 (qualification time paid is shown); C7 (waitlist instead of decline at capacity); C15 (recording deletion date shown to staff, the same date the applicant sees).

**Mobile.** Not supported for decisions (≥ 1024px).

**Accessibility.** Tabs follow WAI-ARIA tab pattern; transcript is the primary medium (recording optional) so deaf/hard-of-hearing reviewers are fully served; decision panel errors are announced inline.

**Instrument.** Time per decision; AI-summary open rate; reviewer–AI disagreement rate (assist calibration); decline reasons distribution; share of declines later overturned on review (E-14 "ask for a review" → A-14/A-24) — the key quality metric for vetting.

**Open questions.** Default-collapse the AI summary (anti-anchoring) or show it (speed)? Recommend an A/B within ops measured by overturn rate. · Is a second reviewer needed for declines in high-stakes fields (medicine, law)? Recommend yes in MVP.

---

## A-04 Credential verification desk

| | |
|---|---|
| **ID / route** | A-04 · `/vetting/credentials` (list) and `/vetting/credentials/:credentialId` (side panel) |
| **Audience** | Verification team |
| **Priority** | MVP |
| **Entry** | A-02 filter "Waiting for credential check"; A-03 "send back"; A-21 (T&S re-verification) |
| **Exits** | Credential decision → A-03 unblocked; escalate to T&S (A-21) for suspected forgery |

**Goal.** Verify each credential against a primary record (C16 "credential checks against primary records") and record exactly how. **Primary action:** "Record result".

**Layout.**
1. **Queue table** (full width, split view at ≥ 1280px): credential type (licence, degree, board certification, bar admission, employment) · issuer · jurisdiction · method available (registry API / registry manual lookup / issuer email / document review only) · submitted · SLA · assigned.
2. **Side panel (5 col)** for the selected credential:
   - *Claim*: as entered by the applicant (E-03).
   - *Registry result*: for API-backed registries, the raw response (name, number, status, expiry, discipline flags) with match scoring per field (name, number, dates) — and the registry's own timestamp.
   - *Manual evidence*: uploaded document (masked by default), issuer correspondence log, screenshot of a manual registry lookup with URL and time (captured by the tool, not uploaded by staff, so it is tamper-evident).
   - *Result*: Verified · Verified with note (e.g. name change) · Unable to verify (with what we tried) · Suspected forgery (→ T&S, two-person rule). Method is mandatory and is what the applicant sees on E-07 ("Checked with the State Bar register on 6 Oct").
3. **Registry coverage table** (separate tab): every registry we support per country and field, with method and expected turnaround. This table feeds M-37 "credential mix verified against primary records" and E-03 (per-credential method shown before submission).

**States.** Registry down: the item shows "Registry unavailable since 10:40; retry scheduled 12:00" and the SLA clock continues (we don't pause for our vendor's outage). Unable to verify: never auto-declines the applicant; it goes to A-03 with a "what else would verify this" message template. Edge: expired licence → "Verified, expired on…" is a distinct result. Edge: discipline flag on registry → T&S review, not an automatic decline.

**Patterns combined.** Persona-style verification states (`alignerr/07b_persona_getting_started_verify_identity.png`, `handshake/06_idv_verify_identity_entry.png`) reframed from the applicant side to the verifier side. Handshake's manual review request by email (`handshake/65`) is the anti-pattern: it asks for "any of" four kinds of document with no stated purpose; our "what else would verify this" asks for one named thing.

**Differentiators.** C16 (primary-record checks; method recorded per credential; coverage published); Pillar 1 (verifiable expertise is a lab gate, [VL §6] "Our experts are who we say").

**Mobile.** Not supported.

**Accessibility.** Match scoring shown as text ("Name: exact match; number: exact; expiry: matches") not only coloured ticks.

**Instrument.** Share of credentials verified via primary registry vs document-only (target ↑; publishable on M-37); median time to verify by method; unable-to-verify rate by country (bias check).

**Open questions.** Which registries need paid API contracts for MVP fields (medicine, law, finance)? · Do we accept employer letters as a primary record? Recommend "secondary, labelled as such".

---

## A-05 Panel capacity planner

| | |
|---|---|
| **ID / route** | A-05 · `/panels` and `/panels/:field` |
| **Audience** | Supply ops; delivery leads (read); Comms (read, for published waits) |
| **Priority** | MVP |
| **Entry** | Nav; A-02 demand banner; A-07 staffing gap alert |
| **Exits** | Open/close intake (DR); edit published expected wait (feeds M-19, E-05, W-07); A-08 staffing |

**Goal.** Keep admitted practitioners ≤ what forecast work supports, and publish an honest expected wait (C7). **Primary action:** "Set intake for this field".

**Layout.**
1. **Field table** (overview): field · active practitioners (paid in last 30 days, C6 definition) · admitted but never offered work · forecast hours next 4/12 weeks (from signed SOWs + weighted pipeline) · hours per active practitioner forecast · **utilisation** (share of active offered work last 7 days) · intake status (Open N places / Waitlist only / Closed) · published expected wait.
2. **Field detail**:
   - *Forecast chart* (8 col): stacked area of forecast hours by source (signed SOW solid, pipeline hatched with probability), line of practitioner capacity (sum of declared hours/week × availability factor). The gap is shaded. n and method under the chart.
   - *Intake control* (4 col): places to open (system recommends a number = forecast gap ÷ median hours; editing above recommendation requires a reason and lead approval) · waitlist order rule (first-come; by sub-field need) · expected wait (computed; editable only with reason, and the published value can never be shorter than the computed one).
   - *Honest-state copy preview*: the W-07 / E-19 sentence that will show to practitioners ("No briefs this week in Clinical Medicine. Expected next: week of 19 Oct.").
3. **Idle practitioners list**: admitted, active, not offered work in 14+ days, with "notify of next brief" and a check that we are not opening intake while these people wait.

**States.** No forecast data: intake defaults to "Waitlist only" — the system fails closed against over-admission. Pipeline-only demand (no SOW): places capped at a configured fraction. Edge: client pauses (cf. `alignerr/30f_labelbox_project_labeling_paused_modal.png`) → planner shows the drop and prompts a review of open intake and of A-10 wind-downs.

**Patterns combined.** Labelbox managed-services phase stepper (`alignerr/69`) for the pipeline stage of each demand source. **New** otherwise: no competitor shows capacity-vs-demand; the market's #1 complaint at Outlier is idle time ("EQ", ≈11% of sampled posts, [VE §4]).

**Differentiators.** C7 Work-First Intake; C6 (utilisation and share-offered-work are computed here and certified in A-26).

**Mobile.** Read-only charts.

**Accessibility.** Chart has a data-table toggle; hatched pattern + legend text for pipeline (not colour only).

**Instrument.** Forecast accuracy (forecast vs actual hours, by horizon); idle-practitioner count; times intake was opened above recommendation; published wait vs realised wait (error must be reported on M-19).

**Open questions.** Probability weights for pipeline deals — Sales or Finance owns them? · Do we notify waitlisted applicants when the expected wait slips by > 7 days? Recommend yes, automatically.

---
## A-06 Projects list

| | |
|---|---|
| **ID / route** | A-06 · `/projects` |
| **Audience** | Delivery leads, ops leadership, finance (read) |
| **Priority** | MVP |
| **Entry** | Nav; A-01 |
| **Exits** | A-07 control room; L-02 scoping (new project created from the client side appears here as "Scoping") |

**Goal.** One list of every engagement-producing project with its health on terms, not only delivery. **Primary action:** open a project (row click). Secondary: "New internal project" (for pilots without a client portal account).

**Layout.**
1. **Saved-view tabs**: My projects · All live · Scoping · Winding down · Ended (90 days).
2. **Filter rail**: client sector (C13 label, e.g. "frontier lab"), field, security tier, phase (Scoping → Pilot → Production → Winding down → Ended; pattern from `alignerr/69` Requested → Calibration → Production → Complete), health flags.
3. **Table**: project code name · client (masked unless assigned, A-29) + sector label · phase · practitioners active · throughput vs plan (7 days) · agreement (κ) vs target · **notice exposure** (practitioners whose engagement end date falls within the next 14 days, and whether each has notice or wind-down pay set) · **open standards changes in grace** · pay share (practitioner pay ÷ client billing, internal, for L-03 disclosure) · delivery lead · flags.
4. **Flags column** uses a fixed set: `Rule change in grace` (notice) · `End date without notice` (restricted, blocks nothing but pages the lead) · `Client paused` · `Quality below target` · `Staffing gap`.

**States.** Empty for a new lead: "You lead no projects yet." Error: list renders from cache with an as-of stamp. Edge: a project with a client under NDA shows the sector label everywhere and the client name only to assigned staff.

**Patterns combined.** Labelbox projects list with Active/Paused (`alignerr/30c_labelbox_projects_list_active_paused.jpg`) and phase stepper (`alignerr/69`). **Different:** "notice exposure" and "rules in grace" are first-class columns; projects are judged on whether practitioners are treated per their terms.

**Differentiators.** C2, C3, C13 at portfolio level; pay share supports the client-facing disclosure in L-03 and the Ledger.

**Mobile.** Read-only, card list sorted by flags.

**Accessibility.** Flags are text chips with `aria-label`s; table supports column hide for screen magnifier users.

**Instrument.** Count of projects with "End date without notice" (target 0), time from flag to resolution.

**Open questions.** Should pay share be visible to delivery leads, or finance only? Recommend leads see it (it is disclosed to clients anyway).

---

## A-07 Project control room

| | |
|---|---|
| **ID / route** | A-07 · `/projects/:id` |
| **Audience** | Delivery lead (owner), QA lead, finance, supply ops |
| **Priority** | MVP |
| **Entry** | A-06; alerts |
| **Exits** | A-08 staffing · A-09 standards · A-10 wind-down · A-11 QA (filtered) · A-16 pay runs (project lines) · client portal mirror (L-04, read-only "view as client") |

**Goal.** Run a project day-to-day while seeing every obligation coming due to practitioners and the client. **Primary action:** depends on the top alert; the header shows "Resolve next alert".

**Layout.**
1. **Header**: project code name, sector label, phase stepper (Scoping · Pilot · Production · Winding down · Ended), lead, client contact, security tier, **Resolve next alert**.
2. **Tabs** (Labelbox project tab pattern, `alignerr/34`: Overview · Data Rows · Workflow · Performance · Issues…), ours: **Overview · Staffing · Standards · Workflow · Quality · Deliveries · Pay · Notices · Audit** (Deliveries added per `35_integration_resolutions.md` R-160).
3. **Overview tab**:
   - *Obligations timeline* (12 col): a horizontal two-lane timeline for the next 30 days. Lane 1 "To practitioners": standards grace dates, engagement end dates, notice deadlines (the last day a notice can be sent and still meet N days), pay run dates. Lane 2 "To client": delivery batches, pilot go/no-go, SOW milestones. This is the ops twin of the practitioner Standing timeline.
   - *Health tiles* (4 × 3 col): throughput vs plan · κ vs expert ceiling · Referee reversal rate · Work log estimate accuracy (actual/estimate median; if > 1.2, briefs are under-estimated and C1 pays the actual time, so the estimate must be fixed).
   - *Alerts list* (8 col) and *Staffing summary* (4 col: active, onboarding, invited, notice given).
4. **Workflow tab** (v1 editing; MVP read-only): node canvas — Author → Referee review → Approved → Done / Rework loop → Escalate to second Referee (pattern from `alignerr/64`), with live counts on each node and median dwell time on each edge.
4a. **Deliveries tab** (MVP; per `35_integration_resolutions.md` R-160): the delivery lead prepares, releases and supersedes batches here, using the Delivery module's `ListDeliveries` and its commands. Rows: batch ID, scheduled date, items, status (Preparing · Ready · Delivered · Accepted · Rework requested · Superseded · Cancelled), SOW criterion results, datasheet link. Actions follow status: Prepare batch, Exclude item (with reason), Mark ready, Deliver, Supersede, Cancel. Someone must release MVP batches, so this tab is the only place batches move.
5. **Notices tab**: every practitioner-facing notice sent for this project (standards changes, endings, rate *increases*), with DR links and delivery/read receipts.

**States.** Pilot phase: quality tiles compare against client gold (L-10). Client paused: banner "Client paused on 8 Oct. Practitioners keep pay for accepted work. Decide by 10 Oct: resume date or start wind-down (A-10)" — a pause can't sit open-ended, since an indefinite pause is the market's most common silent ending [VE §4 "sudden project cancellation / pause"]. Edge: estimate accuracy > 1.5 → alert to re-estimate briefs; the Work log keeps paying actual time up to the published cap.

**Patterns combined.** Labelbox project tabs and workflow canvas (`alignerr/34`, `64`), re-skinned with semantic colour only (Part 1 §1.4 risk "saturated node colours"); Mercor's payout-cycle table (`mercor/64`) for the Pay tab. **Different:** the obligations timeline puts practitioner promises on the same plane as client deliveries.

**Differentiators.** C1 (estimate accuracy), C2 (notice deadlines), C3 (grace dates), C5 (pay runs), C13 (sector label).

**Mobile.** Overview tiles and alerts only.

**Accessibility.** Timeline has a list alternative ("Upcoming obligations, 9 items"), keyboard navigable; node canvas has an outline view.

**Instrument.** Alerts open > 2 bd; pauses longer than 5 bd without a decision; estimate accuracy distribution by brief type.

**Open questions.** Maximum allowed pause before wind-down must start (recommend 10 bd, published in the agreement) · Do practitioners get paid standby during a client pause? (Finance/Legal; C2 interaction.)

---

## A-08 Staffing and offers

| | |
|---|---|
| **ID / route** | A-08 · `/projects/:id/staffing` |
| **Audience** | Delivery lead; supply ops |
| **Priority** | MVP |
| **Entry** | A-07 Staffing tab; A-05 staffing gap |
| **Exits** | Offers sent (→ E-17 for practitioners); A-10 for endings; A-18 practitioner ledger |

**Goal.** Invite and offer qualified practitioners on terms that are then locked. **Primary action:** "Send offers".

**Layout.**
1. **Requirement bar**: fields, credentials, languages, hours/week, length, places needed vs filled (from L-07 panel builder).
2. **Candidate table** (8 col): pseudonym · level · match reason (text, not a score: "Board-certified cardiology; 2 prior cardiology engagements; qualification band A") · availability · private minimum rate met (yes/no only; the minimum itself stays private per E-04 and `mercor/76`) · already qualified for this standard (tick) · Protected Assignments opt-in (if the project needs it, C14) · last offered work.
3. **Offer composer** (4 col rail, applies to selected rows):
   - Rate + unit (from the A-20 rate table; per-practitioner overrides only upward; location differences only per the published method, C17).
   - Hours/week, expected length, **notice days** (minimum from policy; can be increased), wind-down pay formula (auto), monitoring policy (C9; proctoring only if pre-disclosed on the listing), client sector label, required documents.
   - **Terms chip row preview** exactly as E-17 renders it: Notice 14 days · Rate Lock · Paid qualification · Output-only Work log · Client: frontier lab.
   - "New engagement pays less than the practitioner's last on this project family?" check: if yes, the offer carries a mandatory `Pays less than your previous engagement` label (C3).
4. **Accepted roster** (full width below): practitioners with accepted offers; **rate field shows a lock icon and "Locked 3 Oct (DR-…)"** — no edit control exists for decreases. Increases go through a finance approval.

**States.** No candidates: "No admitted practitioners meet these requirements. Panel intake for Cardiology is closed; open places in A-05." Offer expiry: offers time out after N days and the candidate is told, not left pending. Edge: candidate's minimum > rate → excluded from bulk send with a count ("3 not offered: rate below their private minimum").

**Patterns combined.** Mercor 2024 client "My team" rows and talent search chips (`mercor/84`, `82`) for roster and filters; Mercor's "Rate locked" chip and payout policy acknowledgement (`mercor/27`, `53`) as precedent for the lock. **Different:** the rate lock is structural (no decrease path in the UI or API), and the "pays less" label is automatic — answering Mercor's $21 → $16 re-offer pattern [VE §4].

**Differentiators.** C3 Rate Lock; C2 notice days set at offer time; C9; C13; C14; C17.

**Mobile.** Not supported for sending.

**Accessibility.** Composer fields are labelled with units; the locked rate has text "Rate locked" not only an icon.

**Instrument.** Offer acceptance rate; time to fill; share of offers with notice days above minimum; count of "pays less" labels issued.

**Open questions.** Can a client-driven scope cut reduce hours/week mid-engagement? Recommend: treated as a partial ending with notice and wind-down pay on the lost hours (C2).

---

## A-09 Standards release manager

| | |
|---|---|
| **ID / route** | A-09 · `/projects/:id/standards` |
| **Audience** | Delivery lead; QA lead (approver); Standards Author (drafts in L-05/E-46) |
| **Priority** | MVP |
| **Entry** | A-07 Standards tab; client edits in L-05 arrive as drafts here |
| **Exits** | Published release → E-24 diff, E-25 notice, S-26 email; A-13 gold set update |

**Goal.** No standard, rubric or quality threshold changes mid-engagement without notice, a reason and a grace period (C3 Rule Lock). **Primary action:** "Publish release" (two-person rule).

**Layout.**
1. **Version list** (3 col): v1.0, v1.1… with state (Draft · In review · Scheduled · Live · Superseded), effective date, author.
2. **Diff viewer** (9 col): side-by-side or inline diff of the standard text, criteria table and thresholds. Changes are classified automatically and confirmed by the lead: *Clarification* (no effect on verdicts) · *Criterion change* · *Threshold change* (affects review outcomes) · *Scope change*.
3. **Release form** (sticky bottom panel):
   - Change type (sets minimum grace: e.g. clarification 0 days but notice still sent; threshold change ≥ 7 days [rec.]).
   - Reason (practitioner-facing, required).
   - Grace date (date picker blocks dates under the minimum).
   - **Grandfathering rule**: work submitted before the effective date is reviewed under the old version (default, cannot be turned off for threshold changes).
   - Retraining: is a paid refresher module required? (If yes, it is paid under C1 and created in E-21.)
   - Gold set impact: link to A-13 to version reference verdicts.
4. **Preview sheet** (§0.7) showing E-24 diff highlight and S-26 email.

**States.** Client requests immediate change: allowed only as "Clarification"; anything else shows "This changes how work is judged. The earliest effective date is 15 Oct." Edge: safety-critical fix (e.g. a harmful-content rule) → "Urgent release" with QA lead + Legal approval; grace may be 0, but **reviews under the old rule cannot be failed by the new rule**, and affected practitioners get a notice and the reason. Error: notice delivery failures listed per practitioner with retry.

**Patterns combined.** Labelbox's instructions panel and ontology/rubric configuration (`alignerr/32`, `66`, `67`) for the content; diff viewer pattern from code review tools (new to the category). **Different:** competitors move quality bars silently ("moving quality bars" at Handshake, [VE §3.3]); here publishing *is* notice.

**Differentiators.** C3 Rule Lock; C1 (paid retraining); C10 (reviews cite the version applied).

**Mobile.** Read-only diff.

**Accessibility.** Diff uses `ins`/`del` semantics with text markers ("Added", "Removed"), not colour alone.

**Instrument.** Releases per project per month by type; share of threshold changes with ≥ minimum grace (target 100%); review challenges citing a recent change (A-14).

**Open questions.** Does the client portal (L-05) allow clients to publish directly? Recommend no: client drafts, our lead publishes.

---

## A-10 Engagement wind-down planner

| | |
|---|---|
| **ID / route** | A-10 · `/projects/:id/wind-down` |
| **Audience** | Delivery lead (actor); finance (approver); QA lead (if any ending is quality-based) |
| **Priority** | MVP |
| **Entry** | A-07 (client scope cut, pause decision, project complete); A-08 (practitioner-specific ending) |
| **Exits** | Notices sent → E-40 + S-26; wind-down lines → A-16/A-18; quality-based individual endings → must route through the C4 process (A-21/A-22 is *not* used for quality; see below) |

**Goal.** End engagements with notice or wind-down pay, the reason, a contact person and full pay (C2, C5). **Primary action:** "Send ending notices".

**Layout.**
1. **Scope selector**: whole project · a cohort (e.g. a sub-field) · named practitioners.
2. **Reason** (from `ENG-END`): client scope reduced · client paused beyond max · engagement complete · practitioner request · quality (individual only; requires the review record evidence from E-26 and opens the review route to A-24).
3. **Calculator table** (one row per practitioner): engagement start · agreed notice days · proposed end date · days of notice given · **shortfall days** · expected hours in the shortfall (from the practitioner's average of the last 4 weeks or contracted hours, whichever is higher [rec.]) · rate · **wind-down pay** · pay for accepted work outstanding · held amounts (if any, with their review status) · total final pay · final pay date (next scheduled run).
4. **Summary rail**: total wind-down cost (finance approval threshold), count of practitioners, earliest end date allowed with full notice ("Choose 22 Oct and no wind-down pay is owed").
5. **Message composer** with the preview sheet: E-40 page (end date, notice days, wind-down amount, reason category, named contact person) and S-26 email that only *points to* E-40.
6. **After send**: per-practitioner delivery status, read receipts, questions received (routed to the named contact), and a checklist "Record entries written" (C11: the engagement appears on each practitioner's Practice Record with dates and level).

**States.** Default end date = today + notice days (never earlier). Picking an earlier date shows the wind-down pay line growing live. Edge: an account review (C4) already open for a practitioner → the ending waits on the review, or proceeds with that practitioner's pay held aside only for the disputed items. Edge: practitioner ends voluntarily → no wind-down pay, still final-pay and record entries. Error: pay calculation failure blocks send (we don't send a notice with a wrong number).

**Patterns combined.** Mercor's payout-cycle table (`mercor/64`) extended into a calculator. Anti-pattern explicitly designed out: Mercor's generic "decision to conclude your involvement… scope changes, shifting team needs, or performance" email (`mercor/81`) — three possible reasons, none specific, no pay figure, no contact.

**Differentiators.** C2 Notice and Wind-Down Pay; C5 Paid in Full (final pay date shown); C4 for quality-based endings; C11 Practice Record entries.

**Mobile.** Not supported.

**Accessibility.** Calculator values are tabular numerals (JetBrains Mono) with currency announced; changes to totals announced via a polite live region once (not per keystroke).

**Instrument.** Notice compliance rate (C6 Ledger metric "notice-period compliance", certified in A-26); wind-down pay as share of project billing; ending reasons distribution; questions per ending notice (copy clarity).

**Open questions.** Expected-hours basis for wind-down pay (contracted vs trailing average) — Finance + Legal · Can the client be billed for wind-down pay? (Commercial; affects SOW L-03.)

---
## A-11 QA overview

| | |
|---|---|
| **ID / route** | A-11 · `/qa` |
| **Audience** | QA leads; delivery leads (read); Data team (Ledger inputs) |
| **Priority** | MVP |
| **Entry** | Nav; A-07 Quality tile |
| **Exits** | A-12 Referees, A-13 gold, A-14 challenges, A-15 authenticity, L-11 (client view mirror) |

**Goal.** Know, per project and field, whether verdicts are consistent, correct against reference verdicts and fairly reviewed. **Primary action:** drill into the worst-performing project/field cell.

**Layout.**
1. **Filter bar**: project, field, period, standard version.
2. **Headline Ledger figures** (4 tiles, each with n, method, as-of): inter-rater agreement (κ) vs expert ceiling · gold-set accuracy · Referee reversal rate (second Referee overturns first) · challenge rate and challenge success rate.
3. **Matrix** (12 col): rows = projects, columns = fields; cell = κ with a small bar vs ceiling, colour only in the four semantic tokens; click → project/field detail.
4. **Detail panel**: κ over time with standard-version markers (so a drop after a release is visible), gold accuracy by criterion, per-Referee agreement with the panel, items with highest disagreement (→ sample inspector shared with L-13).
5. **Review fairness panel**: rework % and approval % by practitioner cohort (field, country, level) to detect a Referee or a rule that disadvantages a group — pseudonymised (pattern from `alignerr/60` labeling/reviewing tables).

**States.** Low n: cells with n below a threshold show "n = 18, too few to report" instead of a number (P3). Error: stale data shows as-of time in `notice`.

**Patterns combined.** Labelbox performance tables (`alignerr/60`) and eval charts with error bars (`alignerr/61`); Mercor QA score card with target and distribution (`mercor/66`). **Different:** we measure the *reviewers* as hard as the practitioners (reversal and agreement), and every figure carries n and method.

**Differentiators.** C10 Peer Review; C16 (IAA and gold accuracy per project); C6 project-level agreement.

**Mobile.** Tiles only.

**Accessibility.** Matrix has a table alternative with numeric values; colour + numbers.

**Instrument.** QA lead drill-downs; correlation between release dates and κ drops; cohort disparity alerts.

**Open questions.** Choice of κ statistic per brief type (Cohen vs Fleiss vs Krippendorff) and how the "expert ceiling" is estimated — Research to define; this sets the M-33 method note.

---

## A-12 Referee management

| | |
|---|---|
| **ID / route** | A-12 · `/qa/referees` and `/qa/referees/:id` |
| **Audience** | QA leads |
| **Priority** | v1 |
| **Entry** | A-11 per-Referee figures; level promotions from E-38 |
| **Exits** | Assign/unassign Referee to project (DR); level change proposal (C18, via C4 if downward); A-14 |

**Goal.** Only field-qualified Referees review, their load is fair and their accuracy is measured (C10). **Primary action:** "Assign to project" / "Review calibration".

**Layout.**
1. **Roster table**: pseudonym · level · qualified fields (with source: credential + level criteria met) · projects assigned · reviews last 7 days vs capacity · agreement with panel · reversal rate (their reviews overturned by second Referees) · challenge rate on their reviews · calibration status (last calibration round, result).
2. **Referee detail**: field qualifications with evidence; review sample (random 10 with outcomes); calibration history; load chart; conflicts declared.
3. **Assignment control**: project picker filtered to the Referee's qualified fields only. Assigning outside the field is impossible; "adjacent field" assignment requires QA lead + a recorded reason and is shown to practitioners on E-27 ("Reviewed by a Referee in Internal Medicine").

**States.** Overloaded: warning when reviews/day exceed the unhurried cap (P5; Wen 2025: hurried evaluators raise false acceptance, playbook PP6). Edge: Referee's reversal rate high → calibration round required, not automatic demotion; any level withdrawal goes through C4 (reasons, evidence, review) because C18 says levels are not withdrawn except through C4.

**Patterns combined.** `alignerr/60` reviewing tab columns (reviews, rework %, approval %). **Different:** a load cap to protect review quality, and field-locking.

**Differentiators.** C10; C18 (levels with pay, withdrawal only via C4); P5 unhurried review.

**Mobile.** Read-only.

**Accessibility.** Standard table.

**Instrument.** Reviews per Referee-day; reversal rate distribution; time from calibration flag to calibration.

**Open questions.** Referee pay per review vs hourly (C1, C18) · Cap value for reviews/day per brief type.

---

## A-13 Gold set manager

| | |
|---|---|
| **ID / route** | A-13 · `/qa/gold` and `/qa/gold/:setId` |
| **Audience** | QA leads; Standards Authors; client researchers (via L-10 for their sets) |
| **Priority** | MVP |
| **Entry** | A-11; A-09 release (gold impact) |
| **Exits** | Set versioned and attached to standard version; items flagged for re-adjudication |

**Goal.** Maintain reference verdicts that are correct, versioned with the standard and fair to measure people against. **Primary action:** "Publish set version".

**Layout.**
1. **Set list**: project · standard version · items · source (client gold / our adjudicated / mixed) · last validated · in use (yes/no).
2. **Set detail table**: item · reference verdict · rationale (required; it is what practitioners see in calibration results E-22) · adjudicated by (≥ 2 qualified Referees + Standards Author) · agreement among adjudicators · practitioner accuracy on item · **disputed** flag (many qualified practitioners disagree with the reference).
3. **Dispute view**: for items where accuracy is low among high-agreement Referees, prompt re-adjudication — the reference may be wrong. Re-adjudication result can *retroactively remove* the item from everyone's gold scores (never retroactively penalise).

**States.** Client-provided gold below our adjudication: the item shows both and a client-discussion thread (L-14). Edge: gold item leaks (seen in community) → retire and replace; retirement is a DR.

**Patterns combined.** Rubric/reference verdict comparisons (`labelbox.md` best 7; `mercor/19`). **New:** gold disputes that can protect practitioners from a wrong reference.

**Differentiators.** C16 gold accuracy; C10 (fair measurement); calibration explanations feed E-22.

**Mobile.** Not supported.

**Accessibility.** Item content opens in the same reading style as the workspace (17/1.65).

**Instrument.** Share of gold items re-adjudicated; score changes from retired items; gold accuracy trend.

**Open questions.** Minimum adjudicator count by field · Can clients see our adjudication rationale (IP of the standard)?

---

## A-14 Review challenges queue

| | |
|---|---|
| **ID / route** | A-14 · `/qa/challenges` and `/qa/challenges/:id` |
| **Audience** | Second Referees (qualified in the field, not the original reviewer); QA lead |
| **Priority** | MVP |
| **Entry** | E-28 challenge submitted; assignment notification |
| **Exits** | Outcome DR → E-27 updated, practitioner notified; repeated pattern → A-12 calibration; if outcome changes pay → A-18 adjustment |

**Goal.** Every challenge to a review is read and decided by a second qualified Referee within SLA (C10). **Primary action:** "Decide challenge".

**Layout.**
1. **Queue**: challenge ID · field · project · original Referee (pseudonym; visible to QA lead only, hidden from the second Referee to reduce deference) · submitted · SLA clock · assigned · auto-conflict check passed.
2. **Case view (8 + 4)**:
   - *Item*: the brief content in the workspace reading view, the practitioner's verdict, the original Referee's verdict, issue pins and the thread (`alignerr/40`–`44` pattern).
   - *Standard clause cited* and the version that applied at submission (C3 grandfathering).
   - *Practitioner's written response* (E-28), shown in full.
   - **Blind-first option**: the second Referee can first give their own verdict before seeing the original review (default on for preference briefs), then see both.
   - *Decision panel*: Upheld · Revised (new verdict) · Overturned; reasoning (practitioner-facing); effect on review record and pay (auto-calculated; e.g. a rejected item that's overturned becomes accepted and paid).
3. **Preview sheet** of E-27 with the outcome.

**States.** No eligible second Referee (small field): escalate to cross-panel Referee in the parent field with a disclosed note, or to the Standards Author; SLA continues. Edge: challenge exposes a standard ambiguity → "Raise to standards" creates an A-09 draft clarification. Edge: original Referee has 3+ overturned in a week → automatic A-12 calibration flag.

**Patterns combined.** Labelbox issue thread + resolve menu (`alignerr/43`, `44`) and review mode (`alignerr/48`). **Different:** a formal second reader with a written outcome; competitors' review feedback is "all over the place" with no challenge [VE §7.1].

**Differentiators.** C10 Peer Review; C5 (pay restored on overturn); C3 (version applied).

**Mobile.** Not supported.

**Accessibility.** Blind-first mode hides content with `hidden`, not visually only, so screen readers also don't leak the original verdict.

**Instrument.** Challenge SLA on-time; overturn rate by field and by original Referee; time per challenge.

**Open questions.** Can the practitioner escalate a challenge outcome to an appeal (A-24)? Recommend only when the review led to a restriction or ending (C4); otherwise the second Referee's outcome stands, and the playbook word "final" is still never used.

---

## A-15 Authenticity investigations

| | |
|---|---|
| **ID / route** | A-15 · `/qa/authenticity` and `/qa/authenticity/:id` |
| **Audience** | QA + T&S investigators |
| **Priority** | v1 |
| **Entry** | Signals (process evidence anomalies, client flags, Referee pins "possible AI substitution"); A-11 |
| **Exits** | Cleared (DR, practitioner may never know if no action taken — recommend: no notice when nothing happens and nothing was restricted); Rework request; escalation to A-22 T&S case when a restriction is proposed |

**Goal.** Protect labs' "human means human" requirement [VL §1.6] without punishing people on detector scores alone (C16). **Primary action:** "Record finding".

**Layout.**
1. **Signals queue**: signal type (paste pattern, time-on-brief vs length anomaly, stylistic shift vs the practitioner's own baseline, near-duplicate with model output, client flag) · strength · project · practitioner pseudonym · count of corroborating signals.
2. **Investigation view**: timeline of the brief session from the Work log (C9-compliant: output-level events like edits, pastes, timing — *no* screen or keystroke capture), the submission, comparison text, and the AI-use policy for that project.
3. **Evidence standard checklist** (must be met before proposing a restriction): ≥ 2 independent signals, at least one non-detector; a qualified human's written analysis; the practitioner was asked for their account (an interview or written explanation request is a step, with the template), unless doing so would prejudice an active fraud investigation (Legal approval).
4. **Outcomes**: Cleared · Coaching/rework (no restriction, paid as normal) · Propose restriction (→ A-22 with evidence bundle).

**States.** Detector-only signal: case cannot advance past "Needs corroboration". Edge: project policy allowed grammar tools → signals from them are suppressed.

**Patterns combined.** Labelbox's optional AI critic (`alignerr/46`, `47`) shows the opposite case — our workspace logs whether the labelled AI critic was used, so authorised use is never mistaken for substitution. Context: OpenAI/Mercor Project Lily removals, where the project itself warned that AI detectors are unreliable [VL §1.6].

**Differentiators.** C16 published authenticity controls; C4 (evidence before restriction); C9 (no keystroke logging).

**Mobile.** Not supported.

**Accessibility.** Session timeline has a tabular alternative.

**Instrument.** Signals → investigations → findings funnel; false-positive rate (cleared ÷ investigated); restriction rate; appeal overturn rate on authenticity cases (target low; high means the evidence standard is too weak). Publishable aggregates for M-33.

**Open questions.** What process telemetry is acceptable under C9 and C20 (classification risk from monitoring)? Legal + counsel.

---
## A-16 Pay runs

| | |
|---|---|
| **ID / route** | A-16 · `/pay/runs` |
| **Audience** | Finance ops; ops leadership (read) |
| **Priority** | MVP |
| **Entry** | Nav; A-01 upcoming irreversible events |
| **Exits** | A-17 run detail; S-12 status page update (payout-run status); A-18 |

**Goal.** Every scheduled pay run goes out on the published date, and any lateness is compensated automatically (C5). **Primary action:** "Approve run" (two-person rule) for the next scheduled run.

**Layout.**
1. **Schedule strip**: the published schedule (e.g. "Weekly, cycle ends Friday 17:00 UTC, paid Wednesday") exactly as on M-10/E-29 (precedent `mercor/53` schedule card), next 6 run dates, cut-off times.
2. **Runs table**: run ID · cycle · scheduled date · status (Draft · Ready for approval · Approved · Sending · Sent · Partially failed · Late) · practitioners · amount · failures · late lines · approved by.
3. **On-time panel** (4 col): on-time rate last 13 weeks (Ledger figure), late runs and their compensation totals, open rail failures.
4. **Pre-run checks list** for the next run: unresolved holds (each must be inside its SLA, or the run lists them for release); missing payout setup (practitioners notified, and amounts carried, never forfeited); FX rates locked at time; sanctions screening complete.

**States.** Late (past scheduled date): status `restricted` "Late"; the system automatically creates late-compensation lines (E-34) per the published formula and posts to the status page. The practitioner email (S-27) states the delay, the cause in plain words, the new date and the compensation — contrast `mercor/71` "delayed… You don't need to do anything" without a date or remedy. Edge: rail outage in one country → partial send with that country's lines retried and compensated.

**Patterns combined.** Mercor payout-cycle table (`mercor/64`) and schedule acknowledgement (`mercor/53`); Handshake KPI tiles (`handshake/60`). **New:** automatic late compensation.

**Differentiators.** C5 Paid in Full, On Time; C6 on-time payment rate.

**Mobile.** Approval (with full preview of totals and checks) allowed on tablet for on-call finance.

**Accessibility.** Amounts in tabular numerals, currency codes spoken.

**Instrument.** On-time rate; failure rate by rail and country; time to recover failed lines; compensation cost.

**Open questions.** Late compensation formula (flat + % per day?) · Which rails per country at MVP.

---

## A-17 Pay run detail

| | |
|---|---|
| **ID / route** | A-17 · `/pay/runs/:id` |
| **Audience** | Finance ops (preparer + approver) |
| **Priority** | MVP |
| **Entry** | A-16 |
| **Exits** | A-18 per practitioner; A-19 holds; export to accounting; statements published → E-30 |

**Goal.** Verify, approve and send one run with every line explainable. **Primary action:** "Approve and send" (second approver).

**Layout.**
1. **Header**: run ID, cycle, scheduled date, status, preparer, approver slot, totals by currency.
2. **Line-type summary** (Pay statement table component, shared with E-30): brief time · qualification time (C1) · calibration/training (C1) · Referee reviews · wind-down pay (C2) · late compensation (C5) · released holds (C5) · adjustments (each with DR) — count and amount per type.
3. **Practitioner lines table**: pseudonym · country · rail · gross by type · held (with reason and SLA) · net · status. Filters by type, exception, country.
4. **Exceptions panel**: lines that need a decision (e.g. Work log time edited by practitioner over a threshold, `handshake/24` edit-with-reason precedent; amount > 3× practitioner median). Exceptions can be **paid** or **sent to dispute** (A-19); they cannot be silently dropped.
5. **Approval bar**: checklist (all exceptions resolved; holds inside SLA; totals match the funding transfer) → Approve and send.

**States.** Mismatch between Work log totals and lines blocks approval. After send: per-line rail status; statements published to E-30 at the same moment the money leaves (practitioners see the statement before or with the money, never after).

**Patterns combined.** `mercor/64` payout cycle table extended with line types (Part 1 signature component). **Different:** clawback of accepted work is not a line type; a negative adjustment requires a fraud finding DR from A-22.

**Differentiators.** C1, C2, C5 as visible line types.

**Mobile.** Not supported.

**Accessibility.** Table with summary row; `scope` headers.

**Instrument.** Exceptions per run; time preparer → approver; statement publication lag (target 0).

**Open questions.** Minimum payout threshold (if any) and whether carry-over is allowed — must never delay pay owed at account closure (C5).

---

## A-18 Practitioner pay ledger

| | |
|---|---|
| **ID / route** | A-18 · `/pay/practitioners/:id` |
| **Audience** | Finance ops; support (read, masked); appeal reviewers (read) |
| **Priority** | MVP |
| **Entry** | Global search; A-17 line; A-19; A-22 case; E-53 support ticket |
| **Exits** | Create adjustment (DR); open dispute; A-22 (if a fraud case exists) |

**Goal.** One authoritative, line-by-line history of everything owed, paid, held and released for a practitioner. **Primary action:** "Add adjustment" (with reason and approval).

**Layout.**
1. **Header**: pseudonym, country, rail status, Standing status chip (the same colour as E-39), payout setup state.
2. **Balance tiles**: paid to date · pending (next run) · **held aside** (with oldest hold age vs SLA) · owed on closure (if account closing).
3. **Ledger table**: date · engagement · line type · source (Work log entry, review outcome, DR) · amount · status (pending/paid/held/released) · run ID. Each held line shows the hold DR and the review it waits on.
4. **Account-closure guard** (shown when a closure or restriction is in progress): "Pay owed: $X. Account cannot close until this is paid (C5)." The close action elsewhere is disabled until owed = 0.
5. **Work log cross-check**: per-brief estimate vs actual, and paid actual up to the published cap (C1).

**States.** Masked view for support: amounts visible, payout details masked. Edge: held amount with its review decided in the practitioner's favour → banner "Release due by 12 Oct (SLA-RELEASE)".

**Patterns combined.** Handshake KPI tiles "Awaiting payout / Total paid" (`handshake/60`); `mercor/64` cycle table. **New:** held-aside as a visible balance with its clock; closure guard.

**Differentiators.** C5 (never close before pay owed; holds tied to reviews); C1 (actual time paid).

**Mobile.** Read-only.

**Accessibility.** Status words with amounts; no colour-only.

**Instrument.** Adjustments per 1,000 lines; hold age distribution; closures blocked by owed pay.

**Open questions.** Retention period for pay records (tax law) vs C15 deletion schedule — Legal.

---

## A-19 Disputes and holds

| | |
|---|---|
| **ID / route** | A-19 · `/pay/disputes` and `/pay/disputes/:id` |
| **Audience** | Finance ops; T&S (holds linked to cases) |
| **Priority** | MVP |
| **Entry** | E-32 practitioner dispute; A-17 exceptions; A-22 hold request |
| **Exits** | Decision DR → E-32 updated; release lines → next run or ad-hoc; escalation to A-24 if linked to a restriction |

**Goal.** Disputed pay is held *aside* (never forfeited), decided by a human within SLA, and released if the review succeeds (C5). **Primary action:** "Decide" / "Release".

**Layout.**
1. **Tabs**: Disputes (opened by practitioners) · Holds (opened by us).
2. **Table**: ID · type · practitioner · amount · reason code · linked case/review · opened · SLA (`SLA-DISPUTE` or `SLA-HOLD-REVIEW`) · status.
3. **Detail**: the specific lines in dispute (not the whole balance), the practitioner's statement, Work log evidence, reviewer notes; decision panel (Pay in full · Pay part, with reasons · Uphold hold pending case) and the preview sheet for E-32.
4. **Hold rules** (enforced, shown as a side note): a hold covers only disputed lines; undisputed pay continues in normal runs; a hold may not outlive the review it waits on; release of held funds within `SLA-RELEASE` after a successful review; a hold converts to a deduction only after a human fraud finding (A-22, two-person) — the only exception in C5.

**States.** Hold without a linked case is impossible to create. Hold at SLA → automatic escalation to finance lead, and the A-01 "holds older than review" tile goes `restricted`.

**Patterns combined.** None to adopt: competitors withhold all pay on suspension ("any work associated with this violation is not eligible for payment", Handshake via BI, [VE §7.1]). **New** design.

**Differentiators.** C5 (core control); C4 (link to review).

**Mobile.** Not supported.

**Accessibility.** Standard.

**Instrument.** Disputes per 1,000 practitioners; decision SLA; share paid in full; median hold duration; held amounts released after review (Ledger, under removals and appeal outcomes).

**Open questions.** Interest/compensation on holds later released? Recommend applying the late-payment formula to released holds.

---

## A-20 Rate tables and pay method

| | |
|---|---|
| **ID / route** | A-20 · `/pay/rates` |
| **Audience** | Finance + Legal (editors); delivery leads (read) |
| **Priority** | v1 |
| **Entry** | Nav; A-08 offer composer rate lookup |
| **Exits** | Published method version → M-10 pay sheet, E-17 offers |

**Goal.** Rates are set by a published, versioned method (C17) with level pay steps (C18). **Primary action:** "Publish method version" (Finance + Legal).

**Layout.**
1. **Method document** (versioned, diffable): parity rule or location method, premium rules (Protected Assignments, C14), level steps (Practitioner → Senior → Referee → Standards Author → Panel Lead), qualification and training rates (C1), wind-down formula (C2), late compensation (C5).
2. **Rate table** by brief type × field × level, with effective dates. Edits create a draft; publish requires two approvals and creates a public changelog entry for M-10.
3. **Impact simulator**: effect on current offers and on modelled median realised pay; changes **cannot** apply to existing engagements downward (C3).

**States.** Draft vs published labelled; a draft never feeds offers.

**Patterns combined.** Mercor "rate locked at $X/hr" (`mercor/53`) precedent; Handshake's "Pay shown here is an estimate" banner (`handshake/61`) is the anti-pattern we avoid by publishing method.

**Differentiators.** C17, C18, C1, C3, C14.

**Mobile.** Read-only.

**Accessibility.** Diff semantics as A-09.

**Instrument.** Method versions per year; dispersion of realised pay by country for identical work (C17 check).

**Open questions.** Parity vs location-based (playbook recommends parity for safety and expert briefs; cost model required).

---
## A-21 T&S cases

| | |
|---|---|
| **ID / route** | A-21 · `/trust-safety` |
| **Audience** | T&S investigators; T&S lead |
| **Priority** | MVP |
| **Entry** | Signals (identity mismatch, device/account sharing, payout anomalies, impersonation reports, harassment reports, A-15 escalations, A-04 forgery suspicion) |
| **Exits** | A-22 case detail; no-action closure |

**Goal.** Triage integrity risks fast without restricting anyone before a human has reviewed evidence. **Primary action:** "Open case" / "Take next".

**Layout.**
1. **Tabs**: Signals (untriaged) · Open cases · Restrictions active · Closed (90 days).
2. **Signals table**: signal · source (rule ID + version, report, staff) · severity · practitioner pseudonym · related signals · age. Bulk dismiss allowed for low-severity with a reason (DR per item).
3. **Open cases table**: case ID · type (fraud · impersonation · account sharing · undisclosed AI use · confidentiality · harassment) · stage (Investigating · Proposed restriction · Notice sent · Under review (appeal) · Closed) · practitioner informed? · pay held? · SLA clocks.
4. **Restrictions active** list: every live restriction with its notice DR, appeal status and expiry/review date. Nothing restricted is invisible here.

**States.** Automated rule suggests "suspend": **no automated restriction exists**; rules create signals only. The single exception — immediate *protective* lock in a confirmed account takeover — protects the practitioner, notifies them within 1 h, and a human reviews within 1 bd.

**Patterns combined.** None from competitors to adopt; Handshake's account-under-review modal (`handshake/65`) and Alignerr's account-removed screen (`alignerr/51`) are the outputs this queue must never produce.

**Differentiators.** C4, C5, C8-like human decision for enforcement.

**Mobile.** Read-only for on-call.

**Accessibility.** Standard.

**Instrument.** Signals → cases → restrictions → appeals → overturns funnel (Ledger: removals, appeals, outcomes); rule precision per rule ID.

**Open questions.** Thresholds for when a practitioner is told an investigation exists (vs after a finding) — balance of C4 with fraud investigations; Legal.

---

## A-22 Case detail

| | |
|---|---|
| **ID / route** | A-22 · `/trust-safety/:caseId` |
| **Audience** | T&S investigator (actor); T&S lead or Legal (approver) |
| **Priority** | MVP |
| **Entry** | A-21; A-15 escalation |
| **Exits** | Restriction notice → E-41 + S-28; hold → A-19; appeal → A-24; closure |

**Goal.** Any restriction ships with the specific reason, the evidence, what is restricted, pay effect and the review route (C4, C5). **Primary action:** "Propose restriction" → second approver "Approve and notify".

**Layout (8 + 4).**
1. **Case header**: ID, type, stage, practitioner pseudonym, Standing chip, clocks, conflict panel.
2. **Evidence locker** (8 col): immutable items (hash, captured by, time, source), each with a *practitioner-visible?* toggle and, if hidden, a mandatory redaction reason (e.g. "would reveal another person's data"). Default is visible.
3. **Findings** (structured): what happened · which rule (agreement clause / community rule, linked) · evidence items supporting each finding · practitioner's account (requested/received).
4. **Proposed action panel**: restriction scope (one engagement · all new briefs · account access) — choose the least restrictive that addresses the risk; duration or review date; pay effect (hold specific lines → A-19; *fraud finding* is a separate, two-person decision required before any deduction); notice template.
5. **Preview sheet** of E-41: specific reason + evidence + what is restricted + pay held aside + "Ask for a review" + the N-day SLA + DR ID.
6. **Context rail**: practitioner's history (prior cases, review record summary), linked engagements and their delivery leads (excluded from deciding), audit drawer.

**States.** Evidence incomplete → Propose disabled with checklist. Practitioner's account not yet requested → warning, override needs Legal. Edge: harassment cases protect the reporter's identity (redaction reason auto-filled). Edge: client demands removal of a practitioner from their project → this is an *engagement ending* (A-10 with notice/wind-down) unless there is a rule breach with evidence; the client's request alone is not evidence.

**Patterns combined.** Evidence card component (Part 1 signature) used from the staff side. **Different:** contrasts directly with `handshake/65` ("irregular activity", email the policy inbox) and `alignerr/51` ("timer misuse or bad labeling", no evidence), and the "decision is final" notices quoted in [VE §4].

**Differentiators.** C4 Reasons and Review; C5 (fraud is the only exception, and needs a human finding).

**Mobile.** Not supported.

**Accessibility.** Evidence items have text descriptions; images have alt text written by the investigator (required field).

**Instrument.** Time to notice; share of notices with all evidence visible; restriction scope distribution; overturn rate on appeal by case type.

**Open questions.** Standard of proof for "proven fraud" (balance of probabilities?) and who signs it (Legal) · Whether restricted practitioners keep access to Pay and Standing (recommend: always yes).

---

## A-23 Protected Assignments welfare

| | |
|---|---|
| **ID / route** | A-23 · `/welfare` |
| **Audience** | Welfare lead; delivery leads (aggregate only) |
| **Priority** | v1 |
| **Entry** | Nav; step-away and counselling requests from E-56/W-08 harmful-content reports |
| **Exits** | Counselling referral (external provider); exposure cap changes; project-level alerts to A-07 |

**Goal.** Sensitive work stays opt-in, premium-paid, capped and supported, and stepping away carries no penalty (C14). **Primary action:** "Acknowledge and refer".

**Layout.**
1. **Requests queue**: step-away, counselling request, harmful-content report from W-08 — each with `SLA-WELFARE`.
2. **Exposure monitor** (aggregate, per project): practitioners on Protected briefs; hours of exposure per practitioner per week vs cap; cap breaches (system blocks further assignment at cap, and this shows any overrides — which should be zero).
3. **No-penalty audit**: compares review records, offers and pay of practitioners who stepped away vs those who didn't, to prove stepping away has no penalty.
4. **Individual view** (welfare lead only, strictly need-to-know): opt-in status, exposure, referrals made (not content of counselling).

**States.** Counselling provider down → manual referral path shown. Edge: a project with high report rates → alert to delivery lead and standards review.

**Patterns combined.** **New**; emotional toll is "low frequency, very high engagement" in forums [VE §4].

**Differentiators.** C14 Protected Assignments; C15 (welfare data minimal and separated).

**Mobile.** Requests acknowledgement allowed on mobile (time-sensitive).

**Accessibility.** Plain, calm copy; no red urgency styling (P5).

**Instrument.** Acknowledgement SLA; exposure vs cap; step-away rate; no-penalty audit result per quarter.

**Open questions.** Counselling provider and confidentiality terms · Is welfare data ever visible to delivery leads individually? Recommend never.

---

## A-24 Appeals queue

| | |
|---|---|
| **ID / route** | A-24 · `/appeals` |
| **Audience** | Independent reviewers (a team outside vetting, delivery, QA and T&S reporting lines); appeals lead |
| **Priority** | MVP |
| **Entry** | E-42 request a review; E-14 "ask for a review" on application decisions; quality-based endings from A-10 |
| **Exits** | A-25 decision |

**Goal.** Every request for review is assigned to a qualified human who was not involved, and decided within the published N business days (C4). **Primary action:** "Take next eligible".

**Layout.**
1. **Header**: SLA performance (Ledger figure: decided within N bd, last 90 days), open count, at-risk count.
2. **Table**: appeal ID · original decision type (restriction · ending · application decline · level withdrawal) · field · submitted · `SLA-APPEAL` clock · pay held amount · assigned · **eligibility**: the conflict check result for the viewer ("You are eligible" / "Excluded: you approved DR-…").
3. **Filters**: decision type, field, SLA state, pay held (yes/no — appeals with held pay sort first).
4. **Assignment rule**: "Take next eligible" skips cases where the viewer is excluded; reviewers cannot see excluded cases' content at all (only that they exist).

**States.** No eligible reviewer (e.g. all excluded) → automatic escalation to the appeals lead to bring an external reviewer; clock continues. Edge: practitioner adds new evidence → clock does not restart (it can be extended by up to N bd only with the practitioner's agreement, recorded).

**Patterns combined.** Queue pattern from `alignerr/34`. **New** otherwise: "There is no appeal process" (Handshake via BI) and "This decision is final" (Alignerr, Outlier) [VE §4] — the market default is no queue at all.

**Differentiators.** C4 (independent human, N days); C5 (held pay prioritised); C6 (appeal counts and outcomes).

**Mobile.** Not supported.

**Accessibility.** Eligibility is text, not an icon.

**Instrument.** Decided within SLA; overturn rate by original team; median time; external reviewer usage.

**Open questions.** Reporting line of the independent reviewers (recommend Legal or a governance function, not Ops) · Value of N (recommend 10 bd).

---

## A-25 Appeal decision

| | |
|---|---|
| **ID / route** | A-25 · `/appeals/:id` |
| **Audience** | Independent reviewer |
| **Priority** | MVP |
| **Entry** | A-24 |
| **Exits** | Decision DR → E-43 outcome + S-28; pay release → A-19; reinstatement / record restoration; feedback to the original team (A-03, A-12, A-22) |

**Goal.** Decide with written reasoning that is published to the practitioner verbatim. **Primary action:** "Publish decision".

**Layout (8 + 4).**
1. **Original decision**: the DR as recorded, including the practitioner-visible snapshot (what they were told), evidence (all of it, including items hidden from the practitioner, with redaction reasons — the reviewer judges whether redaction was justified).
2. **Practitioner's statement and attachments** (E-42), in full.
3. **Reviewer workspace**: notes (internal); ability to request more information from the practitioner or the original team (clock rules as A-24).
4. **Decision panel**: Upheld · Partly upheld (e.g. restriction narrowed) · Overturned. Remedies auto-listed by outcome: release held pay (amount, date), restore access/level/record entries, remove review from record, compensation for late release. **Reasoning** (required; practitioner-facing, shown verbatim; linter blocks "final", "no appeal" and other §5.2 words); "what happens next" (for upheld: what the practitioner can do, e.g. the restriction's review date, data download).
5. **Preview sheet** of E-43.

**States.** Draft saved; publish is irreversible (corrections by new DR). Edge: reviewer finds the original process broke a rule (e.g. no evidence shown) → overturn on process grounds is an explicit outcome and flags the original team in A-01.

**Patterns combined.** Evidence card (Part 1). **Different:** the outcome page never says "final" (playbook §5.2) and always states remedies with amounts and dates.

**Differentiators.** C4, C5, C11 (record restoration).

**Mobile.** Not supported.

**Accessibility.** Reasoning field supports structured headings; read-aloud preview.

**Instrument.** Time to decision; remedy delivery time (pay released within SLA-RELEASE); process-ground overturns by team.

**Open questions.** Is there a further route after an upheld appeal (external ombuds/arbitration)? Legal; it would let us say "independent" more strongly.

---
## A-26 Ledger metrics console

| | |
|---|---|
| **ID / route** | A-26 · `/ledger` and `/ledger/:metricId` |
| **Audience** | Data team (owners), Comms (read/publish), Legal + Finance (sign-off), external auditor (read, from year two) |
| **Priority** | v1 (MVP: metric definitions and live computation, without public publishing) |
| **Entry** | Nav; A-01 tiles; A-27 commitment metric links |
| **Exits** | Quarterly freeze → M-20/M-21 publish; CSV export; method notes |

**Goal.** Every published number has one definition, a reproducible computation, an audit trail and a freeze (C6). **Primary action:** "Freeze quarter" (Data + Legal + Finance).

**Layout.**
1. **Metric registry table**: metric ID (e.g. `LED-ACTIVE-30D`, `LED-ONTIME-PAY`, `LED-APPEAL-SLA`, `LED-NOTICE-COMPLIANCE`, `LED-REALISED-HOURLY-MEDIAN`, `LED-IAA-PROJECT`) · definition (plain text, e.g. "active = paid in the last 30 days") · source tables · owner · current value · last quarter · status (Draft · Live internal · Published).
2. **Metric detail**: definition with version history (diff); SQL/notebook reference with hash; n; breakdowns; exclusions and why; **breach reasons** from SLA clocks (for SLA-based metrics); chart over time; data-quality checks (pass/fail).
3. **Quarter freeze panel**: checklist (all checks pass; all breaches have reasons; definitions unchanged or change noted; sign-offs) → Freeze writes an immutable snapshot and a hash; the published M-20 figure must match the snapshot hash.
4. **Consumers list**: every page that renders this metric (M-01, M-02, M-37…), so a definition change shows what will change publicly.

**States.** Definition change mid-quarter → both values computed and published with a method note. Unfavourable movement → publishing is not optional; the freeze can't skip a metric (C6 "published whatever it finds" spirit, cf. C22).

**Patterns combined.** Handshake research "method + n + date on every number" kit (`handshake_other.md` best 1–5) applied internally; **new** freeze and hash.

**Differentiators.** C6 Open Ledger; P3 "a number is a promise"; fixes metric drift seen at all four competitors (Part 1 §1.4).

**Mobile.** Read-only.

**Accessibility.** Charts with table alternatives.

**Instrument.** Freeze on time; checks failed; definition changes per year.

**Open questions.** Auditor selection for year two · Whether realised hourly pay includes Referee review time.

---

## A-27 Commitment Register status

| | |
|---|---|
| **ID / route** | A-27 · `/commitments` and `/commitments/:cId` |
| **Audience** | Ops, Legal, Finance (sign-off); Marketing/Comms (read; copy gating) |
| **Priority** | MVP |
| **Entry** | Nav; "gated by C#" annotations in the CMS; A-01 "Claimed publicly" chips |
| **Exits** | Sign-off state → CMS copy gating API; links to enforcing pages (A-xx) and metrics (A-26) |

**Goal.** No commitment is claimed publicly until it has an owner, a written policy, an enforcing system and a live metric, signed off by Ops, Legal and Finance (playbook §3.4, §10.1). **Primary action:** "Sign off" (per function).

**Layout.**
1. **Register table** (C1–C22): commitment · owner · policy (doc link + version) · enforcing system (the A-pages and rules, e.g. C4 → A-22, A-24, A-25, preview sheet rule) · metric (A-26 ID, value, status) · Ops / Legal / Finance sign-off ticks · **public status** (Not claimable · Claimable · Claimed on N pages) · last breach.
2. **Commitment detail**: parameter values (e.g. N = 10 bd for appeals) with change history; enforcement test results (automated tests that prove the control exists — e.g. "attempt to send restriction without evidence → blocked: pass"); breaches in the last 90 days with reasons; public pages that state the claim (from the CMS).
3. **Revoke claimability**: if a control fails or breaches exceed a threshold, any sign-off holder can revoke; the CMS swaps the gated copy to its fallback (e.g. "We publish what we commit to and when" instead of the claim).

**States.** Parameter not set (N) → public status locked to "Not claimable". Edge: Legal hasn't confirmed "guarantee" wording → gated copy uses the non-guarantee variant (playbook §7.1, §10.2).

**Patterns combined.** **New**; no competitor publishes commitments with operational status.

**Differentiators.** All C1–C22; the backbone that keeps marketing truthful.

**Mobile.** Read-only.

**Accessibility.** Ticks with text labels.

**Instrument.** Commitments claimable vs claimed; revocations; days from policy to claimable.

**Open questions.** Should the register (minus internal details) be public on M-07/M-20? Recommend yes in v1.

---

## A-28 Community moderation log

| | |
|---|---|
| **ID / route** | A-28 · `/floor/moderation` |
| **Audience** | Community team; Legal (for legal removals) |
| **Priority** | v2 |
| **Entry** | Reports from M-17 Open Floor; nav |
| **Exits** | Moderation action DR → published log entry on M-17; staff public reply |

**Goal.** Criticism stays up; any removal cites a published rule and appears in a public log (C12). **Primary action:** "Decide report".

**Layout.**
1. **Reports queue**: post, reporter (masked), rule cited, age.
2. **Decision panel**: Keep up · Keep up and respond publicly · Remove (rule must be one of legal, safety, confidentiality, harassment; "criticism of [Company]" is not a rule) · Redact (e.g. personal data or client secret, minimal).
3. **Public log preview**: date, rule, action, a non-identifying summary.
4. **Criticism tracker**: critical posts and whether staff responded publicly, with time to response.

**States.** Removal by a staff member mentioned in the post → conflict check excludes them.

**Patterns combined.** Anti-pattern: alleged removals on r/alignerr ("45% of sampled post bodies show [removed]") [VE §4]; Alignerr rules page tone (`teardowns/alignerr.md §6`).

**Differentiators.** C12 Open Floor; legal hygiene on reviews (playbook §10.2).

**Mobile.** Decide allowed on mobile.

**Accessibility.** Standard.

**Instrument.** Removal rate, by rule; response time to criticism.

**Open questions.** Volunteer practitioner moderators? Recommend not before v2+ with clear pay.

---

## A-29 Staff access and audit

| | |
|---|---|
| **ID / route** | A-29 · `/admin/access` |
| **Audience** | Security team; managers (request/approve) |
| **Priority** | MVP |
| **Entry** | Nav; access requests from any page ("Request access to this project") |
| **Exits** | Grants/revocations (DR); exports to L-19 client audit log (client-relevant access) |

**Goal.** Least-privilege staff access with per-client data segregation, and every access visible to the client it concerns (C16, P6). **Primary action:** "Approve request".

**Layout.**
1. **Tabs**: Requests · Roles · People · Access log · Reviews (quarterly access review).
2. **Roles matrix**: roles × permissions (read masked / reveal PII / decide / approve / export), with field and client scopes.
3. **People**: staff, roles, client scopes, last access, expiry (time-bound grants by default, e.g. 90 days).
4. **Access log**: every PII reveal and client-data view, with purpose; filters by client — the client-relevant slice syncs to L-19 so a lab's security team sees our staff access to their data.
5. **Quarterly review**: managers confirm or revoke each grant; unconfirmed grants expire.

**States.** Break-glass access (incident) → allowed with mandatory post-hoc review within 24 h, notifying the client per contract.

**Patterns combined.** Labelbox's per-row authorisation (`alignerr/35`) generalised to staff; Mercor enterprise "Scoped Access / Monitoring & Auditability" claim (`mercor_core_1.md §7`) made operational.

**Differentiators.** C16 (segregation, supply-chain controls), C15 (minimum PII), Pillar 5.

**Mobile.** Approvals only.

**Accessibility.** Matrix with row/column headers.

**Instrument.** Grants open > 90 days; break-glass events; access reviews on time.

**Open questions.** SOC 2 control mapping per permission — Security.

---

## A-30 Notification template manager

| | |
|---|---|
| **ID / route** | A-30 · `/admin/templates` and `/admin/templates/:templateId` |
| **Audience** | Ops content designer (editor); Legal (approver for C2/C4/C5 templates); Comms |
| **Priority** | MVP |
| **Entry** | Nav; preview sheet "edit template" link |
| **Exits** | Published template version → used by A-03, A-10, A-14, A-16, A-22, A-25 and S-24–S-30 |

**Goal.** Every message a practitioner receives is versioned, linted for banned words and required facts, and points to the in-app page holding the full facts. **Primary action:** "Publish version".

**Layout.**
1. **Template list**: ID, channel (email, in-app, SMS, push), linked page (E-40, E-41…), commitments, version, approver, last sent.
2. **Editor** (8 col): rich text with variables (`{notice_days}`, `{wind_down_amount}`, `{reason_text}`, `{evidence_list}`, `{review_sla_days}`, `{dr_id}`, `{contact_name}`).
3. **Linter panel** (4 col):
   - **Banned words** (playbook §5.2): contributor, tasker, fellow, elite, "up to $", offboard, deactivate, "decision is final", "no appeal", "transparent", "irregular activity" (added from `handshake/65`), "fit" / "quality" without an evidence variable.
   - **Required facts per type**: an ending notice must include notice days, end date, wind-down amount, reason, contact person, link to E-40; a restriction must include reason, evidence, what is restricted, pay effect, review route + SLA, DR ID; a payment delay must include cause, new date, compensation (contrast `mercor/71`).
   - Classification-safe language (playbook §10.2: no "hiring", "dismissal", "severance", "our team" for contractors).
   - Reading level score; length.
4. **Preview** with sample data at mobile and desktop; send test.

**States.** Lint errors block publish; warnings need an approver note. AI-drafted text allowed but labelled in the version history; AI-written practitioner support replies must be labelled as AI (cf. `mercor/80` signature, `handshake/75` chatbot).

**Patterns combined.** Mercor's AI-assistant disclosure line (`mercor/80`). **New** linter.

**Differentiators.** C2, C4, C5 required facts; lexicon enforcement across the product.

**Mobile.** Not supported.

**Accessibility.** Lint results announced; templates checked for alt text and plain-text email parts.

**Instrument.** Lint failures by rule; template versions per quarter; practitioner reply/question rate per template (clarity).

**Open questions.** Localisation workflow (Alignerr's machine-translated failures, `teardowns/alignerr.md` localisation section) — recommend human-reviewed translations for C2/C4/C5 templates before launching any locale.

---

## Appendix: commitment → enforcing control map (for A-27)

| Commitment | Enforcing pages | Hard control (cannot be bypassed in UI or API) | Ledger metric |
|---|---|---|---|
| C1 Whole-Time Pay | A-03, A-07, A-17, A-18, A-20 | Qualification/training/calibration lines auto-created from Work log; actual time paid up to cap | Median realised hourly incl. required time |
| C2 Notice & Wind-Down | A-08, A-10, A-07 | End date earlier than notice ⇒ wind-down pay line generated; no send without it | Notice-period compliance |
| C3 Rate & Rule Lock | A-08, A-09, A-20 | No rate-decrease path; standards publish requires grace ≥ minimum; grandfathering default | Rule changes with full grace |
| C4 Reasons & Review | A-22, A-24, A-25, A-10, §0.7 | No restriction without reason + evidence + review route; conflict-checked reviewer; SLA clock | Removals, appeals, outcomes, appeal SLA |
| C5 Paid in Full, On Time | A-16–A-19, A-18 closure guard | No deduction without fraud finding (two-person); holds tied to reviews; auto late compensation | On-time payment rate |
| C6 Open Ledger | A-26 | Quarter freeze with hash; all metrics published | All |
| C7 Work-First Intake | A-02, A-05 | Admit ⇒ waitlist at capacity; published wait ≥ computed | Share offered work; time to first engagement |
| C8 Human-Decided Screening | A-03 | No automated decision actor | Decision SLA; review overturns |
| C10 Peer Review | A-12, A-14 | Field-locked assignment; second Referee conflict check | Challenge SLA, overturn rate |
| C14 Protected Assignments | A-23 | Exposure cap blocks assignment | Exposure vs cap |
| C16 Referee Standard | A-04, A-11, A-13, A-15, A-29 | Primary-record method per credential; detector-only evidence can't restrict; access scopes | IAA, gold accuracy, verified share |
