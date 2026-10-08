# Alignerr (alignerr.com, powered by Labelbox): UX/UI Teardown

Scope: alignerr.com in 7 locales (`/en`, `/ar`, `/de`, `/es`, `/it`, `/ja`, `/zh`). Each locale has 8 page templates: Home, About, FAQs, Jobs, Privacy, Process, Rules, Stories. The Labelbox product page for Alignerr (`labelbox.com/products/alignerr`) is also covered. English is the reference template. For every localized variant only the first 2 slices were viewed. Those notes cover localization quality only (translation coverage, RTL handling, font fallback, layout breakage).

Screenshot set: desktop slices (1440px scaled to 960px) for every page. Mobile slices exist only for the 7 locale home pages.

Design tokens (live CSS, alignerr.com home):
- Fonts: **"The Future"** (geometric grotesk, display and headings; H1 96px, H2 60px/36px, H3 24px; negative tracking from -0.9 to -2.4px). **IBM Plex Sans** for body and UI (14/16/18px, weights 400/500 only).
- Text: warm near-black `rgb(42,38,34)`. Secondary text is the same colour at 74% alpha.
- Brand/primary: deep teal `rgb(54,112,127)` (#36707F). Secondary accent: rust/terracotta `rgb(177,94,58)` (#B15E3A), used for outline CTAs.
- Surfaces: warm off-white/putty page `rgb(241,237,230)` and pinkish-beige. Pastel card tints rotate through sage green (#EDF2EA), blush (#F7EAE0), butter (#F7EFDD) and blue-grey (#E4E8EB). Each tint has a matching 1px darker border.
- Radii: 8px (buttons), 16px (cards), 9999px (pills). Shadows are essentially none, so the system is flat and border-led.
- A light/dark theme toggle sits in the footer.

---

## 1. Home (`alignerr.com/en`)

**Purpose / audience / IA:** The front door and recruiting landing page for experts and generalists who want paid AI-training work. It is the root of a small, flat site: top nav goes to Jobs, Process, Stories and FAQs, and the footer adds Community rules and Terms/privacy. About is not in the nav (it is reachable only via direct URL or locale). Every CTA leads off-site to the application flow.

**Wireframe (desktop, top to bottom):**
1. **Header.** Thin bar on the page colour. Left: Alignerr triangular-knot logo, a vertical divider, then "powered by Labelbox" lockup. Centre: 4 text links (Jobs · Process · Stories · FAQs) in 14px Plex, low emphasis. Right: solid teal "Apply now" button (8px radius). Not sticky in the capture.
2. **Hero.** Centred, single column, lots of air. Above the H1 are three pastel **stat pills**, each with a coloured dot, a bold number and a muted label: "$80/hr Average pay" (sage), "1K+ Hired weekly" (blue), "$1M Paid weekly" (butter). H1 "Where experts get paid to train AI" is set at 96px in The Future, two lines, tight tracking. Subcopy is 18px Plex in 2 lines. CTA pair: solid teal "Apply to Alignerr" plus a rust-outline "TrustPilot | 4.5 ☆" button. Using a review score as the secondary CTA is unusual.
3. **Domain icon grid.** A full-bleed 10×4 grid of hairline cells, each holding a monoline domain icon (math operators, atom, leaf/biology, globe, flask, √x, document-clock, code bubble, browser window, database). One cell is highlighted with a hand-cursor glyph, which suggests hover interactivity. The bottom row fades out with a gradient. The grid is decorative "texture" that says multi-domain.
4. **University logo wall.** One row of 7 greyscale wordmarks: Berkeley, Carnegie Mellon, ETH Zürich, MIT, Stanford, UCL, Oxford. There is no caption explaining the relationship (alumni? partners?).
5. **"Hiring across all skills and domains."** Left-aligned H2 (60px) with a 2-line subhead "Hiring PhDs, researchers, subject matter experts…". A rust-outline "View all roles ↗" button is right-aligned. Below sits a **segmented tab control** (Audio / Coding / General / STEM) inside a rounded tray; the active tab is solid teal. Then a **3×2 grid of job cards**. Each card is pastel-tinted with a matching border: H3 title (24px The Future), 3-line truncated description ending in "....", pay range "$55–110/hr" in large Plex, a "Remote" micro-label, and a teal "Apply →" link at bottom right. The tints cycle sage, blush, butter, blue-grey.
6. **Testimonial carousel.** One wide bordered card holding a large quote in The Future (~36px), attribution "Michael J. — United States", and 5 pagination dots. Auto-rotates (the raw text captured a different quote, "Shigeo T. — Canada").
7. **FAQs.** Centred H2 "FAQs" over a single bordered accordion stack of 5 questions (24px Plex). Each row has a blush circular chevron button on the right.
8. **CTA banner.** Pale teal box with a 1px teal border: "Join 100,000+ Experts Earning by Training AI" on the left and a teal "Apply to Alignerr" button on the right.
9. **Footer.** Logo lockup on the left. Two link columns on the right (Home/Jobs/Process · Stories/FAQs/Community rules/Terms of use & privacy), then X and LinkedIn icons in blush circles and a light/dark toggle. A hairline rule sits above "© 2026 Alignerr. All rights reserved."

**Components:** logo lockup with an endorsement ("powered by"), minimal text nav, stat pills, display hero, CTA pair, decorative icon grid, logo wall, segmented tabs, pastel job cards, quote carousel, accordion FAQ, CTA banner, footer with theme toggle.

**Visual design:** A warm, editorial, "calm paper" aesthetic. It reads closer to a wellness or fintech brand than to a gig marketplace. The two-font system works well: The Future's geometric display at 96px against Plex's humanist mono-ish sans. The colour discipline is strong: teal is the only solid fill, so every filled button means "apply"; rust marks secondary actions; pastels separate cards without shadows. Spacing is generous, with roughly 120px between sections. There are no photos, no people and no product UI; all imagery is iconographic. Motion cues: the icon grid hover state, the auto-advancing carousel, and scroll-reveal on cards (see mobile).

**Copy and CTA hierarchy:** Primary is "Apply now" / "Apply to Alignerr" (teal), repeated 3 times (header, hero, closing banner), plus a per-card "Apply". Secondary is "View all roles" (to /jobs) and the TrustPilot button (off-site to reviews). The proof stack is the stat pills, the TrustPilot score, the university logos, the testimonials and "100,000+ experts". The headline is benefit-first and concrete ("get paid").

**Mobile (11 slices):** Header collapses to logo plus hamburger. The hero keeps the 96px look at roughly 80px, so the H1 runs over 4 lines and pushes the CTA below the first viewport, and a large empty band sits above the stat pills. Stat pills wrap 2+1. The CTAs stack full-width-ish and centred. The icon grid shrinks to tiny 10-column cells, which are too small to read as anything. The logo wall becomes a horizontal marquee clipped at the edges. The tabs fit on one row. **The job cards render as empty pastel boxes in 5 of 6 cases.** Their content is gated behind a scroll-reveal animation that never fired in the capture, and the result is about 5 screens of blank coloured rectangles. That is a real risk for slow devices, reduced-motion users and crawlers. The FAQ, CTA banner and footer stack cleanly; the footer uses 2 columns with the social icons and theme toggle below.

**Issues:**
- Stat claims are inconsistent or hard to believe: "$80/hr average pay", while the cards show $30–40/hr writing roles and an "AI Training Specialist… no experience needed… up to $120/hr". "1K+ hired weekly" together with "100,000+ experts" invites scepticism.
- The university logo wall has no caption, which reads as implied affiliation.
- The TrustPilot button is styled as a CTA. It competes with Apply and takes users off-site.
- Job card descriptions are cut off with "...." (4 dots).
- The icon grid takes about 330px of hero-adjacent space with no information.
- The muted 74%-alpha body text on putty is about 4.5:1. That is borderline for the 14px "Remote" labels.
- The FAQ chevron points right rather than down, which reads as navigation, not expansion.
- Mobile: blank cards caused by reveal animation, and the oversized H1.

**Adopt:**
- Pay-forward stat pills above the H1. They are small, scannable and colour-coded.
- A domain-tabbed job preview right on the home page, with pay ranges as the visual anchor of each card.
- A single solid colour reserved for the apply action.
- A warm, non-techy palette that sets them apart from black/neon AI brands.
- A closing CTA banner that restates network size.

**Avoid:**
- Uncaptioned institutional logos.
- A review score used as a button.
- Reveal-on-scroll for primary content.
- "No experience needed, up to $120/hr" copy next to "experts".
- Decorative grids that push content down on mobile.

**Scores:** Clarity 4 · Credibility 3 · Conversion design 4 · Visual craft 4 · Mobile 2

---

## 2. About (`/en/about`)

**Purpose / audience / IA:** Brand story and benefits for candidates who are weighing credibility. The page **is not linked from the header or footer nav**, so it is effectively orphaned and reachable only by URL or search. That alone is an IA miss.

**Wireframe (3 slices):**
1. **Header.** Same as home, except the CTA reads "Apply Now" (title case) where home says "Apply now". The background here is a cooler cream (#FDFCF7), not the home page's putty.
2. **Hero.** Left-aligned H1 "About Alignerr", set in **IBM Plex Sans light (~60px)** and not The Future. A 2-line subhead sits on a cream band. There is no CTA.
3. **Story split.** The section is boxed in a **dashed-guideline "blueprint" frame**: vertical dashed rules run down the page margins, with horizontal hairlines between bands. On the left is a putty panel with H3 "The Alignerr story: Where human expertise meets AI" and 3 paragraphs of copy ("a Labelbox-led initiative… the world's leading AI labs"). On the right is a **product-UI illustration**: 3 stacked expert headshot cards (B&W and colour photos tagged "Law · Korean", "Film · English", "Medicine · Spanish"), an "Instructions: rank outputs best to worst" panel with video thumbnails, a vertical rail of modality icons (translate, image, code, video highlighted in yellow, audio), and a "Rank" column with a dragged card showing the rank-ordering gesture. This is the best explainer visual on the site: it shows what the work actually is.
4. **Benefits grid.** Centred H2 "Benefits of the Alignerr community" (Plex light, ~44px). Below is a **4-up dashed-border tile grid** plus a **single orphan 5th tile** ("AI innovation") alone on a second row. Each tile has a small rounded-square icon in a **saturated primary** (sky blue, red, mustard), which is a different palette from home. Tile titles are Plex 16px with 12px grey body. "Earn extra cash… up to $150/hr".
5. **Demographics tabbed feature.** A rounded putty card. On the left is a mosaic of colourful stock headshots on red/yellow/blue/white rounded tiles. On the right is a vertical tab list: "Demographics" is active, with a paragraph; "Geography" and "Expertise" are greyed out. The interaction is hidden-tab content, so 2 of 3 messages are invisible by default.
6. **Testimonial carousel.** The same component as home, but with smaller quote type and 4 dots. "Sam — Software Eng - Toronto, CA". Note the inconsistent dash formatting.
7. **CTA band.** "Join the Alignerr community" in Plex light ~44px on the left. On the right is a **black** "Apply now" button, which breaks the teal-only primary rule.
8. **Footer.** Standard, but **the theme toggle is missing** here.

**Visual design:** This page is a *legacy design system* (Labelbox-era) only partly re-skinned. The evidence: Plex headings instead of The Future, dashed blueprint gridlines, a black CTA, saturated primaries, and stock-photo people. It feels like a different site from home. The type is weightless and grey on cream, and the 12px benefit descriptions are tiny.

**Copy / CTA:** There is only one CTA (black, at the bottom) and no hero CTA. The pay claim "up to $150/hr" conflicts with home's "$80/hr average" and with Jobs' $10–35/hr listings. "World's leading AI labs" is unnamed.

**Mobile:** Not captured.

**Issues:**
- Orphaned from the nav.
- A split visual system.
- The orphan 5th benefit tile.
- Hidden tab content.
- Low-contrast 12px grey body text.
- A black button off-palette.
- Inconsistent "Apply Now"/"Apply now" casing.
- Stock headshot mosaic undermines authenticity, since none of them are real Alignerrs.

**Adopt:** The annotated product-UI illustration that pairs an expert persona chip (domain + language) with the task UI (instructions → rank). It is a superb "what will I actually do" explainer, and we should build ours with real task types.

**Avoid:** Shipping half-migrated templates. Tabbed content for core proof points. Odd-count grids that leave orphans. Stock faces presented as the community.

**Scores:** Clarity 3 · Credibility 3 · Conversion design 2 · Visual craft 3 · Mobile n/a

---

## 3. FAQs (`/en/faqs`)

**Purpose / audience / IA:** Self-serve support for applicants *and* existing contractors. It is in the main nav, and the active nav item shows a pale teal pill highlight.

**Wireframe (3 slices):**
1. **Hero.** Centred H2-scale "FAQs" (The Future ~60px), a grey subhead, and a **pill search input** ("Search FAQs…", magnifier icon, ~380px wide).
2. **Segmented tabs.** Full-width, 2 segments: "General FAQs" (active, teal) / "Hubstaff FAQs". The Hubstaff tab reveals that time is tracked with Hubstaff time-tracking software, which is never explained elsewhere.
3. **Accordion.** One very long bordered list of **32 questions**, each a 24px Plex row with a blush round chevron. It has no category grouping, and the order mixes pre-apply questions (qualifications, pay) with post-hire distress ("Why was my account suspended or deactivated?", "My account was deactivated and I was not paid for completed work…", "I have an unresolved issue regarding compensation or account deactivation…"). **"How is Alignerr associated with Labelbox?" appears twice.**
4. **CTA banner.** "Join 100,000+ Experts…" plus a teal Apply button.
5. **Footer** with the theme toggle.

**Visual:** Clean and consistent with home: putty background, The Future title, Plex questions. Rows are generous at about 54px. The question type (24px) is larger than a lot of body copy elsewhere, which makes the list feel like a wall.

**Copy / CTA:** The questions are candid and cover real worries (visa, students, work authorization, minimum hours, deactivation, phone number). The FAQ is honest about pain points but frames them badly: three deactivation/payment-dispute questions *in the public pre-sales FAQ* signal a support problem to prospects.

**Issues:**
- No grouping.
- A duplicate entry.
- No deep-link anchors visible.
- No "contact support" fallback at the end.
- Search with no visible empty or result states.
- Right-pointing chevrons for an accordion.
- A distress-heavy FAQ sitting in the main conversion funnel.

**Adopt:** Search at the top of the FAQ. An audience split via tabs (we could use "Applying / Working / Payments / Account"). Answering visa and student eligibility explicitly.

**Avoid:** Flat 30+ item lists. Duplicate questions. Putting account-deactivation disputes in the prospect-facing FAQ without a clear escalation path or SLA.

**Scores:** Clarity 3 · Credibility 3 · Conversion design 3 · Visual craft 4 · Mobile n/a

---

## 4. Jobs / Open Roles (`/en/jobs`), template-level entry

**Purpose / audience / IA:** The job board, the core decision page for candidates. It is in the nav (active state is a grey pill). Each card leads to an individual job detail/apply page (not captured).

**Wireframe (6 slices):**
1. **Hero.** Centred "Open Roles" (The Future ~60px) and the subhead "Join our community of experts and help shape the future of AI." Behind the header and hero is a **soft blurred aurora gradient** (lavender, peach, teal glow, top right). This is the only gradient on the site.
2. **Filter tray.** A rounded container holding a full-width pill **search field** ("Search for jobs") over a **5-segment tab bar** (All · Audio · Coding · General · STEM). "All" is active in teal. There are no filters for pay, language, location or experience level.
3. **Card grid.** 3 columns, about 20 rows (60 cards). It uses the same pastel card as home: a 2–3 line title in The Future 24px, a 4-line truncated description, the pay range, "Remote", and "Apply →".
4. **Pagination.** "Showing 60 of 5,678 roles" plus an outline "Load more roles" button.
5. **CTA banner and footer.**

**Content observed:** All 60 visible roles are **near-identical audio-transcription listings**, nearly all at **$10–35/hr or $15–35/hr**: "Dutch Subject Matter Expert – Audio Transcription (AI Training)" ×5 (variants for New York, Germany, South Africa, Belgium), Marathi ×5, Bengali ×6, Spanish (Spain)… One role is posted as many geo-cloned SKUs. "5,678 roles" is inflated by this cloning, which looks like SEO/programmatic job spam.

**Critical issues:**
- **42 of 60 cards render empty on desktop** (slices 2–6 are mostly blank pastel rectangles). The scroll-triggered reveal animation fails in full-page capture, and it may also fail for crawlers, reduced-motion users and fast scrollers. That gives about 4 screens of nothing.
- **Message mismatch.** The meta description says "Get paid up to $150/hr" and home says "$80/hr average", but the board's default view is entirely $10–35/hr transcription. The default "All" sort should lead with the hero roles that home promises.
- No sort (pay, newest), no language or country filter (the most important axis for this inventory), and no "posted" date or urgency.
- Titles are too long for cards. They duplicate parenthetical tags ("(AI Training)", "(Remote Contract)"), and descriptions are truncated mid-word ("spoken Marath…").
- The "Remote" label carries no information because every role is remote.

**Visual:** Calm and consistent, but the uniform pastel grid of 60 same-sized cards becomes a monotonous wall. The colour tints don't encode anything (domain, pay band), so they are a missed opportunity.

**Mobile:** Not captured for /jobs. Home's mobile shows the same reveal failure.

**Adopt:**
- A search plus category tabs in one framed tray.
- A live count ("Showing 60 of N").
- The pay range as the most prominent element on every card.
- An aurora gradient as a light page-identity cue.

**Avoid:**
- Geo-cloned duplicate listings.
- Lazy-reveal on listing content.
- Decorative colour that encodes nothing; use tint = domain instead.
- Defaulting to the lowest-paid inventory.
- Missing filters for language, country and pay.

**Scores:** Clarity 3 · Credibility 2 · Conversion design 3 · Visual craft 3 · Mobile n/a

---

## 5. Process / Onboarding (`/en/process`)

**Purpose / audience / IA:** Sets expectations for applicants and reduces the anxiety of a heavy verification funnel. It is in the main nav (active pill).

**Wireframe (4 slices):**
1. **Hero.** A strong **teal-to-blue aurora gradient** washes the top right. The H1 "Onboarding at a glance" is set in The Future ~48px. *Capture artifact:* the sticky header rendered about 100px down and overlaps the H1. That suggests a translucent sticky header with backdrop blur that can collide with content when scrolled.
2. **Stepper card.** A floating white rounded card with a horizontal 5-step **progress stepper**: teal numbered circles joined by a hairline (Sign up → Apply for a job → Identity verification → Billing signup → Alignerr onboarding). The note below reads "Some jobs may require additional steps such as a Zara™ interview or domain assessments."
3. **Step 1 card.** A wide 2-column card. Left: a teal "Step 1" chip, H3 "Application and resume upload", and sub-sections (Apply with Google · Resume upload and profile setup "about 30 seconds" · Set your preferences), then a teal "Apply now" button. Right: a butter-tinted panel holding a **UI mock of the sign-up modal** (logo, "Get paid to align groundbreaking AI models with your expertise", "Continue with Google" button, ToS checkbox). Showing the real first screen is excellent.
4. **Sub-card "Opt in to Labelbox Aligner Connect".** A text card with a rust-outline "Explore Alignerr Connect" button. It is an upsell placed in the middle of the steps.
5. **Steps 2, 3, Zara, 4, 5.** Stacked full-width cards, each with a Step chip, H3 and sub-heads: "Identity verification" (phone SMS plus **Persona** ID capture), "Zara™ interview + Additional assessments" (no step chip, labelled as conditional), "Contract and billing setup" (**Stripe Connect or PayPal**; a "Check status in Alignerr app" teal button; candid copy: "we apologize for any redundancy"), and "Alignerr onboarding" (Labelbox Platform intro, **Discord**). **The right halves of steps 2–5 are blank**. The illustration slots never loaded or were never made, so each card is half empty.
6. **"After onboarding: Key Alignerr tools and systems to know."** An eyebrow label plus H2. 3 pastel cards (Stripe Connect or PayPal · Discord · Labelbox Platform), each with an **empty top area** where logos or icons should be.
7. **FAQ excerpt.** "Frequently asked questions" with 5 relevant accordion items.
8. **CTA banner and footer.**

**Visual:** This is the most "product-like" page. Stepper, chips and card stacking give a clear rhythm. The gradient hero adds energy. But the missing media make long stretches feel unfinished.

**Copy / CTA:** Very transparent about the third parties involved (Google, Persona, Stripe, PayPal, Discord, Hubstaff, and Zara, the AI interviewer). That is good for trust. CTAs are Apply now (Step 1), Check status in app (Step 4), Explore Connect (secondary) and the closing Apply.

**Issues:**
- Empty illustration columns.
- Empty tool-card icon slots.
- The header overlap.
- The Zara step is outside the numbered sequence, so the stepper shows 5 steps while the content has 6.
- No time estimates per step except "30 seconds".
- No "what happens if rejected" or typical wait time.
- The "Connect" upsell interrupts the flow.

**Adopt:**
- The stepper plus per-step deep cards.
- A real UI screenshot of step 1.
- Naming every third-party tool upfront (ID verification, payouts, comms) with a "tools you'll use" row.
- An embedded contextual FAQ subset.
- A "Check status" CTA for people already mid-funnel.

**Avoid:**
- Half-empty 2-column cards.
- Conditional steps that break the numbering.
- Burying the expected total time to first paid task.

**Scores:** Clarity 4 · Credibility 4 · Conversion design 4 · Visual craft 3 · Mobile n/a

---

## 6. Community Rules (`/en/rules`)

**Purpose / IA:** The code of conduct for contractors. Footer-only link.

**Wireframe (1 slice):** A centred circular pale-blue badge with a 3D-ish coloured version of the Alignerr logo. H2 "Community rules" (The Future ~28px). A single rounded bordered card with 2 intro paragraphs and a 4-item bulleted list with bold lead-ins (**Excellence**, **Integrity**, **Confidentiality**, **Community**), then the footer. There is no CTA banner.

**Copy:** Stern and punitive: "This is a workplace… Non-compliance… will jeopardize your account", "We… have logs of screen activity", "immediate banning". Surveillance is disclosed here rather than in Process.

**Visual:** Tidy, but the 14px grey body in a 900px-wide measure (about 130 characters per line) is hard to read. The bullets use a hyphen-dash pattern ("Excellence - ") rather than proper typographic structure.

**Issues:** Line length; tone with no reciprocal commitments (what Alignerr owes contractors); no last-updated date; no link to an appeals process.

**Adopt:** A short, scannable 4-pillar code of conduct.

**Avoid:** One-sided punitive tone. Disclosing screen monitoring only in rules copy.

**Scores:** Clarity 4 · Credibility 3 · Conversion design n/a (2) · Visual craft 3 · Mobile n/a

---

## 7. Stories (`/en/stories`), template-level entry

**Capture note:** The English capture (`/en/stories`) and the Arabic one returned **"upstream request failed"**, a bare white error page in monospace type. That is itself a finding about origin reliability. The template below is reconstructed from the DE/ES/IT/JA/ZH captures (all of which show English content) and the EN raw text.

**Purpose / IA:** A social-proof library. In the main nav.

**Wireframe (2 slices):**
1. **Hero.** Left-aligned H1 "Stories from our community" (The Future ~48px, 2 lines) and a grey subhead. A rust-outline **"Shuffle Stories"** button with a refresh icon sits on the right. Shuffle is a novel, playful control.
2. **3-column grid of story cards.** Each card has a blush-framed media area at the top (a 16:9 inset placeholder with a centred dot, presumably a video or photo that **never loaded**), a region label ("North America"), and a 6–8 line testimonial in 14px Plex. There is no name on the card (the name is inside the quote text), no role, no photo and no rating.
3. **Load More** (solid teal) plus "Showing 6 of 124 stories".
4. **CTA banner and footer.**

**Issues:**
- **Duplicate testimonials.** Two consecutive stories use almost identical "clear instructions and timely payments… especially during my sick leave" copy, which looks templated or fabricated.
- The only filter is region, and every card shown is "North America", although the site has 7 languages.
- No names, roles or domains, so there is little credibility.
- Empty media frames.
- Load More is styled as a *primary* teal button, which competes with Apply.

**Adopt:** Shuffle as a lightweight way to browse. A count of the total stories.

**Avoid:** Anonymous, regional-only attribution. Near-duplicate quotes. Media placeholders that never resolve. A primary-styled Load More.

**Scores:** Clarity 3 · Credibility 2 · Conversion design 2 · Visual craft 3 · Mobile n/a

---

## 8. Terms of Use & Privacy (`/en/privacy`)

**Purpose / IA:** Combined "Terms of Use and Alignerr Applicant Privacy Notice", about 9,100 words. Footer link "Terms of use & privacy".

**Wireframe (1 slice captured, so the page is truncated):** A centred rounded card (~680px) on putty with H1 (The Future ~28px), an underlined H2 "Terms of Use", the effective date (September 11, 2025), and contact details (support@ email, a phone number, an SF mailbox address). Legal body in 14px Plex grey follows, with bold and underlined anchor links to sections (limitations of liability, the class-action waiver/arbitration) and an ALL-CAPS arbitration notice.

**Issues:**
- Terms and privacy are merged into one URL slugged `/privacy`.
- There is no table of contents or sticky section nav for a 9,000-word document.
- Grey 14px text in a card makes long reading hard.
- No plain-language summary.

**Adopt:** Contact details and the effective date at the top. In-page anchors to the critical clauses.

**Avoid:** Merging legal documents. Leaving a long document without a TOC or summary.

**Scores:** Clarity 3 · Credibility 4 · Conversion design n/a (2) · Visual craft 3 · Mobile n/a

---

## 9. Labelbox product page for Alignerr (`labelbox.com/products/alignerr`)
_(entry appended below after review)_

---

## 10. Localized variants (AR, DE, ES, IT, JA, ZH): localization quality

Method: the first 2 slices of each localized page were viewed (both slices where a page has 2 or more) and compared against the EN template. All locales use the same templates. Locale is a URL prefix (`/de/…`). **No language switcher is visible anywhere in the header or footer**, so users can't discover or change locale.

### Arabic (`/ar`)
- **RTL mirroring is applied at the layout level.** `dir=rtl` flips the header (logo right, CTA "تقدم الآن" left), the stat pills, card text alignment, the "Apply →" position, the testimonial dots, the FAQ chevrons (moved to the left but still pointing right, *not mirrored*), the footer columns and the logo-wall order. That is a decent structural job.
- **Content is mostly untranslated.** The hero H1 "Where experts get paid to train AI", the subcopy, the CTA "Apply to Alignerr", the stat-pill labels, every job card, the testimonials and all 32 FAQ questions stay in **English inside an RTL container**, which causes **bidi punctuation bugs** everywhere: ".and on your schedule", "hr/$80", "+1K", "?What is Alignerr", "hr/$40-120", "Remove….". Only the nav, a few section H2s ("باب التقديم مفتوح", "الأسئلة الشائعة"), and About/Process body copy are in Arabic.
- **Arabic typography falls back to a system Arabic font.** The Future and Plex have no Arabic glyphs and no Arabic webfont is specified, so the H1s look heavier and mismatched.
- **Tab state bug.** On Home and FAQs, the active teal pill sits under one tab while the white "active" label colour renders on a different tab ("General" white-on-cream, so it is invisible). The segmented control's index isn't mirrored for RTL.
- **About (AR)** shows an **isometric red/yellow/blue/black cube illustration** in the hero that the EN capture lacks. The "Alignerr story" block stays in English. The benefits tiles and Demographics are translated, and the orphan 5th tile sits at far right.
- **FAQs (AR).** The sticky header rendered in the middle of the page with a transparent background, overlapping accordion rows (the header has no solid background when scrolled).
- **Process (AR)** is the best-localized AR page: the H1, stepper labels and Step 1 are in Arabic. Step 2 "Apply for a job" and Step 3 "Identity verification" fall back to English, with a mixed "Step 3" vs "الخطوة 4" chip. This capture also shows the **illustration panels populated** (mini job cards "Finance & Accounting Expert, Up to $150/hr", the Persona "Getting Started / Begin verifying" mock, and the Stripe "Sign some paper work" mock), which confirms the blanks on EN were reveal or loading failures.
- **Rules and Privacy (AR):** English text right-aligned in RTL (punctuation at the wrong end). Footer partly translated.
- **Jobs and Stories (AR):** **"upstream request failed"**, a hard origin error with no branded error page.

### German (`/de`)
- **Chrome translated:** nav (Jobs · Prozess · Geschichten · FAQ), CTA "Jetzt bewerben", section H2 "Wir stellen ein", the jobs search placeholder "Nach Job suchen…", the footer (partly; "Community rules" and "Terms of use & privacy" stay English).
- **Home hero untranslated:** H1, subcopy, stat pills and "Apply to Alignerr" are English, as are "View all roles" and the testimonial.
- **Broken hero image on DE desktop.** The icon grid failed to load and shows the **browser broken-image alt text "Where experts get paid to train AI"** at top left with about 300px of blank space. That reveals that the grid is a single image whose alt text duplicates the H1.
- The home job preview shows a **different role set** per locale (DE: Marketing Task Author ×2 duplicates, Robotics Technician, AI Policy Analyst…), so the feed varies by geo or time.
- **About (DE) is fully and fluently translated** ("Über Alignerr", "Die Vorteile der Alignerr-Community", "bis zu 150 $/Stunde"), with one typo ("Aligner arbeiten gemeinsam"). The cube hero illustration is present.
- **FAQs (DE): 100% English** under a German nav. The FAQ hero picks up the teal aurora gradient (EN FAQ didn't, so the variants are inconsistent).
- **Process (DE):** H1 "Einführung auf einen Blick" and Step 1/4 copy are German. The stepper labels, Step 2, Step 3 and the "Step 3" chip are English, alongside "Schritt 1/2/4". The illustrations load here.
- **Jobs (DE):** "Open Roles" H1 and subhead in English. The same English transcription inventory, the same blank-card reveal failure after card ~18.
- **Rules, Privacy, Stories (DE):** entirely English apart from the nav and footer.

