# Handshake (joinhandshake.com) — Teardown of AI-related content, research, network trends, about/company/press pages

Scope: 53 captures (49 desktop, 4 mobile) covering About, Careers, Newsroom/Press, Blog (network trends / employers / career centers / our team), Employer resources (webinars, reports), Learn (AI careers / topics / courses), Network Trends (reports, data hubs), Research (AI research hub, research articles, benchmarks hub, benchmark leaderboards) and a legal/research page. All slices viewed in order. Slice path prefix: `scratchpad/slices/handshake/`.

Design tokens referenced (from `computed_styles.json`, joinhandshake.com/ai/ pages, which share the main site's system): primary family **Noi Grotesk** (Regular dominant, Medium for emphasis), body 16px / 22.4px line height, letter-spacing tightened (-0.24 to -0.96px), text ink `rgb(20,21,28)` and 60% ink for secondary, page bg `#F8F8F8`, dark band `rgb(20,21,28)` / footer deep teal `rgb(5,35,38)`, accent cyans `#7AF3FF` / `#00D3D8`, radii 8 / 12 / 16 / 24px with pill 99px. The main marketing site also uses a condensed heavy display face (Handshake wordmark style, compressed grotesk) for H1s and a lime/chartreuse brand accent (~`#D4F85A`).

---

## 1. About — `/about` (desktop + mobile)

**Purpose / audience / IA:** Corporate identity page for press, investors, candidates, partners. Reached from footer "Company > About". Sits beside Careers ("Join us"), Press, Blog.

**Wireframe (desktop, 6 slices):**
1. Global header: italic condensed "Handshake" wordmark left; centered text nav (Employers, Job seekers, Career centers, AI Skills Studio, Handshake AI, Research); right: outlined "Log in" + solid near-black "Sign up" (8px radius, small).
2. Hero: small "About us" eyebrow centred, then a giant 2-line condensed ultra-bold H1 "The career network for the AI economy" (~130px at 1440), black on white.
3. Full-bleed-ish (16px inset) rounded (~24px) lifestyle photo: two Gen Z students looking at a lilac phone under trees — warm, candid, shallow depth of field.
4. Centered statement H2 (Noi Grotesk regular ~36px) "Handshake is the best place to learn, earn, and grow your career." + centered paragraph with the scale claims (25M knowledge workers, 1,600+ institutions, 1M employers, "only three-sided job marketplace").
5. "Letter from the CEO" card: white card with 24px radius on a pale blue-grey page, with a second tilted ghost card behind it (stacked-paper effect); lime "H" app icon, H3, 6 short paragraphs, handwritten SVG signature, name/title. Nice editorial touch.
6. Leadership: 12-col grid, label "Leadership" in left 3 cols, 3-up portrait grid in right 9 cols. ~20 people. Portraits are greyscale cut-outs on saturated radial-gradient squares (lime, lilac, cyan, blue), 12px radius; name (20px) + title (13px, muted lavender-grey).
7. Board of Directors: same layout, 9 people; one portrait is missing — Alastair Mitchell shows only a blue gradient square (no photo).
8. Office locations: left label; right lead paragraph (24px) about amenities; 2x2 photo cards (SF Financial District, NY Flatiron, UK, Bangalore), stock city photography.
9. "Our story": left label + year list (2014, 2019, 2020, 2024, 2025 — active year black, others light grey), right image + 2 statements. Scroll-driven timeline (sticky years). Only 2014 content visible in static capture.
10. Footer: dark teal (#052326) band with rounded top corners; left tagline "The career network for the AI economy" + App Store / Google Play badges; 3 link columns (Students, Handshake AI [Fellowship program, Opportunities, Legal, Help center], Employers, Career centers, Company, Support); giant lime italic "Handshake" wordmark spanning full width; legal row + LinkedIn/TikTok/Instagram icons.

**Components:** text nav, auth button pair, display hero, inset rounded photo, statement block, letter card with signature, portrait grid, location cards, sticky scroll timeline, mega-footer with wordmark.

**Visual design:** Two-family system — condensed black display (H1 only) vs. neutral grotesk for everything else. Colour is restrained: black/white/pale-blue-grey page tint, colour only lives in the portrait gradients and the footer lime. Generous vertical whitespace (120–160px section gaps). Light theme with dark footer.

**Copy & CTA:** No CTA on page body at all — no "Join us", no "Press kit", no "Contact". Only nav Sign up. Trust = scale stats in prose (not visualised), leadership+board faces, VC names (Kleiner, EQT, Spark, True, Notable).

**Mobile (23 slices):** Hamburger + lime H app icon; H1 wraps to 5 lines at ~200px type — takes 1.5 screens before the photo. Portrait grid goes 2-up with 28px names — leadership + board consumes ~10 screens of scrolling. Office cards stack 1-up; **Bangalore image is broken on mobile** (broken-image icon + alt text "Bangalore, India" then the label repeated). Timeline becomes years-left / text-right two-column. Footer collapses to accordions (Students, Handshake AI, Employers, Career centers, Company, Support), wordmark, app badges.

**Issues:** No CTA/dead end; missing board photo (desktop) and broken Bangalore image (mobile); scale stats buried in paragraph; mobile page length (~23 viewports) with no jump links; muted lavender title text (~#8E8EA8 on #EFF2F8) is low contrast (~3:1); timeline hides content behind scroll interaction.

**Adopt:** CEO letter card with stacked-paper shadow + signature (humanises an AI-labour company); greyscale-on-gradient portraits using brand palette as a unifying treatment; label-left/content-right 3/9 grid for corporate sections.
**Avoid:** No CTA; giant H1 on mobile; full board grid on mobile (use horizontal scroller or compact list).

**Scores:** Clarity 4 · Credibility 4 · Conversion 1 · Visual craft 4 · Mobile 2

---

## 2. Blog post template — `/blog/<category>/<slug>` (8 samples, desktop)

Samples viewed: career-centers/ai-skills-studio-office-hours-september-2026 (webinar recap), employers/pnnl-ai-sourcing-specialized-talent (customer spotlight — **rendered fully blank**), network-trends/college-students-need-mentors-alumni-can-help, network-trends/foundation-of-trustworthy-ai ("The water we swim in", Handshake AI research essay), network-trends/handshakes-third-annual-campus-to-career-report (**rendered fully blank**), network-trends/is-college-worth-it (survey report with charts), network-trends/trends-in-resources-gen-z-uses-for-job-hunting (survey report with charts), our-team/my-journey-to-handshake-ai-jonathan-quartin (employee Q&A).

**Purpose / audience / IA:** Content marketing + thought leadership for three audiences (career centres, employers, students) and, increasingly, the AI research community. Sits under a "Resource library" (breadcrumb pill with lime H icon + Search at top right). Category tags (Article / Handshake Network Trends / Data insights / Customer spotlights) are the only taxonomy shown.

**Wireframe (common template):**
1. Header (same global nav). Note the auth button pair is **inconsistent across templates**: About/our-team pages = "Log in" (outline) + "Sign up" (solid); network-trends posts = "Sign up" (outline) + "Log in" (solid); career-centres post = "Log in" + "Contact us".
2. "Resource library" pill (left) + "Search" with magnifier (right) — sub-nav for the content hub.
3. H1 in the condensed heavy display face, left-aligned, ~72–80px, 1–2 lines.
4. Byline row: "By <author>" small left; tag pills (outlined, 999px radius, 11px) + "..." overflow pill right.
5. Hero image: full content width (~1380px), 24px radius, ~16:9 crop. Styles vary wildly: stock lifestyle photography (campus building, mentoring café, library group), 3D glassy sparkle render on a cyan-to-periwinkle gradient (AI essays), and a black collage with lime/cyan squares + greyscale cut-out portrait (employee story — the strongest, most on-brand).
6. Body: 12-col grid; left 3 cols = sticky rail ("Learn how Handshake can help you" lead form with Work email + Number of early hires + dark "Talk to us" button on employer/career-centre posts; then "SHARE THIS POST" with X, LinkedIn, Facebook, Telegram-style send, copy-link icons). Right ~6 cols = article column (~520px measure, 15px body, 1.6 LH). Dek as H2 (28px), then H2/H3 subheads in Noi Grotesk Medium.
7. Rich content blocks seen: pull-quote in large italic (40px) centred with attribution; grey (#F0F3F8) callout panel (epigraph, citation box); numbered references list; BibTeX citation block; inline "next in series" rows (thumbnail + title + arrow link) separated by hairlines; embedded chart images (bar charts in blue/navy or lime/olive palettes with Handshake wordmark watermark); interview transcript with bolded speaker names.
8. "Related stories" band on dark teal with rounded top: 3 cards (image, title 20px white, 2-line excerpt, tag pills). One card variant is a solid teal "text-only" tile.
9. Standard mega-footer with lime wordmark.

**Visual design:** Editorial and calm — black display H1, plain grotesk body, blue (#2E6AFF-ish) inline links, lots of white. Imagery is inconsistent across posts (stock photo vs 3D render vs collage). Charts are static PNGs with two unrelated colour schemes (Google-Sheets-like blues vs brand lime/olive).

**Copy & CTA:** Primary conversion is the left-rail lead form ("Talk to us") on B2B posts; none on AI essays / employee stories except nav. "Download the report here" is a text link on the campus-to-career post. AI essay adds academic credibility (references, BibTeX, author names).

**Issues seen:**
- Two of eight samples (PNNL, Campus to Career) render **completely blank** in capture — client-side render failure; raw text for PNNL even leaks a CMS error string: `[@portabletext/react] Unknown block type "customImage"` into page content.
- Webinar post has a ~300px empty gap where the video embed should be; mentors post has a ~400px empty gap after "watch Hannah's story below" (embed not rendering).
- Trends-in-resources post: lead form rail collapsed to ~30px wide (inputs as slivers, "Tal / to / us" wrapping vertically) and the first chart image is **cropped on both sides** (title truncated "...indicates job networks are the most used").
- Related-stories images frequently missing (blank tiles with text pushed down) — lazy-load fails.
- Header auth button order/labels change between posts.
- Old content (2020–2023 COVID-era surveys) sits under the same "AI economy" chrome with no date shown — no publish date anywhere on the template.
- Chart styles inconsistent; charts are images, not accessible tables.

**Adopt:** Research-grade essay furniture (references list, "Please cite this work as" + BibTeX box, series navigation) — directly relevant for an expert AI-training platform publishing about data quality. Sticky left rail combining contextual lead form + share icons. Dark "Related stories" band to end every article. Collage hero (black + brand squares + greyscale cut-out) for people stories.
**Avoid:** No publish date; image-based charts; mixing stock photography with brand renders; per-template CTA inconsistency; embeds without fallbacks.

**Scores:** Clarity 3 · Credibility 3 (4 for the AI essay) · Conversion 3 · Visual craft 3 · Mobile n/a (no mobile captures)

---

## 3. Careers — `/careers` (desktop + mobile)

**Capture state:** All 9 desktop slices and both mobile slices are **pure white** — the page failed to render (likely client-side app/ATS embed waiting on JS or a cookie wall). Analysis below draws on the page text in `raw/handshake/joinhandshake_com_careers.md`.

**Purpose / audience / IA:** Recruiting page ("Join us" in footer Company column). Unusually, it doubles as an **entry point for AI Trainer gigs**: the open-roles block has two tabs, "Careers at Handshake" and "AI Trainer", with filters (All departments, All locations, Employment Type) and a live count ("Showing 78 roles").

**Inferred structure from text:** H1 "Join us" + mission statement ("human opportunity will continue to be expanded and rewarded by AI") + "View open roles" anchor CTA → Values (5 cards: Students first, Olympic pace, Own the outcome, Invent and reinvent, Leave nothing to chance) → Benefits (4 tiles: Health & wellness, Financial support, Growth, Time off — no detail text) → Open roles list (role title, department e.g. "HAI Delivery Ops", "HAI Research", location, "Apply" button per row). Roles include AI Red Teamer, AI Model Policy Trainer, Member of Technical Staff Evals/Post-Training, Forward Deployed Engineer — showing how Handshake AI staffs its data operation.

**Issues:** Blank render on both viewports is a critical credibility failure (the page a candidate lands on from LinkedIn shows nothing). Every text string is duplicated in the DOM (visible in raw text: each heading twice) — suggests hidden mobile/desktop duplicates, bad for screen readers. Benefits have no substance. "Olympic pace … hours" value copy may deter some candidates.

**Adopt:** Tabbed roles list that separates **staff roles** from **expert/trainer gigs** with shared filters and a live count — a clean way for our platform to route full-time applicants vs contributors. Department labels that reveal org (Delivery Ops, Research).
**Avoid:** JS-only rendering of the job board with no server-rendered fallback; duplicated DOM text.

**Scores:** Clarity 2 (content good, render failed) · Credibility 1 · Conversion 2 · Visual craft n/a (1 as captured) · Mobile 1

---

## 4. Employer resource / on-demand webinar template — `/employers/resources/<slug>` (12 samples, desktop)

Samples: advancing-learning-expanding-opportunity-ai-and-early-talent (Google closing keynote), codex-creator-challenge-ai-showcase (OpenAI co-branded), early-talent-in-the-ai-economy (New York Life), from-uncertainty-to-advantage (ServiceNow / Wake Forest), gen-zs-ai-advantage (McKinsey / SUNY), insider-look employer roadmap, insider-look career-services roadmap, student-ai-spotlight, the-early-talent-paradox (Anthropic / Salesforce), unfiltered Gen Z panel, watch-now episode 1 and episode 2 (Gen Z and AI's impact on recruiting). All share one template; each is only 2 slices tall (very short page).

**Purpose / audience / IA:** Gated-feeling (but actually ungated) video library for employer recruiters and university career services, mostly recordings of Handshake's own event (a "Handshake [event logo]" series with Day 1 / Day 2 keynotes). Lives in the same "Resource library" as the blog.

**Wireframe:**
1. Global header + "Resource library" pill (light grey fill this time, vs. no fill on blog) + Search right.
2. Two-column hero (6/6): left = condensed display H1 (~64px, 3–4 lines), bold 22px dek naming partner brands ("Experts from Anthropic and Salesforce unpack…"), 15px summary paragraph, optional bullet list of sessions with speaker names and titles. Right = grey (#F0F3F8) card (16px radius) holding a video thumbnail with circular dark play button, then "Watch the video" H3 and the literal helper text "Watch the video above".
3. Thumbnails are a consistent templated system: royal blue (#3B5BFF-ish) slide with event logo top-left, "Day 1/Day 2" pill, big white "Opening keynote"/"Closing keynote"/"Employer roadmap" title, and speaker headshots on lilac squares with name + company logo (Google, Anthropic, Salesforce, McKinsey, SUNY, ServiceNow, Wake Forest). Variants: lilac slide with condensed black type ("Virtual event"), dark teal slide with lime condensed type (Gen Z series), black "AI Showcase" with gradient wordmark (OpenAI x Handshake).
4. Related row: 3 cards (image 16:9, 12px radius; title 20px; 2-line excerpt with ellipsis; tag pills Factsheet / Video / Webinar / Access + "..." overflow).
5. Mega-footer.

**Visual design:** Clean, but feels like a landing-page stub — hero + 3 cards + footer. Cards use the same light-on-white style; no dark related band here (differs from blog). Big partner names provide all the colour.

**Copy & CTA:** The only CTA is the play button. No registration form, no "Request demo", no "next episode" link even on a two-part series. Trust is carried entirely by partner logos/speaker names (Anthropic, OpenAI, Google, McKinsey) — a strong borrowed-credibility play.

**Issues:** "Watch the video above" when the video is to the left/above the heading of its own card — confusing microcopy. Episode 1 and Episode 2 share an identical thumbnail and neither links to the other. Related cards are the same three items on nearly every page (non-contextual). Typo in Episode 2 dek ("the early early career landscape"). No date, duration, or transcript; no captions indicated; no download of slides. Header button order differs again (Sign up outline + Log in solid).

**Adopt:** Templated video-thumbnail system (event logo + session label + speaker cut-outs with company logos) — cheap to produce and instantly signals who is speaking; for us: "Expert panel" thumbnails showing contributor credentials. Bulleted session agenda with speaker names/titles beside the player.
**Avoid:** Video pages without duration/date/transcript; no series navigation; generic "related" feed; dead-end with no conversion.

**Scores:** Clarity 4 · Credibility 4 · Conversion 1 · Visual craft 3 · Mobile n/a

---

## 5. AI Skills Studio — Learn hub: career/topic listing template — `/learn/careers/<career>` and `/learn/topics/<topic>` (5 samples, desktop)

Samples: careers/ai-for-marketing, careers/ai-for-teaching, careers/ai-in-sales, topics/ai-assistants, topics/ai-for-data-analysis.

**Purpose / audience / IA:** Student-facing upskilling catalogue ("AI Skills Studio" in primary nav). Listing pages group "missions" (short guided projects) by career path or topic. Breadcrumb "AI Skills Studio > AI in Sales" appears on some (teaching, sales) but not others (marketing, both topic pages) — inconsistent.

**Wireframe:**
1. Header — this sub-site uses "Log in" (outline) + "Sign up" (solid) order.
2. Optional breadcrumb (13px grey with chevrons) at left of a 1200px container.
3. Centred hero: a small 3D icon (~80px; glossy lime-to-cyan gradient object with black extruded side — target, dollar coin, notebook, sparkle, bar chart), H1 in **Noi Grotesk Regular ~40px** (not the condensed display face), 1–2-line centred subtitle.
4. Mission card grid: 3 columns × N, cards ~250×230px, 1px #E5E7EB border, 24px radius, white. Card = partner logo (32px: Figma, Google, Lovable, Gamma, Replit, OpenAI, Clay, Notion, Slack, SNHU), title 20px (2 lines), 2-line grey description with ellipsis, footer chips: category chip (grey fill, "AI in Marketing") + duration chip (outline, "45 min"). Teaching cards omit the duration chip. Last row often orphaned (1 or 2 cards).
5. "Partners — Build with cool tools for free." 3×4 grid of horizontal partner tiles (logo 48px + name + "N missions"). Handshake's own tile uses the lime H square.
6. Footer — note: on Learn pages the footer is **near-black (#14151C)** rather than the dark teal used on the corporate/blog pages.

**Visual design:** Very light, airy, app-store-like. Lots of whitespace; colour comes only from third-party logos and the 3D hero icon. Typography switches to regular-weight grotesk for H1, which makes this feel like a different product than the marketing site.

**Copy & CTA:** No CTA on listing pages beyond clicking cards; no filters, no search, no sort, no progress state. Cross-tagging is confusing: the "AI in Marketing" page includes cards tagged "AI Assistants"; "AI in Sales" includes "AI in Marketing" cards; topic "Data Analysis" shows two cards both tagged "AI in Marketing".

**Issues:** Inconsistent breadcrumb presence; chip taxonomy conflicts with page taxonomy; orphaned last rows; partner grid repeated identically on every page (and on detail pages) — heavy repetition; no counts in hero ("12 missions · ~5 hrs"). No mobile captured.

**Adopt:** Card anatomy (tool logo + outcome-led title + duration chip) is ideal for our **task/assessment catalogue** ("Rate 20 math proofs · 25 min · Pays $X"). 3D gradient hero icons per category give a cohesive, ownable category system cheaply. Partner tiles with mission counts = social proof via tool ecosystem.
**Avoid:** Taxonomy mismatch between page and chips; no filters on a growing catalogue; repeating the same partner block everywhere.

**Scores:** Clarity 4 · Credibility 4 · Conversion 2 · Visual craft 4 · Mobile n/a

---

## 6. AI Skills Studio — mission detail template — `/learn/<mission-slug>-<hash>` (3 samples, desktop)

Samples: create-custom-images-and-videos-with-ai (with Google), how-evals-improve-ai-models (with Handshake), teach-ai-to-write-in-your-voice (with OpenAI).

**Purpose / audience / IA:** Pre-start landing for a single mission. Breadcrumb "AI Skills Studio > Google > Create Custom Images…" (partner as middle level) on two of three; the OpenAI one has none.

**Wireframe:**
1. Breadcrumb.
2. Narrow centred column (~460px): H1 32px regular in black + partner suffix in 50% grey ("with Google") — elegant two-tone title.
3. Summary paragraph; "Requirements: A Google account to access Gemini." line.
4. "What you'll learn" (H4) with checkmark list; "What you'll build" (H4) paragraph.
5. CTA row: solid near-black "Start mission" button (8px radius, 16px) + clock icon + "25 min".
6. Partner card (logo + name + "3 missions"), full column width, bordered.
7. "Related skills — Pick a skill you want to learn and get started." + "Browse all skills →" right; 3×2 mission card grid (same card as listing).
8. Partners grid; footer (near-black).

**Notable for our product:** "How Evals Improve AI Models" is Handshake's own mission teaching students to "distinguish pretraining from post-training", "evaluate responses using consistent criteria and specific evidence" and "write a short evaluation comparing two AI-generated stories" — i.e. a **top-of-funnel recruiting/assessment funnel for AI-trainer work disguised as upskilling**. It has no Related skills block (dead end apart from Partners).

**Issues:** No preview of what the mission looks like (no screenshot/steps count); no indication whether sign-up is required before "Start mission"; no outcome credential (badge/certificate) shown although "showcase … to potential employers" is promised; breadcrumb inconsistency.

**Adopt:** Two-tone title with partner suffix; Requirements line; learn/build split; CTA paired with time estimate — maps directly onto our **qualification test / onboarding task** detail page (what you'll be assessed on, what you'll produce, time, requirements, pay). Using an "evals" micro-course as a recruiting funnel is a strong strategic pattern.
**Avoid:** Hiding the post-click experience; no credential visual.

**Scores:** Clarity 5 · Credibility 4 · Conversion 4 · Visual craft 4 · Mobile n/a

---

## 7. Legal — Research Participation Terms — `/legal/research` (desktop)

**Purpose / audience / IA:** Terms for people invited to Handshake UX research sessions (paid participation). Part of the "Legal hub"; left nav lists all policies including "Handshake AI Terms of Service", "Handshake AI Contractor Agreement", "Handshake AI Fellowship Referral Program Terms", "Handshake Access Terms", Privacy group (Privacy Policy, Cookie Policy, Data Privacy Framework Notice, Privacy Center), Courtesy translations (German/French).

**Wireframe:** Full-width lime (#D4F85A) band (~210px) with centred condensed "LEGAL" wordmark-style H1 in near-black; global nav sits on the lime. Below: 3/9 grid — left sticky policy nav (14px grey links, nested indents, active item bold black), right H1 40px "Research Participation Terms and Conditions", "Last updated February 9, 2026" grey, then numbered clauses with bold-underlined clause titles, blue inline links to Privacy Policy, and a bold acknowledgement paragraph. Mega-footer.

**Notable copy:** Recordings "are and will be the sole and exclusive property of Handshake"; payment stated in invitation and paid at end; age 18+.

**Issues:** Lime band + black type is high-contrast and fine; left-nav grey links (#6B7280-ish on white) are acceptable. No table of contents for long docs, no plain-language summary, no print/PDF. Bold-underline clause titles look like links.

**Adopt:** Persistent legal-hub sidebar exposing **contractor-specific terms side by side with privacy** — for our expert platform, put Contractor Agreement, Payment Terms, Data Use and Privacy in one navigable hub with "Last updated" stamps. Add a plain-English summary box on top (Handshake lacks it).

**Scores:** Clarity 4 · Credibility 4 · Conversion n/a (3) · Visual craft 4 · Mobile n/a

---

## 8. Network Trends — legacy report pages (microsite v1) — `/network-trends/2023-forges-ahead`, `/network-trends/events`

**Purpose / audience / IA:** Older "Handshake | Network Trends" research sub-brand for employers and career centres. Own header: italic Handshake wordmark + slash + "Network Trends" in teal italic, centre tabs "Reports / Events / Blog" (active tab greyed out — inverse of convention), right "Log in" text + black "Sign up" button. This header is entirely different from the main site's global nav.

**2023 Forges Ahead:** Decorative hero strip of gradient lime/cyan rounded "pegboard" shapes (~215px) → centred H1 in **Arial/Helvetica 56px** (looks like a font fallback, not the brand face) + subtitle → 3/9 grid: left rail "Share the report with your professional network." + coral "Download the report" link + 4 small outline share icons + in-page anchors (Key takeaways, Learn more); right column intro copy with underlined links, black "Read the report" button, "Key takeaways" numbered list (6 bold lead-ins), an image-based stat panel (81% / 82% / 86% in green). Then **~400px of empty white** (embed failed) before the footer.

**Events:** Header + split intro (H2 "Handshake Network Trends" left; italic description right) → hairline → large dark-teal promo panel: white card "EVENT / Handshake Access 2024 / May 1–2 • Virtual – Reserve your spot… / Register now →" beside a bold illustrated "Access" logotype (lime/cyan/pink/blue letterforms) → "Recently recorded webinars" 2 cards (illustration/photo, title, desc, "Watch the recording →") → "Additionally Recorded Webinars" list (date OCT. 2021 / JAN. 2021 left, title + desc + "Watch now →" right) — **the same two webinars repeated** → dark teal "Sign up for Handshake Network Trends emails" band with work-email input + lime Subscribe button → footer.

**Issues:** Stale: promoting registration for a **2024** event in 2026; newest webinar is from 2021; duplicated content in two sections; broken embeds; fallback fonts; sub-brand nav inconsistent with main site; active tab rendered as disabled-grey.

**Adopt:** The email-capture band for research/insights ("Stay on top of the trends…") and date-left list layout for archives.
**Avoid:** Leaving dated event promos live; duplicating lists; letting a sub-brand drift from the main design system.

**Scores:** Clarity 3 · Credibility 2 · Conversion 3 · Visual craft 2 · Mobile n/a

---

## 9. Network Trends — annual report landing pages (microsite v2) — `/network-trends/class-of-2024-graduation`, `class-of-2025-career-outlook-report`, `class-of-2025-graduation`, `class-of-2026-outlook`, `gen-z-career-goals-ai-economy`

**Purpose / audience / IA:** Campaign-style landing pages for flagship survey reports, each with a unique art direction, used for PR and lead-gen ("Download the report"). Minimal header: "Handshake | Network Trends" lockup left + single pill "Download the report" CTA right (no global nav).

**Per-page art direction:**
- **Class of 2024 graduation** ("Catching up with the Class of 2024"): blue sky photo background, lime condensed H1 (~110px) left, right a collage of flat-lay objects (resume "Sam Scholar", "PLANNER", energy bill, sticky note "good", dollar bills, 2024 tassel, polaroid "Class of 2024") on lilac/orange/cyan folders. Strongest, most editorial art direction in the set. **Only the first viewport captured** (page uses fixed-height/scroll-jacked sections).
- **Class of 2025 career outlook** ("Big dreams, bigger challenges"): navy (#0A1A5C) full-bleed, cyan condensed H1 centred, cyan subtitle; only first viewport captured.
- **Class of 2025 graduation** ("State of the Graduate — CLASS OF 2025"): purple/violet/orange angular shards, cream (#FFF0A8) condensed H1 ~140px, cream pill "Download the report" + 5 round cream share buttons (LinkedIn, X, Facebook, send, Handshake) → periwinkle (#5B8CFF) intro band with 17px white copy → full-bleed grad-cap toss photo → cream-yellow body: left "Key takeaways" label, right purple 18px finding headlines + black 17px stat sentences; two chart embeds ("Which cities are trending…", "Computer science majors are more pessimistic…") render as **empty ~400px and ~200px gaps** → plum "Download the report" pill → footer.
- **Class of 2026 outlook** ("WORKFORCE OUTLOOK — The Class of 2026 in the AI Economy"): lime/mint giant abstract letter shapes, black condensed H1, dark-teal "Download the report" + 5 dark round share icons → dark-teal intro band with mint 20px copy → pale-mint body with Key takeaways and **working, well-designed native charts**: a 100%-stacked horizontal bar ("How students rate their generative AI skills" — green/black/blue/peach, values inside segments, source line "Handshake survey, July 2025 | Sample sizes range from 450 to 1,450") and a grouped capsule bar chart of YoY job-posting change by role category 2021–2025 with 9-colour legend → mint "Download the report" pill → footer. Best data-viz on the site.
- **Gen Z career goals / AI economy** ("The Class of 2024 sets their sights on the future"): navy with pixel/8-bit blue blocks and cyan corner shapes, huge lime H1 — but rendered in **Arial Bold** (brand font failed) — and subtitle cut off at fold; only one viewport captured. Note slug says "gen-z-career-goals-ai-economy" but H1 is Class of 2024 — URL/content mismatch.

**Components:** Lockup header with single CTA; full-bleed art hero; share-button row; colour-band intro; "Key takeaways" label-left/finding-right list; native or embedded charts with title/subtitle/source; repeated download CTA; standard footer.

**Visual design:** Each report gets its own palette but shares the condensed display face, the 3/9 label/content grid, and pill CTAs — a good "campaign within a system" model. Type sizes: H1 110–140px, findings 18px, body 17px (generous).

**Issues:** Chart embeds frequently fail (empty gaps); several pages only expose one viewport (scroll-jacked, poor for SEO/screenshots and probably for keyboard users); font fallback on one page; slug/H1 mismatch; "Download the report" likely gated by form but no indication; no publish date or methodology up front (only in chart footnotes).

**Adopt:** Annual "State of the Expert" style report landing with unique art direction but fixed skeleton; key-takeaways layout (purple finding headline + black stat sentence); native stacked-bar charts with in-segment labels and explicit source/sample-size line — exactly the rigour an AI-data buyer expects.
**Avoid:** Third-party embeds without static fallbacks; scroll-jacking; one-off fonts.

**Scores:** Clarity 4 · Credibility 3 (5 for Class of 2026) · Conversion 4 · Visual craft 4 · Mobile n/a

---

## 10. Network Trends — data feature article — `/network-trends/gen-z-hiring-trends` (desktop)

**Purpose / audience / IA:** "Gen Z hiring trends for 2026" — employer-facing year-in-review with 8 data trends; uses the **main global nav** (white text on dark hero; "Sign up" outline + "Log in" in lime fill — yet another button permutation).

**Wireframe:** Full-bleed grainy purple-to-blue radial gradient hero (~530px), lime condensed H1 (~110px, 2 lines), lime 30px subtitle → 3/9 body: left sticky "Jump to feature" scroll-spy list of 8 anchors (grey, active item with purple left bar), right intro paragraph → lead-gen card (grey #F0F3F8, 24px radius): "Want personalized insights to inform your 2026 plan?" + 3D chart icon + two labelled inputs (Work email address, Expected entry-level hires next year) + dark "Get your report" button → 8 trend sections (H3 24px + paragraph + chart) → centred lime pill "Get your Year in Review" → footer.

**Issues:** **All 8 charts failed to render** — each leaves a 300–450px white void, so the page reads as text separated by blank screens. Scroll-spy shows the last item ("Demand for remote roles") active while at the top. Grey inactive anchors are low-contrast (~#C0C0C8). Two CTAs with different labels for the same thing ("Get your report" / "Get your Year in Review").

**Adopt:** Sticky "Jump to feature" anchor rail for long data stories; inline personalised-report form that asks one qualifying question (hires next year) — for us, "Expected annotation volume" or "Domain" as the qualifier on enterprise content.
**Avoid:** Charts as client-only embeds; inconsistent CTA naming.

**Scores:** Clarity 3 · Credibility 2 (as rendered) · Conversion 4 · Visual craft 3 · Mobile n/a

---

## 11. Newsroom — `/newsroom` (desktop + mobile) and Press archive — `/newsroom/press` (desktop)

**Purpose / audience / IA:** Press hub (footer "Press"). Combines earned media, research reports, company announcements, fact sheet and press resources on one page; `/newsroom/press` is the full earned-media archive ("← Go back to Newsroom").

**Wireframe (desktop, 4 slices):**
1. Global header.
2. Centred condensed H1 "Newsroom" (~110px) + blue link "Contact us at press@joinhandshake.com" — contact is the very first thing (good for journalists).
3. Featured coverage card: full-width (~780px) **black** card, 24px radius: left image (TIME100 AI 2026 portrait of CEO on gold circuit-board illustration), right outlet label "TIME", title 22px white, date bottom (lavender grey), external ↗ arrow bottom-right.
4. 3-up coverage cards (white, 1px border, 16px radius): image, outlet ("Knuckle Up", "Inside Higher Education", "Fortune"), bold title 22px, date + ↗. Cards have ragged heights (images 16:10 vs 4:3). Centred dark "View more news" button.
5. "Our research" — 3/9 split: left H2 + blue "Read all reports →"; right 2×2 report cards using each report's key art (Workforce Outlook 2026 lime, Class of 2025 purple/orange, Internships Index 2025 orange with lime "2025" badge, Big dreams 2025 abstract teal/navy swirl) + "Handshake Network Trends" kicker + title + ↗.
6. "Company news" on a background that starts fading from white to periwinkle — 2 cards: "A letter from our Chief Strategy and Innovation Officer of Handshake AI" ("WHY I JOINED HANDSHAKE" cyan gradient art with author chip) and "Introducing Handshake AI" (cyan-to-lavender gradient with Handshake AI wordmark). Latest dated June 2025 — 15 months stale.
7. "Company overview" on saturated blue (#5B8CFF → #3366FF) gradient: white 18px lead "Handshake is the best place to start, jumpstart or restart a career—no connections, experience, or luck required." + white 13px boilerplate; three stat tiles (deeper blue #2F6BFF fill, 16px radius): **25M** college students and recent alumni / **1M** companies and employers / **1,600+** partnerships with colleges and universities.
8. "Press resources": 2 white cards — "Questions? Connect with our communications team. press@…" (abstract dark-teal/cyan/blue blob art) and "Brand assets — Get guidelines, assets, and permissions…" (3D lime H app icon in blue sky) ↗.
9. Footer.

**Mobile (16 slices):** Lime H app-icon logo + hamburger; H1 ~70px; cards stack 1-up at full width with 28px titles (very long scroll — each card ≈ 1 screen); section headings wrap to 2 lines ("Our / research"); stat tiles stack with lots of empty space inside each (number top, label bottom, ~240px tall); gradient band preserved; footer accordions. Functional but verbose — ~16 viewports.

**Press archive (`/newsroom/press`, 1 slice captured):** "← Go back to Newsroom" link, condensed H1 "Press", contact link, then full-width horizontal list cards (image left 240px, outlet + title + date + ↗ right). Only first viewport captured (lazy list).

**Credibility issues:** **Contradictory scale numbers on the same page** — boilerplate says "connecting **18 million** knowledge workers" while the stat tile directly below says **25M** (and the About page says 25 million "knowledge workers" while this tile says 25M "college students and recent alumni"). Coverage cards are not in date order (July 22 after Aug 31, then Aug 19, then Nov 2025). Company news stale. Lavender date text low contrast.

**Adopt:** Press contact at top; featured "big logo" coverage card in inverse colour; reports shelf using report key art; press-resources pair (contact + brand kit); stat tiles. For our platform: a newsroom that pairs earned media with our own research and an always-current fact sheet.
**Avoid:** Inconsistent numbers across boilerplate and tiles (single source of truth for metrics!); unsorted feeds; stale "company news".

**Scores:** Clarity 4 · Credibility 3 · Conversion 3 (press goal) · Visual craft 4 · Mobile 3

---

## 12. Research hub (AI) — `/research/ai` (desktop)

**Purpose / audience / IA:** Primary-nav "Research" destination; positions Handshake AI as a research lab to frontier-lab buyers, researchers and expert recruits. Category rail: AI / Economic / Benchmarks.

**Visual switch:** The entire Research section is **dark mode** (#14151C page, white text, lime #D4F85A accent) — the global header inverts (lime italic wordmark, white nav, outlined "Log in", lime-filled "Sign up"). This is a deliberate "lab" register distinct from the white career-network site.

**Wireframe (2 slices):**
1. Header (dark).
2. Hero: giant white condensed "RESEARCH" (~110px) with tiny grey "AI" tag superscript; subtitle 18px "Handshake's expert take on the AI economy"; full-width hairline.
3. Featured post (7/5 split): left = rich **figure card** reproducing an agent trace (dark grey panels: "STEP 143 — The agent proves its implementation is wrong" with blue left rule, arrow, "STEP 166 — The agent decides by predicting the grader" with yellow rule, Option A/D highlighted in yellow, italic caption); right = "AI" tag, title 28px, grey 13px abstract, authors, date.
4. "Latest research": left sticky category pills (active = dark grey fill); right list rows separated by hairlines: title 20px + abstract 13px grey (left 60%), tag chips (AI, AI training, Human expertise, Training data) centre, authors stacked + date right. 4 entries (Sep 2026, May 2026, Jan 2026, Dec 2025).
5. Footer (dark teal, joins seamlessly).

**Issues:** Only 4 posts — thin; no search/filter beyond 3 categories; category labels "AI" tag on every item is redundant; abstract grey (#9CA3AF on #14151C) is ok (~7:1) but 13px is small.

**Adopt:** Featured figure-as-hero (show the actual artefact — an agent trace/rubric — instead of stock art); arXiv-style list rows with authors and dates; dark "lab" theme for research to separate audiences while sharing type and components.

**Scores:** Clarity 4 · Credibility 5 · Conversion 2 · Visual craft 5 · Mobile n/a

---

## 13. Research article template — `/research/ai/<slug>` (2 samples: deepswe-reward-hacking, gandalf-the-grader)

**Wireframe:** Dark page. Left sticky **table of contents** (13px, active section highlighted with dark-grey pill) + share icon row (link, Facebook, X, LinkedIn as small outlined squares). Centre column (~460px measure, 15px/1.6 grey-white body): date centred, H1 regular-weight Noi Grotesk 36px centred (not the condensed display face — reads as academic), dek, then a hero figure breaking wider than the column (~620px): DeepSWE = annotated agent-trace card; Gandalf = **white** matplotlib-style Pareto scatter "Gandalf is a Pareto-optimal verifier…" (F1 vs cost, log scale, annotations "Cheapest Gandalf F1 0.633", "Strongest non-Gandalf baseline F1 0.604").
Body furniture: "TL;DR" bullet block with bold lead-ins; lime-highlighted inline links/terms (DeepSWE, Gandalf, BankerToolBench); monospace inline code (task IDs like `katex-multicolumn-array-spans__rbqnjPj`); **native `<details>` disclosure rows** ("▸ GPT-5.6 Sol optimizes error messages for hidden tests", "▸ Claude Opus 5 makes the gzip small…") — each failure example per model is collapsible, letting a long audit stay scannable; numbered H2 sections; white-background figures (Gemini 3 family vs GPT-5.4 family cost-vs-F1 panels; OpenClaw chart) with "Figure N." captions; a 5-step "Gandalf in Action" pipeline figure (Locate → Read footnote → Fetch source → Compare → Verdict "MET" with evidence trail); "Get started" with GitHub and Hugging Face links in lime; Tags; **author card** grid (avatar, name, title e.g. "Member of Technical Staff", "Director, AI Research"); "Keep reading" 3-column row; footer.

**Credibility mechanics:** Named researchers with titles, open-sourced code and datasets, inter-annotator agreement (89.5%), sample sizes (3,204 expert-graded judgments), confidence framing, explicit limitations ("Gandalf's advantage is specific to semi-verifiable tasks…"). Model-by-model call-outs name competitors' models directly.

**Issues:** Figures switch between dark cards and white matplotlib PNGs (visual jolt in dark mode; white plots glare); chart text is small and image-based (not accessible); TOC truncates long headings; no estimated read time; no citation block here (unlike the blog essay which had BibTeX).

**Adopt:** Sticky TOC + collapsible per-example evidence rows + TL;DR + author cards + "Get started" with code/data links. For our platform's research/quality pages, use this exact pattern to prove **expert judgement quality** (IAA %, number of expert labels, rubric examples).
**Avoid:** Mixing light raster charts into dark pages — theme charts natively.

**Scores:** Clarity 4 · Credibility 5 · Conversion 2 · Visual craft 4 · Mobile n/a

---

## 14. Benchmarks hub — `/research/benchmarks` (desktop) — "ATLAS"

**Wireframe:** Dark. Hero: white condensed "ATLAS" + "Benchmarks" chip; 20px grey statement "Most AI benchmarks test general capability. ATLAS tests whether AI can actually do the job. Profession by profession, role by role." Then a stack of benchmark rows (hairline-separated), each a 5/7 split: left = name (24px: ATLAS-Education, ATLAS - Visual Life Sciences (VIALS), ATLAS - Investment Banking (BankerToolBench), ATLAS - Child Safety (CAREBench)), 2–4-line description, three **lime pill buttons "Paper / Dataset / Code"**, "Read more →" at bottom; right = mini **leaderboard card** (dark grey #23252E, 24px radius) with model logo + name, gradient bar (lime→cyan) with CI whisker and value, optional Pass@1/Pass@3 columns. Then "Related blogs" (1 card: ATLAS-Finance with pipeline thumbnail), footer.

**Issues:** Naming inconsistency ("ATLAS-Education" vs "ATLAS - Visual Life Sciences (VIALS)" spacing/format). VIALS card is a **static screenshot** of a chart (tiny unreadable text, no card frame) unlike the native cards. ATLAS-Education mini-chart plots **cost per point** but has no axis/legend on the hub, so it reads as "all models score ~0 vs human tutor" — misleading out of context. Only 4 benchmarks + 1 related post; ATLAS-Finance itself isn't listed as a row.

**Adopt:** The benchmark-row pattern (claim + Paper/Dataset/Code + inline mini-leaderboard) is the single most transferable component for an expert-data company: it converts expert work into visible, citable proof. Model logos + CI whiskers signal rigour.
**Avoid:** Unlabelled mini-charts; screenshot charts mixed with native ones.

**Scores:** Clarity 4 · Credibility 5 · Conversion 3 · Visual craft 4 · Mobile n/a

---

## 15. Benchmark detail template — `/research/benchmarks/<bench>` (3 samples: bankertool-bench, carebench, studentbench)

**Wireframe:** Dark. "← Back" top-left; centred "ATLAS" chip; centred H1 36px regular; 1–2-line dek. Then 6/6 split (BTB, CARE): left = question-style H2 ("Can AI produce deliverables that are client-ready in a high-stakes, labor-intensive domain?"), 4–5 paragraphs naming expert contributors ("collaborated with 502 investment bankers from … Bank of America, Centerview, Citi, Evercore, Goldman Sachs, JPMorgan, Lazard, Moelis, Morgan Stanley, PJT, and UBS"; "response annotations from parents and clinicians"), bolded key numbers ("100+ rubric criteria", "multi-file deliverables"), Paper/Dataset/Code lime pills; right = leaderboard card (BTB: 9 models with Pass@1/Pass@3 and mean rubric score with CI; CAREBench: failure rate ± CI for 5 models, lower = better) and for CAREBench, **chat-bubble example cards** (grey "Prompt" bubble right-aligned with user icon, lime "LLM Response" bubble showing a harmful completion). "Follow us" X/LinkedIn; footer.
**StudentBench** is long-form single column: abstract with p-values, "Explore key results" anchor list (→ arrows), then five full-width chart cards: cost-per-learning-point bars with USD/point, cost multiple and learning gain columns and green checkmarks for equivalence-passing models; line chart of domain gains (AI pooled / Human tutor / No tutor / Highest AI per topic) with model-logo annotations at peaks; three dot-and-whisker leaderboards (Lesson planning, Practice design — Bradley-Terry scores; Conversational pedagogy) with model logos; captions explain methodology ("9,577 pairwise ratings across 381 pre-tests").

**Issues:** BTB/CARE pages are short with no methodology section, no date, no version; dot-whisker charts lack axis titles (what is −1.5…1.5?); CAREBench shows real harmful model outputs inline without content warning; "Back" goes to unclear parent; no author list on benchmark pages (unlike research articles).

**Adopt:** Naming the **expert pool and their institutions** next to the leaderboard — the most powerful trust device seen across Handshake for an expert-network business. Pass@1/Pass@3 dual columns; CI whiskers; example prompt/response bubbles to make abstract risk concrete; checkmark for statistical equivalence.
**Avoid:** Unlabelled axes, no dates/versions on leaderboards (leaderboards must show "last updated" and harness/version).

**Scores:** Clarity 4 · Credibility 5 · Conversion 3 · Visual craft 5 · Mobile n/a

---

## 16. Benchmark article — `/research/benchmarks/articles/atlas-finance-evaluating-ai-agents-inside-a-bank` (desktop, 10 slices)

**Wireframe:** Dark. Left-aligned condensed white H1 (~80px, 2 lines) — uses the marketing display face, unlike research articles. Full-width **pipeline diagram** card: four columns Staffing → Environment → Delivery → Grading with arrows; inside: quoted MD email, cyan "The task starts as a request from an MD" chip, app tiles (Outlook, Drive, Slack, OneNote, Calendar, Workstation), lime "Input figures and assumptions can be revised mid-task", "≥20 registered source inputs per task", Delivery = "Live-formula workbook" + "Submission email: exact recipients/subject/filename", Grading = "Up to 400+ criteria per task", "Criteria weighted by relevance", "Gates that can zero their section", "Penalties for specific errors", footer chips "100 tasks", "Excel deliverable, delivered via email", "State-of-the-art agentic grading".
Body (centred ~540px with left share icons only, no TOC): TL;DR (The gap / Our benchmark / Pushing the frontier / What we found / Why it matters) → "1. What's different" + **comparison table** (ATLAS Finance vs BTB, APEX (Mercor), BFB, ALE, FAB, FinB, FF, GDPval) with ✓ rows (Interactive multi-step tool use, Expert-authored criterion rubrics, Multi-app workspace, Information seeking required, Conflicting sources, Mid-task events…) and rubric criteria per task (146 vs 150, 3, 17…), header separated by a lime→cyan gradient rule → Table 2 workflow families with share-of-tasks → "2. Headline results" horizontal bar chart (Pass@1 with 95% CI; Claude Opus 5 12.3%, Claude Fable 5.1 12.0%, GPT-6 Astra 11.3% … Gemini 3.1 Pro Preview 0.3%) → "3. Example task" (Project Osprey LBO) with step-by-step narrative of a 73-step agent run → Figure 2 timeline (Discovery / Shadow model / Build / Validate / Delivery segments with call-outs) + stacked rubric bar ("where the 1,460 points landed") → Figure 3 "One label, three moments" (email excerpt with ✓/✗, code diff with the wrong line highlighted in cyan, label rewrite) → Table 3 rubric section scores (490/1,460 = 0.336) → "4. Failure mode analysis" Table 4 (model × failure category %) + Table 5 verified examples → "5. Next steps" with GitHub/Hugging Face links → Follow us → footer.

**Credibility:** "Built by bankers up to VP-level from … Morgan Stanley, Bank of America, UBS, Rothschild & Co"; "tasks typically take human finance experts 15–30 hours"; 14,600 expert-verified rubric criteria; explicit comparison naming competitor Mercor's APEX — Handshake positions directly against Mercor here.

**Issues:** No author, no date on a flagship benchmark article (research/ai posts have both); figure/table cards are wider than the text column and **clipped/flush against the right viewport edge** (asymmetric overflow at 1440); long page (10 slices) with no TOC; tiny 10–11px table text in Table 5; table header gradient rule is decorative noise when repeated 5×.

**Adopt:** Pipeline diagram explaining how an expert task is staffed, executed and graded — for us, a "How a task flows: brief → expert → QA → delivery" diagram; competitor comparison table with ✓ grid; rubric-score breakdown table showing exactly where points were lost (excellent for explaining QA to customers and to contributors); named-expert provenance line.
**Avoid:** Unattributed/undated research; overflowing figures.

**Scores:** Clarity 4 · Credibility 4 · Conversion 2 · Visual craft 4 · Mobile n/a

---

# Site-level synthesis (for this page set)

## Observed IA / sitemap (content, company, research layer)

```
joinhandshake.com
├── Global nav: Employers · Job seekers · Career centers · AI Skills Studio · Handshake AI · Research   [Log in] [Sign up]
├── /about                       (company: CEO letter, leadership, board, offices, story timeline)
├── /careers                     ("Join us": values, benefits, roles list w/ tabs Careers at Handshake | AI Trainer)
├── /newsroom                    (coverage, research shelf, company news, fact sheet, press resources)
│   └── /newsroom/press          (earned-media archive)
├── Resource library (shared chrome: pill + Search)
│   ├── /blog/network-trends/*   (survey posts, AI essays e.g. "The water we swim in")
│   ├── /blog/employers/*        (customer spotlights – PNNL)
│   ├── /blog/career-centers/*   (webinar recaps – AI Skills Studio office hours)
│   ├── /blog/our-team/*         (employee/Fellow stories)
│   └── /employers/resources/*   (on-demand webinars; event keynotes w/ Anthropic, OpenAI, Google…)
├── /network-trends/*            (sub-brand "Handshake | Network Trends")
│   ├── legacy: /2023-forges-ahead, /events  (own Reports/Events/Blog nav)
│   ├── campaign report landings: /class-of-2024-graduation, /class-of-2025-*, /class-of-2026-outlook, /gen-z-career-goals-ai-economy
│   └── data feature: /gen-z-hiring-trends   (main nav)
├── AI Skills Studio (/learn)
│   ├── /learn/careers/{ai-for-marketing, ai-for-teaching, ai-in-sales}
│   ├── /learn/topics/{ai-assistants, ai-for-data-analysis}
│   └── /learn/<mission>-<hash>   (e.g. how-evals-improve-ai-models — funnel into AI-trainer work)
├── Research (dark "lab" theme)
│   ├── /research/ai             (hub: AI · Economic · Benchmarks)
│   │   └── /research/ai/<post>  (deepswe-reward-hacking, gandalf-the-grader)
│   └── /research/benchmarks     ("ATLAS")
│       ├── /research/benchmarks/{bankertool-bench, carebench, studentbench}
│       └── /research/benchmarks/articles/atlas-finance-…
└── /legal/*                     (Legal hub: ToS, Handshake AI ToS, Contractor Agreement, Fellowship Referral, Privacy…, Research Participation)
Footer (all): Students · Handshake AI (Fellowship program, Opportunities, Legal, Help center) · Employers · Career centers · Company (About, Join us, Press, Blog) · Support
```

## Design-system summary

- **Type:** Two families. (1) Condensed ultra-heavy grotesk display (wordmark-derived) for H1s: 64–140px, tight leading (~0.9), used on About, blog, webinars, newsroom, report landings, "RESEARCH"/"ATLAS". (2) **Noi Grotesk** Regular/Medium for everything else: body 15–16px / 1.4–1.6, H2 28–36px, card titles 20–22px, meta 11–13px, tightened tracking. Research articles and Learn pages deliberately use regular-weight Noi Grotesk H1s for an academic / product feel. Fallback failures to Arial seen on two Network Trends pages.
- **Colour:** Ink #14151C, white, pale cool grey surfaces (#F0F3F8 / #F8F8F8), footer deep teal #052326 (Learn uses #14151C instead), signature **lime #D4F85A** (wordmark, CTAs on dark, research links, Paper/Dataset/Code pills), cyan #00D3D8 / #7AF3FF for gradients (lime→cyan bars), periwinkle/royal blue (#3366FF) for newsroom/webinar thumbnails, blue #2E6AFF-ish for links. Report landings each get a bespoke palette (purple/orange/cream, lime/mint, navy/cyan).
- **Shape & spacing:** Radii 8px (buttons), 12–16px (cards, images), 24px (hero images, feature cards, footer top). Generous section spacing (96–160px). 12-col grid; recurring **3/9 label-left/content-right** pattern (About, Newsroom, Network Trends, legal). Hairline dividers on research.
- **Components:** Global header (6 text links + auth pair whose order/colour varies by template), Resource-library pill + search, tag pills with "…" overflow, mega-footer with giant lime wordmark + app badges + accordion on mobile, related-stories dark band, mission cards with duration chips, partner tiles, report key-art cards, leaderboard cards with gradient bars + CI whiskers, Paper/Dataset/Code pills, `<details>` evidence rows, author cards, sticky TOC/scroll-spy, lead-gen side forms.
- **Imagery:** Mix of candid lifestyle photography (About), stock photography (blog), 3D glossy gradient icons/sparkles (Learn, AI essays), greyscale cut-out portraits on brand-gradient squares (team), collage art (report landings, employee story), templated speaker thumbnails (webinars), and data figures as hero art (research).
- **Theme:** Light for career network + content; **dark for Research/Benchmarks** — a clear audience switch.

## 10 best patterns (adopt)

1. **Benchmark row = claim + Paper/Dataset/Code pills + live mini-leaderboard** (`/research/benchmarks`) — turns expert-labelled work into citable proof. Build a "Our evals" hub with this exact row.
2. **Named expert provenance beside results** ("502 investment bankers from Goldman, JPMorgan…", "bankers up to VP-level", "parents and clinicians") — the most persuasive trust device for an expert-network brand; put it on every case study and benchmark.
3. **Research article kit:** sticky TOC, TL;DR with bold lead-ins, collapsible per-example evidence (`<details>`), figure captions, author cards with titles, "Get started" code/data links, BibTeX/"cite this" box (blog essay).
4. **Pipeline diagram of how a task is staffed → executed → graded** (ATLAS-Finance) plus **rubric-score breakdown table** — reuse to explain our QA and pay-per-quality model to both clients and contributors.
5. **Dark "lab" theme for research** sharing type/components with the light marketing site — separates buyer/researcher audience from contributor audience without a second brand.
6. **Mission/qualification card anatomy** (tool logo, outcome-led title, category chip, duration chip) and **mission detail** (Requirements, What you'll learn, What you'll build, Start + time) — maps 1:1 to our assessment/onboarding task pages; the "How evals improve AI models" mission is a smart recruiting funnel.
7. **Native data-viz with source + sample-size line** (Class of 2026: 100% stacked bar with in-segment labels, "Handshake survey, July 2025 | n = 450–1,450").
8. **Templated video thumbnails** (event logo, session label, speaker cut-outs + company logos) and session agenda beside player — cheap, consistent, signals credibility instantly.
9. **CEO letter card with signature + greyscale-on-brand-gradient portraits** — humanises the company; uniform portrait treatment makes a large team grid cohesive.
10. **Newsroom structure:** press email first, featured inverse coverage card, research shelf with key art, fact-sheet stat tiles, press-resources pair (contact + brand kit).

Honourable mentions: careers roles list with tabs separating staff roles vs AI-trainer gigs; legal hub sidebar exposing contractor agreement next to privacy; sticky "Jump to feature" scroll-spy with inline one-question lead form.

## 10 worst problems (avoid)

1. **Rendering failures everywhere:** Careers (both viewports), PNNL spotlight and Campus-to-Career report render fully blank; chart embeds missing on Class of 2025 graduation, Gen Z hiring trends (all 8 charts), 2023 Forges Ahead; video embeds missing on blog posts. Server-render content and provide static fallbacks.
2. **Leaked CMS error text** in published copy (`[@portabletext/react] Unknown block type "customImage"` on PNNL).
3. **Contradictory headline metrics:** 18M vs 25M "knowledge workers" vs "college students and recent alumni" on the same Newsroom page and About. Keep one source of truth for numbers.
4. **Inconsistent global header CTAs:** Log in/Sign up order and fill swap between templates (outline vs solid, lime vs black), plus "Contact us" variant — erodes muscle memory.
5. **Stale content in prominent places:** "Register now" for Handshake Access **2024**; latest webinars from 2021; company news last updated June 2025; COVID-era posts in "AI economy" chrome with **no publish dates** on blog/webinar templates.
6. **Sub-brand drift:** Network Trends legacy pages use different header, Arial fallback, inverted active-tab styling; Learn uses a different footer colour; three different H1 treatments.
7. **Dead-end pages:** About has no CTA; webinars have no next step, no series links, identical non-contextual "related" items; mission "How evals improve AI models" lacks related skills.
8. **Data-viz hygiene:** image-based charts with two unrelated palettes; unlabelled axes on mini-leaderboards and dot-whisker charts; a cost chart on the ATLAS hub that reads like a score chart; light matplotlib PNGs in dark pages; overflowing/clipped figure cards on ATLAS-Finance.
9. **Unattributed/undated research:** ATLAS-Finance and benchmark detail pages lack authors/dates/versions while research posts have them — a leaderboard without "last updated" undermines trust.
10. **Mobile verbosity and broken media:** About = 23 viewports (giant 5-line H1, full board grid), broken Bangalore office image; Newsroom = 16 viewports of 1-up cards; no jump links. Also low-contrast lavender meta text (~3:1) used for titles/dates.

Also noted: layout break on trends post (lead-gen rail collapsed to a sliver, chart cropped), taxonomy conflicts in Learn chips, duplicated DOM text on Careers (screen-reader noise), typos ("early early career"), "Watch the video above" microcopy.

## Overall scores (this page set)

| Dimension | Score (1–5) | Note |
|---|---|---|
| Clarity | 4 | Strong headlines and consistent card systems; IA is wide but readable. |
| Credibility | 3.5 | Research/benchmarks are best-in-class (5); undermined by blank pages, stale promos and conflicting metrics (2). |
| Conversion design | 2.5 | Lead forms exist on B2B content and report landings; company/research/webinar pages are largely dead ends. |
| Visual craft | 4 | Distinctive brand (lime + condensed display), excellent research visuals; inconsistent sub-brands and broken embeds pull it down. |
| Mobile | 2.5 | Only About/Newsroom/Careers captured: functional accordions but extremely long, oversize type, broken image, blank careers. |

**Bottom line for our build:** Copy Handshake's *research and benchmark presentation system* (dark lab theme, Paper/Dataset/Code rows, mini-leaderboards with CIs, named expert provenance, pipeline + rubric breakdown diagrams, TL;DR/TOC/details article kit) and its *mission card / detail* anatomy for contributor onboarding. Avoid its content-ops failures: client-only embeds, undated content, stale promos, inconsistent header CTAs and conflicting metrics.
