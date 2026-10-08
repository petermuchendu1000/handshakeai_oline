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
