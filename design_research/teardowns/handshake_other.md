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
