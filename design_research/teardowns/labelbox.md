# Labelbox.com — UX/UI Teardown

**Site:** labelbox.com (the lab- and enterprise-facing parent platform that owns Alignerr)
**Captured:** 21 page slugs (desktop at 1440px scaled to 960px; mobile where captured). Slices from `scratchpad/slices/alignerr/labelbox_com*`.
**Reviewer lens:** we are building a new expert AI-training platform. Labelbox is the "B2B buyer" face of the Alignerr expert network, so this site shows how a competitor explains expert data to labs, and how it positions (and hides) its expert workforce.

> **Note on design tokens:** the `computed_styles.json` entry for `https://labelbox.com/` is empty (one 13px monospace node, i.e. a bot-check or blank page was captured). All type and colour notes below are inferred visually from the screenshots.

**Visual system at a glance (inferred):**
- **Display face:** a geometric sans with Futura-like proportions (single-storey "a", round "o", tall ascenders), set light/regular at very large sizes (about 56–64px H1 on the 960px desktop render, which is about 84–96px at real 1440px). Used for every H1/H2 and card titles.
- **Body / UI face:** a humanist grotesque that reads like IBM Plex Sans (squared "t", open apertures), 15–17px, warm mid-grey.
- **Mono / eyebrow:** small uppercase tracked labels ("FOR ENTERPRISES", "PROBLEM / SOLUTION / RESULT") in the body face with wide letter-spacing.
- **Palette:** warm oatmeal/blush page ground (about #F2ECE8), off-white card fill (about #F7F4EF), hairline borders in sage-grey; one action colour, a deep petrol teal (about #2F6E7B) for primary buttons and text links; per-product pastel tints (sage-green Horizon, blush/terracotta Terra, sand/cream Alignerr, pale blue/lilac/olive research cards).
- **Imagery:** no people photography at all. Abstract topographic "contour map" gradients (teal/orange/sand) on case-study cards; product UIs rendered as live, coded diagrams (grids of coloured squares, timelines, mini charts) instead of screenshots.
- **Shape:** 12–16px radius cards with 1px borders, pill chips, pill segmented control. Almost no drop shadows.
- **Mode:** light only; no dark sections on the homepage.

---

## 1. Homepage — `labelbox.com/`

**Purpose:** reposition Labelbox from "labeling tool" to "where AI learns to do real work", splitting the audience into two doors: **Enterprises → Recursion** (managed coding/research agents) and **Frontier AI labs → Horizon / Terra / Alignerr** (data and environments).
**Primary audience:** engineering leaders at enterprises (new bet) and post-training leads at frontier labs (core business). Experts and contributors are not addressed at all; Alignerr is one card among three.
**IA position:** root. Top nav: Products ▾ / Resources ▾ / Company ▾, plus a split primary button "Try Recursion | ▾".

### Wireframe (desktop, top to bottom)
1. **Sticky header**, translucent warm bar, contained at about 1100px: logo left, three dropdown triggers centred, split teal button right ("Try Recursion" + chevron for other products).
2. **Hero:** centred, single column. H1 "Where AI learns to do real work" (light geometric, about 60px). Two-line grey subhead. Below it, a large **pill segmented control** with two tabs, each with an app-icon tile, eyebrow and product name: "FOR ENTERPRISES / Recursion" (selected, white) vs "FOR FRONTIER AI / Horizon".
3. **Animated product demo panel** (full-bleed within a 1200px frame): step chips "Work → Fleet → Learn" with a pause button at top right. Inside a bordered window: a left "memory" card (tagged rows MEMORY / NOTE / SKILL in purple, teal and orange badges; a "recollecting memories" log; a progress bar "sessions that remembered before acting 78%") and a right **fleet grid** of about 160 coloured squares (pink, teal, orange, lilac) with outlined and dashed states that show runs. Caption: "Every run makes the next one better." Text link "Explore Recursion ›" centred under it.
4. **"For enterprises"** section: oversized H2 (about 56px), H3 subhead "Agents for the work that keeps coming back", a long body paragraph (about 20px, 4 lines).
5. **Use-case filter carousel:** two rows of pill chips with coloured dots (Software engineering [active, black], Reliability & infra, Security engineering, ML research, Evals, R&D, Product, Finance, Sales, Strategy, Procurement, "+ More"). Below it a horizontally scrolling row of tall cards (sand header area with a thin animated line placeholder, then eyebrow, title "Feature Builder / Bug Fixer / Dependency Upgrader / Flaky Test Fix…", 2-line description). A progress-bar scrubber sits left and prev/next circle buttons right.
6. **"Give it a job. Get back finished work."** large rounded panel: H2 left, long paragraph, then a 3-column input → process → output diagram: **YOU DECIDE** card (job, apps icons, "Starts: Issue labeled sweep", rubric checklist) → **RECURSION RUNS** 2×2 tiles (Models, Sandboxes, Credentials, Multi-agent, Memory, Grading) → **YOU GET** card (mock Slack message "48 configs ran in parallel overnight…" with Approve/Edit, a green checked rubric, "Graded 3 of 3", a mini fleet grid). Down arrow to an **"OVER TIME"** card: copy left and a dual line chart right (GRADE rising, COST PER TASK dropping at "Specialist takes over"), with a big stat "5–10× lower cost per task". Primary button "Explore Recursion".
7. **"For frontier AI"** section: H2 plus subhead "The data and environments frontier models learn from" plus proof line "Over 90% of leading US AI labs post-train and evaluate on Labelbox." Three full-width stacked product cards, each tinted: **Horizon** (sage), **Terra** (blush), **Alignerr** (sand). Each has a title, a 3–4 line description, and on the right a decorative stepped-bar swatch block (4 vertical bars in tint shades). Alignerr copy: "Expert judgment as training signal. 2.6M+ skill-tested experts across 200+ domains…". **The cards have no visible CTA or arrow**, so it is unclear whether they are links.
8. **"Hundreds of AI teams build with Labelbox"**: a logo marquee in a bordered tray of pill tiles (Shutterstock, Stryker, Intuitive, Dialpad; several tiles render **empty**). Then a **featured case study**: 40/60 split, topographic image left; Meta logo, H3 "How Meta built GIM with Labelbox data…", and a 3-column PROBLEM / SOLUTION / RESULT excerpt with truncated text. Below it, 3 case-study cards (topo image, client logo or industry pill, H3 title, divider, "Read story →").
9. **Labelbox Research** panel: warm gradient rounded panel; left has an eyebrow, a big H2 and a blurb; right has 3 stacked tinted link cards (EchoChain / Implicit intelligence / Intent laundering) with arrows.
10. **Security strip** between hairlines: shield icon, H3 "Real access to your code. Never the keys.", copy, compliance pills (SOC 2 Type II, GDPR, CCPA, NIST 800-171, PCI DSS) and "Security at Labelbox ›".
11. **Dual closing CTA**: two equal cards. FOR ENTERPRISES: "Stop prompting. Start delegating." with [Bring us a job ›] (primary) and [Get started] (ghost). FOR FRONTIER AI: "Build what your models learn next" with [Talk to our team ›].
12. **Footer:** logo mark; 4 columns: Products (with one-line descriptors under each), Resources, Company (includes **Alignerr**, Prism, "For Dwarkesh listeners"), Follow us (LinkedIn, X). Bottom bar: © Labelbox, Inc / "We enable breakthroughs" / legal links.

### Components
Sticky nav with 3 dropdowns; split button; segmented product switcher; autoplaying coded demo with step chips and a pause control; filter-chip plus horizontal carousel with scrub bar; process diagram (input → engine → output); stat plus chart card; tinted product cards; logo tray marquee; featured case study with PSR (problem/solution/result) columns; research link cards; compliance badges; dual CTA cards; 4-column footer.

### Visual design
Editorial and calm. Very large light display type against long humanist body paragraphs gives a "research lab" or "Anthropic-adjacent" tone. Spacing is generous: about 120–160px between bands on desktop. Colour comes almost entirely from functional diagrams (the fleet grid) and pastel product tints. The one saturated colour is teal for actions. Motion: autoplay demo with a pause button (good a11y practice), animated carousel cards, and an animated line chart.

### Copy and CTA hierarchy
- Header primary: **Try Recursion** (split button). Hero has no button. The segmented control replaces the CTA, and the first actual CTA is a text link ("Explore Recursion") about 700px down.
- Mid-page: "Explore Recursion" (filled).
- Close: "Bring us a job" / "Get started" (enterprise) vs "Talk to our team" (labs).
- Proof: "Over 90% of leading US AI labs", "2.6M+ skill-tested experts across 200+ domains", "Hundreds of AI teams", "5–10× lower cost per task", named logos (Meta, Google Cloud, Intuitive, Peloton, Dialpad, Stryker, Shutterstock, Warner Bros), compliance badges, research publications.
- Copy is concrete and verb-driven ("Give it a job. Get back finished work.", "Real access to your code. Never the keys."). It is among the best B2B copy in the set.

### Mobile (27 slices)
- Hamburger replaces nav; H1 wraps to 2 lines centred; segmented control is preserved full width and works well.
- The demo panel switches to a different scene (a "Sessions" timeline with model chips Claude/GPT/Gemini/open weights in coordinator/specialist lanes) but is **cropped on the left edge** (text cut mid-word: "t-0907", "d checkpoint 0907 lose 4 points…", "e Cloud 3").
- Use-case carousel becomes a one-card-per-view swipe with arrows: fine.
- **Major bug:** the "Give it a job" diagram does not render on mobile. After the paragraph there are **about 2.5 viewport heights of empty off-white card** with only two lonely down-arrows before the "OVER TIME" card appears.
- **All case-study images render as blank grey blocks** (lazy-load did not fire), so each card opens with about 500px of empty grey.
- Footer becomes a single long column of links (about 3 screens) with no accordions.
- Overall the mobile page is about 27 screens long, much of it dead space.

### Issues
- **Two businesses on one homepage.** The hero leads with an agent product (Recursion) that has nothing to do with expert data. The Alignerr expert network (2.6M+ experts) gets a single card with no link. That is confusing for anyone arriving from Alignerr or as a lab buyer.
- No hero CTA; the primary action lives only in the nav.
- Product cards (Horizon/Terra/Alignerr) have no affordance (no arrow, button or hover cue visible).
- Empty logo tiles in the marquee look broken and damage credibility.
- PSR excerpts truncate mid-word with "…" (e.g. "grounded in practical…") and have no "read more" link inside the block.
- Mobile: cropped demo, blank diagram, blank images (see above).
- Body grey on blush (about #6B6460 on #F2ECE8) is about 4.8:1, borderline at small sizes; eyebrow labels at about 11px tracked uppercase grey are below a comfortable contrast.
- Footer contains a stray "For Dwarkesh listeners" campaign link, which feels improvised.

### Patterns worth adopting
- **Audience segmented control in the hero** ("FOR ENTERPRISES / FOR FRONTIER AI"), a tactile and visible fork. For us: "For AI labs | For experts".
- **Coded, animated product diagrams instead of screenshots.** They stay crisp, can be themed, and read as "real system". Include a pause button.
- **Input → engine → output diagram with a rubric checklist** ("YOU DECIDE / WE RUN / YOU GET") to explain an abstract service.
- **PROBLEM / SOLUTION / RESULT three-column case-study excerpt** with quantified results (820 problems, 229 multimodal, 22 models benchmarked).
- **Compliance pills plus one-line security promise** as a compact strip, not a whole section.
- **Dual closing CTA cards** that keep the two audiences separate to the end.
- Filter chips with colour dots driving a card carousel for many use cases.

### Patterns to avoid
- Leading with a product unrelated to the core proposition.
- Decorative stepped-bar swatches that look like charts but carry no data.
- Lazy-loaded imagery and JS diagrams with no SSR/fallback (blank on mobile).
- Very long mobile pages without section jump links or collapsible footer.

**Scores:** Clarity 3 · Credibility 4 · Conversion design 3 · Visual craft 4.5 · Mobile 2

---

## 2. AI Glossary — `labelbox.com/ai-glossary`

**Purpose:** SEO-driven reference index of about 100 ML/data-labeling terms, each linking to a detail page. **Audience:** search traffic (students, junior ML practitioners, buyers researching vocabulary). **IA:** Resources ▸ (legacy content hub). Not linked from the footer.

### Wireframe (desktop)
1. Standard sticky header.
2. **Two-column layout (about 25/75).** Left rail (not sticky in captures): H1 "AI glossary" (large geometric light), one-line subtitle, a rectangular search input with a magnifier, then a category list (All [bold], Data labeling, Artificial intelligence, Machine learning).
3. Right column top: an **A–Z letter bar** (All selected = pale teal circle; X and Y greyed out as unavailable letters, which is a nice touch).
4. **3-column card grid** of term cards (off-white fill, no border, about 8px radius): term title in display face (about 18px), a 3-line clamped definition in grey body, and a "Learn more" teal link pinned to the bottom. Cards have ragged heights per row (2-line titles push content), so "Learn more" baselines differ between rows.
5. About 33 rows of cards (about 100 terms), alphabetical, with no letter section headers and no pagination.
6. **Generic closing CTA:** a looping-spring line illustration, H2 "Try Labelbox today", "See how Labelbox can fit your specific needs by requesting a demo" (inline link), and a teal [Contact us] button.
7. Footer.

### Visual design
Same warm ground and type pairing. Quiet and legible. Card density is high (16–20px gutters). No imagery.

### Copy, CTA, trust
The only CTA is the generic "Try Labelbox today / Contact us". Product-specific glossary terms (Labelbox Editor, Labelbox Queue, Labelbox Workspace, Catalog) mix with generic AI terms. That is useful for SEO but leaks legacy product names that no longer appear in the main nav (the site now sells Recursion/Horizon/Terra).

### Mobile (2 slices, capture truncated)
H1, subtitle, full-width search, horizontally scrolling A–I letter bar (the rest is off-screen with no scroll affordance), then single-column cards. The first card on mobile is "Asset", whereas on desktop it is "Active learning", so the order or filtering differs between breakpoints (possible bug).

### Issues
- **Credibility errors in content:** "Transformers — A procedure that modifies a dataset." is wrong for an AI company's glossary. Several definitions are boilerplate.
- Truncated definitions everywhere ("…") with only "Learn more" to reach the full text, so the index cannot be skimmed for answers.
- No letter anchors or section headers in the long grid; A–Z bar presumably filters rather than scrolls.
- Legacy-product terms contradict the current positioning.
- CTA is generic and does not match the reader's intent (a learner is not ready to "Contact us").

### Patterns worth adopting
- Search plus A–Z bar plus category filter in a left rail, with **disabled letters for empty buckets**.
- For our platform: an "Expert glossary" for contributors (RLHF, rubric, preference pair, golden set), but with full short definitions visible and an inline "Used in: [project types]" link.

### Avoid
Clamped definitions, generic sales CTA on learning content, and stale product vocabulary.

**Scores:** Clarity 4 · Credibility 2.5 · Conversion 2 · Visual craft 3.5 · Mobile 3

---

## 3. Blog index — `labelbox.com/blog`

**Purpose:** company news, product launches and applied-research posts. **Audience:** lab researchers, ML engineers, press. **IA:** Resources ▸ Blog. It is the hub that connects Recursion launches, research (EchoChain, monitorability) and Alignerr news (Upcraft acquisition).

### Wireframe (desktop)
1. Header.
2. **Left rail (about 25%)**: book-icon plus H1 "Blog", a descriptor ("Insights on AI research, reinforcement learning, evaluations, and enterprise AI systems"), a **pill search field** (sage-tinted fill), and a category list: Latest (bold, active), Applied research, Releases, Announcements, Use cases, Engineering.
3. **Featured post** (spans the right 75%): wide hero card whose image is a product render (Recursion fleet grid with an "Eval Regression Watch" tooltip, and "recursion.labelbox.com" in the corner), then H2 "Recursion Managed Agents: AI agents that get better every run", a 2-line dek, and byline "Manu Sharma • October 8, 2026".
4. **2-column card grid**: each card has a topographic gradient thumbnail (inset with padding inside the card, about 16:9), a 3–4 line H3 in the display face (about 22px), a 4–6 line excerpt, and a byline with author or "Labelbox" and the date. Cards have no tags or category label and no read-time.
5. Pagination "Page 1 of 11 >" centred, with a plain-text chevron.
6. Generic "Try Labelbox today" CTA band, then footer.

### Visual design
The topographic gradient art system is the strongest brand asset: a consistent palette (teal, sand, terracotta), with each post getting a unique but on-system image. Generous card padding, about 32px gutters. Headlines are set large and light, which suits long research titles.

### Copy and trust
Named individual authors (Shahriar Golchin, Almas Abdibayev, Smit Nautambhai Modi) on research posts give real researcher credibility. Corporate posts are bylined "Labelbox". Posts include Alignerr acquisition news ("We've acquired Upcraft to bring AI agent technology into Alignerr, scaling how elite domain experts train…").

### Mobile (18 slices)
- Category list **disappears entirely** on mobile; only search remains, so there is no way to filter to Research or Releases.
- Featured card image is cropped at the right edge (the grid render is cut off).
- **Broken image:** the "Introducing Recursion" card shows a broken-image icon with the alt text rendered in large body type, followed by about 250px of empty space before the real title.
- Single-column cards with full-width art; excerpts are long (8–9 lines at mobile size), making each card about 1.3 screens tall.
- Pagination as text; same long uncollapsed footer.

### Issues
- No category labels on cards, so research vs. product vs. M&A news all look identical.
- No read-time, no tags, no author avatars.
- Pagination is minimal ("Page 1 of 11 >"), with a tiny chevron as the only target.
- Generic closing CTA does not match blog readers (should be newsletter or research subscribe).

### Patterns worth adopting
- **Generative, on-brand abstract thumbnails** that are unique per post but share a palette. Cheap to scale and visually cohesive. For us: generate per-domain art (law, medicine, code) on one palette.
- Left-rail search plus categories on desktop.
- Real researcher bylines on technical posts.

### Avoid
Dropping filters on mobile; broken alt-text images; excerpt lengths that are not clamped on small screens.

**Scores:** Clarity 3.5 · Credibility 4 · Conversion 2 · Visual craft 4 · Mobile 2.5

---

## 4. About — `labelbox.com/company/about`

**Purpose:** company story and credibility (funding, profitability, lab share), plus a recruiting hook. **Audience:** lab and enterprise buyers doing diligence, candidates, press. **IA:** Company ▸ About.

### Wireframe (desktop)
1. Eyebrow "ABOUT LABELBOX", left-aligned H1 "We build where AI learns to work" (about 52px light), a 5-line lede (about 18px) at about 55% width.
2. **Fact strip** between hairlines, 5 equal columns, each with a large light value and a small grey label: 2018 / Founded · San Francisco / Headquarters · $189M / Raised to date · Profitable / Self-sustaining business · 90%+ / of leading U.S. AI labs.
3. **"One conviction, three chapters"**: eyebrow "HOW WE GOT HERE", H2, 3 columns each topped with a rule (the 3rd rule is darker teal = "current" chapter), numbered 01/02/03, H3 (Software for the people building AI / Environments, not just data / Agents that do the work), and a paragraph. It is a quiet, well-paced timeline.
4. **Investor panel** (sand-tinted rounded card): giant "$189M Raised to date" left, vertical divider, then "Backed for the long run" plus an investor list and an 8-logo grid (Kleiner Perkins, a16z, B Capital, First Round, Gradient, Databricks, SoftBank Vision Fund, Snowpoint).
5. **"What we believe"**: centred H2 and intro, 3 tinted value cards (sage, sand, lilac) with periwinkle circular icon badges: Make customers win / Seek to understand / Craftsmanship.
6. **CEO quote card**: a long 9-line quote in body face with a small quote glyph; attribution in a right column (Manu Sharma, Co-founder & CEO) separated by a vertical rule. No headshot.
7. **Recruiting block** (reused careers module): H2 "Come do your life's work at Labelbox", lede, [View open roles]; a 3-photo strip bleeding off both edges (office candid photos: smiling employee holding a card, woman at an iMac, a seated all-hands); "Explore open roles" with a left SF card (Golden Gate flat illustration in terracotta/red) and a right filterable role list (Department / Location selects; role cards with Department and Location pills and an [Apply now] ghost button); [View all roles] full-width.
8. "Build it with us" plus [Available positions], then footer.

### Visual design
The most "editorial annual report" page on the site: big numerals, rules, and generous whitespace. This is the only place real people photography appears (careers module). The flat Golden Gate illustration clashes stylistically with the topographic art and diagrams elsewhere.

### Copy, CTA, trust
Strong, specific trust stack: founding year, HQ, $189M, "Profitable", 90%+ labs, named tier-1 investors. Copy is crisp ("Models stop being told the answer and start practicing the work."). CTAs are only recruiting-oriented; there is no "Talk to sales" on About.

### Issues
- **Alignerr and the expert network are absent from the company story.** The three chapters skip the business that supplies the 2.6M experts.
- No leadership or team grid; only one quote, with no photo.
- The role list has an inconsistent [Apply now] position (it drops below the title on the third card when the title is long).
- Two near-duplicate recruiting CTAs ("View all roles", "Available positions") within one screen.

### Patterns worth adopting
- **5-up fact strip** with big light numerals (year, HQ, funding, profitability, market share). We should do the equivalent with experts verified, domains, payouts to date, and labs served.
- **Numbered "chapters" timeline** with the current chapter highlighted by a darker rule.
- Investor panel pairing a big number with a logo grid.

**Scores:** Clarity 4 · Credibility 4.5 · Conversion 3 · Visual craft 4 · Mobile n/a (no capture)

---

## 5. Careers — `labelbox.com/company/careers`

**Purpose:** employer brand and role discovery for Labelbox staff (not contributors). **IA:** Company ▸ Careers.

### Wireframe (desktop)
1. Centred H1 "Come do your life's work at Labelbox" plus a 3-line lede plus [View open roles].
2. 3-photo strip (same as About).
3. "Explore open roles": SF illustration card plus a filterable role list (4 roles shown; 3 of 4 are **"Alignerr Services"** department, e.g. Forward Deployed Engineering Manager, Forward Deployed Engineer RL Environments, Forward Deployed Research Scientist), and [View all roles].
4. **"Perks and benefits"**: a 4×3 grid of small tiles, each with a periwinkle rounded-square icon and a label (Medical, Dental, Vision, Professional development, Employee paid life & disability, HSA/FSA, $1k annual education stipend, Paid family leave, 401(k) management, Unlimited PTO, $150 Monthly WFH stipend, Annual travel stipend).
5. **"Work environment"**: 50/50 split of a neon "Labelbox" sign photo and 2 paragraphs ("We operate like an early-stage startup… fast-paced and high-intensity…").
6. **"How we hire"**: a 5-step accordion (1. Application, 2. Exploratory conversations, 3. Role-specific interviews, 4. Onsite, 5. Hiring Decision) with + toggles. Full-width [View all roles] bar button. Italic "Labor Certification Notices" link.
7. Footer.

### Visual design
**Font-loading regression:** on this page every heading (H1, "Explore open roles", "Perks and benefits", "Work environment", "How we hire", accordion items, role titles) renders in **Arial/Helvetica**, not the brand geometric face used on About for the same module. It looks visibly off-brand next to the rest of the site. The lede copy also differs from About ("AI is quickly becoming one of the most significant technologies…" vs. "We run like an early-stage company…"), so the two versions of the same module are out of sync.

### Issues
- Off-brand fallback font (see above).
- Accordion steps are collapsed by default with no summary; you must open 5 items to learn the process.
- Benefit tiles are text-only labels with no detail; icons are generic.
- No mention of remote/hybrid policy beyond "WFH stipend".

### Patterns worth adopting
- **Numbered hiring-process accordion.** For our platform, re-use it as "How expert onboarding works: 1. Apply → 2. Skills assessment → 3. Paid trial task → 4. Project match → 5. First payout", with a one-line summary visible per step.
- Benefits grid with icon tiles (for us: "Weekly payouts / Flexible hours / Domain-matched work / Feedback on every task").

**Scores:** Clarity 4 · Credibility 3 · Conversion 3.5 · Visual craft 2.5 · Mobile n/a

---

## 6. Jobs list — `labelbox.com/company/jobs`

**Purpose:** full list of open Labelbox staff roles. **IA:** Careers ▸ View all roles.

### Wireframe
H1 "Available positions" (left), two select filters (All Departments / All Locations), a **3-column grid of role cards** (sage-tinted fill, 1px teal-grey border, 12px radius): role title in display face, department and location in small grey text, [Apply now] ghost button bottom-left. 9 roles shown: 6 of 9 are "Alignerr Services" (incl. "Global Specialized Domain Expert Recruiter (Contractor)", "Targeted Recruiting & Onboarding Specialist (Contractor) – Remote, India"). Then a **degraded footer**: a broken logo image that shows the alt text "labe logo" stacked vertically, "Follow us" icons, and the bottom bar only. The product, resources and company columns are missing.

### Issues
- **Broken logo image with visible alt text** in the footer, and a reduced footer template inconsistent with the rest of the site.
- No search, no role count, no posting dates, no salary ranges, and no grouping by department.
- Card heights vary with title length, so [Apply now] buttons do not align across a row.

### Insight for us
The job mix shows that **Alignerr is now the hiring centre of gravity** (forward-deployed engineers and domain-expert recruiters, with an India-based recruiting contractor). Labelbox is scaling the human-expert supply chain behind a lab-facing brand.

**Scores:** Clarity 3.5 · Credibility 2.5 · Conversion 3 · Visual craft 3 · Mobile n/a

---

## 7. Newsroom — `labelbox.com/company/press`

**Purpose:** press releases, podcast interviews and partnership news. **IA:** Company ▸ Newsroom.

### Wireframe
H1 "Newsroom". A narrow left filter list (All, Press, Interview, Product) and a **2-column card grid** on the right: each card has a 64px rounded-square source logo tile (Labelbox cube, Cognitive Revolution, TWIS, a16z, Google Cloud), a 3–5 line headline in the display face (about 22px), and a meta line "Source | Date | Type". Pagination is a circle-button pager "‹ 1 of 6 ›". There is no closing CTA; it goes straight to the footer.

### Strengths
- **Source-logo tile as the card image** is an efficient pattern for press and podcasts: instant recognition, no stock art.
- Metadata line includes the outlet, which builds credibility (a16z, Cognitive Revolution, This Week in Startups).

### Issues
- Content is stale-looking after the first two cards (2023–2025 items about the "LLM solution" and "hybrid data labeling") and conflicts with the new agent-company story.
- No press-kit or media-contact block on the page (the brand kit is only in the footer).

**Scores:** Clarity 4 · Credibility 3.5 · Conversion 2 · Visual craft 3.5 · Mobile n/a

---

## 8. Privacy & Security — `labelbox.com/company/security`

**Purpose:** security and compliance trust centre for procurement. **Audience:** security reviewers, procurement, legal. **IA:** Company ▸ Privacy & Security (linked from the homepage security strip).

### Wireframe
1. Centred eyebrow "PRIVACY & SECURITY", H1 "The standard in data privacy and security", and a 6-line paragraph.
2. **Architecture diagram card**: the top half (off-white) is "DATA AND COMPUTE PLANE" with Google Cloud / Azure / AWS logos above a padlocked dotted grid containing a few coloured shapes (customer data). The bottom half is a **solid petrol-teal "CONTROL PLANE"** band with a white Labelbox logo and a row of white compliance marks (Security assessments & compliance, NIST 800-171, SOC 2 Type 2, US Government Standards, HIPAA, CCPA, GDPR, PCI DSS).
3. "Privacy policy": H2, a sentence and a link.
4. "Protection of customer data": H2 and 5 dense paragraphs (AES-256, GCP KMS, Auth0, TLS 1.2+, signed URLs / delegated access), with inline links.
5. "Procedural trust": H2, a paragraph, then a bordered card listing about 33 policy names in 3 bulleted columns (Acceptable Use, Access Control, Backup, Breach Notification, HIPAA Security, Incident Response, Vulnerability Management…). They are **plain text, not links or request buttons**.
6. "Frequently asked questions": a 9-item accordion (Privacy program, Privacy notice, Cookie notice, Access requests, Regulatory compliance, HIPAA, GDPR, CCPA, Terms of service).
7. "Questions?" with a security@labelbox.com mailto.
8. Re-used logo tray, Meta featured case study and 3 case cards.
9. "Start building with Labelbox" plus [Contact us]. **Reduced footer** (logo, Follow us, bottom bar only).

### Issues
- **Inconsistent claims:** the intro cites **ISO 27001**, but the badge row has no ISO mark. The homepage strip omits HIPAA, which this page claims. Buyers notice these mismatches.
- Policy list looks like a document library but offers no access path ("Request under NDA", trust-portal link).
- Long uninterrupted body text at about 66ch is fine, but there is no in-page nav for a long page.
- Case-study block feels bolted on.
- Reduced footer template again (inconsistent).

### Patterns worth adopting
- **Data-plane vs control-plane diagram** with cloud logos and a compliance band. It explains where data lives in one glance. For us: "Your data stays in your cloud / experts work in a sandboxed workspace / we see only metadata."
- Policy inventory as a 3-column checklist, but it should link to a trust portal.

**Scores:** Clarity 3.5 · Credibility 3.5 · Conversion 2.5 · Visual craft 3.5 · Mobile n/a

---

## 9. Customers (case-study index) — `labelbox.com/customers`

**Purpose:** proof library of customer stories. **Audience:** buyers in diligence. **IA:** Resources ▸ Case Studies (footer label) = /customers.

### Wireframe (desktop)
1. Left-aligned H1 "See what great looks like with Labelbox" (2 lines, about 52px) plus a one-line subtitle.
2. **Industry filter chips** (text chips on transparent ground; "All" has a pale sage pill): Insurance, Healthcare, Technology and software, Media and entertainment, Retail and ecommerce, Robotics and sensors, Aerospace, Manufacturing, Agriculture. Wraps to 2 lines.
3. Rectangular search field (about 260px wide).
4. **Featured story** (40/60 split): topographic art plus Google Cloud logo, H2 "Human preference signal for evaluating LLMs inside Vertex AI", and PROBLEM / SOLUTION / RESULT columns (truncated).
5. **3-column grid of about 40 cards** (square-ish topographic image about 250px tall, white body): either a **client wordmark** (Meta, Speak, Blue River, Dialpad, NASA JPL, Criteo, P&G, Advent, Nayya, Edelman, Intuitive, Ancestry, Walmart, Burberry, Sharper Shape, Genentech, Cape Analytics, Deque, Virtusense, move.ai) **or an industry pill** for anonymised clients ("TECHNOLOGY AND SOFTWARE", "RETAIL AND ECOMMERCE", "ROBOTICS AND SENSORS"). Then an H3 outcome-style title ("Encoding legal judgment into a specialist AI agent", "Expert preference signal for a financial-reasoning frontier model", "Higher-quality NLP signal that cut Dialpad's cost per datapoint"), a hairline, and "Read story →".
6. Generic "Try Labelbox today" CTA, then footer.

### Visual design
Very consistent. Every card uses the same topographic art system, so a 40-card wall feels calm rather than noisy. The trade-off is that cards are indistinguishable without reading. Titles follow a formula ("[Signal type] for/that [outcome]"), which makes skimming easy.

### Copy and trust
A huge logo depth (Fortune 500 plus NASA JPL plus Genentech plus Walmart). Anonymised frontier-lab stories are labelled by industry, which is honest but weak ("Technology and software" hides that these are probably labs). Titles use the vocabulary "expert preference signal", "expert-graded", "encoding legal judgment" — the Alignerr value proposition, re-sold to buyers.

### Mobile (2 slices)
- **Broken header logo**: the brand mark is replaced by a broken-image icon plus the alt text "logo".
- Filter chips are **removed** on mobile; only search remains.
- Featured image renders at full width; the capture ends there.

### Issues
- No quantified results on card faces (only the featured card has PSR, and it is truncated).
- No filtering by product (Horizon/Terra/Alignerr) or by modality, which is what buyers would want.
- Anonymous cards could carry at least a lab-type label ("Frontier lab", "Top-5 LLM lab").
- Generic CTA again.

### Patterns worth adopting
- **Outcome-titled case cards** with a logo or an industry pill fallback for NDA clients. We will have many NDA lab clients, so this pattern is directly reusable.
- Industry chip row plus search above a uniform card wall.

### Avoid
Card faces without a metric; dropping filters on mobile.

**Scores:** Clarity 4 · Credibility 4.5 · Conversion 2.5 · Visual craft 4 · Mobile 2

---

## 10. Education license — `labelbox.com/education`

**Purpose:** a free academic license application. **Audience:** students and faculty. **IA:** orphan or legacy (not in nav).

### Wireframe (desktop)
- 50/50 split. **Left:** H1 "Supercharge your AI research with Labelbox", 3 paragraphs of pitch ("As the industry-leading AI data factory…"), a "Citing Labelbox" block with a citation string, then a long "Education Terms of Use" legal text (about 9 paragraphs). **Right:** a white form card "Apply for a Free License" with 8 fields (First/Last name, Phone, Education email with helper text "Please remember to sign up… at app.labelbox.com/signup", Institution, Project URL [optional], Use case, "How much data are you labeling?"), a consent line with 4 policy links, and a [Submit] button.
- Footer.

### Visual design issues
- **Desktop H1 and form title render in Arial/Helvetica** (font fallback, same bug as Careers), while the mobile capture shows the correct geometric face. Form labels are also in Arial with red asterisks, in a different type system from the rest of the site (an embedded HubSpot-style form).
- The form is not sticky; the right column becomes empty while the legal text runs on the left.

### Mobile (11 slices)
- Stacks the pitch, then **all legal terms (about 5 screens)**, then the form. The form is about 6 screens down, so the primary action is buried.
- Inputs are full width with good height; Submit is a solid teal button. Inline policy links in the consent line are spaced unevenly (stray spaces before commas).

### Issues
- Requires **phone number** for a free academic license: unnecessary friction.
- "How much data are you labeling?" is free text with no units or options.
- Legacy "AI data factory" and labeling positioning contradicts the new homepage.
- Asks people to separately sign up at another URL, a two-step flow with no explanation.

### Patterns to note
Citation block ("Please cite Labelbox as…") is a smart, low-cost academic-credibility loop. We could do "Cite this dataset/benchmark" on research pages.

**Scores:** Clarity 3 · Credibility 2.5 · Conversion 2 · Visual craft 2 · Mobile 2

---

## 11. Generate images (internal tool) — `labelbox.com/generate`

**What it is:** an exposed **internal marketing utility**: centred logo (no nav, no footer), a grey card with H1 "Generate images", an "Is Product Screenshot" toggle, an [Upload file] button that **overlaps its own helper text** ("Upload 16:9 ratio images for best results" is half hidden behind the button), a title textarea and a [Generate] button. It is evidently the tool that produces the topographic blog/case thumbnails or OG images.

**Mobile:** same card stacked; the overlap bug persists (helper text struck through by the button).

**Issues:** a publicly indexable internal tool with a layout bug. It has no auth and no robots exclusion visible. That is a small but real credibility and security smell.

**Insight:** it confirms that the art system is **generated programmatically** (title in, on-brand image out). That is worth copying as a private pipeline, not a public page.

**Scores:** Clarity 2 · Credibility 1.5 · Conversion n/a · Visual craft 2 · Mobile 2

---

## 12. Guides — `labelbox.com/guides`

**Purpose:** legacy how-to and report library (2024–2025). **IA:** Resources ▸ Guides (not in the current footer).

### Wireframe (desktop)
Same template as the blog: left rail with a peach rounded-square book icon, H1 "Guides", descriptor, pill search, and categories (Latest, Build AI, Use AI, Explore & manage data, Label data for AI, Train & fine-tune AI, MLOps). The right side is a **2-column card grid**: each thumbnail is an **old-brand template** (white tile with a coloured "GUIDE"/"REPORT" pill, small title text on the left and an AI-generated illustration on the right: a pipeline laptop, an open book with sound waves, a balance scale, a haystack, fairy-tale castles, a jungle) or a stock-like 3D/robot illustration. Then title, excerpt and a date with a stray leading bullet ("• August 26, 2024"). Pagination "Page 1 of 10 >". Generic CTA and footer.

### Issues
- **Broken first thumbnail:** "Labelbox Leaderboards…" shows the alt text in place of the image.
- **Two visual eras side by side:** this page uses the pre-rebrand thumbnail system (white tiles, saturated AI art, coloured pills) inside the new warm template. It makes the brand look inconsistent.
- One excerpt ("Working with videos using Gemini 1.5…") is un-clamped and runs about 10 lines, breaking the grid rhythm.
- Content is 1–2 years old with no "updated" signal.
- **Mobile capture failed:** the server returned "upstream request failed" (plain monospace text on white) to the mobile user agent. It may be bot protection, but if users see it, it is a hard dead end.

**Scores:** Clarity 3 · Credibility 2.5 · Conversion 2 · Visual craft 2.5 · Mobile 1 (capture failed)

---

## 13. Leaderboards — `labelbox.com/leaderboards`

**Purpose:** public model rankings built from Labelbox's expert-human evaluations. It is a thought-leadership and lead-gen asset ("Want us to evaluate your model?"). **Audience:** lab researchers, AI press, model vendors. **IA:** Resources ▸ Leaderboards.

### Wireframe (desktop)
1. H1 "Labelbox Leaderboards" (left), a 2-line intro ("…measure model capabilities by using its data factory: platform, scientific process and expert humans").
2. **3-column grid of 10 leaderboard cards**, each tinted in rotating pastels (lilac / peach / sage), with 1px matching border and about 20px radius. Card header: benchmark title (Implicit Intelligence, EchoChain, Complex reasoning, ConstraintBench, Video generation, Image generation, Speech generation, Multimodal-reasoning, Agentic Search, Deep Research Agents) and a rounded-square icon tile right. Body: **top 3–5 rows**, each with a rank tile (a **crown icon for #1**, numerals for 2–5), model name, bold score right-aligned, and a horizontal bar beneath in muted taupe. Footer row: "View full report ›".
3. Cards with fewer entries (EchoChain 4, Agentic Search 3, Deep Research 3) leave empty space, so the grid has ragged inner heights; the last row is a lone card.
4. Centred "Want us to evaluate your model?" plus a mailto (leaderboard@labelbox.com).
5. Footer.

### Visual design
Calm, "trading-card" leaderboard. Bars are a single desaturated taupe on a lighter track, quiet but low contrast (bar vs. track is about 1.3:1). The pastel card tints carry no meaning (they repeat in a 3-colour cycle, not by modality). **Desktop H1 and card titles render in Arial** (font fallback again) while mobile shows the geometric face.

### Data and credibility
- **Mixed scales without labels:** some boards use 0–100 scores (53, 90, 79) and others Elo-style (1268, 1129, 1220) with no unit, legend or "n=" anywhere on the card.
- **Freshness mismatch:** Implicit Intelligence lists Claude Opus 4.6/4.7 and GPT-5.2, while Multimodal-reasoning is topped by Claude 3.5 Sonnet / Gemini 1.5 Pro and Deep Research lists "OpenAI GPT-4". There are no "last updated" dates, so stale boards undermine the fresh ones.
- Ties (53 / 53) are shown with identical bars and different ranks, with no tie notation.
- Inconsistent model naming ("O1", "flux_image", "Tencent" with no model name).

### Mobile (16 slices)
Cards stack one per screen-plus; each board takes about 1.5 screens, so the page is about 14 screens to the CTA. There is no tabs or filter to jump to a modality. **The closing CTA paragraph has no side gutter** (text runs to the screen edges). The long uncollapsed footer again.

### Patterns worth adopting
- **Top-5 mini-leaderboard card** with a crown for #1, score right-aligned, a bar, and "View full report". It is very scannable and could serve as our **expert leaderboard** (top contributors by domain, accuracy and tasks completed) or **"model weakness" reports** for lab buyers.
- Benchmark-as-marketing: each leaderboard links to a research post (EchoChain, Implicit intelligence), which compounds credibility.
- A direct "evaluate your model" ask at the bottom.

### Avoid
Unlabelled score scales; no dates or sample sizes; meaningless tint rotation; a mailto as the only conversion path.

**Scores:** Clarity 3.5 · Credibility 3 · Conversion 2.5 · Visual craft 3.5 · Mobile 2.5

---

## 14. Alignerr product page (lab-facing) — `labelbox.com/products/alignerr`

**Purpose:** sell the Alignerr expert network **to labs** (this is the buyer-side twin of alignerr.com, which recruits experts). **Primary audience:** frontier-lab post-training and eval leads. **IA:** reachable from the homepage Alignerr card and footer (Company ▸ Alignerr). Notably **not** in the footer "Products" column, which lists only Recursion, Horizon and Terra.

### Wireframe (desktop, as captured)
1. Header.
2. **Hero:** centred 3-line H1 "Real-world grounding signal, at the scale frontier AI demands." (about 64px light geometric, the largest headline on the site), a 4-line subhead ("…across 200+ knowledge domains, 40+ countries, 2.6M+ contributors…").
3. **Hero visual:** a full-bleed **isometric "keyboard" of tilted tiles** in saturated green/orange/red/yellow/blue, each with a line icon (fx, </>, flask, scales, chart, people…) representing domains. A few tiles lift out of the plane as if being selected. It is the most saturated, playful graphic on labelbox.com, an intentional visual echo of the Alignerr consumer brand.
4. **Then about 3.5 viewport-heights of blank blush** in the capture. All body sections failed to render (scroll-triggered reveal never fired in the headless capture), followed by a footer with **no logo mark** (another footer variant).

### Intended content (from page text — not visible in capture)
- Problem framing: "The most valuable training signal is the hardest to generate. Verifiable rewards tell models what's correct. They can't tell a model whether a legal argument is sound…"
- 4 pillars: **Domain matching / Signal quality / Scale / Pipeline integration** (preference pairs, ranked trajectories, rubric-graded assessments).
- **Stat block:** 2.6M+ contributors · **50K+ PhDs** · **200K+ Master's** · **85K+ licensed professionals** · 40+ countries · 75+ languages · 200+ professional domains.
- **Domain grid (9):** AI & ML research, Quantitative finance, Cybersecurity, Life sciences & drug discovery, Software engineering, Legal & regulatory, Medicine & clinical practice, Mathematics & formal reasoning, Physics & advanced engineering. Each lists concrete expert job titles ("M&A attorneys, IP lawyers, securities counsel").
- **Country flag row** (US, India, UK, Germany, Canada, France, Japan, Brazil, South Korea, Australia) plus "50 additional countries".
- Trust: Credential verification / Continuous calibration / Deep filtering / Enterprise security (SOC 2 Type II, NDAs).
- CTA: "Talk to us".

### Issues
- **Render-dependent page:** if JS animation fails (slow device, reduced motion, crawler), the buyer sees a hero and then nothing. This is the single most important page for our competitive set, and it is the most fragile.
- **Inconsistent claims:** "40+ countries" in the hero and stats vs. "10 flagged countries + 50 additional countries" (= 60) in the geography block.
- Copy slip: "Signal quality degrades before it reaches your pipeline — not after" (it means problems are *caught* before, but reads as the opposite).
- No proof specific to Alignerr (no expert profiles, sample tasks, quality metrics such as inter-rater agreement, or turnaround times), only aggregate counts.
- No link across to alignerr.com for experts, so a visiting expert has no path.

### Patterns worth adopting (for our lab-facing page)
- **Credential-mix stat block** (PhDs / Master's / licensed professionals). It is far more persuasive to labs than a single headcount. We should publish verified counts per credential and per domain.
- **Domain cards listing real expert job titles**: it shows depth concretely.
- The **domain-tile hero** is a good metaphor for routing tasks to specialists.

### Avoid
Scroll-reveal for core content; unreconciled numbers.

**Scores:** Clarity 3.5 (copy) / 1.5 (as rendered) · Credibility 3 · Conversion 2 · Visual craft 3.5 · Mobile n/a

---

## 15. Horizon — `labelbox.com/products/horizon`

**Capture failed** (desktop shows "upstream request failed" in black monospace on white; there is no mobile capture). The notes below are based on page text only.

**Content structure (from text):** H1 "Environments for post-training, at scale" → "RL environments for the hardest problems in AI" (software-generated RL environments, calibrated reward signals, pass@k targets) → **WorldSim** (simulated GitLab, Jira, CRM, email and chat with realistic business data; hundreds of MCP tools) → "The reward signal problem, solved at scale" → **"Teaching models taste"** (a Robert Pirsig *Quality* reference; preference labels across agent trajectories) → 6 domain blocks (Autonomous AI research, Agent coding & SWE, Multimodal knowledge work, Voice with agentic tool use, Computer use, Cybersecurity) → reused Meta GIM case study with full PSR text → 3 case cards → "Experience the difference with Labelbox / Get started with high-quality RL data today / Contact us".

**Observations:** this is the core lab product, yet its page reuses generic case studies and ends with a generic CTA. The "taste" framing is a strong, quotable idea for expert-preference work. The intermittent 5xx on a primary product URL is a reliability and credibility risk.

**Scores (text only):** Clarity 3.5 · Credibility 3.5 · Conversion 2 · Visual craft n/a · Mobile n/a

---

## 16. Recursion — `labelbox.com/products/recursion`

**Purpose:** flagship page for the new enterprise managed-agents product. **Audience:** engineering, ops and research leaders.

### As captured (10 slices)
Almost entirely **blank**: header, then about 3 screens of empty blush, then the use-case filter chips with an empty carousel area (scrubber and arrows visible, no cards), more blank, a **dark iPhone mock-up** of the "Agent Sessions" app (a grid of coloured squares in a dark UI, with Sessions / Agents / Settings tab bar) floating in a soft radial glow, more blank, a lone footnote "Other managed agents: the leading AI labs' agent platforms, based on their public documentation as of September 2026" (it implies a **competitor comparison table** that did not render), and a reduced footer.

### Intended structure (from text)
Hero "Managed AI agents for every team" with [Contact us] [Get started] → interactive 4-step story (01 The job / 02 The team / 03 The fleet / 04 Better every run) using a scripted incident (INC-4821 checkout errors; 8 agents, 4 models; "mitigated in 26 min"; integration counters for PagerDuty, Datadog, GitHub, LaunchDarkly, Stripe, Zendesk, Statuspage, Slack) → animated word-by-word headline "One goal in. A fleet of specialists out." → 4 capability cards (Works across your stack 100+, Runs on its own for days or weeks, Multi-agent by design, Every outcome graded) → a coordinator/specialist/grader diagram (ENG-2291 latency task → "Ship int8 with a 4 ms batch window: p95 −38%") → use-case carousel → mobile app → comparison vs. other labs' agent platforms → CTA.

### Takeaways
- Very ambitious **scripted-scenario storytelling** (real-looking incident IDs, timings, tool counters) is persuasive when it runs, and **invisible when it does not**.
- The rubric-graded-outcome framing ("satisfied 5/5") is the same expert-rubric idea as Alignerr, turned into a product. It is useful vocabulary for us.
- **Severe progressive-enhancement failure**: the content is not in the DOM until animated in, which hurts SEO, accessibility and reduced-motion users.

**Scores:** Clarity 1.5 (as rendered) · Credibility 2.5 · Conversion 2 · Visual craft 3 (what rendered) · Mobile n/a

---

## 17. Terra — `labelbox.com/products/terra`

**Purpose:** robotics / physical-AI data product. **Audience:** robotics foundation-model teams. This is the **best-executed product page** on the site.

### Wireframe (desktop)
1. **Header over a soft blue-to-blush gradient wash** (top-right), the only product page with an atmospheric gradient.
2. Centred 2-line H1 "Robots learn from what people do. We turn it into training data at scale." plus a 3-line subhead.
3. **Hero product visual — a coded "episode viewer":** a top bar ("Terra · episode ep-48211 · ego + 2 wrist + overhead · warehouse · 00:42", "QA passed"); a left panel with a grey mannequin wearing a head rig at a table (camera frustums drawn); a 2×2 grid of synchronized camera views (ego-head, wrist-L, wrist-R, overhead) with bounding boxes and labels; and a bottom **timeline** with action segments (reach / grasp / transport / place) and gripper-L/R state waveforms with a playhead at 00:26. It feels like a real tool.
4. **4-up stat strip** between hairlines: 1PB+ produced as of January 2026 · 7 capture rig configurations · Up to 4 synced camera streams per episode · Pre-training → evals.
5. **"WHY THIS IS HARD"**: H2 "Physical AI is blocked by data, not models" left, and a numbered list right (01 Scale, 02 Diversity, 03 Ground truth) separated by hairlines.
6. **"WHAT SHIPS"** card: "One pipeline, pre-training to evals", 3 columns (Pre-training / Post-training / Evals) with rig-type pills (ego mono, ego stereo, teleop, trio + gripper, overhead…).
7. **"CAPTURE RIGS"**: H2 "Seven ways to see a task" left; a **spec table** right (Rig / Cameras / Modality / Best for), 7 rows.
8. **"HOW IT WORKS"** card: "An engine that knows what it has not seen yet", a 4-step numbered list (Ingest, Categorize, Validate, Steer), and a **coverage heat-grid** (environments × tasks, bars showing collected vs. target, dashed cells = below target).
9. **"SAMPLE EPISODES"**: "Five episodes from the corpus", with 2 large + 3 small **dark video tiles** (play icon, pill label such as "BIMANUAL STATIONARY", caption "Stacking plates / Packing garments / Washing dishes / Groceries / Folding clothes"). **The posters did not load**: all tiles are flat black.
10. **"INSIDE THE LAB"** card: an empty grey image or video placeholder left; "Dwarkesh visits the San Francisco robotics lab" plus copy right.
11. **FAQ**: H2 "Questions robotics teams ask us" left (sticky-style column), a 5-item accordion right with the first item open ("Does Labelbox build robots? No…").
12. CTA: "Tell us what your robots need to learn" plus [Talk to us], then footer.

### Visual design
Exemplary information design: eyebrow labels (WHY THIS IS HARD / WHAT SHIPS / CAPTURE RIGS / HOW IT WORKS / SAMPLE EPISODES / FAQ), alternating left-heading/right-content splits, real tables, and coded diagrams in a desaturated teal ramp. The type hierarchy is consistent.

### Issues
- Video posters and the Dwarkesh embed are blank (lazy media), so the "proof" section looks empty.
- The coverage heat-grid has tiny 9px labels and a low-contrast teal ramp.
- One primary CTA only, at the very bottom; there is no sticky or mid-page CTA after the rig table.

### Patterns worth adopting
- **Eyebrow-labelled section rhythm** that answers buyer questions in order: why hard → what ships → options (table) → how it works → samples → FAQ → CTA. Copy this exact narrative arc for our "Expert data for labs" page.
- **Spec table for offering variants** (for us: Task types × Expert tier × Turnaround × Best for).
- **Coverage grid "steering" visual** (for us: domain × task-type coverage of our expert pool, with dashed cells = recruiting now).
- **Coded "episode viewer" hero** (for us: a coded "task viewer" showing prompt, expert rubric, scores and reviewer notes).

**Scores:** Clarity 4.5 · Credibility 4 · Conversion 3 · Visual craft 4.5 · Mobile n/a

---

## 18. RL data: Environments and Rubrics — `labelbox.com/rl-data/environments`, `/rl-data/rubrics` (template-level)

**Purpose:** solution landing pages for RL environments and rubric-based rewards. **Audience:** post-training researchers. **IA:** legacy solution pages, not in the current nav.

### Wireframe (shared dark template)
1. **Dark (#1C1B1A-ish) header and hero.** **The H1 is near-invisible:** "RL environments for faster, better learning" is rendered in very dark grey on near-black (about 1.3:1 contrast), and the Labelbox logo in the header is likewise dark-on-dark. On Rubrics, the **entire hero is blank** (H1 "Knowledge work rubrics for frontier RL" and the CTA did not render; only the empty dark band shows).
2. Environments hero right: a floating UI collage (Agent "thinking…" ring → checklist of Environment constraints / Action exploration / Trajectory evaluation / Environment feedback with green bars → Reward card "+85" with stars → green "Reward-driven improvement" chip, plus a "Return path" connector).
3. 50/50 split: a white card with a **radar chart** (Accuracy, Similarity, Efficiency, Adherence, Tool Balance, Precision; 3 overlaid series in lilac/blue/green) and copy "Supercharge your RL objectives" with a "Learn more" link.
   - Rubrics equivalent: a "Rubric: Financial analysis" table mock (criteria rows with purple/blue score chips 5/5/3) overlaid by a "Rating" legend (5 Fully satisfied / 3 Partially / 1 Minimal / 0 Failed, coloured chips), on a dotted-pattern backdrop.
4. "The Labelbox difference": a centred H2 and paragraph, and 3 dark cards with bright-green icon tiles and a glowing warm drop shadow (Real-time dashboards / Continuous scoring / Visibility). On Rubrics the cards read Fast SME onboarding and training / SME + Labelbox review team pairing / Real-time scoring and visibility.
5. **A blank cream band** (a light section whose content failed to render) interrupts the dark page, a jarring light/dark flash.
6. Dark domain cards: Agentic & tool-use / Code RL & judges / Code & software engineering, each with hairline-divided bullet lists. Rubrics has 5 square domain tiles (Finance DCF, Science & technical reasoning, Coding & constraint programming, Legal & long-horizon reasoning, General knowledge and LH tasks) whose icon areas are empty, and a summary line.
7. Another empty dark band (a missing CTA), then a dark footer (the Rubrics footer is the reduced variant).

### Issues
- **Accessibility failures:** invisible H1 and logo (dark-on-dark); unrendered hero on Rubrics.
- **Brand split:** a dark "legacy" theme with neon-green accents vs. the warm-light current brand. It reads as a different company.
- Empty sections and icon slots; the "LH tasks" abbreviation is unexplained.
- Dark cards with warm outer glow look muddy.

### Patterns worth adopting
- **Rubric table plus rating legend mock**. It is exactly how our expert-rubric product should be visualised for labs (criterion rows, 0/1/3/5 scale with colour chips).
- **SME + reviewer pairing** as an explicit service model ("Experts define what matters, and [we] turn those signals into consistent, learnable scorecards").
- Radar chart for multi-criteria quality (use sparingly, with labels).

**Scores:** Clarity 2.5 · Credibility 2 · Conversion 2 · Visual craft 2 · Mobile n/a

---

## 19. Recorded demo — `labelbox.com/recorded-demo`

**Wireframe:** a dark legacy template. The H1 "See Labelbox in action" is **near-invisible** (dark grey on near-black). An embedded 18:55 video ("Labelbox Demo", a navy poster with a glowing icosahedron and holographic UI) is flanked by two **floating blue 3D blob shapes** that bleed off the edges. Under it, a description paragraph is **also near-invisible** (about 1.2:1 contrast), then the reduced dark footer.

**Mobile:** the video player shows **"Player error — The player is having trouble… [Send Error Log] [Reload Player]"** in bright cyan vendor buttons. The H1 and body text are near-invisible as on desktop.

**Issues:** it describes the **old labeling-platform product** ("converting raw data into structured labeled data…"), which contradicts the current positioning. It has no CTA after the video, no chapters and no transcript. Contrast fails WCAG badly. The broken player on mobile makes it a dead end.

**Scores:** Clarity 2 · Credibility 1.5 · Conversion 1 · Visual craft 1.5 · Mobile 1

---

## 20. Contact sales — `labelbox.com/sales`

**Purpose:** primary lead-capture form. **Audience:** all buyers (and, inadvertently, experts).

### Wireframe (desktop)
- **50/50 split, no global nav or footer** (a focused conversion page). **Left (blush):** centred logo, H1 "Contact us", and a bordered value card "The RL data engine for AI teams" with 3 icon columns (teal rounded-square icons): Build datasets for AI training and fine-tuning / Connect your existing data pipelines / Scale expert feedback on demand. A **perspective grid floor** in pale teal lines at the bottom-left (a "lab floor" motif).
- **Right (off-white):** a stacked form: Work email (focused, with a teal double ring), First name, Last name, Company name, Project type (select), Project budget (select), a multi-line "Tell us about your data and use case…", then **toggle "Are you an Alignerr or looking to become one?"**, consent text with 4 policy links, and a [Submit] teal button.
- There are no labels above fields (placeholders only) and no expected-response-time or calendar booking, although the meta description says "instantly schedule a meeting".

### Mobile (4 slices)
Stacks the value card (with 3 columns collapsed into a 2+1 grid with awkward wrapping: "Build / datasets for / AI training / and fine-tuning"), then the grid floor, then the form. The form starts about 2.5 screens down. Large touch targets; the Submit button is not full-width.

### Issues
- **Placeholder-only labels** disappear on input (an a11y and usability problem).
- The value card still says "RL data engine" and does not mention Recursion, which is the header CTA product. A Recursion lead lands on an RL-data form.
- **The "Are you an Alignerr?" toggle on the sales form** is a telling admission that experts land here by mistake. Better IA would route them before the form.
- Budget select up front adds friction for early-stage leads.
- The raw text shows a "Thank You" state baked into the page.

### Patterns worth adopting
- **Nav-less split contact page** with a value reminder on the left.
- **Audience-routing question inside the form**, but done better: put "I'm an expert looking for work → go to [expert site]" as a first-step fork, not a toggle at the bottom.

**Scores:** Clarity 3.5 · Credibility 3 · Conversion 3.5 · Visual craft 3.5 · Mobile 3

---

# Site-level synthesis

## IA / sitemap (as observed)

```
labelbox.com
├── Header: [Products ▾] [Resources ▾] [Company ▾]   [Try Recursion | ▾]  (split button)
├── / (Home) ── segmented fork: For Enterprises (Recursion) | For Frontier AI (Horizon)
├── Products
│   ├── /products/recursion        Recursion Managed Agents (enterprise)
│   ├── /products/horizon          RL environments & evals (labs)   [5xx at capture]
│   ├── /products/terra            Robotics / physical-AI data (labs)
│   └── /products/alignerr         Expert network, lab-facing      [not in footer "Products"]
├── Solutions (legacy, dark theme, not in nav)
│   ├── /rl-data/environments
│   └── /rl-data/rubrics
├── Resources
│   ├── /blog                      (11 pages; categories: Applied research, Releases, Announcements, Use cases, Engineering)
│   ├── /guides                    (legacy, 10 pages)            [not in footer]
│   ├── /customers                 (= "Case Studies", ~40 stories)
│   ├── /leaderboards              (10 benchmark boards)
│   ├── /ai-glossary               (~100 terms)                  [not in footer]
│   ├── /recorded-demo             (legacy video)                [not in footer]
│   ├── Documentation / Product tours / Support / Lbx Research   (external or other subdomains)
├── Company
│   ├── /company/about
│   ├── /company/careers ── /company/jobs
│   ├── /company/press             ("Newsroom")
│   ├── /company/security          ("Privacy & Security")
│   ├── Brand kit / Community / Alignerr (→ alignerr.com) / Prism / "For Dwarkesh listeners"
├── /sales                         nav-less contact form (with "Are you an Alignerr?" toggle)
├── /education                     academic license form (orphan)
└── /generate                      internal image-generation tool (publicly reachable)
```

**IA observations:** Labelbox is mid-pivot. The **current IA** (warm light theme, Recursion/Horizon/Terra) sits on top of **two older layers**: a dark-theme RL-data/demo layer and a legacy "labeling platform" content layer (guides, glossary, education, demo). These layers are still indexed and reachable, and they contradict the homepage. **Alignerr is both a product and a separate brand.** Its lab-facing page is hidden from the Products footer column and listed under "Company" instead, so the network that supplies "2.6M+ experts" is IA-orphaned on the parent site.

## Design-system summary (inferred; no computed tokens captured)

| Token | Observation |
|---|---|
| **Display type** | Geometric sans (Futura-like), light/regular, tight leading. H1 about 52–64px (960 render), H2 about 40–56px, card H3 about 18–24px. Used for headings, card titles and big numerals. **Falls back to Arial on several desktop pages** (Careers, Education, Leaderboards). |
| **Body type** | Humanist grotesque (IBM Plex Sans-like), 15–18px, line-height about 1.6, warm grey (about #6B6460). |
| **Eyebrows** | 10–11px uppercase, +10–15% tracking, grey or teal ("WHY THIS IS HARD", "PROBLEM"). |
| **Ground** | Warm blush/oat (about #F2ECE8); cards off-white (about #F7F4EF / #FBFAF6); hairlines in sage-grey (about #D9DED8). |
| **Action colour** | Petrol teal (about #2F6E7B) for primary buttons and text links; white text; 6–8px radius; ghost buttons with a 1px teal-grey border. |
| **Accent tints** | Sage (#EEF2EC), blush (#F6E9E3), sand (#F5EEDD), lilac (#F1ECF4), pale blue (#E6F0F0) for product, research and leaderboard cards. |
| **Data colours** | Pink, teal, orange, lilac, mustard squares (fleet grid); desaturated teal ramp for heat-grids; taupe bars on leaderboards. |
| **Legacy dark theme** | #1C1B1A ground, neon-green (#3DDC84-ish) icon tiles, glow shadows, blue 3D blobs. |
| **Shape** | Cards 12–20px radius, 1px border, almost no shadow; pills fully rounded; segmented control is a 40px-radius capsule. |
| **Imagery** | (1) Coded live UI diagrams; (2) generative topographic gradient art for blog and case thumbnails; (3) sparse office photography (careers only); (4) one flat illustration (Golden Gate); (5) legacy AI-generated thumbnails on guides. |
| **Motion** | Autoplay demos with pause control, carousels with scrubbers, scroll-reveal sections (frequently fail), word-by-word headline animation. |
| **Grid** | About 1100–1200px container, 12-col; common splits 25/75 (index pages with left rail), 40/60 (featured case), 50/50 (forms, trust). |
| **Footer** | Three variants: full 4-column (Products with descriptors / Resources / Company / Follow), reduced (logo plus social plus legal), and dark. |

## The 10 best patterns (to adopt)

1. **Audience fork as a hero control.** A pill segmented switch ("FOR ENTERPRISES / Recursion" vs "FOR FRONTIER AI / Horizon") makes audience choice tactile and instantly re-themes the demo below. **For us:** "For AI labs | For experts" at the top of the homepage, swapping the demo panel (lab: task/rubric viewer; expert: earnings/task feed).
2. **Coded product diagrams instead of screenshots** (fleet grid, Terra episode viewer, rubric table with rating legend, coverage heat-grid). They are crisp, themable, and feel like a real system. Always ship a static SSR fallback.
3. **Terra's buyer-question narrative arc**: WHY THIS IS HARD → WHAT SHIPS → OPTIONS (spec table) → HOW IT WORKS (numbered steps plus diagram) → SAMPLES → FAQ → CTA, each with an eyebrow label. Use it verbatim as the template for our lab-facing service pages.
4. **Credential-mix stat block** (2.6M contributors / 50K PhDs / 200K Master's / 85K licensed pros / 75 languages / 200 domains). It is more persuasive than one big number. Publish verified, reconciled figures.
5. **PROBLEM / SOLUTION / RESULT case excerpts** with hard numbers (820 expert-authored problems, 229 multimodal, 22 models benchmarked) and **outcome-titled case cards** with a logo or an industry-pill fallback for NDA clients.
6. **Top-5 leaderboard card** (crown for #1, right-aligned score, bar, "View full report"). Reuse it for public model-weakness reports or an expert "top contributors by domain" board, with the scale, n and date labelled.
7. **Rubric visualisation** (criteria rows × 0/1/3/5 score chips plus a colour legend). It is the clearest way to show labs what "expert judgment as training signal" means.
8. **5-up fact strip plus chapters timeline on About** (founded / HQ / raised / profitable / market share; 01–03 chapters with the current one highlighted).
9. **Compact trust strip**: a one-line security promise plus compliance pills plus a "Security at …" link, and a data-plane/control-plane diagram on the trust page.
10. **Generative on-brand thumbnail system** (topographic art from one palette, generated per post or case). It makes 40+ cards cohesive at zero photo cost. Keep the generator private.

## The 10 worst problems (to avoid)

1. **Core content depends on scroll-reveal JS and renders blank** (Alignerr product page about 3.5 screens empty, Recursion about 8 screens empty, homepage mobile diagram about 2.5 screens empty, RL Rubrics hero blank). This hurts crawlers, reduced-motion users and slow devices.
2. **Brand and positioning split across three eras**: warm-light agent company vs. dark-neon RL-data pages vs. legacy "AI data factory / labeling platform" pages (education, demo, guides, glossary). All are live and indexed.
3. **The expert network is IA-orphaned**: Alignerr (the source of the 2.6M experts) is absent from the Products footer, About chapters and nav. It appears only as one link-less homepage card and a fragile product page. Experts arriving on labelbox.com end up at a sales-form toggle.
4. **Contrast and accessibility failures**: near-invisible H1s and body copy on dark pages (about 1.2–1.3:1), dark logo on a dark header, placeholder-only form labels, about 11px grey eyebrows, low-contrast leaderboard bars.
5. **Broken media and images**: empty logo tiles in the marquee, blank case-study images on mobile, broken logo alt text ("logo", "labe logo"), broken blog/guide thumbnails showing alt text, black video posters, a mobile video "Player error".
6. **Webfont fallback to Arial** on several desktop pages (Careers, Education, Leaderboards), visibly off-brand.
7. **Inconsistent or incorrect claims**: 40+ vs. ~60 countries; ISO 27001 cited but not badged; HIPAA shown on security but not on the homepage strip; "Transformers: a procedure that modifies a dataset"; leaderboards mixing 0–100 and Elo scales with stale models and no dates.
8. **Generic, mismatched CTAs**: "Try Labelbox today / Contact us" on glossary, blog, guides and customers; the header pushes "Try Recursion" sitewide (including on the Terra and Alignerr pages); there is no hero CTA on the homepage; the leaderboard ask is a mailto only.
9. **Mobile neglect**: filters dropped on blog and customers, a cropped hero demo, no gutters on some CTAs, 15–27-screen pages with no jump links, a 3-screen uncollapsed footer, a failed Guides response ("upstream request failed").
10. **Template drift and exposed internals**: three footer variants, inconsistent card button alignment, a public internal `/generate` tool with an overlapping-label bug, a stray "For Dwarkesh listeners" footer link, and intermittent 5xx on a primary product URL (Horizon).

## What this means for our platform (design implications)

- **Win on clarity where Labelbox is muddled:** one brand, two clearly forked audiences (labs and experts), each with its own nav CTA, and no legacy layers.
- **Match Labelbox's best craft** (coded diagrams, eyebrow-led narrative, rubric visuals, credential stats) but **ship it server-rendered with static fallbacks**, and test every page at mobile width and with JS/motion disabled.
- **Give experts first-class status** on the lab-facing site (expert profiles, domain depth, quality metrics), which turns Labelbox's IA gap into our differentiator.
- **Reconcile every number** across pages from a single source of truth (one stats JSON feeding all pages).

## Overall scores (labelbox.com)

| Dimension | Score | Rationale |
|---|---|---|
| Clarity | **3.0** | Excellent copy on new pages, but a two-business homepage, legacy layers, and blank renders confuse the story. |
| Credibility | **3.5** | Strong logos, funding, research, leaderboards and compliance, undercut by broken media, inconsistent numbers and stale pages. |
| Conversion design | **2.5** | Strong dual closing CTAs on home, but no hero CTA, generic CTAs elsewhere, a mailto-only leaderboard ask, and a sales form with placeholder labels. |
| Visual craft | **3.5** | Best-in-set typography and diagrams on Home, Terra and About; dragged down by font fallbacks, dark-theme legacy and empty sections. |
| Mobile | **2.0** | Readable type and the segmented control survive, but blank diagrams, missing filters, cropped demos, broken images and very long pages. |
| **Overall** | **2.9 / 5** | A beautifully designed new system that is unevenly deployed and fragile in rendering. |
