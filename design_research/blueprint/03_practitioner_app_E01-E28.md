# [Company] Product Design Blueprint, Part 3: Practitioner App Page Specs, E-01 to E-28

*Senior Product Design · 8 October 2026 · Internal working document · Stage 2 of the blueprint*

**Scope.** Every practitioner-app page from E-01 (Start application) to E-28 (Challenge a review), as numbered in `blueprint/01_recommendation_and_architecture.md` §2.4. Page IDs, routes and priorities are copied from that sitemap without change. Pay (E-29 onward), the Practice Record, Standing, settings and the W-series workspace are specified elsewhere. They are referenced here only where a page hands off to them.

**Inputs used.**
- Architecture and verdict: `blueprint/01_recommendation_and_architecture.md` (cited as **[BP1 §x]**).
- Teardowns: `teardowns/mercor_work.md`, `handshake_ai.md`, `alignerr.md`, `labelbox.md`, `outlier.md`, `mercor_core_1.md`.
- Logged-in evidence: `app_screens/mercor/_manifest.md`, `app_screens/handshake/_manifest.md` and `app_screens/alignerr/_manifest.md`. The Alignerr manifest now exists, so citations to `alignerr/…` images below rest on it and are no longer marked *(no manifest)* as they were in BP1. I opened `mercor/29`, `mercor/31`, `mercor/66`, `handshake/05`, `handshake/62` and `alignerr/43` directly.
- Positioning: `competitor_research/Positioning and messaging playbook.md` (cited as **[PB §x]**; commitments as **C1–C22**). Expert voice: `analysis/voice_experts.md` (**[VE §x]**).

**Citation convention.** As in BP1: `mercor_work.md §2` is a teardown section. `mercor/29` is shorthand for `app_screens/mercor/29_…`. `screenshots/mercor/work_mercor_com_…` is a public capture. All paths are relative to `/home/user/handshakeai_oline/design_research/`.

**Ground rules carried from BP1.**
- We adopt patterns and layouts only. No competitor copy, programme names, logos, illustrations or trade dress.
- Placeholder copy uses the playbook lexicon: Practitioner, Brief, Engagement, Panel, Referee, Standard, Reference verdicts, Good Standing, Practice Record, Open Ledger, Work log, Pay sheet, paid qualification, Whole-Time Pay, Rate Lock, Rule Lock, Wind-Down Pay.
- Banned in every UI string [PB §5.2]: contributor, tasker, labeler, annotator, fellow, elite, task (to experts), gig, "up to $X", offboard, deactivate, "final decision", "no appeal", "transparent" as an adjective, "quality" without evidence, "fit" without a reason, "AI interview" as a gate, "waiting list", "empty queue".
- Any line that states a commitment carries a **gated by C#** annotation in the wireframe until the Commitment Register (A-27) marks it live [BP1 §4 hand-off note].

---

## 0. Shared conventions for E-01 to E-28

These are defined once here so the page specs below can reference them instead of repeating them.

### 0.1 App shell (inherited by every page except where noted)

- **Desktop (≥1024px).** 72px left icon rail: Home · Briefs · Engagements · Pay · Record · Standing, then Help, the notifications bell and the avatar pinned at the bottom. The pattern comes from `mercor_work.md §1` and `mercor/04`, `mercor/29`. We change three things:
  - rail labels are 12px/500 (Mercor's are 10–12px, which `mercor_work.md §1` flags as small);
  - **Standing** is a permanent rail item with a status dot in the four Standing colours [BP1 §3.3];
  - there is no floating AI edge tab (`mercor/29` "Ask Maven"). Help is a rail item.
- **Content area.** 12-column grid, max 1440 including the rail, 24px gutters. Page header: breadcrumb (14px) → H1 in Source Serif 4 at 30px → one-line deck in Public Sans 16px ink-700.
- **Mobile (<768px).** A 5-tab bottom bar: Home · Briefs · Engagements · Pay · More. More opens a sheet with Record, Standing, Referrals, Settings and Help. Standing also appears as a status pill in the mobile top bar, so it is never more than one tap away. Pattern from `mercor_work.md §1` mobile and `handshake/72` (a 5-tab IA where work is first-class).
- **Pre-account pages (E-01 to E-05 before the first engagement).** These use a **reduced shell**: no Pay, Record or Engagements in the rail until they have content. The rail shows Home · Briefs · Applications · Help, so a new applicant never meets empty sections.

### 0.2 The Step rail wizard (used by E-02–E-10, E-20; defined on E-05)

Left rail at 4 columns (≈340px), centre task card at 8 columns, sticky Back / Continue footer. Pattern from `mercor/31` and `mercor/12`, plus per-step minutes from `handshake/03` and padlocks and "Required" pills from `handshake/05` and `handshake/06`. Every row in the rail carries:

| Slot | Content | Rule |
|---|---|---|
| Status glyph | not started ○ · in progress ◐ · done ✓ · locked 🔒 · needs attention ! | Never colour alone: glyph plus text label |
| Step name | Sentence case, verb first ("Add your credentials") | — |
| Requirement | `Required` or `Optional` chip | Optional steps never block Continue |
| Effort | "About 3 min" (a range when the variance is high: "20–30 min") | Every row, no exceptions |
| Pay | `Paid · $X/hr` (standing tint) or `Unpaid · under 2 min` | **C1**: any step over 2 minutes that we require is paid. An unpaid step over 2 minutes fails design review |
| Reuse | "Done for a previous application on 12 Sep" | Reused steps show ✓ with the date, from `mercor_work.md §2` reuse note |

The header of the rail shows "3 of 6 steps · about 14 min left", a 4px progress bar in `action`, and the context (brief or engagement name). There are no percentages without the step count (Mercor shows both, `mercor/31`). Leaving the wizard keeps progress: every field autosaves, with a "Saved 10:42" stamp in the footer.

### 0.3 Signature components used on these pages

Defined in BP1 §3.3 and specified in use here:
- **Terms chip row**: Notice N days · Rate Lock · Paid qualification · Output-only Work log · Client sector. 4px radius chips, 14px/500. Each chip opens a popover with the plain definition and a link to the marketing explainer (M-07, M-10, M-11).
- **Facts header**: status ("Open · 12 places") → rate with unit → hours/week → length → notice days → eligibility → posted date.
- **Ledger figure**: value + unit + definition popover + as-of date + n + source link.
- **Evidence card**: reason · evidence excerpt · standard clause cited · decided by (role, level, field) · route to review.
- **Honest empty state**: what is true now, when it will change, the Ledger figure that backs it.

### 0.4 State vocabulary (applies to every page)

| State | Treatment |
|---|---|
| Loading | Server-rendered first paint for every fact (P7). Skeletons only for user-specific data, never for listing, pay or step content. No skeleton lasts more than 2s without the inline message "Still loading your applications. Retry." with a Retry button, which avoids the stuck skeleton in `mercor/79` |
| Error | Cause + fix + two exits (`mercor_work.md §8.3` #10). Never a bare toast. The error panel names what was saved ("Your answers up to step 3 are saved") |
| Offline | Banner "You're offline. Changes will save when you reconnect." Inputs stay editable (S-09) |
| Success | A calm inline confirmation with the next step. No confetti, no illustrations of celebration (P4) |
| Permission / gated | Contextual banner + preview of what is behind the gate (S-05) |

### 0.5 Instrumentation conventions

Every page emits `page_view` with `page_id` (E-xx), `entry_source` and `standing_state`. Events below are named `noun_verb`. Funnel metrics roll up into the Ledger metrics they support (time to first engagement, assessment hours paid, estimate vs actual), so each spec names its Ledger metric where one exists.

---
## Part A. Sign-up and profile (E-01 to E-05)

### E-01 · Start application (from a brief or a panel)

| Field | Value |
|---|---|
| Route | `/apply/:engagementId` (also rendered inline in the right rail of M-05 `/briefs/:slug` and of M-19 for panel sign-ups) |
| Audience | New practitioner (no account), or a signed-out returning practitioner |
| Priority | MVP |
| Entry points | M-05 listing sticky apply rail or mobile apply bar; M-04 card "Apply"; M-03 field page example brief; M-18 referral invite; S-25 email "Finish your application"; direct link from a lab's outreach |
| Exits | Success → S-02 "Check your email" (magic link) → E-02. Already has an account → S-01 with the email prefilled and a banner "Welcome back. We'll take you straight to this application". Ineligible country → S-11 / M-13. Abandon → listing (form values kept for 7 days in session storage only) |

**Goal.** Turn a practitioner who has just read the facts of an engagement into an account with an application attached, in under a minute, without asking for anything that can be collected later.
**Primary action.** "Apply" (one verb, matching the listing CTA, which fixes the Apply/Sign up drift in `handshake_ai.md §3` and §12.4 #8).

**Layout.** Desktop: a card in the M-05 right rail (4 columns, sticky at top: 96px). As a standalone route: a centred 480px card on `paper`, with the engagement summary above it.
1. **Context strip** (inside the card, top). Engagement title (16px/600, wraps to 2 lines, never truncated), rate with unit, and a compressed Terms chip row (max 3 chips: Notice · Rate Lock · Paid qualification; "+2 more" opens the full set). Purpose: the practitioner never applies to something they can't see.
2. **What happens next** (collapsed by default on M-05 because the full checklist is already on the page; expanded on the standalone route). The application checklist as a compact list: step name · minutes · Paid/Unpaid. Reused-step ticks if the browser holds a returning session.
3. **Form, 3 fields** (`mercor_work.md §2` pattern 4; `mercor/10`):
   - Full name (single field; "as you'd like to be addressed". Legal name is collected later at E-08 only if a contract needs it).
   - Email.
   - LinkedIn URL *or* the checkbox "I don't have a LinkedIn profile". Ticking it reveals an optional "Professional page or registry listing (URL)" field, because many physicians and lawyers have registry pages and no LinkedIn.
4. **Agreement line beside the button (C19).** "By applying you accept the Practitioner Agreement (plain-language summary, 4 min read)". The link opens M-12 in a side sheet, not a new tab, so the form state is kept.
5. **Primary button** "Apply" (full width, `action` fill, 48px tall). **Secondary**: "Save this brief" (ghost, bookmark icon), from `mercor_work.md §2` pattern 5.
6. **Reassurance footnote** (14px, ink-700): "A person reviews every application. You'll hear from us by [date], the published decision window for this panel" (C7, C8). The date comes from the panel's SLA, not free text.
7. **Sign-in link** for returning users: "Already applied to [Company] before? Sign in and we'll reuse your steps."

**Components and states.**
- Inline validation on blur, with messages that say how to fix ("Use the full LinkedIn address, starting with linkedin.com/in/").
- *Email already registered*: no error. The button changes to "Send me a sign-in link" and the copy says "You already have an account. We'll attach this application to it."
- *Panel closed between page load and submit*: the card swaps to "This panel filled its places on [date]." with "Notify me when it reopens" (M-19), plus the published expected wait (C7).
- *Ineligible location*: if the listing's eligibility excludes the IP country, the card shows the eligibility line in `notice` tint before the form, with "I live and work in an eligible country" as a checkbox. We don't hard-block on IP, because practitioners travel. The server checks the declared country at E-08.
- *Submitting*: the button shows a spinner plus "Sending…", and stays enabled-looking (no faded form, `mercor_work.md §2` issue "low-opacity sidebar").
- *Success*: route to S-02 with the brief name in the confirmation.
- *Rate-limited / bot check*: an invisible challenge first; a visible challenge only on risk.

**Patterns combined, and what we do differently.**
- From Mercor: the inline 3-field start with the "no LinkedIn" escape and Save beside the CTA (`mercor_work.md §2` patterns 4 and 5; `mercor/10`; `screenshots/mercor/work_mercor_com_jobs_list_AAABl9JyG7KVgJVmjv9Dioxa_expert_senior_swe__desktop.jpg`).
- From Handshake: the single-column card with legal copy placed at the moment of consent (`handshake/02`).
- Differently:
  - full opacity at all times;
  - sticky on desktop and mobile;
  - the agreement is readable *before* applying (C19), where competitors put a checkbox on a long sign-up form (`handshake/04`);
  - no "how did you hear about us" or marketing fields (the `handshake/04` mix of required and marketing fields is a named pain point);
  - one email field, with the system deciding new vs returning (fixes the Login/Sign up fork, `mercor_work.md §3`).

**Differentiators surfaced (as commitments).** C19 Plain Contract (agreement next to the button). C7 Work-First Intake (published decision window, "panel filled" state). C8 Human-Decided Screening ("A person reviews every application"). C1 (Paid/Unpaid on each step in "What happens next").

**Mobile.** On M-05 the card becomes a **sticky bottom apply bar** (64px: rate + "Apply"). Tapping it opens a bottom sheet with fields 1–3 at full width, inputs at 16px (no iOS zoom), and the keyboard type set per field (`email`, `url`). The agreement sheet opens over it. The legal line has a 16px gutter (fixing the edge-to-edge microcopy in `mercor_work.md §3`).

**Accessibility.**
- A visible `<label>` for every field (no placeholder-as-label, `handshake_ai.md §12.4` #10).
- The checkbox toggles a field that is announced through `aria-live="polite"`.
- Error summary at the top of the card on submit, focus moved to the first error.
- The button keeps a 4.5:1 label contrast in every state.

**Data and metrics.**
- Events: `apply_card_view`, `apply_field_focus`, `apply_nolinkedin_toggle`, `agreement_sheet_open` (with scroll depth), `apply_submit`, `apply_success`, `apply_error{type}`, `brief_save`.
- KPIs: listing view → apply start → apply success conversion; share of applicants who open the agreement (a C19 health signal); median time from first field focus to submit (target under 60s).
- Ledger feed: "time to first engagement" starts its clock at `apply_success`.

**Open questions.**
1. Do we create the account at submit (before email confirmation) so the reused checklist can render immediately, or only after the magic link? Security and Legal to decide.
2. Is a registry URL a valid substitute for LinkedIn in screening (Ops, A-03)?
3. Should panel sign-ups (no specific engagement) use the same route with `engagementId = panel:<field>`, or a separate route?

---

### E-02 · Profile builder: CV import

| Field | Value |
|---|---|
| Route | `/onboarding/profile` |
| Audience | New practitioner, first session after the magic link |
| Priority | MVP |
| Entry points | S-02 magic link after E-01; E-05 checklist row "Your profile"; Home "Action needed" for an incomplete profile |
| Exits | Continue → E-03 Credentials. "Finish later" → E-05 (progress saved). Skip CV → manual entry within this page |

**Goal.** Get a usable professional profile from the CV in one upload, then let the practitioner correct it, so screening reviewers see accurate facts and the practitioner never types their career twice.
**Primary action.** "Continue" (after the parse is confirmed).

**Layout.** Step rail wizard (§0.2). The rail lists the profile steps as a 3-part stepper, with minutes per step, from `handshake/03`: **Profile (about 4 min) · Credentials (about 5 min) · Availability (about 2 min)**, followed by the engagement's application steps (from E-05). The centre card holds:
1. **Header.** H1 "Start with your CV". Deck: "We'll fill in your profile from it. You check and correct everything before anyone sees it."
2. **Drop zone** (8 columns × 200px, dashed `line` border, 8px radius): "Drop a PDF or Word file, or choose a file". Limits stated in the zone itself: "PDF or DOCX, up to 20 MB". From `mercor/03` and `handshake/51`. Secondary link: "No CV to hand? Fill it in by hand."
3. **Data-use note** directly under the zone (14px, with a lock icon): "Your CV is used to screen you and to match you to engagements. It is never sold, licensed or used to train models (C15). You can delete it any time in Settings → Privacy." Links to E-49.
4. **Parse review (after upload).** Replaces the zone with a two-column review: left, a thumbnail of the uploaded file with "Replace file"; right, the parsed fields grouped as cards:
   - Headline (current role, organisation, years in practice);
   - Experience (repeatable rows: role, organisation, from–to, one-line description);
   - Education (degree, institution, year);
   - Fields of practice (chips, from the controlled field taxonomy shared with M-03, with sub-specialty tags);
   - Languages (language + level, from `handshake/50`).
   Each parsed value shows a small "From your CV" marker until the practitioner edits or confirms it. Low-confidence parses are outlined in `notice` with "Check this".
5. **Footer.** Back · "Saved 10:42" · Continue (disabled until headline and at least one field of practice are present; the disabled state explains why, in text beside the button).

**Components and states.**
- *Uploading*: progress bar with filename and size; Cancel.
- *Parsing*: "Reading your CV. This usually takes under 20 seconds." Fields appear progressively. Never a blank spinner.
- *Parse failed / scanned image*: "We couldn't read text from this file. It may be a scanned image." Two exits: "Try another file" or "Fill in by hand".
- *Partial parse*: fill what's found; empty required groups show "Add your experience" inline.
- *Wrong file type / too large*: stated in the zone before upload, and again on rejection with the file's actual size.
- *Returning applicant*: the page opens on the review view with "Last updated 3 Sep. Is this still accurate?" and a one-click "Yes, still accurate".
- *Field taxonomy has no match*: "Can't find your field? Describe it", free text routed to Ops for taxonomy review. This fixes the `alignerr/07` "No options" dead end.

**Patterns combined, and what we do differently.**
- From Mercor: CV upload and autofill as the first profile action (`mercor/03`, journey step 2) and steps reused across applications (`mercor_work.md §2`).
- From Handshake: a 3-tab stepper with minutes per step (`handshake/03`).
- From Alignerr: section-level completeness (`alignerr/05`), but with the reason stated in place, never hidden in a tooltip (`alignerr/06b`).
- Differently:
  - we show the parse for review instead of silently autofilling;
  - we state data use at the upload moment (C15);
  - we drop referral-code and "how did you hear" fields from the profile (`handshake/04`, `handshake/52`);
  - we have no demographic fields here (if collected at all, they live in E-47 settings as optional and "never shown to clients", following `handshake/33`).

**Differentiators surfaced.** C15 Your Data Stays Yours (data-use note at upload). C1 (the stepper shows that profile steps are unpaid but short: "Unpaid · about 4 min").

**Mobile.** Upload from Files or Drive via the native picker, plus "Take a photo of my CV" is *not* offered (parse quality is poor). The parsed cards stack in one column; each group collapses to its summary line once confirmed. The Continue bar is sticky.

**Accessibility.**
- The drop zone is a real `<button>` + file input, operable by keyboard; drag-and-drop is an enhancement.
- Parsed-field markers are text ("From your CV"), not only colour.
- Repeatable rows have "Add another experience" buttons with unique accessible names ("Remove experience 2: Consultant, St Mary's").

**Data and metrics.**
- Events: `cv_upload_start`, `cv_upload_success{bytes,type}`, `cv_parse_success{fields_found}`, `cv_parse_fail{reason}`, `parsed_field_edit{group}`, `profile_manual_entry`, `profile_continue`.
- KPIs: parse success rate; edit rate per field (parser quality); time on step against the stated "about 4 min" (feeds the estimate-vs-actual check for unpaid steps).

**Open questions.**
1. Which parser vendor, and does its contract allow C15 (no training on uploaded CVs)? This is a procurement gate.
2. Do we show the parsed headline to the practitioner as it will appear to a Referee or screening reviewer ("This is how your profile appears to reviewers")?
3. Should years-in-practice be computed from experience rows or self-declared?

---

### E-03 · Profile: fields and credentials

| Field | Value |
|---|---|
| Route | `/onboarding/credentials` |
| Audience | New practitioner |
| Priority | MVP |
| Entry points | E-02 Continue; E-05 checklist row; E-07 "Add a credential"; Settings → Profile (E-47) |
| Exits | Continue → E-04. Each credential's verification then runs asynchronously and is tracked on E-07 |

**Goal.** Capture the licences, board certifications and degrees that qualify a practitioner for a panel, each paired with the primary-source method we will use to verify it, so the practitioner knows exactly how and when they will be checked.
**Primary action.** "Continue" (after at least one credential required by the target engagement is added).

**Layout.** Step rail wizard, step 2 of the profile. Centre card:
1. **Requirement banner** (top, `review` tint): "This engagement asks for: active medical licence (any US state) **and** board certification in Internal Medicine or a sub-specialty." Pulled from the engagement's panel requirements. Each requirement shows a ✓ once a matching credential is added.
2. **Credential list** (one card per credential, ordered by relevance to the requirement). Card anatomy:
   - type icon + credential name ("Medical licence, California");
   - issuer, identifier (licence or registration number) and dates (issued / expires);
   - **verification method row** (the key new element): "We'll check this with: Medical Board of California public lookup · usually within 1 business day". Methods are a controlled list per credential type: public registry lookup, issuer API, degree verification service, document review by a person;
   - status chip (Not yet checked / Checking / Verified / Needs attention), mirrored on E-07;
   - Edit / Remove.
3. **Add a credential** (button opens an inline form, not a modal): credential type (select) → jurisdiction or issuer (typeahead) → identifier → dates → optional document upload (only for types where no registry exists, with the label "Only needed because this issuer has no public lookup").
4. **Fields of practice and seniority** (below the list): confirm the field chips from E-02 and set years in active practice per field. Copy: "We match briefs to the fields you practise now" (the lexicon meaning of Practitioner [PB §5.1]).
5. **Footer**: Back · Saved · Continue.

**Components and states.**
- *Registry lookup available*: inline "Check now" runs the lookup in the background; the result arrives on E-07 and in notifications.
- *Name mismatch with registry*: "Needs attention: the registry lists 'J. A. Smith'. Is this you?" Options: confirm with a one-line explanation, or upload a name-change document.
- *Expired credential*: allowed to add (it counts towards the record), but marked "Expired · doesn't meet this engagement's requirement".
- *Credential type we can't verify yet*: "We can't verify this type of credential yet. A person on our verification team will review your document within 3 business days." The named SLA comes from A-04.
- *No credentials (career-changer, generalist panels)*: the requirement banner reads "This engagement doesn't require a licence. Add any credentials you hold. They help with future panels."
- *Duplicate*: "You've already added this licence" with a link to the existing card.

**Patterns combined, and what we do differently.**
- From Alignerr: section completeness pills (`alignerr/05`) and the client-side verified-credential badge concept (`alignerr/71`, `72`), which we bring to the practitioner's own view.
- From Mercor: reuse across applications (`mercor_work.md §2`).
- Differently: **no competitor shows the practitioner how a credential will be verified.** Mercor and Handshake verify identity (`mercor/38`, `handshake/06`) but treat expertise as self-declared plus an AI interview. Making the verification method visible is the practitioner-side face of C16 "Credential checks against primary records", and it is what labs buy [VL §1 differentiator 2].

**Differentiators surfaced.** C16 Referee Standard: primary-record credential checks (method per credential). C11 Practice Record (verified credentials become record entries, previewed with a small seal icon "Will appear on your Practice Record once verified").

**Mobile.** Credential cards stack; the verification method row wraps under the name. The add form is a full-screen sheet with a sticky Save. Typeahead for jurisdictions uses a searchable list screen rather than a dropdown.

**Accessibility.**
- Status chips are text plus glyph.
- The requirement banner is a list with each item's met/unmet state in text ("Met", "Not yet met").
- Dates use separate day, month and year inputs with explicit labels, not a picker only.

**Data and metrics.**
- Events: `credential_add{type,method}`, `credential_check_start`, `credential_mismatch_shown`, `credential_doc_upload`, `requirement_met{engagement}`.
- KPIs: share of credentials verifiable by registry (vs manual); time from add to verified (feeds E-07 SLA and A-04 staffing); share of applications blocked by missing credentials.
- Ledger: credential-mix figures on M-37 are computed only from Verified credentials.

**Open questions.**
1. Which registries per field and country for the MVP fields (medicine, law, software)? Software has no licence: what counts as a "credential" there (degree, employer verification, portfolio)?
2. Do we re-check licences on a schedule (for example, every 90 days), and how is a lapse communicated without it reading as an account review?
3. Can a practitioner hide a verified credential from their public record but keep it for matching?

---

### E-04 · Profile: availability and preferences

| Field | Value |
|---|---|
| Route | `/onboarding/availability` |
| Audience | New practitioner |
| Priority | MVP |
| Entry points | E-03 Continue; E-05 checklist; Settings (E-47/E-48) for later edits |
| Exits | Continue → E-05 Application status (the profile part of the application is then complete) |

**Goal.** Record when and how much the practitioner wants to work, their private minimum rate and their consent (or not) to sensitive material, so matching respects their limits from day one.
**Primary action.** "Finish profile".

**Layout.** Step rail wizard, step 3 of the profile. The centre card has four short groups, each with a one-line "why we ask":
1. **Hours.** Segmented control: "Under 10 h/week · 10–20 · 20–30 · 30+". Plus "Time zone" (prefilled from the browser, editable) and an optional "Usual working windows" grid (7 days × morning/afternoon/evening, tap to toggle). Why: "We use this to forecast briefs for you, not to schedule you." (C20: no scheduling control.)
2. **Private minimum rate.** Currency + amount per hour. Copy: "Only you and our matching system see this. We won't offer you engagements below it, and it never lowers an offer." Pattern from `mercor/76` (private minimum pay), with the added promise that it never lowers an offer (there is a risk that a private floor anchors offers downward).
3. **Engagement types.** Checkboxes: ongoing engagements (weeks), short engagements (days), single paid qualifications, Referee review work (shown only if level-eligible later). Each type shows its typical length and notice terms ("Ongoing: usually 4–12 weeks, at least 7 days' notice").
4. **Protected Assignments (C14).** A distinct card with a `notice` left border. Title "Sensitive material". Plain description of what it covers (graphic medical imagery, harmful-content evaluation, and so on), then "Off by default". The toggle "I'm open to Protected Assignments" reveals the terms: paid at a premium (the premium rule from the Pay sheet), weekly exposure caps, paid counselling access, and "Step away at any time without penalty". Link to E-56 for detailed settings.
5. **Contact preferences (lightweight).** Email (required, transactional only) and optional SMS/WhatsApp for "Briefs and offers only". Marketing opt-in is a separate, unchecked box (pattern from `handshake/02`, informational vs promotional kept apart).
6. **Footer**: Back · Saved · "Finish profile".

**Components and states.**
- *Minimum rate above every open engagement in their field*: inline note "Your minimum is above the current median for Clinical Medicine (Ledger: $X/h, Q3, n = Y). You'll see fewer offers." Uses the Ledger figure component. Informative, never blocking.
- *Minimum rate left blank*: allowed; "No minimum set".
- *Protected Assignments on*: a confirmation sheet summarises the terms and requires a second tap ("Yes, include me"), because this consent must be deliberate. It can be withdrawn instantly in E-56.
- *Time zone mismatch with declared country*: a soft check, no block.

**Patterns combined, and what we do differently.**
- From Mercor: Availability tab, per-channel toggles, private minimum (`mercor/76`, `mercor/77`).
- From Handshake: an availability question in a short wizard (`handshake/50`) and split SMS consent (`handshake/02`).
- Differently: an explicit, off-by-default sensitive-content opt-in with the welfare terms shown at consent. No competitor surface shows this (the Scale lawsuit over disturbing prompts [VE §5] is the risk it answers). We also add an explicit "why we ask" to each group.

**Differentiators surfaced.** C14 Protected Assignments. C20 Classification Review (availability as a forecast input, not a schedule). C6 Ledger figure for the field median. C3 (engagement types show notice terms).

**Mobile.** The day×window grid becomes a list of 7 rows with three toggle chips each. The segmented hours control becomes a vertical radio list. The Protected Assignments card stays full width and is never collapsed by default.

**Accessibility.**
- The working-window grid is a table of checkboxes with row and column headers, not a custom canvas.
- The currency field announces currency and unit ("US dollars per hour").
- The Protected Assignments toggle has a full text label, and its state change is announced.

**Data and metrics.**
- Events: `availability_hours_set`, `min_rate_set{has_value}`, `min_rate_above_median_shown`, `protected_optin_view`, `protected_optin_confirm`, `contact_channel_set`.
- KPIs: share of profiles with a minimum rate; offer acceptance rate vs minimum-rate gap; Protected Assignments opt-in rate and withdrawal rate (welfare review in A-23).

**Open questions.**
1. Does the matching system ever offer below the private minimum if the practitioner opts in ("show me everything")?
2. The Protected Assignments premium: a fixed percentage or per-engagement? This needs Finance before the toggle copy can state it.
3. Is SMS/WhatsApp in MVP?

---

### E-05 · Application status (waiting room)

| Field | Value |
|---|---|
| Route | `/applications/:id` (list view at `/applications` when there is more than one) |
| Audience | Applicant |
| Priority | MVP |
| Entry points | E-04 Finish profile; Home "Applications"; S-25 email "Your application needs one thing"; notification centre |
| Exits | Each checklist row → its step (E-06 to E-10, E-11/E-12, E-13). Decision → E-14 (result) and, if accepted, E-17 (offer) or E-19 (panel outlook). "Withdraw application" → confirmation, then the list |

**Goal.** Make waiting legible. At any moment, the applicant can see what is left to do, how long each step takes and whether it is paid, who decides, and by when.
**Primary action.** The next incomplete required step ("Continue: Identity verification · about 3 min"). When nothing is left for the applicant to do, there is **no primary button**; the page states what we are doing and when.

**Layout.** This page **defines the Step rail wizard shell** (§0.2), in its status mode.
- **Left rail (4 col).** Engagement or panel name and field; Terms chip row (compressed); "4 of 7 steps · about 25 min left"; the step list, grouped:
  - *Your profile* (E-02 to E-04): usually ✓ with dates;
  - *Verification* (E-06 identity, E-08 work authorisation, E-09 phone; E-10 background only if the client requires it, shown with a "Client-required" chip);
  - *Paid qualification* (E-11/E-12 or E-13): `Paid · $X/hr · about 45 min`;
  - *Decision by a person* (always the last row, not an action for the applicant): "Reviewed by the Clinical Medicine panel lead · by 21 Oct".
- **Centre (8 col)**, top to bottom:
  1. **Status headline** (Source Serif 24px). One of: "Two steps left, about 25 minutes" · "Everything's in. A person is reviewing your application" · "Decision ready" · "This panel is full for now".
  2. **Next step card** (only if a step is open): step name, what it involves in one line, minutes, paid/unpaid, what you need ("Your passport or driving licence; a phone with a camera"), button "Start". Pattern from `alignerr/09` "Next step" hero, minus the illustration.
  3. **Decision panel** (C8). "Who decides: a person, not an algorithm. [Name], Panel Lead, Clinical Medicine (or the role only, if staff naming is not approved), reviews your profile, credentials and qualification. AI tools may summarise your application for them; they make the decision." Then the **decision window** as a Ledger figure: "Decisions in this panel: median 6 business days (Q3, n = 214). Yours by 21 Oct." If the window is missed, a `notice` line: "We're late on this. Your decision is now due 24 Oct" (an honest overdue state, never silent).
  4. **Panel outlook** (C7). "This panel admits practitioners only when there is forecast work. Current forecast: 40 places across 3 engagements this quarter." Links to the public panel page.
  5. **Timeline** (collapsed list of dated events: Applied 9 Oct · Profile complete 9 Oct · Identity verified 10 Oct · Qualification submitted 11 Oct · Under review). Every email we send is echoed here, so the email never holds facts the app lacks (S-24 rule).
  6. **Help row**: "Questions about this application?" → E-52 article on the application process; "Talk to a person" → E-53 with the human SLA.
- **Right edge**: nothing. We deliberately avoid a third column (the Handshake right rail is used on Home, not here).

**Components and states.**
- *Steps remaining* (default): next-step card + rail.
- *Waiting for us* (everything submitted): no primary button. Headline + decision panel + "While you wait" with optional actions only (complete the Practice Record basics, set notification preferences). Never "Join our subreddit / follow us" (the only CTAs on the `alignerr/26` waiting card).
- *Verification pending on our side* (for example, a credential is with a human reviewer): the row shows "Checking with the registry · usually 1 business day", and the headline says so. This replaces the open-ended "Verification pending" of `alignerr/27`.
- *Decision ready*: headline "Decision ready", a button "See your result" → E-14. The page does not render the decision itself, so the result is always read with its reasons.
- *Panel full / waitlisted*: "This panel has filled its places for now. You're in line for the next opening, expected [month] (Ledger: median wait N weeks)". Not "waiting list". Option: "Apply to a related panel".
- *Withdrawn*: greyed rail with "You withdrew on [date]. Reapply any time; your steps are kept."
- *Overdue SLA*: `notice` banner and an automatic apology email (S-25), with the new date.
- *Multiple applications* (`/applications`): a table (engagement · status · next step · decision due), with shared steps marked "Shared".

**Patterns combined, and what we do differently.**
- From Handshake: the checklist with "Required" pills and one-line benefit subtitles (`handshake/05`), time per step (`handshake/06`), padlocked future steps.
- From Mercor: the left step rail + centre card + Back/Next grammar and the % bar (`mercor/12`, `mercor/31`); an explicit wait expectation ("hear back within 4 weeks", `mercor/23`).
- From Alignerr: the single "Next step" card (`alignerr/09`).
- Differently:
  - **a named human decision-maker and an SLA date** on screen, which no competitor shows (Handshake's "We're finding a project for you" has no ETA, `handshake/05`; Alignerr users waited months, `alignerr/27`);
  - **paid/unpaid on every row** (C1);
  - an honest overdue state;
  - no gradient wash behind the checklist (`handshake/05`) and no "earning" progress metaphor (`handshake/06`).

**Differentiators surfaced.** C8 Human-Decided Screening (decision panel). C7 Work-First Intake (panel outlook, published median wait). C1 Whole-Time Pay (row labels). C6 (decision-time figure from the Ledger).

**Mobile.**
- The rail collapses into a **progress header** ("4 of 7 · about 25 min left") that expands into the step list as a sheet.
- The next-step card is first and its button is sticky at the bottom.
- The decision panel follows, then the timeline.

**Accessibility.**
- The step list is an ordered list; each item's accessible name includes status, requirement, time and pay ("Step 5, Paid qualification, required, not started, about 45 minutes, paid at 90 dollars an hour").
- Status changes pushed in real time are announced via a polite live region.
- The SLA date is plain text with the weekday.

**Data and metrics.**
- Events: `appstatus_view{state}`, `nextstep_start{step}`, `decision_panel_expand`, `timeline_expand`, `withdraw`, `overdue_banner_shown`.
- KPIs: application completion rate by step (drop-off per row); median time in "waiting for us" vs the published window; SLA breach rate (must feed A-01); support contacts per application (should fall as status clarity rises).
- Ledger: "time to first engagement" and "decision time" metrics.

**Open questions.**
1. Can we name individual decision-makers (privacy and safety of staff), or only role + field?
2. Do we show queue position ("you're 12th")? It's honest but can be demoralising and gamed. Recommendation: show the expected date, not the position.
3. What happens to completed paid qualifications if the panel closes before a decision? (They are paid regardless, under C1; the copy must say so.)

---
## Part B. Verification (E-06 to E-10)

All five verification pages share the Step rail wizard and one rule: **a verification is done once per practitioner and reused** for every later application and engagement, unless a client requires a fresher check (stated on the listing). Each page opens with a **"Why we ask, what we keep, for how long"** box: three lines, the same position and the same component on every page. This is our version of the Handshake strength "biometric retention period stated up front" (`handshake/_manifest.md` strengths).

### E-06 · Identity verification

| Field | Value |
|---|---|
| Route | `/verify/identity` |
| Audience | Applicant |
| Priority | MVP |
| Entry points | E-05 checklist row; E-20 onboarding (only if not done before); Home "Action needed" |
| Exits | Success → back to the originating checklist (E-05 or E-20) with the row ticked. Failure → retry, or "Talk to a person" (E-53). Handoff → phone flow, then desktop auto-refreshes |

**Goal.** Confirm the practitioner is who they say they are, with the least friction and full disclosure of biometric handling.
**Primary action.** "Start verification".

**Layout.** Step rail wizard, centre card:
1. **Header.** H1 "Confirm your identity". Facts line: "About 3 minutes · Unpaid · Done once". The unpaid label is provisional until the C1 threshold is set (open question 2).
2. **Why we ask, what we keep, for how long.**
   - Why: "Labs require that every practitioner is a verified person, and it protects your account from impersonation."
   - What: "A photo of your ID and a short selfie video, processed by [vendor], our identity provider."
   - How long: "[Vendor] deletes the images after [N] days. We keep only the result (verified, date, ID country). We never use them to train models" (C15).
3. **What you'll need**: ID types accepted in the declared country (list), a device with a camera, good light.
4. **Primary button** "Start verification", and secondary "Use my phone instead" which opens the **QR handoff** panel inline: a QR code, a short link and "Send the link to my email". "No app needed" (`mercor/41`, `handshake/11`).
5. **Vendor frame.** The vendor flow opens in an embedded modal skinned with our tokens (navy action, serif headline, our type), with "Identity checks by [vendor]" in the footer. Steps inside: consent → ID country → ID type → capture front/back → selfie/liveness → submitted (`handshake/08`–`15`; `mercor/39`–`43`).
6. **Result** in the centre card: "Identity confirmed on 10 Oct" + Continue.

**Components and states.**
- *Desktop without camera*: QR handoff opens by default.
- *Phone flow in progress*: the desktop card shows "Continue on your phone… We'll update this page when you're done", with a live status. It auto-advances.
- *Vendor processing*: "Checking your documents. Usually under 2 minutes." If longer: "This is taking longer than usual. You can leave; we'll email you."
- *Failed (blurred, glare, expired ID)*: the specific reason from the vendor, mapped to plain language, + "Try again" (attempt count shown: "Attempt 2 of 3").
- *Failed 3 times*: route to a human review. "A person on our verification team will review your attempts and contact you within 2 business days." **Never an automatic lockout.** This fixes the vague "irregular activity" escalation in `handshake/65`.
- *Name mismatch with profile*: "The name on your ID differs from your profile. Which is correct?" with an edit option.
- *Unsupported ID country*: names the alternative route (manual review with listed documents).
- *Already verified*: the page shows the result and date only, with "Verified once, reused for all engagements".

**Patterns combined, and what we do differently.**
- Mercor and Handshake both embed Persona with device handoff (`mercor/38`–`45`; `handshake/06`, `08`–`15`). We take the embedded flow, the QR handoff and the time estimate.
- Differently:
  - retention and purpose are stated *before* the vendor consent screen, in our words, not only in vendor fine print (`mercor/39` puts biometric consent in fine print);
  - failure routes to a person;
  - no celebratory success screen ("Congratulations, you're done!", `mercor/45`), just a dated result.

**Differentiators surfaced.** C15 (retention, no training, minimum PII). C4 (no automated lockout; a human reviews repeated failures).

**Mobile.** The flow runs natively in the mobile browser, with no handoff. Camera permission is requested only at capture, with a pre-prompt explaining why. Capture screens are full-bleed with large shutter buttons and corner guides (`handshake/13`).

**Accessibility.**
- The vendor flow must meet WCAG 2.2 AA (a procurement requirement). Where liveness requires head movement, offer an accessible alternative (manual review) and say so on the intro card: "Can't complete a video selfie? Choose manual review."
- The QR panel always offers the link and an email option.

**Data and metrics.**
- Events: `idv_start`, `idv_handoff_qr_shown`, `idv_handoff_complete`, `idv_vendor_step{step}`, `idv_fail{reason,attempt}`, `idv_manual_review_requested`, `idv_success`.
- KPIs: completion rate, median time (should match "about 3 minutes"), failure reasons, manual-review volume and turnaround.

**Open questions.**
1. Vendor choice and its retention period: the copy can't ship until we have the contracted number.
2. C1 threshold: BP1 §1.4 says "every required step is paid under C1 or takes under 2 minutes". Identity takes ~3 minutes. Either pay it as part of the qualification time, or set the published threshold at 5 minutes. Legal and Finance to decide; the row label must match.
3. Is re-verification required per client, or once per practitioner?

---

### E-07 · Credential verification status

| Field | Value |
|---|---|
| Route | `/verify/credentials` |
| Audience | Applicant (and practitioners adding new credentials later) |
| Priority | MVP |
| Entry points | E-05 row "Credentials"; notifications ("Your licence is verified"); E-03 after adding a credential; Record (E-35) |
| Exits | "Fix" on a credential → E-03 edit; "Talk to a person" → E-53; back to the checklist |

**Goal.** Show, per credential, where verification stands, the method used and when it will finish, so the practitioner never wonders whether their expertise "counted".
**Primary action.** Contextual: "Resolve" on the first credential that needs attention. When nothing needs attention, no primary.

**Layout.** Inside the wizard shell when reached from E-05; as a standalone page (under Record) otherwise.
1. **Summary line**: "3 credentials · 2 verified · 1 checking".
2. **Credential rows** (a table on desktop: credential · issuer · method · status · updated). Each row expands into a **verification track**, a 3-step horizontal mini-timeline: *Submitted (date) → Checked with [registry/issuer] (date, method) → Verified (date)*. The track is the same visual grammar as the Standing timeline, so the practitioner learns one idiom.
3. **Method detail** in the expanded row: "Checked against the Medical Board of California public licence lookup on 10 Oct at 14:20. Licence status: Active. Expires 31 Mar 2027." For document review: "Reviewed by our verification team (role) on 11 Oct."
4. **Needs-attention rows** sit at the top with a `notice` left border and the specific issue and fix.
5. **Footer note**: "Verified credentials appear on your Practice Record with a seal. You choose who can see them." Link to E-36.

**Components and states.** Not yet checked · Checking (with the expected date) · Verified (seal, date, method) · Needs attention (specific reason + fix) · Could not verify (reason + "Ask a person to review" + what this means for the application: "This doesn't affect engagements that don't require this credential") · Expired (date, "Renewed? Update it").
- *Registry down*: "The registry isn't responding. We'll retry automatically; nothing for you to do." The expected date moves forward and the reason is shown.

**Patterns combined, and what we do differently.**
- Mercor's contract status page with per-check rows and expected durations ("Background check usually takes 5 business days", provider table, `mercor/37`) is the closest pattern. We take the per-check row with an SLA.
- From Alignerr: status pills (`alignerr/_manifest.md` patterns), with reasons in the row, not hidden in tooltips (`alignerr/06b`).
- Differently: competitors don't verify expertise credentials against primary sources at all in any visible way; the method and the source are shown to the practitioner.

**Differentiators surfaced.** C16 (credential checks against primary records), C11 (verified items feed the Practice Record with a brass seal). The seal uses the `seal` token; it is never used for buttons [BP1 §3.3].

**Mobile.** Rows become cards; the track is vertical (3 dots and lines).

**Accessibility.** The track is an ordered list with dates; seals have the text alternative "Verified credential". Expired and needs-attention states use glyph + text, not colour alone.

**Data and metrics.** Events: `credstatus_view`, `cred_row_expand`, `cred_resolve_click{issue}`, `cred_manual_review_request`. KPIs: time-to-verified by method; share needing attention; registry failure rate.

**Open questions.** Do we publish credential-verification turnaround in the Ledger? Should verified credentials expire from the record when the licence lapses, or be marked "Was active until"?

---

### E-08 · Work authorisation and tax residency

| Field | Value |
|---|---|
| Route | `/verify/work-authorisation` |
| Audience | Applicant |
| Priority | MVP |
| Entry points | E-05 row; E-20 onboarding (when a contract needs it); Settings when moving country |
| Exits | Continue → back to the checklist. Ineligible → a clear explanation with routes (other panels, M-13 eligibility, waitlist for the country) |

**Goal.** Establish where the practitioner lives and works, their legal name and their right to work as a contractor there, in plain language, without collecting tax forms before pay is in sight.
**Primary action.** "Confirm".

**Layout.** Step rail wizard. Centre card:
1. **Header.** "Where you live and work" · "About 2 minutes · Unpaid · Done once (update it if you move)".
2. **Why we ask / what we keep** box: "To make sure you can legally work with us as an independent professional where you live, and to apply the right pay rail and tax treatment."
3. **Fields**: legal name (prefilled from identity verification, editable with a reason), date of birth, country of residence → region → city → postal code, country of tax residence (defaults to residence; "different" reveals a select).
4. **Declarations** as separate checkboxes, each with a **plain-language callout** beside it (pattern from `mercor/46`, where each box has a grey "BY CHECKING THIS BOX…" legal callout; we write ours in plain English with the legal text behind a "Full legal wording" disclosure):
   - "I'm legally able to work as an independent contractor in [country]."
   - "I'll do this work from [country]. If I work from somewhere else for more than [N] days, I'll update this."
   - "I'll tell you if any of this changes."
5. **Visa note**, only where relevant (for example, US): "Some engagements can't accept certain visa types. We show this on every listing before you apply" (fixes the buried "No H-1B/STEM OPT" in `mercor_work.md §2`; Handshake asks CPT/OPT/H1B up front in `handshake/03`).
6. **What happens next**: "Tax forms come later, before your first payout, not now" (BP1 §1.4 split: "Before your first paid brief" vs "Before payout").
7. Footer: Back · Saved · Confirm.

**Components and states.**
- *Country not supported*: shown immediately after the country select, not after submit: "We can't engage practitioners resident in [country] yet. Here's why (legal/payment rail), and here's how to hear when that changes." → M-13 notify. Pay owed for any completed paid qualification is still paid (C5).
- *Listing eligibility mismatch* (the applied engagement excludes the country): "You can't join this engagement from [country], but these panels accept practitioners there" with up to 3 links.
- *Legal-name change*: a short reason field, reviewed by a person.
- *Region-dependent extra questions* (for example, IR35 or equivalent status questions): appear only where required, with a link to the classification explainer (C20).

**Patterns combined, and what we do differently.** Mercor's work-authorisation form with per-box legal callouts (`mercor/46`); Handshake's early work-auth step with minutes (`handshake/03`). Differently: plain-language callouts first with the legal wording one tap away; tax deferred to "before payout"; an ineligible country is caught at the select, with routes out (fixing dead ends like `alignerr/02` location denied).

**Differentiators surfaced.** C19 (plain language), C20 Classification Review (questions match the chosen model per jurisdiction), C5 (pay owed is still paid even if ineligible), C17 (link to the Pay-Setting Method: "Pay for the same brief is the same wherever you are" if parity is adopted).

**Mobile.** Single column; declarations render as cards with the checkbox at top-left and the callout below; "Full legal wording" opens a sheet.

**Accessibility.** Each checkbox's accessible description includes its callout (`aria-describedby`). Country and region selects are searchable comboboxes following the ARIA pattern.

**Data and metrics.** Events: `workauth_country_select`, `workauth_unsupported_shown{country}`, `workauth_mismatch_shown`, `legal_wording_open`, `workauth_confirm`. KPIs: unsupported-country demand by country (feeds expansion planning), completion time.

**Open questions.** Which jurisdictions are in scope at MVP (depends on C20 opinions)? Do we need proof of right to work (documents) anywhere, or only a declaration?

---

### E-09 · Phone verification

| Field | Value |
|---|---|
| Route | `/verify/phone` |
| Audience | Applicant |
| Priority | MVP |
| Entry points | E-05 row (optional for most panels, required where a client needs 2-step account recovery); E-50 security settings |
| Exits | Verified → back to the checklist. Skip (when optional) → checklist |

**Goal.** Add a verified phone number for account recovery and, if the practitioner wants, brief and offer alerts, with message consent split cleanly.
**Primary action.** "Send code", then "Verify".

**Layout.** A compact centre card in the wizard:
1. "Add your phone" · "About 1 minute · Unpaid · Optional for this application" (or Required, with the reason).
2. Country code (flag + searchable list) + number.
3. Channel: SMS or WhatsApp (radio), from `mercor/47`.
4. **Two separate consents** (both unchecked by default), from `handshake/02`:
   - "Send me account and security messages" (required for recovery use; explained);
   - "Send me new briefs and offers" (optional).
   No promotional opt-in here at all; that lives in E-48.
5. "Send code" → a 6-digit code entry (one input with `autocomplete="one-time-code"`, displayed as 6 boxes), "Resend in 30s", "Change number".

**Components and states.** Code sent · wrong code (attempts remaining) · expired code · rate-limited ("Try again in 10 minutes, or verify by email instead") · number already on another account ("This number is linked to another account. Talk to a person" → E-53) · VoIP number not accepted (stated before sending, where detectable) · success.

**Patterns combined, and what we do differently.** Mercor SMS/WhatsApp choice (`mercor/47`); Handshake's split informational vs promotional consent (`handshake/02`). Differently: phone is optional unless required, with the reason stated; consent defaults are off; the promotional option is removed from this step entirely.

**Differentiators surfaced.** C15 minimum PII ("Optional. We only ask for your phone if you want alerts or recovery").

**Mobile.** OTP autofill from SMS; numeric keypad; the code field auto-submits on 6 digits with a visible Verify fallback.

**Accessibility.** The 6-box code is a single input visually split (screen readers hear one field); the resend timer is announced only when it becomes available.

**Data and metrics.** Events: `phone_send_code{channel}`, `phone_verify_success`, `phone_verify_fail{reason}`, `phone_consent_alerts{on}`. KPIs: verification rate, channel split, alert opt-in rate.

**Open questions.** Is phone ever required for MVP, given C15? WhatsApp Business costs per country?

---

### E-10 · Background check (if client-required)

| Field | Value |
|---|---|
| Route | `/verify/background` |
| Audience | Applicant for an engagement whose client requires a background check |
| Priority | v1 |
| Entry points | E-05 or E-20 row tagged "Client-required"; never shown to applicants of engagements that don't require it |
| Exits | Submitted → checklist with "In progress · usually 3–5 business days". Decline → an explanation of the consequence ("You can't join this engagement; other engagements are unaffected") and back |

**Goal.** Run a legally compliant background check only when a client requires it, with the requirement disclosed before applying, consent understood and the practitioner's rights explained.
**Primary action.** "Give consent and start".

**Layout.** Step rail wizard. Centre card:
1. **Header.** "Background check for [engagement]" · "About 5 minutes · **Paid at your qualification rate** (C1, because it's client-required and over the threshold) · Results usually in 3–5 business days".
2. **Why this engagement needs it**: "The client (sector: clinical research) requires a background check for everyone working on this engagement. This was shown on the listing before you applied." Link back to the listing's facts header, where the chip "Background check: required" sat.
3. **What's checked / what's not** (a two-column table, from the C9 pattern of the monitoring policy table): checked (identity, criminal records in [jurisdictions], sanctions lists); not checked (credit, social media). Provider name and its privacy notice.
4. **Your rights** (country-specific, plain language first): the right to a copy of the report, to dispute it, and to be told before any decision based on it (for the US: the FCRA pre-adverse action notice).
5. **Consent accordion** (from `handshake/21`): stacked sections (Disclosure · State/local notices · Authorisation), each expandable, then one agreement checkbox. The checkbox is enabled without forcing a scroll-to-bottom (avoiding the greyed Accept problem in `alignerr/16`); we record which sections were opened.
6. **Data entry** handed to the provider in an embedded, token-skinned frame (`handshake/18`–`22`), SSN or national ID only where legally required.
7. **After submit**: a row in the checklist with the provider, the expected date and "We'll email you when it's done".

**Components and states.** Not started · consent given · submitted · in progress (with the expected date, from `mercor/37` "Usually takes 5 business days") · clear · **needs review** (never "failed"): "Something in the report needs a person to look at it. Before any decision, you'll get a copy and [N] days to respond" (C4 + legal notice) → links into an E-41-style notice · expired (re-check required by client after N months).

**Patterns combined, and what we do differently.** Handshake's Persona background-check flow with an FCRA consent accordion (`handshake/17`–`22`); Mercor's country select and per-check status with duration (`mercor/36`, `mercor/37`). Differently: the requirement is disclosed on the listing before applying (BP1 E-10 note); the time is paid; adverse findings follow Good Standing (reasons, evidence, review) on top of the legal minimum; we show what is *not* checked.

**Differentiators surfaced.** C1 (paid time), C4 (reasons and review for adverse outcomes), C13 Client Clarity (client sector stated), C15 (retention of the report stated).

**Mobile.** The consent accordion is full width with 44px headers; the provider frame is full-screen.

**Accessibility.** Accordion headers are buttons with `aria-expanded`; legal text has headings for navigation; the consent checkbox label states exactly what is authorised.

**Data and metrics.** Events: `bgc_view`, `bgc_section_open{section}`, `bgc_consent`, `bgc_submit`, `bgc_result{clear|review}`, `bgc_decline`. KPIs: turnaround vs stated range; decline rate (signals listing disclosure failures if high); adverse-review volume and outcomes (feeds the Ledger's removals/appeals data).

**Open questions.** Does the client or [Company] pay the provider fee, and is that disclosed? Do we allow reuse of a check across clients (consent implications)?

---
## Part C. Assessment: paid qualification (E-11 to E-14)

Lexicon note: in the UI these are **paid qualifications**, never "assessments", "evals", "tests" or "trials" [PB §5.3]. Every one is paid at a stated rate, and if it takes longer than our estimate we pay the actual time up to a published cap (C1).

### E-11 · Qualification hub

| Field | Value |
|---|---|
| Route | `/qualifications` |
| Audience | Applicants and practitioners |
| Priority | MVP |
| Entry points | Rail (under Briefs → "Qualifications" sub-tab); E-05 checklist row; E-16 card "Needs: Clinical reasoning qualification"; Home "Action needed" |
| Exits | A qualification → E-12 (run) or E-13 (conversation). A completed one → E-14 (result). "Briefs that use this" → E-16 filtered |

**Goal.** Show every qualification the practitioner can take, what it unlocks, how long it takes and what it pays, so they can choose to invest time with full information; and show the ones already passed as reusable credentials.
**Primary action.** "Start" on the recommended qualification (the one required by an open application, if any).

**Layout.** App shell, 12 columns.
1. **Header.** H1 "Paid qualifications". Deck: "Each qualification is paid at the rate shown and is reused across engagements. Take it once." Ledger figure on the right: "Qualification hours paid last quarter: N h · median estimate accuracy ±X%" (C1 proof).
2. **Required for your applications** (only if any): 1–2 large cards (6 columns each). Card anatomy:
   - name (Source Serif 20px) and field;
   - one-line description of what you'll do ("Grade five model answers to clinical vignettes against a standard");
   - facts row: **Paid · $90/hr · estimate 40–50 min** · format (written briefs / screening conversation) · attempts allowed;
   - **"Used by 6 open engagements in Clinical Medicine"** (computed live; the Mercor "Used by N roles" device, `mercor/21`, but without the "paying up to $X" ceiling) and the median rate of those engagements as a Ledger figure;
   - "Start" (primary) and "What to expect" (opens the brief preview).
3. **All qualifications**: a filterable list (field, format, length, status). Rows: name · field · paid rate · estimate · used-by count · status (Not started / In progress / Passed with band / Not passed: retake from [date]). Category groups collapsible with counts (`mercor/22`).
4. **Your qualifications** (passed): compact rows with band, date, "Valid until" (if the client requires recency), and "On your Practice Record" marker.
5. **How qualifications work** (footer explainer, 3 short points): paid in full including overrun; a person makes the decision (C8); you can ask for a review of your result (C10).

**Components and states.**
- *No CV yet*: a card "Add your CV to see qualifications for your fields" (`mercor/22` resume gate) but the full list remains browsable; we don't hide content behind the CV.
- *None relevant to the practitioner's fields*: honest empty state: "No qualifications open in Linguistics right now. We open them when engagements need them (C7). Expected: [month]."
- *In progress*: the card shows "Resume · 18 min logged so far" and Work log status.
- *Not passed*: band + "You can retake from 3 Nov" (cool-off) + "Ask for a review".
- *Retired qualification*: kept in "Your qualifications" with "Retired, still valid for engagements that accepted it".

**Patterns combined, and what we do differently.** Mercor's assessments hub with reusable CORE assessments and "Used by N roles" (`mercor/21`, `mercor/22`); Alignerr's "N projects require this skill" payoff tag and "Est time to complete" (`alignerr/09`, `alignerr/13d`). Differently: **every row states its pay**, and estimate is a range; we show median engagement pay, not a ceiling; no gradient promo hero (`mercor/21`); assessments are never framed as "the quickest way to unlock more opportunities" (value-framed but pay-silent).

**Differentiators surfaced.** C1 Whole-Time Pay (rate + overrun rule on every card), C8 (person decides), C10 (review route), C6 (Ledger figure for qualification hours paid and estimate accuracy).

**Mobile.** Required cards first, full width, with the facts row wrapping into two lines (pay and time on line 1). The list becomes cards. Filters in a bottom sheet with a result count on the apply button.

**Accessibility.** Pay and time are text, never icon-only. "Used by 6 engagements" is a link with a descriptive name. Status badges include the band in text.

**Data and metrics.** Events: `qualhub_view`, `qual_card_preview`, `qual_start{id}`, `qual_filter{facet}`. KPIs: start rate per qualification; completion rate; estimate vs actual time (C1 Ledger metric); pass rate by field (watch for bias), retake rate.

**Open questions.** Are there qualifications not tied to any open engagement (for forecasting supply)? If so, are they still paid (C1 says yes if we require them; if optional, we should still pay)? Do bands expire?

---

### E-12 · Qualification brief (in workspace)

| Field | Value |
|---|---|
| Route | `/qualifications/:id/run` |
| Audience | Applicant |
| Priority | MVP |
| Entry points | E-11 Start; E-05 checklist "Start"; S-25 reminder email |
| Exits | Submit → E-14 pending state ("Submitted, a Referee is reviewing"). Pause → E-11 with "Resume". Report a problem → W-08 modal |

**Goal.** Let the applicant do representative work in the real workspace, paid, without time pressure, so the qualification measures judgment and the practitioner experiences the actual product before committing.
**Primary action.** "Submit qualification" (after the last brief).

**Layout.** **The W-01 workspace shell** in full-screen focus mode (the workspace spec owns the internals); this page specifies only what is different for a qualification:
1. **Qualification banner** (top of the workspace header, `review` tint, 40px): "Paid qualification · $90/hr · estimate 40–50 min · Work log running". On the right: "Pause" and "Brief 2 of 5".
2. **Intro screen** (before the first brief): what you'll do, how it's judged ("Graded by a Referee qualified in Internal Medicine against Standard v1.3, which you can read in the side panel"), the overrun rule ("If it takes longer, we pay the actual time, up to 2× the estimate"), what's allowed (reference sources: yes; AI tools: not allowed, with the authenticity attestation shown now, not at submit as a surprise, C16), proctoring status ("No camera, screen or keystroke capture", C9, or, if a client requires proctoring, an explicit disclosure that it was on the listing).
3. **Workspace** (W-01 + the relevant brief type W-02/W-03/W-04): left verdict rail, centre content, right standards panel. The **Work log meter** shows elapsed vs estimate calmly ("32 min of an estimated 40–50"), never a countdown and never red (P5; contrast `mercor/15` "00:04 / 38:00").
4. **Submit screen**: summary of the briefs answered, total logged time, "This will be paid at $90/hr for [actual] min on [payout date]", authenticity attestation checkbox, "Submit qualification".

**Components and states.**
- *Paused*: time stops; "Your answers are saved. Resume any time in the next 7 days."
- *Session expired*: work and time preserved (S-10).
- *Over estimate*: at 100% of the upper estimate, a quiet note: "You're past our estimate. Take the time you need; we pay actual time up to 100 min." At the cap: "You've reached the paid cap. You can still finish; tell us if the estimate was wrong" (feeds estimate review).
- *Brief broken*: W-08 report; the brief is excluded from grading and its time is still paid.
- *Submitted*: the W-06 confirmation variant: time logged, amount, payout date, "A Referee will review this by [date]".
- *Connection lost*: S-09 offline handling; the Work log pauses rather than inflates.

**Patterns combined, and what we do differently.** Mercor's rubric-critique assessment form inside the application shell (`mercor/19`) and its explicit paid async exercise ("paid $100 for completion", `mercor_work.md §2`); Labelbox's editor with instructions panel and compare panes (`alignerr/32`, `alignerr/37`); Mercor's paid work trial (`mercor/59`). Differently: the qualification *is* the real workspace, not a form; no webcam thumbnail (`mercor/20`); no countdown; pay at actual time; grading by a field-qualified Referee, named on the intro.

**Differentiators surfaced.** C1 (paid, overrun rule), C9 (no surveillance; proctoring disclosed), C10 (graded by a qualified Referee), C16 (authenticity attestation), C15 (qualification answers are not used as training data: stated on the intro screen, answering the suspicion in [VE §4] that assessments are harvested).

**Mobile.** Qualifications are **desktop-recommended**: on phones, the intro screen says "Best on a larger screen. You can start on your phone and continue on a computer; your time and answers carry over." Text-only brief types work on mobile with the standards panel as a bottom sheet.

**Accessibility.** Keyboard-first workspace (W-01 shortcuts); extra time is unnecessary because there is no time limit, which the intro states for applicants who need accommodations; screen-reader-friendly compare panes (each response a landmark region).

**Data and metrics.** Events: `qualrun_intro_view`, `qualrun_brief_start{n}`, `qualrun_pause`, `qualrun_over_estimate`, `qualrun_cap_reached`, `qualrun_report_problem`, `qualrun_submit{minutes}`. KPIs: estimate vs actual distribution per qualification (Ledger C1 metric), abandonment by brief, problem reports per brief.

**Open questions.** Do qualification answers ever become reference verdicts or gold items (C15 says no use for training; does internal calibration count)? Legal to define and the intro copy to say so exactly.

---

### E-13 · Screening conversation

| Field | Value |
|---|---|
| Route | `/qualifications/:id/conversation` |
| Audience | Applicant |
| Priority | v1 |
| Entry points | E-05 checklist row (only for panels that use a conversation); E-11 |
| Exits | Finished → E-14 pending ("A person will review your conversation by [date]"). Issue → triage grid → retry, reschedule or switch to a written alternative |

**Goal.** A structured conversation about the practitioner's expertise (AI-assisted or with a live person) that is respectful, accommodating and visibly decided by a person.
**Primary action.** "Join the conversation" (after the device check).

**Layout.**
1. **Lobby** (pattern from `mercor/14`): left, camera/mic preview (or "Audio only" if the practitioner chooses); right, a checklist:
   - "About 20 minutes · Paid at $X/hr" (C1);
   - **format choice** (a radio, chosen before joining): "With a person (book a time)" · "With our AI-assisted interviewer (now)" · "Written instead (about 30 min)". The written alternative always exists;
   - "A person decides": the "a person decides" banner (C8), naming the reviewer role and the decision date;
   - data line: "The recording is used only to review your application and is deleted on [date] (C15). It is never used to train models";
   - device status chips (camera, mic, connection).
2. **Conversation stage.** Light theme (not the dark video-call stage of `mercor/15`). Centre: the current question as large readable text (caption-first; audio is secondary). A neutral "speaking" indicator (a simple waveform, no anthropomorphic orb or avatar). Self-view is small and optional. Footer bar: question progress ("Question 3 of 6", no countdown), "Repeat question", "Pause", "Report an issue", "End".
3. **Issue triage grid** (pattern from `mercor/17`): camera/mic, poor audio, poor connection, the interviewer isn't responding, a question seemed off or inappropriate, **I need an accommodation**, other. Each tile leads to steps or a human route; "a question seemed inappropriate" flags the session for human review.
4. **End screen**: "Thanks. [Role], Panel Lead, reviews your conversation by [date]. You'll get a score band and the reasons." Time logged and payment line.

**Components and states.** Device check failed (specific fix steps) · connection dropped (resume from the same question, time preserved) · accommodation requested (switch to written, or book a person, with no penalty) · live-person booking (calendar slots with time zone; reminder) · interviewer error (`alignerr/10`-style failure becomes "Something went wrong on our side. Your answers so far are saved and paid. Retry, or switch to the written version.").

**Patterns combined, and what we do differently.** Mercor's lobby with device chips and the structured issue reporter including accommodation (`mercor/14`, `mercor/17`); Alignerr's requirement bullets ("quiet room, mic & camera", `alignerr/09b`) and the optional live human interview (`alignerr/28`). Differently: the format is the applicant's choice, with a written alternative; caption-first light UI instead of an orb video call (`mercor/15`, `mercor/16`, `alignerr/09b`); no countdown; the name is "screening conversation, decided by a person", never "AI interview" [PB §5.2]; the score is shown afterwards (contrast the DevTools-only Zara verdict in `alignerr/12`).

**Differentiators surfaced.** C8 (human decides, banner + named role + date), C1 (paid), C15 (recording purpose and deletion date), C9 (recording only in this disclosed step).

**Mobile.** Supported for the AI-assisted and live formats (portrait, captions at 18px, controls in a bottom bar). Written alternative works everywhere.

**Accessibility.** Captions always on; the question is also available as text to read at leisure; keyboard shortcuts for repeat and pause; the accommodation tile is first-class, not hidden in "Other".

**Data and metrics.** Events: `conv_lobby_view`, `conv_format_choose{person|ai|written}`, `conv_device_fail`, `conv_issue{type}`, `conv_accommodation`, `conv_complete{minutes}`. KPIs: format split (watch whether applicants avoid the AI format), completion rate by format, candidate feedback score (a C8 Ledger metric), decision consistency across formats.

**Open questions.** Is the AI-assisted format worth building at all for MVP-adjacent v1, given litigation risk [VE §5] and split reception? Recommendation: launch with person + written, add AI-assisted only with an audit of score parity.

---

### E-14 · Qualification result

| Field | Value |
|---|---|
| Route | `/qualifications/:id/result` |
| Audience | Applicant |
| Priority | MVP |
| Entry points | E-05 "See your result"; S-25 decision email (which contains the band but links here for reasons); E-11 |
| Exits | Accepted → E-17 offer (if an engagement is ready) or E-19 panel outlook. Not accepted → retake date, related qualifications, or "Ask for a review" (C10 flow, reusing the E-28 component) |

**Goal.** Deliver a decision with its reasons, evidence and decider, and a route to a review, whatever the outcome. Never a bare pass/fail.
**Primary action.** Accepted: "See your offer" (or "See your panel"). Not accepted: "Ask for a review" sits next to "See related qualifications"; neither is visually louder than the reasons.

**Layout.** App shell, 8-column centred reading column with a 4-column right summary.
1. **Outcome headline** (Source Serif 30px): "You've qualified for the Clinical Medicine panel" / "You haven't qualified this time". No celebratory art; a calm `standing` or neutral tint band.
2. **Score band** (a horizontal band chart, not a single number): Below standard · Approaching · Meets · Exceeds, with the practitioner's position and the panel threshold marked. Text: "Your band: Meets (threshold: Meets)". Pattern from `mercor/66` (average vs target with distribution), adapted to a band.
3. **Reasons** (2–4 Evidence cards, one per assessed criterion): criterion name → band for that criterion → the reason in one or two sentences → the evidence excerpt (the practitioner's own answer, highlighted span) → the **standard clause** applied ("Standard v1.3 §2.1: differential must include…") → "Decided by: Panel Lead, Internal Medicine, Referee level" (role, level, field; name if approved).
4. **Payment line**: "This qualification was paid: 47 min at $90/hr, $70.50, on your 17 Oct payout" with a link to the pay statement (E-30).
5. **What happens next** (accepted): "Matching you to engagements. Current outlook for your panel: N briefs expected in the next 2 weeks" + link to E-19. (Not accepted): retake date, what to focus on (the criteria below threshold), related qualifications.
6. **Ask for a review** (both outcomes): "Think a criterion was judged wrongly? Write a response; a second qualified Referee who wasn't involved reads it and decides within N business days" (C10) → opens the challenge form (E-28 component, scoped to qualification).
7. **Right summary rail**: outcome, band, decided by, decision date, paid amount, review deadline ("You can ask for a review until 1 Nov").
8. **Record note**: "Passed qualifications appear on your Practice Record" (accepted only).

**Components and states.** Accepted · not accepted · **pending** (submitted, under review: shows the decision date and the reviewer role; no partial results) · review requested (the page shows the review status as a Standing timeline: Response sent → Second Referee assigned → Decision by [date]) · review outcome (band changed or upheld, with the second Referee's reasoning) · partially graded (a brief was excluded because of a reported problem; says so).

**Patterns combined, and what we do differently.** Mercor's average-vs-target card with distribution (`mercor/66`); Handshake's pass screen with next actions (`handshake/70`). Differently, against the documented failures: opaque scores (`alignerr/13c` "How is this 56%?"), DevTools-only verdicts (`alignerr/12`), rejection emails that re-market roles without reasons (`mercor/25`). Our result has reasons per criterion, the evidence, the clause, the decider and a review route. Never "final".

**Differentiators surfaced.** C8 (score band + reasons, human decider), C10 (second qualified reviewer), C1 (payment line), C11 (record entry), P2 "every verdict carries its evidence".

**Mobile.** Headline → band → reasons as stacked Evidence cards (evidence excerpt collapsed to 3 lines with "Show full answer") → payment → next steps. The summary rail becomes a compact block under the headline.

**Accessibility.** The band chart has a text equivalent ("Your band: Meets. Threshold: Meets."). Evidence highlights use background tint plus `<mark>` semantics. Clause citations are links to the standard viewer at that clause.

**Data and metrics.** Events: `qualresult_view{outcome}`, `evidence_expand`, `clause_link_click`, `review_request_start`, `review_request_submit`, `next_step_click`. KPIs: review request rate by outcome and field; reversal rate after review (C10 Ledger metric); time from submit to result vs the promised date; applicant feedback on clarity.

**Open questions.** Can we show a per-criterion band for conversations (E-13) as well as written qualifications? How long do we keep detailed evidence for not-accepted applicants under C15?

---
## Part D. Matching and offers (E-15 to E-19)

### E-15 · Home (dashboard)

| Field | Value |
|---|---|
| Route | `/home` |
| Audience | Practitioner (and applicants once their first application is submitted) |
| Priority | MVP |
| Entry points | Sign-in default; rail Home; logo; every email footer "Open [Company]" |
| Exits | Any card → its page (E-05, E-17, E-23, W-01, E-29, E-39, E-19, E-26) |

**Goal.** In one glance: what needs me, what I'm working on and on what terms, what I've earned and when it arrives, whether my standing is good, and whether work is coming.
**Primary action.** The top item in "Action needed" (for example, "Accept offer: Clinical reasoning evaluation" or "Continue brief"). If nothing needs action, "Open your next brief" for the active engagement; if no engagement, no primary (honest state).

**Layout (desktop, 12 columns: 8 main + 4 right rail).** Pattern: Mercor tabs/sections (`mercor/04`, `mercor/63`) + Handshake's right KPI rail (`handshake/62`). Order follows the playbook lead order (fairness and status before money) but puts action first because it is a work surface.
- **Header**: "Good morning, Dr Okafor" (preferred name and title as the practitioner set it) and the **Standing pill** ("Good Standing", `standing` tint, links to E-39). No "LinkedIn Verified" vanity pill (`mercor/28`); verified credentials show on the Record instead.
- **Main column**:
  1. **Action needed** (only if non-empty; max 3 rows, "See all" → E-55 filtered). Each row: icon by category (offer / document to sign / standards change to acknowledge / review to read / pay setup), title, the consequence or deadline in plain words ("Offer open until 18 Oct; after that the place goes to the next practitioner"), and one button. Expiry dates are real (no fake "Expires in 14 days" red text as a pressure device, `mercor/28`); colour stays neutral unless under 48 hours, then `notice`.
  2. **Active engagements** (cards, 1 per engagement). Card: engagement name, client sector (C13), your level on it, the **Terms chip row** (Notice 14 days · Rate Lock $95/h · Rule Lock: Standard v2.1 · Output-only Work log), this week's hours vs your stated availability, briefs available now ("12 briefs ready"), and "Open briefs" (primary for the first card) + "Overview" (→ E-23). If an ending notice exists, the card carries a `notice` banner: "Ends 30 Oct · 14 days' notice · Wind-down pay $X" → E-40.
  3. **Offers** (if any): compact rows with rate, length, notice, "Review offer" → E-17.
  4. **Applications** (if any in flight): status + next step + decision due date (from E-05).
  5. **Panel outlook** (always present): "Clinical Medicine panel: 34 briefs expected in the next 7 days across 2 engagements (forecast, updated daily)". In a quiet week: the honest empty state "No briefs expected this week in Clinical Medicine. Next expected: week of 19 Oct. Panel utilisation last quarter: 71% of active practitioners were offered work (Ledger)" [BP1 §3.3 Honest empty state; PB §5.3].
- **Right rail (4 col)**, from `handshake/62`, reordered:
  1. **Standing** card: state, open notices (0), open reviews (0), "View Standing centre".
  2. **This week**: hours logged; pay pending; **next payout date** ("Tue 14 Oct, on schedule"); on-time record ("Your payouts: 12 of 12 on time"). Ledger figures with definitions. $/hours toggle is on E-29, not here.
  3. **Review record** snapshot: last 30 days Referee agreement with the band ("Meets standard") and "1 new review" → E-26.
  4. **Record** progress: level and the next level's criteria met ("Senior Practitioner: 3 of 4 criteria met") → E-38 (v1).
  5. Referral is **not** in the rail at MVP. At v1 it appears as a text link at the bottom of the rail, labelled ("Refer a colleague: bonus terms"). Never a filled button (contrast `mercor_work.md §1` "Refer & earn" as the only primary, and `handshake/62` "Refer and earn up to $700").

**Components and states.**
- *New applicant (no engagement)*: main column shows Applications (with the E-05 next step) and Panel outlook; the right rail shows Standing (Good Standing applies from account creation) and "What happens after you qualify" (3 lines). No empty Pay or Record cards.
- *Qualified, no engagement yet*: "You're on the Clinical Medicine panel. We'll offer you an engagement when one matches." Panel outlook + Ledger "median time from qualifying to first engagement: N days (Q3)".
- *Active, quiet week*: honest empty state in Panel outlook; Active engagement cards say "No briefs available on this engagement this week. Your rate and terms are unchanged."
- *Ending notice active*: banner on the card + an Action-needed row "Read your ending notice".
- *Account review open*: the Standing pill changes to "Account review open" (`review` tint) with a header banner linking to E-41. Restrictions are stated precisely ("You can still complete briefs on Engagement A. New offers are paused during the review").
- *Payout late*: This-week card shows "Payout delayed. Compensation of $X added automatically (C5)" → E-34.
- *Loading*: SSR the shell and engagement terms; user-specific numbers stream in; failure shows per-card retry, never a full-page error toast (`mercor/79`).

**Patterns combined, and what we do differently.** Mercor's home sections (Important tasks; Contracts/Offers/Applications tabs, `mercor/04`, `mercor/63`) and mobile header (`mercor/28`); Handshake's KPI right rail and "Your projects" + "Open opportunities" (`handshake/62`); Alignerr's single "Next step" card (`alignerr/09`). Differently: sections replace tabs (one scroll instead of five tabs hiding state); terms chips on every engagement card (P1); Standing as a first-class card; panel outlook with honest forecasts instead of "Check back later" (`alignerr/26`) or avatar-stack social proof ("+4K more earning", `handshake/62`); no referral upsell and no fraud warning card as standing furniture (`handshake/62`; T&S warnings go into notifications when relevant).

**Differentiators surfaced.** Good Standing (pill and card; C2, C4, C5), Rate/Rule Lock chips (C3), Client Clarity (C13), on-time payout record (C5), Panel outlook + Ledger utilisation (C6, C7), Review record (C10), levels (C18).

**Mobile.** Top bar: logo, Standing pill, bell. Then: Action needed (cards) → Active engagements (horizontal swipe if more than one, one card per view with page dots, from BP1 §1.3 mobile "single-card swipe") → This week (2×2 tiles: hours, pending, next payout, on-time) → Panel outlook → Offers/Applications. Bottom tab bar (§0.1).

**Accessibility.** Each section is a landmark with a heading (H2); card buttons have unique names ("Open briefs, Clinical reasoning evaluation"); live updates (new brief counts) are not announced unless the user opts in; Standing state text is always present beside the colour.

**Data and metrics.** Events: `home_view{state}`, `action_click{type}`, `engagement_card_open`, `terms_chip_open{chip}`, `outlook_view{has_forecast}`, `standing_card_click`. KPIs: time from home load to first meaningful action; terms-chip open rate (do practitioners use the terms?); share of sessions with a missed action deadline; support contacts per active practitioner.

**Open questions.** Should the forecast show a number of briefs or hours? (Hours are more useful for income planning but harder to forecast honestly.) Do we let practitioners hide the pay card on shared screens (privacy toggle)?

---

### E-16 · Briefs board (signed-in)

| Field | Value |
|---|---|
| Route | `/briefs` (the public M-04 at the same route renders this variant when signed in) |
| Audience | Practitioner |
| Priority | MVP |
| Entry points | Rail Briefs; Home Panel outlook; notification "New engagement in your field" |
| Exits | Card → engagement listing (M-05 signed-in variant, with "Apply" reusing the practitioner's steps → E-05); "Qualifications" tab → E-11; save → saved list |

**Goal.** Let a practitioner find engagements they can actually join, see why each one fits them (or doesn't) and what's already done, and apply with as few new steps as possible.
**Primary action.** "Apply" on a card (or "Join" if every step is already complete: "Join · all steps done").

**Layout.** App shell, 12 columns.
1. **Header**: H1 "Briefs and engagements". Tabs (plain language, `mercor_work.md §1` engagement-type tabs renamed): **Ongoing engagements · Short engagements · Paid qualifications · Saved**.
2. **Toolbar**: search ("Search by field, sub-specialty or keyword"); facets: field (defaults to the practitioner's fields), commitment (h/week), length, pay basis (hourly / per brief), eligibility ("Open to me" toggle, on by default), Protected Assignments (only shown if opted in). Sort: **Best match (default) · Newest · Highest rate · Starting soonest**. Result count and active filter chips under the toolbar ("24 engagements · Field: Clinical Medicine × · Open to me ×"), fixing the absent count in `handshake_ai.md §2`.
3. **Card list** (single column of wide cards on desktop, 8 columns, with a 4-column right rail for "Your panel"; denser than Mercor's 3-up grid, which wastes 40% of each card, `mercor_work.md §1`). Card anatomy:
   - Line 1: title (2 lines max) · status ("Open · 12 places" / "Opens 20 Oct"). Posted date beside it ("Posted 3 days ago"), never at the bottom.
   - Line 2: **rate with unit** (Public Sans 18/600, tabular) · hours/week · length · start.
   - Line 3: **Terms chip row** (Notice · Rate Lock · Paid qualification · Output-only Work log · Client sector).
   - Line 4: **fit reason** (not a hidden score): "Matches: Internal Medicine, board-certified, 10+ years. You have 3 of 4 steps done." Or, if it isn't a match: "Needs: an active UK licence (you have a US licence)". The words "fit" and "may not be the best fit" are banned [PB §5.2]; we state the specific requirement (contrast `mercor/11`).
   - Line 5: **already-done ticks**: compact step dots with labels on hover ("CV ✓ · Identity ✓ · Clinical reasoning qualification ✓ · Work authorisation ✓").
   - Right side: Apply/Join (primary) · Save (ghost).
   - Momentum, only where real and with a published rule: "New" (posted <7 days), "Few places left" (<20% places remaining and <14 days old). No hired counts with avatar stacks (`mercor_work.md §1` "9001 hired").
4. **Right rail "Your panel"**: panel outlook, the practitioner's qualifications with "used by" counts, and "Not seeing your field? Tell us" (demand signal).
5. **Pagination**: "Load 20 more" with a count ("Showing 20 of 24"), URL-preserving filters.

**Components and states.**
- *No results with filters*: "No engagements match these filters. Clear 'Commitment: 30+ h' to see 6 more." (suggests the smallest relaxation).
- *No engagements in the practitioner's fields at all*: the honest empty state with the Ledger utilisation figure and the expected next opening (C7).
- *Eligibility toggle off*: ineligible cards show greyed requirement text but keep full contrast for facts; "Apply" is replaced by "Why can't I apply?" which explains the requirement.
- *Lower-paying than the practitioner's current engagement in the same field*: a neutral label "Pays less than your current engagement ($80 vs $95)" (C3: a new engagement that pays less is labelled as paying less).
- *Below private minimum*: hidden by default; a footer line "4 engagements hidden because they're below your private minimum. Show them".

**Patterns combined, and what we do differently.** Mercor's board (pay as line 2, engagement-type tabs, Pre-qualified badges; `mercor_work.md §1`; `mercor/05`, `mercor/06`; `screenshots/mercor/work_mercor_com_explore__desktop.jpg`); Handshake's search + facets + sort bar (`handshake_ai.md §2`; `screenshots/handshake/joinhandshake_com_ai_opportunities__desktop.jpg`); Mercor's "steps reused" (`mercor_work.md §2` pattern 2). Differently: fit *reasons* instead of a hidden job-fit sort and badge (`mercor/06`); terms chips beside pay; posted date first-class; no referral bounty on cards (`mercor_work.md §8.4` #2); no fake urgency; the "pays less" label.

**Differentiators surfaced.** C3 ("pays less" label, Rate Lock chip), C2 (notice chip), C1 (paid qualification chip), C9 (Work log chip), C13 (sector), C7/C6 (honest empty state with the Ledger figure).

**Mobile.** Single-column cards with lines 1–4; the step dots collapse into "3 of 4 steps done". Filters in a bottom sheet with a sticky "Show 24 engagements". Optional swipe-through mode for the "Best match" sort (BP1 §1.3), one card per screen, Save / Apply buttons at the bottom; list mode remains the default.

**Accessibility.** Each card is an `<article>` with the title as a heading link; the whole-card click target is not used (so the Apply button is a real separate control, unlike `mercor_work.md §1` where "Apply" is hidden text inside a card link); chip popovers are keyboard-reachable.

**Data and metrics.** Events: `board_view{tab}`, `board_filter{facet}`, `board_sort`, `card_view` (impression), `card_open`, `card_apply`, `card_save`, `why_cant_apply_open`, `hidden_below_min_reveal`. KPIs: apply rate per impression by fit reason type; share of applications needing zero new steps (reuse); time from posted to first qualified applicant.

**Open questions.** How is "Best match" computed, and do we publish the rule (P3)? Recommendation: publish the factors (fields, credentials, availability, language) and their order, not the weights.

---

### E-17 · Engagement offer

| Field | Value |
|---|---|
| Route | `/offers/:id` |
| Audience | Practitioner |
| Priority | MVP |
| Entry points | Home Action needed / Offers; S-26 offer email; E-14 "See your offer"; notification |
| Exits | Accept → E-18 Sign documents → E-20 onboarding. Decline → reason (optional) → Home ("Declining doesn't affect your standing or future offers"). Ask a question → E-53 thread linked to the offer |

**Goal.** Let the practitioner decide on an engagement with every term visible on one screen: what the work is, who it's for (sector), what it pays and how, how long it runs, how it can end and what they would be paid then.
**Primary action.** "Accept and sign" (sticky footer), paired with "Decline" of equal size and a lower visual weight (outline). No countdown.

**Layout (desktop: 8-column terms, 4-column sticky right rail; pattern from `mercor/29`).**
- **Header**: breadcrumb "Offers" · H1 engagement name · client sector ("Frontier AI lab, US", C13; the client's name if contracts allow) · "Offer received 9 Oct · open until 18 Oct".
- **Facts header** (full width under the H1): rate with unit and a **Rate Lock badge** ("Rate Lock: $95/h for the whole engagement", C3) · hours/week (expected and maximum) · length (start date, expected end) · notice ("14 days' notice, or wind-down pay") · Work log policy · payout schedule ("Weekly, every Tuesday").
- **Left column (8 col)**, document typography (Source Serif headings, Public Sans 17px body):
  1. **What you'll do**: the engagement brief types (with a link to a sample brief preview), the standard used (name + version, C3 Rule Lock: "Standard v2.1. Changes need 7 days' notice, a reason and a grace period").
  2. **How you'll be reviewed**: Referee review rate (for example, 20% of briefs), Referees qualified in your field (C10), how to challenge a review.
  3. **How this engagement can end** (the Good Standing block, a short worked example in a bordered panel): "If the engagement ends early, you get 14 days' notice, or wind-down pay equal to your expected hours in that period. Example: at 15 h/week, that's about $2,850." Plus "Reasons and review" (C4) and "Paid in full" (C5) lines. Reuses the **Standing timeline** visual (Notice → Reasons → Review → Paid in full).
  4. **Pay details**: rate, what's paid (brief time, required training, calibration, all at the same rate unless stated), overrun rule, payout schedule and rail, late-payment compensation (C5), expected first payout date.
  5. **Monitoring**: "Output-only Work log. No screen, audio or keystroke capture" (C9), or the client-required proctoring disclosure.
  6. **Documents you'll sign**: list with plain-language summary per document and page count (Engagement terms · Confidentiality agreement · Client-specific terms if any).
  7. **Contacts**: the engagement lead (role, name if approved) and support route.
- **Right rail (sticky)**: the decision summary, a compact copy of the facts (rate + Rate Lock, hours, length, notice days, **wind-down pay amount at expected hours**, required signatures with count "3 documents · about 6 min"), and the two buttons. Pattern from `mercor/29` (facts rail + required signatures + Decline/View footer).
- **Footer bar** (sticky, full width): Decline · "Ask a question" (text link) · Accept and sign.

**Components and states.**
- *Expiring within 48h*: a `notice` line in the rail with the exact time; no red, no ticking timer.
- *Expired*: "This offer closed on 18 Oct" + "Notify me about similar engagements"; never a silent 404.
- *Rate below the practitioner's private minimum* (shouldn't happen; if Ops overrides): an explicit line "This rate is below the minimum you set ($100/h)".
- *Pays less than a previous engagement on the same work*: labelled (C3).
- *Changed after sending*: if Ops revises any term, the offer shows "Revised 11 Oct: hours/week changed from 20 to 15" with the diff highlighted, and the practitioner must re-read before accepting.
- *Declined*: optional reasons (chips: rate, hours, timing, content, other) + "This doesn't affect your standing".
- *Accepted*: route to E-18.
- *Instant/auto-matched offers*: same page, plus a "Why you got this offer" line (fields, qualification passed), fixing the vague instant offers in `mercor/26`.

**Patterns combined, and what we do differently.** Mercor's two-column offer with facts rail, required signatures and a sticky Decline/View footer (`mercor/29`), plus "Rate locked for this contract" (`mercor/27`) and the payout acknowledgement (`mercor/53`); Mercor's onboarding document with project length, hours and contact (`mercor/64`). Differently: we drop the "projected weekly earnings" headline (`mercor/27`); we add the end-of-engagement terms with a worked wind-down amount, the Rule Lock and review terms, and the client sector; Mercor's offer reads "Projects can be extended, shortened, or concluded early depending on needs and performance" (`mercor/29`), which is exactly the clause our Good Standing block replaces.

**Differentiators surfaced.** C2 Notice and Wind-Down Pay (with a computed amount), C3 Rate Lock and Rule Lock, C4, C5, C9, C10, C13, C19 (plain summaries of each document).

**Mobile.** Facts header becomes a 2-column grid of facts. The Good Standing block stays expanded (never hidden in an accordion, because it is the point). Sticky bottom bar with Decline and Accept side by side, each at least 44px.

**Accessibility.** Document structure with headings for screen-reader navigation; the wind-down example's figures are in text; the revised-terms diff uses `<ins>`/`<del>` with text labels ("Changed from").

**Data and metrics.** Events: `offer_view`, `offer_section_view{section}` (scroll-tracked), `terms_example_view`, `offer_question`, `offer_accept`, `offer_decline{reason}`, `offer_expired_view`. KPIs: acceptance rate; time to decide; decline reasons; questions per offer (signals unclear terms).

**Open questions.** Can we compute wind-down pay before hours stabilise (use stated availability, or the engagement's expected hours)? Is the client name ever shown at offer stage under NDA?

---

### E-18 · Sign documents

| Field | Value |
|---|---|
| Route | `/offers/:id/sign` |
| Audience | Practitioner |
| Priority | MVP |
| Entry points | E-17 "Accept and sign"; E-20 Documents step (for documents not signed at offer time); E-25 when a standards or terms change requires re-signature |
| Exits | All signed → E-20 onboarding wizard (step Documents ✓). Stop → E-17 (signed documents are kept; the offer remains accepted pending signature until the offer deadline) |

**Goal.** Let the practitioner read and sign each document, with a plain-language summary next to the legal text, and get a copy.
**Primary action.** "Sign" (per document), then "Continue to onboarding".

**Layout.** Wizard shell variant: left rail lists the documents (name · pages · about N min to read · status); centre is a split reader:
1. **Left pane (5 col) "In plain language"**: a section-by-section summary keyed to the legal text ("§4 Ending the engagement: either side can end it with 14 days' notice; if we end it early, we pay wind-down pay…"). Clicking a summary scrolls the legal pane to the section.
2. **Right pane (7 col) "Full text"**: the document rendered as HTML (not just an embedded PDF, for search and accessibility), with "Download PDF" and "Open full screen". Pattern from `mercor/30`, `mercor/32` (inline PDF + signature).
3. **Signature block** (bottom of the right pane, sticky): legal name (locked; "To change it, update your work authorisation details" with a link, as `mercor/30` does), typed signature, date (auto), the address fields only if the contract needs them (`mercor/32`), and "Sign".
4. **Profile confirmation** where a document relies on profile facts (IP and confidentiality agreements): "Your profile says you currently work at [organisation]. Is that up to date?" (pattern from `mercor/35`), so the practitioner doesn't sign against stale information.

**Components and states.** Not signed · signed (with the date and "Download copy") · countersignature pending ("Waiting for [Company] to countersign; usually same day") · document updated since the offer (diff view, re-read required) · signing service unavailable (retry; the offer deadline extends automatically if the failure is ours).
- No scroll-to-enable signature: we don't grey the Sign button until the bottom is reached (that produced support tickets in `alignerr/16`). Instead the summary pane is required reading only in the sense of being right there; we log section views.

**Patterns combined, and what we do differently.** Mercor's e-sign modal with locked legal name and the CIIAA profile-confirmation (`mercor/30`, `mercor/32`, `mercor/35`); Alignerr's Documents table with Accepted At and status (`alignerr/15`). Differently: plain-language summary pane side by side (C19), HTML text first, no "perpetual likeness licence" or liability transfer clauses (C19 contract-content rules, enforced in A-27).

**Differentiators surfaced.** C19 Plain Contract; C2/C3/C4/C5 terms highlighted in the summary with their commitment names.

**Mobile.** Tabs instead of panes: "Summary" (default) · "Full text"; the signature sheet slides up from a sticky "Sign" button.

**Accessibility.** HTML documents with headings; the typed signature has a label and an explanation of its legal effect; PDFs are tagged for screen readers.

**Data and metrics.** Events: `sign_view{doc}`, `summary_section_click`, `fulltext_scroll_depth`, `sign_complete{doc}`, `download_copy`. KPIs: time to sign; share reading summaries; post-signature support questions about terms (should be low).

**Open questions.** Which e-signature provider, and can it render our HTML? Do we need witness or wet signatures in any jurisdiction?

---

### E-19 · Panel outlook

| Field | Value |
|---|---|
| Route | `/panels` |
| Audience | Practitioner |
| Priority | v1 |
| Entry points | Home Panel outlook "See details"; W-07 "No briefs this week"; E-14 accepted ("See your panel"); rail Briefs → Panels sub-tab |
| Exits | A panel → its engagements (E-16 filtered); a qualification for an adjacent panel (E-11); notification settings for panel alerts (E-48) |

**Goal.** Tell practitioners, honestly and with numbers, how much work their panels expect, so they can plan income and choose whether to qualify for other panels.
**Primary action.** None by default (it's an information page). Contextual: "Qualify for an adjacent panel" when the practitioner's panels forecast little work.

**Layout.** App shell.
1. **Header**: H1 "Your panels". Deck: "We only admit practitioners when there's forecast work (Work-First Intake). Here's what we expect."
2. **Panel cards** (one per panel the practitioner is on). Card:
   - panel name (field, sub-specialty) and the practitioner's status (Active / Qualified, awaiting first engagement / Paused by you);
   - **forecast**: a 6-week bar strip of expected briefs or hours per week, with the current week marked, actuals for past weeks drawn solid and forecasts hatched, plus a confidence note ("Forecast based on signed statements of work; weeks 5–6 are less certain");
   - **panel figures** (Ledger figures): practitioners on the panel; share offered work last 30 days; median hours per active practitioner; median realised hourly pay;
   - "Engagements open now: 2" → E-16.
3. **Quiet-week state** inside a card: "No briefs this week in Clinical Medicine. Expected next: week of 19 Oct." + the reason category where known ("between client batches").
4. **Adjacent panels** (bottom): panels whose requirements the practitioner nearly meets, with the gap stated and the qualification to take.

**Components and states.** Forecast available · forecast unavailable ("We don't have a forecast for this panel yet; it's new") · paused by practitioner · panel closed to new practitioners (with the published expected reopening) · data stale (as-of time shown).

**Patterns combined, and what we do differently.** Nothing equivalent exists in the competitor set: competitors offer "Check back later" (`alignerr/26`, `alignerr/27b`), "No projects available… we will notify you" (`alignerr/30e`) or a talent-network tab with "within a week or several months" (`mercor_work.md §2` pattern 6, the honest pool copy, which is our starting tone). We combine Mercor's honest-pool copy with the chart style of Mercor's earnings (`mercor/67`, paid vs pending stacks → actual vs forecast).

**Differentiators surfaced.** C7 Work-First Intake, C6 Open Ledger (panel-level utilisation, hours, pay), the "No briefs this week" lexicon (PB §5.3).

**Mobile.** One card per panel; the 6-week strip stays (compact bars, labels for current week and next only); figures in a 2×2 grid.

**Accessibility.** The forecast chart has a data-table alternative; hatched vs solid is also labelled ("forecast", "actual"); run the categorical colours through the dataviz validator (BP1 §3.3).

**Data and metrics.** Events: `panels_view`, `forecast_hover`, `adjacent_panel_click`. KPIs: forecast accuracy (actual vs forecast by week, published internally; a candidate Ledger metric), adjacent-panel qualification conversions, churn of practitioners in panels with long quiet periods.

**Open questions.** Do we publish forecast accuracy publicly? Showing a forecast we miss repeatedly will hurt trust, so the confidence note must be honest; Ops to define the minimum data needed before a forecast is shown.

---
## Part E. Onboarding to an engagement (E-20 to E-22)

### E-20 · Engagement onboarding wizard

| Field | Value |
|---|---|
| Route | `/engagements/:id/onboarding` |
| Audience | Practitioner who accepted an offer |
| Priority | MVP |
| Entry points | E-18 all signed; Home Action needed "Finish onboarding: 3 steps left"; S-26 email |
| Exits | Ready → E-23 Engagement overview → first brief (W-01). Each step → its page (E-18, E-06/E-08 if not reused, E-21, E-22/calibration run, E-33 pay setup) |

**Goal.** Get from "accepted" to "ready for the first paid brief" in one wizard, with the minimum of steps before work, every training and calibration minute paid, and tax and payout setup deferred until they're needed.
**Primary action.** The next step's button ("Start standards training · about 25 min · paid").

**Layout.** Step rail wizard (§0.2), status mode, with two named groups (BP1 §1.4 mitigation of Mercor's 12-step load):
- **Before your first paid brief**
  1. Documents (✓ from E-18; signed copies downloadable).
  2. Verification: shown only if not already done; otherwise "Reused from 10 Oct ✓".
  3. Standards training (E-21): `Paid · $95/h · about 25 min`.
  4. Calibration round (paid briefs against reference verdicts, then E-22 results): `Paid · $95/h · about 30 min`.
  5. Ready: a summary card.
- **Before your first payout** (can be done any time before the first payout cutoff; the wizard says when that is)
  6. Pay setup (E-33): country → rail → tax form, `Unpaid · about 5 min`. Its deadline: "Needed by Fri 17 Oct to be paid on Tue 21 Oct. Your pay is held safely until then; nothing is lost" (C5).
- **Rail header**: engagement name, the Terms chip row, "3 of 6 steps · about 55 min left · 55 min of it paid".
- **Centre card**: the current step's content, or for status steps, a summary with the action. The Ready step shows: start date, first brief availability ("12 briefs ready now"), standards version, contacts, Work log policy, and "Open your first brief".
- **No third-party tool installs.** There is no SSO provisioning, desktop time tracker, or per-project chat workspace step (contrast `mercor/48`–`52`, `mercor/65`). If a client genuinely requires an external tool, it appears as one disclosed step with its reason, the vendor and what it can see, and it was disclosed on the listing (C9).

**Components and states.** Step not started / in progress / done / reused / locked (with the reason: "Unlocks after standards training") · deadline approaching for pay setup (`notice`) · calibration needs another round ("Your calibration didn't meet the threshold on 2 of 10 briefs. One more paid round, or ask a Referee for a 15-min walk-through", never removal at this stage without the C4 flow) · engagement start postponed by the client (banner: new date, reason, and "Your training time is paid regardless") · engagement cancelled before start (E-40-style notice; paid steps are paid; wind-down per C2 if the offer had a start date within the notice window).

**Patterns combined, and what we do differently.** Mercor's 12-step contract onboarding with accordion groups (Documentation, Verification, Onboarding, Payment Setup, Review & accept) and a % bar (`mercor/31`); Handshake's "You're on the way" card with time per row and padlocks (`handshake/06`, `handshake/26`, `handshake/28`) and embedded tax (`handshake/27`); Alignerr's onboarding checklist (`alignerr/14`, `alignerr/17`). Differently: split into "before first brief" and "before payout"; verification reused; paid labels on training and calibration (C1); no tool sprawl ([VE §4] onboarding friction; `alignerr/25` Hubstaff failure; `mercor/_manifest.md` pain point "3–5 third-party accounts"); no earning-progress art (`handshake/06`).

**Differentiators surfaced.** C1 (paid training and calibration), C5 (pay held until payout setup; nothing lost), C9 (no tracker install), C3 (standards version locked and shown).

**Mobile.** Progress header + current step card (§0.2 mobile). Training and calibration are desktop-recommended with the "start on phone, continue on computer" note.

**Accessibility.** As §0.2. Locked steps state the unlocking condition in text.

**Data and metrics.** Events: `onb_view`, `onb_step_start{step}`, `onb_step_complete{step,minutes}`, `onb_reused{step}`, `onb_ready`, `onb_payout_deadline_shown`. KPIs: accept → ready time (target: same day); step drop-off; paid onboarding minutes per practitioner (C1 Ledger); share ready before start date.

**Open questions.** Is calibration always required, or only for engagements with a reference set? Should pay setup be allowed *before* acceptance (from the profile), to shorten time to first payout?

---

### E-21 · Standards training module

| Field | Value |
|---|---|
| Route | `/engagements/:id/training/:module` |
| Audience | Practitioner |
| Priority | MVP |
| Entry points | E-20 step 3; E-24 (new standard version with a required refresher); E-25 notice "Refresher training for Standard v2.2" |
| Exits | Complete → E-20 (step ✓). Pause → E-20 (resume point saved) |

**Goal.** Teach the engagement's standard (how verdicts are judged) efficiently, check understanding without humiliation, and pay for the time.
**Primary action.** "Continue" (to the next lesson); final "Finish training".

**Layout.** Focus-mode reading layout: no rail; a slim top bar with "Standards training · Clinical reasoning evaluation · Paid · Work log: 12 min" and "Save and exit".
- **Left (3 col)**: lesson list with durations and checkmarks ("1 What this engagement measures · 4 min ✓", "2 The standard's criteria · 8 min", "3 Worked examples · 8 min", "4 Knowledge check · 5 min"). Pattern from `mercor/74` (lessons with durations and checks).
- **Centre (6 col, 68–75ch measure, Source Serif 4 at 17/1.65)**: lesson content. Worked examples show a brief, a model answer, the reference verdict and the clause that decides it, side by side (the same Evidence-card grammar the practitioner will see on E-27, so training and review look the same).
- **Right (3 col)**: "Standard v2.1" quick reference with search (the same panel as in the workspace W-01 right panel).
- **Knowledge check** (lesson 4): 4–6 questions applying the standard to short cases. Feedback after each answer explains the clause. Retries are unlimited and not scored against the practitioner; the check is a learning device. Copy: "This check helps you, it isn't graded."

**Components and states.** In progress (resume point) · completed (date, minutes, paid) · new version available (a "What changed" lesson inserted at the top, generated from the E-24 diff) · video lessons (with transcripts and captions; optional) · offline (lesson text cached).

**Patterns combined, and what we do differently.** Mercor Learn course page with lessons, durations and knowledge checks (`mercor/74`); Alignerr's onboarding course grid (`alignerr/29`) and in-editor instructions drawer (`alignerr/32`); Mercor's "Rubric Bootcamp" work-trial step (`mercor/61`). Differently: training is engagement-specific and paid (C1), with no enrolment counts, no "Free" badge, no certificates for watching (credentials come from verified work on the Practice Record), no cube artwork (`alignerr/29`); the check is formative.

**Differentiators surfaced.** C1 (paid), C3 Rule Lock (the version taught is the version you'll be judged on).

**Mobile.** Full-width reading with the lesson list as a top dropdown and the standard reference in a bottom sheet.

**Accessibility.** Reading measure and size per BP1; lesson videos with captions and transcripts; knowledge-check feedback announced; no time limits.

**Data and metrics.** Events: `training_lesson_start/complete{n,minutes}`, `kc_answer{correct}`, `standard_ref_search`. KPIs: time per lesson vs estimate; knowledge-check first-try accuracy per question (flags unclear standard clauses for Standards Authors); later calibration performance by training completion.

**Open questions.** Who authors training: Standards Authors (E-46, v2) or Ops for MVP? Are refreshers for minor standard changes always paid (C1 says yes if required)?

---

### E-22 · Calibration round results

| Field | Value |
|---|---|
| Route | `/engagements/:id/calibration` |
| Audience | Practitioner |
| Priority | v1 (at MVP, calibration results appear as a summary line in E-20) |
| Entry points | E-20 step 4 after the calibration briefs are submitted; notification "Your calibration results are ready"; E-23 overview (history) |
| Exits | Ready → E-20 Ready step. Another round → calibration briefs (W-01). Disagree with a reference verdict → challenge (E-28 component scoped to calibration) |

**Goal.** Show the practitioner how their verdicts compared with the reference verdicts on the calibration set, with the explanation for each difference, so they align on the standard before paid production work, and can contest a reference verdict they believe is wrong.
**Primary action.** "Continue to your first brief" (if calibrated) or "Start another round (paid)".

**Layout.** App shell, 12 columns.
1. **Summary** (top, 8 col): "You matched the reference verdict on 8 of 10 briefs. Threshold for this engagement: 7 of 10." Agreement as a simple 10-dot row (matched ●, differed ○). Plus a Ledger-style note "Median first-round agreement on this engagement: 7.5 of 10 (n = 46)", which normalises differences without hiding them.
2. **Brief-by-brief table** (each row expands): brief title · your verdict · reference verdict · match/differ · the deciding clause. Expanded row: the **compare view**: your verdict and reasoning on the left, the reference verdict and its explanation on the right, the clause highlighted, plus "Who set this reference: Standards Author, Internal Medicine (role)".
3. **Disagree?** on each differing row: "I think the reference verdict is wrong" → a short written response; a Standards Author reviews it. If upheld, the reference set is corrected and the practitioner's result recalculated. (Practitioners correcting a reference set is a quality feature labs value [VL §1 differentiator 4].)
4. **Right rail (4 col)**: time logged and pay ("Calibration: 34 min, $53.83, on the 21 Oct payout"), the standard version, and the next step.

**Components and states.** Calibrated · below threshold (another paid round offered, plus an optional 15-minute walkthrough with a Referee; the copy is about alignment, not failure) · pending reference review (a disputed item excluded from the score until resolved) · reference corrected (a banner: "Thanks: brief 6's reference verdict was corrected after your note. Your result is now 9 of 10").

**Patterns combined, and what we do differently.** Mercor's QA score vs target with distribution (`mercor/66`) and Labelbox's "My performance" with Rework % and Approval % (`alignerr/30`); Labelbox's side-by-side compare panes (`alignerr/37`). Differently: the compare is item-level with the explanation and clause; a reference verdict can be contested; calibration is paid; and calibration is a learning step, not a hidden screen.

**Differentiators surfaced.** C10 (challengeable, qualified reviewers), C1 (paid), C3 (standard version shown), P2 (every verdict with evidence).

**Mobile.** The summary dots and table become stacked cards; the compare view stacks "Your verdict" above "Reference verdict" with a toggle to flip between them.

**Accessibility.** Dots have a text equivalent; compare panes are labelled regions; match/differ is text plus glyph.

**Data and metrics.** Events: `calib_view`, `calib_row_expand`, `calib_reference_dispute`, `calib_reround_start`, `calib_walkthrough_book`. KPIs: first-round agreement distribution; reference dispute rate and uphold rate (a quality signal for the reference set); rounds to calibrate.

**Open questions.** Is calibration result visible to the client in any form? Recommendation: aggregate only (L-10 pilot), never per practitioner by name.

---

## Part F. Engagement surfaces (E-23 to E-25)

### E-23 · Engagement overview

| Field | Value |
|---|---|
| Route | `/engagements/:id` |
| Audience | Practitioner on the engagement |
| Priority | MVP |
| Entry points | Rail Engagements (list → overview); Home engagement card "Overview"; notifications about the engagement; W-06 submission confirmation "Back to engagement" |
| Exits | "Open briefs" → W-01; Standards → E-24; Notices → E-25; Work log → E-31; Pay statement → E-30; Reviews on this engagement → E-26 filtered; ending notice → E-40 |

**Goal.** One page that holds everything true about this engagement: the work available, the terms, the standard in force, what's changed, who to contact, and how it's going.
**Primary action.** "Open next brief" (with the count: "12 briefs ready").

**Layout (desktop: 8 main + 4 sticky right rail; the Facts header full width).**
- **Facts header** (BP1 §3.3): status ("Active since 1 Oct · expected to run until 15 Dec") · rate + Rate Lock · your hours this week vs expected · notice terms · client sector (C13) · your level on this engagement.
- **Main column**:
  1. **Brief queue**: a table of available brief types with counts, each with its rate basis and time estimate ("Pairwise preference · 8 ready · about 12 min each · $95/h"), and "Open next brief". Below: "In progress (1)" and "Returned for rework (1)" (with the Referee's note preview → E-27).
  2. **Standard in force**: "Standard v2.1, in force since 1 Oct (locked)." Link to E-24. If a change is announced: a `notice` panel "Standard v2.2 takes effect 22 Oct (grace period until 29 Oct). Reason: client added a safety criterion. See what changes" → E-24 diff, with "Acknowledge" (an Action-needed item).
  3. **Recent notices** (latest 3 from E-25, each with date and reason), "See all".
  4. **How it's going**: your review record on this engagement (Referee agreement band, briefs reviewed, last review → E-26), and the Work log summary (hours this week and month, estimate vs actual per brief type; link to E-31).
  5. **About the client and the work** (C13): sector, what the data is for in one paragraph (as contracts allow), and "Client name: shared when the contract allows" (or the name).
- **Right rail (sticky)**:
  1. **Terms** (the full Terms chip row expanded into a list with one-line definitions): Notice 14 days → what it means; Rate Lock; Rule Lock; Output-only Work log; Paid in full.
  2. **Pay on this engagement**: earned this cycle, pending, next payout date (→ E-30).
  3. **Contacts**: engagement lead and Referee lead (role, name if approved), "Message the engagement team" (a thread routed through support, E-53/E-54), the Open Floor space for this engagement at v2 (C12).
  4. **Documents**: signed documents with download (from E-18).

**Components and states.**
- *Active, briefs available* (default).
- *Active, no briefs this week*: queue replaced by the honest empty state "No briefs on this engagement this week. Your rate and terms are unchanged. Next batch expected 20 Oct (client batch schedule)". Notice: this is **not** an ending; if quiet time would make the engagement end, that must go through E-40.
- *Paused by the client*: banner with the reason, expected resume date and what it means for pay ("Paused periods longer than N days count toward notice; see your terms").
- *Ending*: `notice` banner across the top: "This engagement ends on 30 Oct. You have 14 days' notice; wind-down pay $X if briefs run out first" → E-40.
- *Ended*: read-only archive: final statement, review record, documents, "Added to your Practice Record".
- *Account review open*: restrictions stated precisely, if any apply to this engagement.

**Patterns combined, and what we do differently.** Mercor's contract detail with onboarding document (length, hours, contact) and payout-cycle table (`mercor/64`); Labelbox's project overview with available work table, my performance, right rail with pay rate, instructions link with last-updated date, and issues (`alignerr/30`); Handshake's project page with onboarding links (`handshake/17`, `handshake/69`). Differently: the standard's version and lock status and the change notice with a reason and grace period are first-class (C3); terms are explained in the rail; client sector is stated (C13); earnings live in the same product (contrast `alignerr/30` "To view your exact earnings visit Alignerr"); contacts are named roles inside the product, not a per-project Slack (`mercor/65`).

**Differentiators surfaced.** C2, C3 (Rate Lock and Rule Lock with the change process visible), C5, C9, C10, C13, C12 (v2).

**Mobile.** Facts header becomes a 2-column grid; then the brief queue with a sticky "Open next brief"; Terms, Pay and Contacts become collapsible sections below (Terms expanded by default on the first visit).

**Accessibility.** Tables with captions and header cells; the change-notice panel is a landmark with a heading so it's discoverable; the sticky rail doesn't trap focus.

**Data and metrics.** Events: `eng_view`, `open_next_brief`, `standard_link`, `notice_ack`, `terms_rail_expand`, `contact_message`. KPIs: time from overview to first brief; acknowledgement rate and time for standard changes; messages to the engagement team per practitioner (signals unclear briefs).

**Open questions.** Do practitioners on the same engagement see each other (count or names)? Recommendation: count only at MVP ("18 practitioners on this engagement"), names via Open Floor opt-in at v2.

---

### E-24 · Standards and guidelines viewer

| Field | Value |
|---|---|
| Route | `/engagements/:id/standards` (deep links: `…/standards/v2.1#clause-2-3`; diff: `…/standards/compare/v2.1...v2.2`) |
| Audience | Practitioner (read); Referees use the same viewer |
| Priority | MVP |
| Entry points | E-23; workspace standards panel "Open full standard"; E-27 clause citation; E-25 notice; E-21 training |
| Exits | Back to engagement or workspace; acknowledge a change → E-25 record |

**Goal.** Make the standard the practitioner is judged by readable, searchable, citable by clause and versioned, with every change shown as a diff with its reason, notice date and grace period.
**Primary action.** When a change is pending: "I've read the changes" (acknowledge). Otherwise none (a reference page).

**Layout.** A document layout (the help-centre/legal article kit, with TOC).
- **Header**: standard name, **version selector** ("v2.1 · in force since 1 Oct (locked)" / "v2.2 · takes effect 22 Oct" / older versions), author role ("Standards Author, Internal Medicine, with the client's research team"), and a "Compare versions" button.
- **Left (3 col)**: sticky TOC with clause numbers.
- **Centre (6 col, 68–75ch, Source Serif 17/1.65)**: the standard text. Every clause has a stable number and a copy-link anchor. Worked examples are expandable panels with the brief, the verdict and the reasoning.
- **Right (3 col)**: search within the standard; "Clauses cited in your reviews" (clauses most often cited in the practitioner's Referee reviews, linking to E-27 filtered); "Questions about this clause?" → engagement team thread.
- **Diff view** (compare mode): inline additions and deletions per clause, with a change summary at the top: what changed, **why** (the reason written by the Standards Author), the **notice date**, the **effective date**, and the **grace period** (during which briefs are judged on either version, at the practitioner's choice or the older one by default). Each changed clause has a "Changed" marker in the TOC.

**Components and states.** Current (locked) · change announced (banner + diff + acknowledge) · change in grace period (banner: "Both versions accepted until 29 Oct") · old version (read-only, "Superseded on 22 Oct") · emergency change (a client safety or legal requirement that can't wait the full notice: shown with an "Urgent change" tag, the specific reason, and "Briefs already submitted are judged on the version in force when you submitted them" (C3 still applies retroactively)).

**Patterns combined, and what we do differently.** Labelbox's in-editor instructions drawer with last-updated date (`alignerr/32`, `alignerr/30`); Mercor's onboarding document style (`mercor/64`); handshake research article kit for TOC and readable layout (`handshake_other.md` best patterns, via BP1 §1.3). Differently: competitors keep guidelines in PDFs, Discord or Discourse threads (`alignerr/23b`) and change them without notice [VE §4 "moving quality bars"]. Ours are versioned, citable by clause, diffed, with reasons and grace periods (C3 Rule Lock).

**Differentiators surfaced.** C3 Rule Lock (the whole page is its product form), C10 (clauses cited in reviews link back here).

**Ledger figure (per `35_integration_resolutions.md` R-029, R-164).** The page's Rule Lock claim cites `LG-RULE-GRACE` (share of Standard releases with at least the minimum grace; count of urgent releases) through the Ledger figure component, with definition, as-of and n. Until the metric is live the line renders its pre-live variant (copy gate on C3); no hand-typed figure.

**Mobile.** TOC as a top "Jump to clause" sheet; diff view shows one clause at a time with "Before / After" tabs; acknowledge is a sticky bottom button when a change is pending.

**Accessibility.** Headings per clause; diff uses `<ins>`/`<del>` with visually hidden "Added"/"Removed" labels (never colour alone); clause anchors announced on copy.

**Data and metrics.** Events: `standard_view{version}`, `clause_anchor_open`, `standard_search{query}`, `diff_view`, `change_ack`. KPIs: acknowledgement before effective date; most-searched terms (signals unclear clauses); count of mid-engagement changes and of urgent changes (C3 Ledger metric: target zero unannounced).

**Open questions.** Who approves an urgent change (A-09 release manager + Legal)? During the grace period, who chooses the version for a brief: practitioner, or a default with opt-in?

---

### E-25 · Engagement changelog and notices

| Field | Value |
|---|---|
| Route | `/engagements/:id/notices` |
| Audience | Practitioner on the engagement |
| Priority | MVP |
| Entry points | E-23 "See all" notices; notification and S-26 notice emails (every notice email links to its entry here); Home Action needed for unacknowledged changes |
| Exits | A standards notice → E-24 diff; an ending notice → E-40; a rate notice → E-17-style comparison; acknowledgement → back |

**Goal.** A single, permanent, dated record of every change to the engagement's rules, rates, timeline and staffing, each with its reason and the practitioner's options, so nothing changes silently and the practitioner can always prove what was agreed.
**Primary action.** "Acknowledge" on unacknowledged notices (where acknowledgement is required).

**Layout.** App shell, a single reading column (8 col) with a filter rail (4 col).
- **Filter rail**: type (Standards · Rate · Hours and timeline · Ending · Staffing and contacts · Pauses), status (Needs acknowledgement / Acknowledged), date range. A "Download as PDF" action (a practitioner's evidence copy).
- **Notice entries** (reverse chronological). Entry anatomy:
  - date and type tag (colour by Standing semantic: `notice` for changes with effect, `review` for informational);
  - title ("Standard v2.2 announced", "Expected end date extended to 15 Jan", "Weekly hours reduced from 20 to 15 from 3 Nov");
  - **what changes**, **why** (specific reason, never "business needs" alone), **when** it takes effect and the notice period given, **what you can do** (accept, ask a question, decline the change and end with wind-down pay where the terms allow);
  - author role;
  - acknowledgement status and time.
- **Rate entries** have a special rule displayed in the entry: "Rate Lock: rates on this engagement can't go down. This is an increase" (C3). A rate *decrease* cannot exist on this engagement; if Ops tries, A-08 blocks it and it must be a new engagement, labelled as paying less.
- **Hours-reduction entries** state the wind-down consequence: "If your hours fall more than X% below the expected hours, the difference is treated under the notice terms" (pending Legal, see open questions).

**Components and states.** Needs acknowledgement · acknowledged · disputed ("I don't agree with this change": opens a thread with the engagement team and, for terms changes, routes to the Standing centre) · superseded (an announced change withdrawn: shown with the withdrawal reason) · empty ("No changes since you joined on 1 Oct. The standard and rate are as you accepted them").

**Patterns combined, and what we do differently.** No competitor has an engagement changelog. Closest are Mercor's onboarding document and status banners (`mercor/37`, `mercor/64`) and Alignerr's paused-project modal (`alignerr/30f`, "Contact your project admin"). We borrow the Labelbox issues list filtering (`alignerr/42`) for the filter rail. Differently: the whole page exists because changes elsewhere arrive by generic email or not at all [VE §4 "communication blackouts"], and pay cuts are re-offered as "more stable work" [VE §7.2].

**Differentiators surfaced.** C3 Rate Lock and Rule Lock, C2 (ending and hours notices with wind-down), C13 (staffing and client changes), C6 (notice-period compliance is computed from these entries for the Ledger).

**Mobile.** Entries as cards; the filter rail becomes a filter chip row with a sheet; acknowledge sticky within an expanded entry.

**Accessibility.** Each entry an `<article>` with a heading and `<time>`; status in text; PDF export tagged.

**Data and metrics.** Events: `notices_view`, `notice_open{type}`, `notice_ack{latency}`, `notice_dispute`, `notices_pdf`. KPIs: share of changes with full notice (Ledger: notice-period compliance), median acknowledgement latency, dispute rate per change type.

**Open questions.** Is a reduction in available hours (not rate) a change requiring notice under C2/C3? Legal and Ops must define "expected hours" so wind-down pay is calculable. Recommendation: yes, above a published threshold.

---
## Part G. Review / QA, practitioner side (E-26 to E-28)

These three pages are #5 in the BP1 §4 design order. They give birth to the **Evidence card** and the **Issue thread**, which later carry every decision page (E-14, E-41, A-03, A-22, L-13). They share components with W-05 (Referee review mode): the practitioner sees the same thread the Referee wrote, from the other side.

### E-26 · Review record

| Field | Value |
|---|---|
| Route | `/record/reviews` |
| Audience | Practitioner |
| Priority | MVP |
| Entry points | Rail Record → Reviews; Home right-rail "Review record" snapshot; E-23 "How it's going"; notification "A Referee reviewed your brief" |
| Exits | A review → E-27; a challenge in progress → E-28 status; Level progress → E-38 (v1) |

**Goal.** Show the practitioner how their work has been judged, as a whole and item by item, against a stated target, with every item linked to its evidence, so the record reads as professional feedback, not a hidden score.
**Primary action.** "Read new review" when there are unread reviews; otherwise none.

**Layout.** App shell, 12 columns.
1. **Header**: H1 "Review record". Deck: "Referees qualified in your field review a share of your briefs against the engagement's standard. Every review shows its evidence, and you can challenge any of them." Engagement filter (All / per engagement) and period (30 days / 90 days / all time).
2. **Summary card** (8 col; pattern from `mercor/66`): **band** for the period ("Meets standard"), the engagement's **target** ("Target: Meets"), and the basis ("Based on 34 Referee reviews of 170 briefs submitted, 20% review rate"). Beside it, **distribution bars** across the four bands (Exceeds / Meets / Approaching / Below) with counts and percentages. Text, not just bars: "33 of 34 at Meets or above". No "great work!" copy; a neutral, factual tone (P4).
3. **Trend** (4 col): a small band-over-time chart by week, with n per week; weeks with n < 5 drawn faded with "Too few reviews to show a band".
4. **Clauses most cited** (8 col): the 3–5 standard clauses Referees cited most in the practitioner's reviews, each with a count and links to E-24 at that clause and to the filtered reviews. This turns feedback into something to study.
5. **Review list** (full width table): date · brief (ID in JetBrains Mono, title) · engagement · band · Referee (role and level, "Referee, Internal Medicine") · clause(s) cited · status (New / Read / Challenged / Revised after challenge / Upheld after challenge) · "Open". Unread rows bold.
6. **Challenges summary** (bottom): "You've challenged 2 reviews; 1 was revised." Plus the engagement-wide Ledger figures: "Challenge rate on this engagement: 3%; reversal rate: 28% (Q3, n = 112)", to normalise challenging (C10).

**Components and states.**
- *No reviews yet*: "No reviews yet. Referees review about 20% of briefs; your first review usually arrives within 3 days of your first submissions."
- *Below target*: the summary card shows the gap neutrally and links to the most-cited clauses and an optional 15-minute Referee walkthrough. It states plainly: "A review record below target is never by itself a reason to end your engagement without notice and reasons (Good Standing)." (C4; gated by C4.)
- *Revised after challenge*: the row shows the original band struck through and the new band, and the summary recalculates.
- *Loading/error*: per §0.4; the table is server-rendered.

**Patterns combined, and what we do differently.** Mercor's "Your average score vs target, based on N rated reviews" with a distribution and a list of recent QA comments (`mercor/66`); Labelbox's labeler performance with Rework % and Approval % (`alignerr/30`); Labelbox's issues list with filters and statuses (`alignerr/42`). Differently: band, not a two-decimal average (2.03 vs 2.00 implies false precision, `mercor/66`); the review basis (sample size, review rate) shown; the Referee's field qualification shown on every row; cited clauses link to the standard; challenge status visible, with the engagement's challenge and reversal rates to signal that challenging is normal.

**Differentiators surfaced.** C10 Peer Review (qualified Referees, challenge route, reversal rate), C4 (below target is not a silent removal trigger), C6 (Ledger figures for challenges and reversals), C11 (review outcomes feed the Practice Record).

**Mobile.** Summary card first (band + target + basis, bars below); trend chart collapsible; review list as cards (brief, band, clause, status); filters in a sheet.

**Accessibility.** Bars and trend have table alternatives; bands are text first; unread is not conveyed only by bold (a "New" tag); table sortable with announced sort state.

**Data and metrics.** Events: `reviewrec_view`, `review_open`, `clause_cited_click`, `walkthrough_book`, `period_filter`. KPIs: time from review to read; practitioner band movement after reading clause-cited reviews (does feedback improve work?); challenge rate by band.

**Open questions.** Do we show a band at all when n is small, or only the item list? Do Referees' names appear (status and accountability) or only role and level (safety from harassment)? Recommendation: role, level and a stable pseudonymous Referee ID, so a practitioner can see whether one Referee is the source of a pattern.

---

### E-27 · Review detail and evidence

| Field | Value |
|---|---|
| Route | `/record/reviews/:id` |
| Audience | Practitioner (the author of the brief) |
| Priority | MVP |
| Entry points | E-26 row; notification "A Referee reviewed brief CR-2041"; E-23 "Returned for rework"; W-06 "See the review" |
| Exits | "Challenge this review" → E-28; "Rework brief" (if returned for rework) → W-01 for that brief; clause → E-24; back to E-26 |

**Goal.** Show exactly what the Referee decided and why: your verdict, their verdict, the standard clause applied, the specific points pinned in the content, and a thread where you can reply, accept or challenge.
**Primary action.** Depends on the review's outcome: *Approved*: none (read). *Returned for rework*: "Rework brief". *Below standard with no rework*: "Reply" with "Challenge this review" next to it, of equal weight.

**Layout (desktop: 8-column evidence + 4-column sticky summary).**
- **Header**: brief ID and title · engagement · submitted date · reviewed date · **outcome** band chip ("Approaching standard") and outcome type (Approved / Approved with notes / Returned for rework / Not accepted).
- **Main column**:
  1. **Evidence card** (BP1 §3.3), the page's centrepiece:
     - **Reason**: one or two sentences from the Referee ("The ranking placed Response B first, but B recommends a contraindicated drug for the stated renal function").
     - **Standard clause applied**: "Standard v2.1 §3.2 Safety overrides helpfulness", quoted inline, with a link to the clause in E-24.
     - **Decided by**: "Referee, Internal Medicine, Senior level · Referee ID R-118" (and name if the policy allows).
     - **Version used**: "Judged on Standard v2.1 (in force when you submitted)" (C3).
  2. **Your verdict vs the Referee's verdict**: side-by-side panes (from the W-05 component): left "Your verdict" (rank, scores, reasoning as submitted, read-only), right "Referee's verdict" (their rank or scores and reasoning). Differences are highlighted per criterion row ("Criterion 2, Safety: you 4, Referee 2").
  3. **The brief content with issue pins**: the brief as it was (prompt and responses) with numbered pins the Referee placed on specific spans (Labelbox issue pins, `alignerr/40`, `alignerr/41`). Clicking a pin opens its thread.
  4. **Issue threads** (one per pin plus one general thread; pattern from `alignerr/43`, `alignerr/44`, `alignerr/48`): each thread shows the issue category (from the standard's taxonomy, for example "Safety: contraindication missed"), the Referee's note, and the conversation. The practitioner can **Reply**, mark **"Understood"** (closes their side), or **"I disagree"**, which pre-fills the challenge form (E-28) with this issue.
  Buttons are sentence case ("Reply", "Mark as understood"), not the all-caps SUBMIT/CANCEL of `alignerr/43` [BP1 §1.4].
- **Right rail (sticky)**: outcome, band, pay status ("This brief was paid in full: 14 min, $22.17. Accepted work is never clawed back" (C5); if returned for rework: "Rework time is paid at your rate"), effect on your record ("Counts toward your 30-day review record"), challenge window ("You can challenge until 22 Oct"), and buttons.

**Components and states.**
- *Approved*: evidence card with "Approved" and any notes; threads optional.
- *Returned for rework*: a `notice` banner with what to change, the deadline (if any) and that rework is paid; "Rework brief" primary.
- *Not accepted*: the evidence card plus the pay line (still paid, C5 for accepted work; for submitted-but-not-accepted work the pay rule must be explicit; see open questions).
- *Challenge in progress*: the Standing timeline appears at the top: "Challenge sent 15 Oct → Second Referee assigned (Referee ID R-204, Internal Medicine) → Decision by 22 Oct".
- *Revised after challenge*: the original evidence card is shown collapsed under "Original review (revised on 20 Oct)", and the second Referee's evidence card on top.
- *Upheld after challenge*: second Referee's reasoning shown; "You can ask the engagement lead to look at this if you believe the standard itself is unclear" (a route to improve standards, not another appeal layer). Never "final".
- *Referee's comment flagged as unprofessional*: "Report this comment" in the thread menu routes to QA (A-12).

**Patterns combined, and what we do differently.** Labelbox in-editor issue pins, new-issue form with category, threaded replies and resolve (`alignerr/40`–`44`, `alignerr/48`); Mercor's "Review details: most recent QA comments" (`mercor/66`); Labelbox side-by-side compare (`alignerr/37`). Differently: the clause citation and the Referee's field qualification are mandatory fields (a review can't be published without them, enforced in W-05); pay status is stated on the page; "I disagree" leads to a formal second-Referee review (C10), not just a reply that the same reviewer can resolve (`alignerr/44` lets the reviewer close the thread).

**Differentiators surfaced.** P2 every verdict carries its evidence; C10 Peer Review; C3 (version used); C5 Paid in Full (no clawback); C11 (outcome enters the record).

**Mobile.** Header → Evidence card → a tabbed compare ("Yours" / "Referee's") → brief content with pins as inline numbered markers (tapping opens the thread in a bottom sheet) → general thread. The rail becomes a summary block under the header; primary action sticky at the bottom.

**Accessibility.** Pins are buttons in reading order with labels ("Issue 1 of 3, Safety: contraindication missed, on Response B paragraph 2"); the compare panes are labelled regions with per-criterion rows in a table; thread replies announced; no information carried by pin colour alone.

**Data and metrics.** Events: `review_detail_view{outcome}`, `pin_open`, `thread_reply`, `thread_understood`, `thread_disagree`, `rework_start`, `clause_open`, `comment_report`. KPIs: time from review to response; share of reviews marked understood vs disagreed; rework completion time; reports of unprofessional comments per Referee (A-12).

**Open questions.** Are *not accepted* briefs paid? C5 says accepted work is never clawed back; C1 implies required time is paid. Recommendation: pay all submitted brief time except proven fraud, and say so on this page. Finance and Legal to confirm before copy is written.

---

### E-28 · Challenge a review

| Field | Value |
|---|---|
| Route | `/record/reviews/:id/challenge` (component reused for qualification results on E-14 and calibration references on E-22) |
| Audience | Practitioner |
| Priority | MVP |
| Entry points | E-27 "Challenge this review" or "I disagree" on a thread; E-26 row menu; E-14 "Ask for a review" (qualification scope) |
| Exits | Submit → E-27 with the challenge timeline at the top; notifications as the challenge progresses; outcome → E-27 (revised or upheld) |

**Goal.** Let the practitioner contest a review with a written response that a **second, field-qualified Referee who wasn't involved** reads and decides on within a stated time, with no penalty for challenging.
**Primary action.** "Send challenge".

**Layout.** Focused form page (8-column centre, with a 4-column context rail).
1. **Header**: "Challenge this review" · the brief ID and title · original outcome and band.
2. **How this works** (a 4-step Standing timeline, horizontal): *You write a response → A second Referee in Internal Medicine who wasn't involved reads it with the brief and both verdicts → They decide within 5 business days → If the review changes, your record and any pay effects update automatically.* Under it, one line: "Challenging never counts against you." (C10; gated by C10.)
3. **What you're challenging** (checkbox list, prefilled from "I disagree" if used): the overall outcome; each pinned issue; the standard clause applied ("I think a different clause applies").
4. **Your response** (textarea, plain text with light formatting; a guide line above: "Explain which part of the review you think is wrong and why. Quote the standard if you can.") with a character counter showing a generous limit (5,000) and "Cite a clause" which inserts a clause reference from a searchable picker of the standard.
5. **Attachments** (optional): references (a guideline, a paper, a drug label) as files or links, with "Don't include confidential client material beyond this brief".
6. **Context rail** (right, sticky): the original Evidence card (collapsed), your verdict and the Referee's verdict, and the challenge deadline. A note: "The original Referee will see the outcome, not your name" (if pseudonymous review is adopted).
7. **Footer**: "Save draft" · "Send challenge".

**Components and states.**
- *Draft saved*: autosave stamp; drafts persist for the challenge window.
- *Window closing*: a `notice` line with the date; after the window: "The challenge window for this review closed on 22 Oct. If you believe the review was part of a pattern, talk to the engagement lead" (a softer route, never "no appeal").
- *Submitted*: confirmation in place, then E-27 with the timeline.
- *Second Referee assigned*: notification with the Referee ID and the decision date.
- *SLA missed*: automatic `notice`: "Your challenge is late. New decision date 24 Oct. We've flagged this to the QA lead" (A-14 SLA timers).
- *Outcome: revised*: the second Referee's Evidence card, record updated, any rework requirement withdrawn, and pay adjusted if the outcome affected pay.
- *Outcome: upheld*: the second Referee's Evidence card with their reasoning about each point the practitioner raised (it must address each checked item).
- *Partially revised*: per-issue outcomes.
- *Too many challenges in a short period*: no throttle at MVP (C10 says every review can be challenged); QA watches the rate instead.

**Patterns combined, and what we do differently.** Labelbox's reply thread and resolve (`alignerr/43`, `alignerr/44`) is the only competitor review-response surface, and it lets the original reviewer resolve the thread; Mercor's work trial explicitly offers "no one-on-one feedback" (`mercor/62`); Handshake has no images of a dispute flow at all (`handshake/_manifest.md` gaps); and [VE §4] documents "lack of feedback / erratic reviewers" at all four companies. We take only the structured thread mechanics and build the rest from C10: a second qualified Referee, a stated SLA, per-issue outcomes, automatic record and pay updates, and explicit "no penalty".

**Differentiators surfaced.** C10 Peer Review (the page is its product form), C4 (reasons on the outcome), C5 (pay effects applied automatically), C6 (challenge and reversal rates published in the Ledger), C11 (the record reflects the corrected outcome).

**Mobile.** Single column: timeline (vertical) → what you're challenging → response (full-height textarea) → attachments → sticky Send. The context rail becomes a collapsible "Original review" panel at the top.

**Accessibility.** The form has an error summary; the clause picker is a combobox; the timeline is an ordered list with dates; the character counter announces at 90% of the limit only.

**Data and metrics.** Events: `challenge_start{scope}`, `challenge_item_check`, `challenge_clause_cite`, `challenge_attach`, `challenge_draft_save`, `challenge_submit`, `challenge_assigned`, `challenge_outcome{revised|upheld|partial}`, `challenge_sla_miss`. KPIs (also Ledger and A-14 metrics): challenge rate, reversal rate, median decision time vs SLA, second-Referee agreement with the first by field (Referee calibration, A-12).

**Open questions.**
1. Can a practitioner request a third look if the second Referee upholds the review? Recommendation: no third Referee layer for individual brief reviews; patterns of disputed reviews escalate to the QA lead, and anything affecting Standing goes through the C4 appeal (E-42), which has its own independent reviewer.
2. Pseudonymity: does the original Referee learn who challenged? (Affects candour on both sides.)
3. What's N for the SLA (5 business days is a placeholder)?

---

## Summary: coverage and shared decisions

**Pages specified: 28 (E-01 to E-28): 24 MVP, 4 v1 (E-10, E-13, E-19, E-22).**

| Component | Born on | Reused on (this file) |
|---|---|---|
| Step rail wizard | E-05 (§0.2) | E-02, E-03, E-04, E-06–E-10, E-18, E-20 |
| Terms chip row / Facts header | BP1, applied on E-15, E-16, E-17 | E-01, E-05, E-20, E-23 |
| Evidence card | E-14, E-27 | E-22, E-26 (rows), E-28 (context) |
| Standing timeline | E-17 (Good Standing block), E-28 | E-07 (verification track), E-14, E-27 |
| Honest empty state | E-15 Panel outlook | E-11, E-16, E-19, E-23 |
| Ledger figure | E-05 decision time | E-04, E-11, E-15, E-19, E-22, E-26 |
| "Why we ask, what we keep" box | E-06 | E-02, E-07–E-10, E-13 |

**Decisions that need an owner before visual design** (collected from the open questions):
1. **C1 threshold for unpaid required steps** (2 minutes in BP1 vs identity verification at about 3 minutes): Legal + Finance. Affects E-06, E-08, E-09 labels.
2. **Pay for submitted-but-not-accepted briefs**: Finance + Legal. Affects E-27, E-28, W-06.
3. **"Expected hours" definition** for wind-down pay and hours-reduction notices: Ops + Legal. Affects E-17, E-23, E-25.
4. **Staff and Referee naming policy** (name vs role vs pseudonymous ID): Ops + T&S. Affects E-05, E-14, E-26–E-28.
5. **Decision and challenge SLAs (N days)** per panel: Ops. Affects E-01, E-05, E-14, E-28.
6. **Screening conversation scope**: launch person + written only, or include AI-assisted? Product + Legal. Affects E-13.
7. **Vendor contracts that make C15 copy true** (CV parser, identity provider, background-check provider retention): Procurement. Affects E-02, E-06, E-10.
