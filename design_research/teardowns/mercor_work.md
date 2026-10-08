# Mercor — work.mercor.com teardown (expert-facing product surface)

Scope: 35 captures (20 page slugs, desktop and mobile), 69 slices, all viewed in order. Eight job listings were captured as screenshots; the pattern claims below were also checked against the text of all 297 captured job listings in `competitor_research/raw/mercor/`. Every capture was taken **logged out**, so most of the app (Home, Earnings, Profile, Learn, Arena, Maven, Referrals) appears only as the auth wall. That wall is itself a design finding.

Pixel values are given at 1440px (the desktop slices are scaled 1440 → 960, so measured values were multiplied by 1.5). Colour values come from `design_tokens/computed_styles.json` (`https://work.mercor.com/`).

---

## 0. Quick map of what was captured

| Slug(s) | What actually rendered (logged out) |
|---|---|
| `/` (root), `/explore` | Opportunities board (the real homepage of the product) |
| `/jobs/list_…/<slug>` ×8 | Job listing template + inline apply panel |
| `/login` | Auth card (no banner) |
| `/action/confirm`, `/arena`, `/arena/leaderboard`, `/auth/linkedin/verify`, `/learn`, `/maven`, `/refer`, `/verify-ip` | The same auth card with a "You need to be signed in to continue." banner (verify-ip desktop adds Okta SSO) |
| `/refer/connections` | Logged-out app shell, a skeleton table, an onboarding modal and a cookie banner |
| `/account/delete` | Plain-text data deletion explainer + Sign in |
| `/get-app` | Store chooser (desktop); iOS mobile redirects to Apple **TestFlight** |
| `/m/finishSignIn` | Magic-link error state |
| `/shortlist/confirm` | "Confirmation link missing" dead-end state |

---

## 1. Opportunities board — `/` and `/explore` (desktop + mobile)

**Purpose / audience / IA position.** This is the product's front door for experts and the landing target of the marketing site's "Apply/Explore" CTAs. The root URL renders the board directly, with no logged-out marketing intro (`<title>` "Explore Opportunities | Mercor"). It sits at the top of a left-rail app shell: Explore · Home · Referrals · (Learn) · Earnings · Profile.

**Wireframe (desktop, 1440):**
1. **Left icon rail** (~80px wide, full height, 1px right border). The M logo sits on top. Each nav item is an icon over a 10–12px label, stacked. The active item (Explore) gets an indigo-50 (`#EEF2FF`) tile with an indigo icon. At the bottom are a theme toggle (half-moon icon) and "Sign in" (log-in icon). The `/explore` capture has a 6th item, **Learn** (graduation cap) with an indigo notification dot; the root capture has only 5 items. This points to a feature flag or A/B test and makes the nav inconsistent between URLs.
2. **Content column** (~1150px, starting ~180px from the left edge; there is no top header bar):
   - H1 "Explore opportunities" (24px / 600, `#020817`).
   - **Underline tabs**: Project-based (active, indigo text + 2px indigo underline) · One-time · Talent Network. These are engagement types, not domains.
   - **Toolbar row**: search input "Type to search" (~50% width, magnifier icon, 6px radius) on the left. On the right: "Priority" dropdown (alarm-clock icon, which is the sort), "Filter" dropdown (lines icon), and a solid indigo primary button "Refer & earn" (user-plus icon). **The only filled primary button on the page is the referral CTA, not "Apply".**
   - **Card grid**: 3 columns, ~372×168px cards, ~16px gutters, 15 cards per page, white with a 1px gray-200 border and 6px radius. The whole card is a link (its accessible name is "Title Apply $pay…", so "Apply" is hidden text).
     - Row 1: title (16px / 500, single line, ellipsis truncation, e.g. "Industrial Hygienist / Process Safety Engi…").
     - Row 2: pay in gray-600 (15px): "$65 - $75 / task", "$50 - $60 / hour", "$500 / task".
     - ~50px of empty space.
     - Footer: either an avatar stack (3 overlapping 18px initial circles in purple/rose/orange) + "9001 hired this month", or a purple sparkle disc + "New opportunity". Right-aligned is a user-plus icon + **"$240"**, which is the referral bounty and carries no label.
   - **Pagination**: "‹ Previous 1 2 3 4 … 15 16 Next ›", centered. The current page is a bordered square. That is ~240 listings in this tab.
3. **No footer.** There are no legal links, no "About", no support link.

**Mobile.**
- Top bar: logo left, then a **bell icon and an avatar button even when logged out**; there is no visible Sign in.
- H1 at ~30px, tabs scroll inline, search full-width. Priority and Filter sit side by side, and "Refer & earn" wraps onto its own row as a solid indigo button.
- Cards are a single full-width column. They keep their large empty middle, so only ~2.5 cards fit per screen.
- A fixed **bottom tab bar** with 5–6 icon+label items (Explore active in indigo; Learn with dot on `/explore`) replaces the rail.
- Pagination collapses to "‹ Previous [1] Next ›", so there is no indication of 16 pages.
- The capture ends in a blank slice (bottom padding for the tab bar).

**Components.** Icon-rail nav, bottom tab bar, underline tabs, search input, two dropdown buttons, primary button, link-cards, avatar stack, "new" sparkle badge, numbered pagination, theme toggle.

**Visual design.**
- Type: Inter only, with a tight scale: 24 / 16 / 15 / 14 / 12, plus 9–10px for avatar initials. Weights are 400/500/600. Line heights are 20–24px.
- Colour: near-black `#020817` (shadcn slate-950); gray-600 `#4B5563` and gray-500 `#6B7280` for secondary text; a single accent, indigo-600 `#4F46E5`; slate-100 `#F1F5F9` for fills. The avatar dots use `#9655EB`, `#C65F76` and `#E6836C`.
- Shape and depth: 6px radius, with full-round pills. The only shadow is a hairline ring.
- Overall this is stock shadcn/ui + Tailwind: very clean and sparse, with no imagery and no motion except hover. There is a theme toggle, so a dark theme exists, but dark mode was not captured.

**Copy and CTA hierarchy.**
- Primary (visual): **Refer & earn**.
- Implicit primary: the card click, which goes to the listing.
- Proof: "N hired this month" with avatars.
- Pay is the second line of every card. That is good, and it is the single most important scannable fact.

**Usability / accessibility / credibility issues.**
- **The referral bounty "$240" on every card has no label.** A newcomer will read it as pay, especially next to "$30 / hour". Only a tiny user-plus glyph distinguishes it.
- **Cards withhold the facts that decide a click**: domain, location/eligibility, commitment (hrs/week), remote vs hybrid, posted date, and the client/"Posted by" line. Titles truncate to one line, so "Federal Certified Materials Specialist / In…" loses its meaning.
- **~40% of each card is empty whitespace.** Density is low for a 240-item board, and worse on mobile.
- **Page 1 is dominated by 10 near-identical "$65–75 / task" explosives and chemical-defence roles** (Commercial Blasting Engineer, Chemical Defense Researcher, Hazardous Device Specialist…). "Priority" sort surfaces client urgency rather than relevance. For a first-time visitor this is jarring and reads as a narrow or odd marketplace.
- **"9001 hired this month"** on a "Generalist (Must own MacBook)" role is an extraordinary claim with no qualification. The initials-only avatars (P, J, D) feel generated.
- The logged-out mobile header shows a bell and an avatar, which are logged-in affordances. Desktop shows "Sign in", but mobile hides it.
- Nav items are inconsistent across URLs (5 vs 6 items).
- Tabs use internal jargon ("Project-based / One-time / Talent Network") with no explainer.
- No footer, no help, no legal links on the main entry page.
- Icon-rail labels are 10–12px, which is small for touch.

**Patterns worth adopting.**
- Pay (with unit: /hour vs /task) as line 2 of every card, in a consistent format.
- Engagement-type tabs as the first filter level. This is useful once it is named in plain language.
- Momentum signal on cards ("N hired this month" vs "New opportunity"), but only with honest numbers.
- An app-shell rail so explore, earnings and referrals feel like one product.

**Avoid.** Unlabelled numbers, a referral CTA outranking apply, one-line truncation of specialist titles, cards without eligibility/location/commitment, and a "Priority" sort as the default for logged-out users.

**Scores:** Clarity 3 · Credibility 2 · Conversion design 3 · Visual craft 3.5 · Mobile 3

---

## 2. Job listing template — `/jobs/list_<id>/<slug>` (8 captured: Expert Senior SWE; Senior SWE Full-Stack; Preclinical R&D – ADC & Bispecifics; Business & Sales Ops; Bilingual Turkish – AI Safety; Public Defenders – Paid Research Study; Investment Banking Expert (Talent network); RN Annotators)

**Purpose / audience / IA position.** This is the main SEO and acquisition surface: 297 listings were captured, titled "<Role> - Mercor Jobs". Traffic comes from search, LinkedIn/referral links, and board cards. It is the **top of the apply funnel**. The page uses a *different shell* from the board: a simple top bar (M logo left, outlined pill "Sign in" right) with no left rail. Server-rendered text also includes a hidden "Browse" link.

**Wireframe (desktop, 1440).** Two-column layout. The main column is ~766px (x≈112–878) and the sidebar ~417px (x≈927–1344). The sidebar starts ~120px lower than the title, so the two columns' top edges don't align.

1. **Back link** "← View all opportunities" (indigo, 15px).
2. **Title block.**
   - Left: H1 role title (~22px / 500, wraps to 2 lines on long titles).
   - Right, aligned with the title: **pay range in bold ~22px** ("$150-$210") with "per hour" in small gray beneath. On Talent-network listings there is no header pay; the right side is empty and the rate sits in the body ("Past rates have run $100 to $130 an hour").
   - Meta row with icons: briefcase + engagement type (Hourly contract / Full-time position / Part-time position / Talent network); pin + location (Remote / United States / Bay Area, CA / "Remote — MENA preferred"); then either the avatar stack + "50 hired this month" or the sparkle + "New opportunity".
   - Badge: light-blue pill with clock icon, **"Early applicant"**.
3. **"Posted by Mercor / mercor.com"** row with a round logo, between hairline dividers (231 of 297 listings). This is where a client would go, but it is always Mercor.
4. **Application module** (collapsible, chevron top-right):
   - "Application" (18px) + gray chip "Not started".
   - "0 of 4 steps completed" ··· "0%", with a full-width 6px progress bar.
   - **Step list**, one row per step: name (15px / 500) + "Not done" (gray, 13px), with an empty radio-circle on the right. Step names seen:
     - Resume
     - Domain Expert Interview (with outlined **CORE** micro-badge)
     - Expert SWE Availability Form
     - Code Review Session (CORE)
     - Bilingual Competency (CORE)
     - Availability & Commitment Confirmation — Full-Stack SWE (40 hrs/w)
     - Public Defender Study — Experience and Availability
     - Work Authorization (always the last step)
   - Info line (ⓘ, 12px gray): **"All application steps are reused whenever another role requires the same step, so you never have to upload your resume or take the same interview twice."**
5. **Location requirements** heading + gray pill chip ("United States") on ~105 listings.
6. **Job description.** Free-form rich text written per listing, so the structure varies: "You are a good fit if you / About the role / Vetting process / Pay and legal status" vs "1. Overview / 2. Key Responsibilities / 3. Core Qualifications" vs "What you'll do / What we're looking for / Nice to have / Project Timeline".
   - Lead sentences are sometimes bold black, with inline bold for key requirements ("10+ years", "around 20 hours per week").
   - Ends with an EEO / accommodations line.
7. **"Contract and Payment Terms"** boilerplate (241 of 297 listings): independent contractor, fully remote / own schedule, extend or shorten at will, no confidential info, **weekly payment via Stripe or Wise**, **no H-1B / STEM OPT**. W-2 listings replace this with **"About Cincinnatus LLC"** (35 listings), the employer-of-record disclosure, plus a long EEO paragraph.
8. **"About Mercor"** boilerplate paragraph.
9. **Referral block**: H3 "Earn up to $840 by referring" (or "Earn rewards by referring: 20% of your referral's earnings … Earnings Cap is 4× their hourly rate" on Talent-network listings). Below it are a full-width outline pill button **"Activate my referral link"** and "Don't know who to refer? Find relevant LinkedIn connections **here**."
10. **Similar opportunities**: H3 + prev/next square arrow buttons and a horizontal carousel showing 2 cards. Each card has the title (truncated), pay, "Posted 2 months ago", and a hired/new footer. These cards *do* show a posted date; the board cards don't.
11. **"One interview, real results"**: subhead "AI experts share how Mercor made hiring faster, fairer, and easier — with just one interview." Below is a video-thumbnail carousel (3 × 16:9 cinematic office portraits, the third cut off at the edge, with a chevron). **The first "expert" is Mercor's co-founder & CEO**, identified by an on-video lower-third.
12. "Explore all opportunities →" (indigo) and, last of all, **"Posted 23 days ago"** in small gray at the very bottom of the page.

**Right sidebar (the conversion panel).**
- **Card 1 — application form** (white, 1px border, 6px radius, soft shadow):
  - Full legal name* (empty input)
  - Email*
  - LinkedIn URL* (placeholder "https://www.linkedin.com/in/…") + checkbox "I don't have a Linkedin"
  - **"Start application"** full-width lavender/indigo button
  - "Save" ghost button with bookmark icon
- **Card 2** (separate, below): user-plus icon + "Earn up to $1,760 by referring" in indigo.
- In 6 of 8 captures the whole sidebar is rendered at roughly **20–35% opacity**. This is either a fade-in/hydration state or the logged-out disabled state. The labels are close to illegible, and the "Start application" button reads as disabled.
- The sidebar does not appear sticky in the full-page captures; it stays at the top while the description runs ~2,000px below.

**The apply funnel as observed.**
1. **Entry**: board card, search, a referral link, or a share link → listing page.
2. **Pre-qualification by reading**:
   - pay and unit in the header;
   - commitment (hrs/week) buried in the description;
   - eligibility (country, no H-1B/OPT) buried in the boilerplate;
   - for Talent network, the honest **"What to expect: This listing does not accept or reject candidates… We reach out when a project matches… within a week or several months."**
3. **Lightweight capture**: name + email + LinkedIn (optional via checkbox), then "Start application". Account creation presumably happens here, and later sign-in is via the passwordless email form or Google (see §3).
4. **Checklist completion** (visible up front as 3–4 steps with progress):
   - resume upload;
   - a role-specific form (availability/commitment);
   - a **CORE** assessment, usually the "Domain Expert Interview" (an AI interview, "about 20 minutes total", or "30 minute AI interview") or a skills test such as a Code Review Session / Bilingual Competency. Some listings add a **paid** async exercise ("2h total, paid $100 for completion");
   - Work Authorization.
5. **Reuse**: steps tagged CORE (and the resume) are shared across listings, so a second application can be near-instant.
6. **Post-apply**: matching to projects or a talent pool. "Shortlist/confirm" and "action/confirm" email-link pages exist for later stages (shortlist acceptance, offers).

**Mobile.** No mobile capture of a listing exists. Given the 2-column layout, the sidebar form presumably stacks above or below a ~3,000px description. Without a sticky apply bar, that is a risk.

**Usability / accessibility / credibility issues.**
- **"Early applicant" appears on 297 of 297 listings**, including ones "Posted a year ago" (4) and "7 months ago" (20). Because it is on everything, the badge carries no information and looks manipulative.
- **"New opportunity" sits next to "Posted a year ago"** in the Similar cards (Expert Senior SWE page).
- **The posting date is the last line of the page.** Freshness, the main trust question, is hidden.
- **The low-opacity sidebar** makes the primary conversion form look disabled. The labels' contrast is ~1.5:1 in that state.
- **Referral-bounty prominence is out of proportion.** It appears 3× per page (sidebar card, mid-page section, board card). On the Public Defenders study, the referral bounty ($400) is **larger than the max a participant can earn ($150)**. Bounties of $840–$1,760 sit next to the role's own pay, which pulls attention from applying.
- **Header metadata contradicts the body.**
  - "Business & Sales Operations": the meta chip says Bay Area, CA and "Full-time position", the location chip says "United States", and the body says *hybrid, multiple days on-site, relocate at your own cost*. Nothing above the fold says "not remote".
  - Pay is shown "per hour" on full-time W-2 roles.
  - "Part-time position" appears beside "You will be engaged as an independent contractor".
- **"Similar opportunities" isn't actually similar.** Public Defenders → "Hazardous Device Specialist"; Expert Senior SWE → "English Language and Literature Expert".
- **The testimonial carousel opens with the company CEO** under the claim "AI experts share…". Proof should come from experts.
- **The client is never named.** "Posted by Mercor" every time, with "a leading AI lab" / "a venture-backed AI lab" in the copy. Understandable under NDA, but the "Posted by" slot then adds nothing.
- **Description structure is inconsistent.** Numbered H2s ("1. Overview" at ~19px) on some listings, bold run-in labels on others, and a typo ("2-3 weekss"). Commitment and duration are never in a predictable spot.
- **The step list exists only client-side.** Server-rendered text lacks the steps, so crawlers and share previews can't see the process.
- **Restrictions sit at the bottom of the boilerplate.** "No H1-B or STEM OPT" is a hard disqualifier for many US-based experts.

**Patterns worth adopting.**
1. **Show the whole application as a checklist with progress *before* the user starts** ("0 of 4 steps completed", step names, CORE tag). It sets effort expectations and turns the apply into a to-do list.
2. **Reusable steps across roles**, stated explicitly ("never upload your resume or take the same interview twice"). This is a real moat-builder. Show which steps are already done when the user is logged in.
3. **Pay in the title row, large and right-aligned, with the unit.** Every listing has it except talent pools.
4. **Inline 3-field start form** on the listing (name, email, LinkedIn, with a "no LinkedIn" escape). The barrier to start is minimal.
5. **"Save" for later** next to the main CTA.
6. **Honest talent-pool copy** ("This listing does not accept or reject candidates… within a week or several months"). Copy that pattern for any evergreen pool listing.
7. **Standard "Contract and Payment Terms" block** (payment cadence, rails, contractor status, visa limits) on every listing. This is a good idea, but it should move up and be summarised as chips.
8. **Paid assessments called out** ("paid $100 for completion"). This builds strong trust with senior experts.

**Avoid.**
- Universal urgency badges.
- Burying freshness, location and commitment.
- Referral CTAs louder than apply.
- A faded or disabled-looking form.
- "Posted by" without a real poster.
- CEO-as-testimonial.
- Free-form description structure without a fixed facts header.

**Scores:** Clarity 3.5 · Credibility 2.5 · Conversion design 4 · Visual craft 3.5 · Mobile n/a (not captured; inferred 2.5)

---

## 3. Auth card / sign-in wall — `/login` and 8 gated routes (desktop + mobile)

Gated routes: `/action/confirm`, `/arena`, `/arena/leaderboard`, `/auth/linkedin/verify`, `/learn`, `/maven`, `/refer`, `/verify-ip`.

**Purpose.** A single passwordless entry point. Gated routes show the same card with a context banner.

**Wireframe.**
- Full-viewport white page with a large soft **radial lavender glow** behind the centre.
- Centred card, ~446px wide, 8px radius, soft shadow:
  1. *(gated routes only)* a **tinted tab attached to the top of the card**, indigo-100 background with indigo-600 text: "You need to be signed in to continue."
  2. Gradient M logo (indigo → violet ribbon).
  3. "Continue to Mercor" (~18px / 600).
  4. Label "Email address" + input (placeholder your@email.com).
  5. **Login**: full-width primary with a **moving shimmer gradient**. The highlight sits in a different position in every capture, so it is an animated sheen.
  6. **Sign up**: full-width outline secondary.
  7. Divider "Or continue with".
  8. **Google** outline button. `/verify-ip` desktop shows **Google + Okta** side by side (enterprise SSO); mobile shows Google only.
- Below the card: "By continuing you agree to the Expert Terms of Service and Website Privacy Notice." (12px gray, dotted-underline links).

There is no password field. The `/m/finishSignIn` route confirms an email magic-link flow.

**Mobile.** The card goes nearly full-width (~16px side margins) and the type scales up. The large top whitespace pushes the Google button below the fold on a 390×844 viewport. **The legal line runs edge-to-edge with no gutter** ("Website" touches the right edge). On mobile the Google button is captured in a filled gray-100 state, unlike the outline on desktop.

**Issues.**
- **"Login" and "Sign up" are two buttons on one email field.** In a passwordless flow the system could tell new and returning users apart itself, so the split creates doubt ("which one am I?").
- **Gated pages give no preview or context** about what Arena, Maven, Learn or Refer are or why they would be worth signing up for. Every deep link from the marketing site or email collapses into an identical generic wall. A logged-out "Learn" nav item with a notification dot leads straight to this wall.
- **The shimmer animation runs continuously.** It needs a `prefers-reduced-motion` guard.
- **Okta appears only on some routes and breakpoints**, which is inconsistent.
- No "why Mercor" reassurance, no support link, and no route back to the jobs board.

**Adopt.** A unified card component with an *attached contextual banner* (a neat, reusable "reason you're here" slot); passwordless email + Google; legal consent microcopy; a subtle brand glow background.
**Avoid.** A Login/Sign up fork on the same field, context-free walls on feature routes, and edge-to-edge microcopy.

**Scores:** Clarity 3.5 · Credibility 3.5 · Conversion design 3 · Visual craft 4 · Mobile 3.5

---

## 4. Referrals → My Connections — `/refer/connections` (desktop, logged out)

**What rendered.** Unlike `/refer`, this route **is not walled**. It renders the full app shell (rail with Referrals active) behind a 40% gray scrim, plus a modal and a cookie banner.

**Underlying page.**
- H1 "Referrals ⓘ".
- Tabs: My Referrals · **My Connections**.
- Sub-copy "Track your connections and their job matches."
- Action buttons: How it works (outline, info icon) · Check resume · **Delete** (red outline, trash) · **Re-upload** (indigo primary).
- An indigo-tinted banner, "Unlock more earnings with Mercor Intros… Click the [M Intro] button on any connection…".
- A filter row: Listings dropdown, Top match toggle (bolt), search by name, Refresh.
- A table with columns *Connection · … · reach out · Know them well?*, 8 skeleton rows, and pagination.

**Modal** ("Upload your connections", ~510px):
- Lead: "Uploading your connections will increase your referral chances."
- 3 icon + title + body rows: *See strong matches in your network* / *Prioritize by potential earnings* / *Your network stays private — nothing is sent, posted, or shared*.
- Footer: "Watch tutorial" (outline) + "Take a tour" (primary).

**Cookie banner.** Full-width bottom bar (OneTrust-style). Cookie Policy link · Customize My Choices · **Reject All** · **Accept All** (equal weight) · ✕.

**Notes.** This is the product's growth engine: it turns experts into recruiters by importing their LinkedIn connections and ranking them by "potential earnings". The privacy reassurance line is good. Showing this to a logged-out visitor, over skeletons, with an intrusive data request, is premature. Equal-weight Reject/Accept is correct GDPR practice.

**Adopt.**
- A 3-benefit modal with explicit privacy reassurance before any data import.
- Equal-weight cookie choices.
- "Know them well?" self-rating (better-quality referrals).

**Avoid.** Exposing the authenticated shell and an onboarding modal to logged-out users, and inconsistent gating between `/refer` and `/refer/connections`.

**Scores:** Clarity 3 · Credibility 3 · Conversion design 3 · Visual craft 3.5 · Mobile n/a

---

## 5. Delete your account — `/account/delete` (desktop)

**Wireframe.**
- Single narrow column (~630px), plain document, no shell.
- H1 "Delete your Mercor account".
- Intro: "You do not need the mobile app installed to do this". This page exists to meet app-store data-deletion requirements.
- Sections:
  - **What gets deleted**: 4 bullets.
  - **What we have to keep, and for how long**: tax/payment records and completed contracts/payouts. "Kept for compliance only and are not used to contact you".
  - **Before you delete**: "deletion is blocked while an active contract, pending payout or open offer is outstanding, so that you are not left unpaid".
- Hairline divider.
- **Sign in to continue**: "Nothing is deleted until you confirm" + a small indigo "Sign in" button.
- Fallback: "Cannot sign in? Email support@mercor.com…".

**Assessment.** This is the most trust-building page on the subdomain. It uses plain language, explains retention and why, and protects the user from losing pay. It has a human fallback. The one flaw is that the type is small and low contrast (gray-500 body on white, ~14px).

**Adopt verbatim as a pattern**: "what's deleted / what's kept and why / what blocks deletion / how to do it without the app".
**Scores:** Clarity 5 · Credibility 5 · Conversion design n/a (4) · Visual craft 3 · Mobile n/a

---

## 6. Get the app — `/get-app` (desktop + mobile)

- **Desktop**: an empty white page with a centred block. H2 "Get the Mercor app", one line "Browse roles, track applications and see your earnings from your phone. Pick your store:", then two buttons: **"Download on the App Store"** (black filled) and **"Get it on Google Play"** (outline). Platform weighting is unequal, and there are no official store badges, no QR code for desktop-to-phone handoff, no screenshots and no nav.
- **Mobile (iOS)**: redirects to Apple's **TestFlight** public-beta page ("STEP 1 Get TestFlight… View in App Store"). The iOS app is distributed as a beta, which asks paid professionals to install developer beta tooling. That is a credibility and friction hit.

**Adopt.** User-agent store routing (good idea). **Avoid.** TestFlight as production distribution, missing QR/handoff, unequal store buttons.
**Scores:** Clarity 4 · Credibility 2 · Conversion design 2.5 · Visual craft 2.5 · Mobile 2

---

## 7. System states — `/m/finishSignIn` and `/shortlist/confirm`

- **finishSignIn (magic-link failure)**: centred, "Something went wrong" (H2), "We couldn't sign you in with this link. It may have expired or already been used. Request a new one to continue." Primary "Back to sign in" + text link "Contact support →". The body copy explains the cause and offers two exits, which is good. The headline is generic; "This sign-in link has expired" would be better. There is no logo.
- **shortlist/confirm (missing token)**: "Confirmation link missing / This link is incomplete. Please use the button from the original Mercor email or your home page." There is **no button, no logo, no nav**. It is a true dead end, and "your home page" isn't a link. On mobile the text block floats mid-screen with nothing else.

**Adopt.** Cause + fix + two exits on error states. **Avoid.** Text-only dead ends and unbranded error pages.
**Scores (avg of both):** Clarity 3.5 · Credibility 2.5 · Conversion 2 · Visual craft 2.5 · Mobile 2.5

---

## 8. Site-level synthesis

### 8.1 IA / sitemap as observed

```
work.mercor.com  (expert product; app shell w/ icon rail on desktop, bottom tabs on mobile)
├── /  ≡ /explore ............ Opportunities board  [public]
│     tabs: Project-based | One-time | Talent Network ; search ; Priority sort ; Filter ; Refer & earn
│     └── /jobs/list_<id>/<slug> ... Job listing + inline apply panel  [public, different shell: top bar only]
│            └── Start application → (account via passwordless email / Google) → checklist:
│                 Resume → role form (availability) → CORE assessment (AI interview / skills test) → Work authorization
├── /home ..................... (nav item; dashboard — gated)
├── /refer .................... Referrals [gated]
│     ├── My Referrals
│     └── /refer/connections .. My Connections (LinkedIn import, Mercor Intros) [shell visible logged-out]
├── /learn .................... Learn (nav dot; flag-gated nav item) [gated]
├── /earnings ................. Earnings [gated]
├── /profile .................. Profile [gated]
├── /arena, /arena/leaderboard  (expert competition/leaderboard — gated, no public preview)
├── /maven .................... (unnamed product — gated)
├── /get-app .................. store chooser → iOS TestFlight beta
├── /account/delete ........... deletion explainer [public]
└── Auth & email-link utilities
      /login · /m/finishSignIn · /auth/linkedin/verify · /verify-ip (Okta SSO) ·
      /action/confirm · /shortlist/confirm
```

### 8.2 Design-system summary

- **Stack**: shadcn/ui on Tailwind (slate/gray/indigo defaults; `--radius: 0.5rem`; ring-style shadows `0 0 0 1px #E5E7EB`).
- **Type**: Inter only. Scale: 24 (H1) / 22 (listing title and pay) / 18 (section) / 16 (card title, body) / 15 (pay, meta) / 14 (UI) / 12 (meta, legal) / 9–10 (avatar initials). Weights 400/500/600, no tracking changes. Headings are understated (500 weight), which makes listings feel like documents rather than pages.
- **Colour**:
  - Ink `#020817`; secondary text `#4B5563` and `#6B7280`.
  - Surfaces white and `#F1F5F9`.
  - **Single accent: indigo-600 `#4F46E5`** (links, active tab, primary buttons, progress), with indigo-50 `#EEF2FF` tints and lavender `#8274FF` in the gradient logo and shimmer.
  - Avatar palette: violet `#9655EB`, rose `#C65F76`, coral `#E6836C`.
  - Destructive red only on Delete.
- **Shape**: 6px cards and inputs, 4px chips, full-round pills (Sign in, referral button, badges).
- **Spacing**: generous and airy (cards ~168px tall for 3 lines of content). Content max-width ~1150px on the board and ~1230px on listings (2-col).
- **Iconography**: Lucide line icons at 16–20px.
- **Motion**: shimmer sweep on the auth primary button and a fade-in on the listing sidebar. Otherwise static.
- **Imagery**: none in the product except the video testimonial thumbnails (cinematic office portraits).
- **Themes**: light by default; a theme toggle exists (dark mode not captured).
- **Chrome**: two shells (rail app shell vs top-bar listing shell). No footer anywhere.

### 8.3 The 10 best patterns to adopt

1. **The application checklist with progress, visible on the listing before starting**: step names, "Not done" states, % bar, CORE tag.
2. **Reusable application steps across roles**, stated in one line under the checklist. Our version should show "✓ already completed" for returning experts.
3. **Pay as a first-class, unit-explicit field** on cards (line 2) and listings (large, right-aligned with "per hour / per task").
4. **Three-field inline start form** (name, email, LinkedIn with "I don't have a LinkedIn") plus **Save** beside the CTA.
5. **A standardised "Contract and Payment Terms" block** (contractor status, weekly payouts via Stripe/Wise, schedule flexibility, visa limits). We should lift it to the top as chips.
6. **Honest talent-pool listing copy** that explains there's no accept/reject and the realistic wait ("a week or several months").
7. **Paid assessments called out explicitly** ("paid $100 for completion"), which signals respect for experts' time.
8. **A passwordless auth card with an attached context banner slot** ("You need to be signed in to continue") and SSO options (Google, Okta) where relevant.
9. **A transparent account-deletion page**: what's deleted / what's retained and why / what blocks deletion / support fallback.
10. **Error states that state the cause and offer two exits** (finishSignIn: "Back to sign in" + "Contact support"), plus engagement-type tabs and momentum signals ("N hired this month" / "New") on cards when the numbers are real.

### 8.4 The 10 worst problems (avoid)

1. **"Early applicant" on 100% of 297 listings**, including year-old posts. A fake-urgency badge destroys trust once noticed.
2. **The referral bounty is unlabelled on cards ("$240") and dominates listings** (3 placements, a filled "Refer & earn" as the board's only primary button, a referral bounty larger than the role's max pay). The product reads as a referral scheme first.
3. **Freshness is hidden or contradictory.** The posted date is the last line of the listing, and "New opportunity" sits next to "Posted a year ago".
4. **Above-the-fold metadata contradicts the body.** "Remote/United States" chips vs hybrid Bay Area on-site with self-funded relocation; "Full-time" with per-hour pay; contractor terms beside "part-time position".
5. **The primary apply form renders faded or disabled-looking** (low-opacity sidebar, illegible labels) and isn't sticky on a ~3,000px page.
6. **Board cards lack decision data** (domain, eligibility, commitment, location, date). Titles truncate to one line and ~40% of each card is empty.
7. **The default "Priority" sort surfaces clusters of near-identical sensitive roles** (explosives, chemical defence) as the first impression; "Similar opportunities" are unrelated.
8. **Social proof is unverified**: "9001 hired this month", initials-only avatar stacks, and the company CEO as the lead "AI experts share…" testimonial.
9. **Gated feature routes (Arena, Maven, Learn, Refer) fall to a generic wall** with no preview of what they are. The logged-out mobile header shows bell and avatar but no Sign in. Gating is inconsistent (`/refer/connections` exposes the shell and an upload modal).
10. **Rough edges in delivery**:
    - the iOS app ships via TestFlight beta;
    - `/shortlist/confirm` is a text-only dead end;
    - there is no footer, help or legal links on the board;
    - the nav item set varies by URL (Learn appears or disappears);
    - typos ("weekss");
    - the application steps aren't server-rendered;
    - the description structure varies listing to listing.

### 8.5 Implications for our page-by-page design (short)

- **Listing page**: a fixed **facts header** below the title, with chips for Pay (unit) · Commitment (hrs/wk) · Duration · Location/eligibility (incl. visa) · Engagement type · Posted date. The description goes below. The apply panel is a sticky right rail on desktop and a sticky bottom CTA bar on mobile. Keep Mercor's checklist + reuse note, and show completed steps for returning users.
- **Board cards**: title (2 lines max) · pay · 3 chips (domain, commitment, location) · posted/fresh · honest momentum. If we show the referral bounty at all, it is a labelled secondary ("Refer: $240").
- **Badges**: computed from data only (e.g. "Early applicant" only when the listing has fewer than N applicants and is under 14 days old).
- **Gated routes**: a logged-out preview (what Arena/Learn is, with a screenshot) + the auth card with a contextual banner.

### 8.6 Overall scores (work.mercor.com)

| Dimension | Score | Rationale |
|---|---|---|
| Clarity | 3.5 | Clean shadcn UI and a clear checklist, but cards lack decision data, tabs use jargon, metadata contradicts |
| Credibility | 2.5 | Universal "Early applicant", unlabelled bounties, unverifiable "9001 hired", CEO testimonial, TestFlight; offset by a strong deletion page and payment terms |
| Conversion design | 3.5 | Excellent low-friction start (3 fields, visible steps, reuse), undermined by a faded form, buried facts and referral noise |
| Visual craft | 3.5 | Tidy and consistent but generic Tailwind/shadcn: low density, understated hierarchy, no brand expression beyond the logo and indigo |
| Mobile | 3 | Proper bottom tab bar and responsive cards; but wasted card space, collapsed pagination, logged-in header for logged-out users, edge-to-edge microcopy, no captured listing view |
| **Overall** | **3.2 / 5** | Functional apply engine with genuinely good funnel mechanics, let down by trust-eroding signals and thin public context |
