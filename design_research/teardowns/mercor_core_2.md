# Mercor (www.mercor.com) — UX/UI Teardown, Part 2 (core pages, batch 2)

Competitor set: **Mercor**, Handshake AI, Outlier, Alignerr/Labelbox
Scope: the 14 pages in `lists/mercor_core2.txt`. That is 151 slices (desktop + mobile where captured), all viewed in order. Copy was checked against `competitor_research/raw/mercor/*.md`. Tokens come from `design_tokens/computed_styles.json` (the `www.mercor.com/` and `/experts/` entries; my pages share that system).

Pages covered, grouped by template:

| Template | Pages | Desktop / mobile slices |
|---|---|---|
| A. Expert vertical landing ("Explore open AI roles for X") | `/experts/lawyers`, `/experts/management-consultants`, `/experts/software-engineers` | 4+4+4 / none |
| B. Mission (About) | `/mission` | 6 / 24 |
| C. Newsroom | `/newsroom` | 3 / 18 |
| D. Research hub | `/research` | 4 / 13 |
| E. Robotics (SMB data-capture program) | `/robotics` | 4 / 13 |
| F. Referrals | `/referrals` | 2 / 9 |
| G. Enterprise lead form | `/partner` | 1 / 3 |
| H. Sales interstitial (Typeform-style) | `/sales-interest-form` | 1 / 2 |
| I. Supported countries | `/supported-countries` | 2 / 10 |
| J. Legal documents, two sub-templates | `/incentive-terms`, `/sweepstakes-rules` (logo-only "program rules" doc); `/privacy-notice`, `/terms-of-service` (full-nav doc) | 3+2+1+1 / 14+9+2+2 |

> **Capture caveats (read first).**
> - **Software Engineers page: the role carousel did not render.** The raw text has the "Software engineering opportunities" section with 9 roles. The screenshot goes straight from the hero to "Why Mercor". It is client-rendered and either failed or lazy-loaded too late. A real user on a slow connection can see the same gap.
> - **The Mission founder letter is captured in pale grey (#9CA3AF-ish) on #F8FAFC.** This is almost certainly a scroll-linked "text lights up as you read" effect that never ran in the headless capture. The fallback state is still what slow-JS, reduced-motion and print users get, and it fails contrast.
> - **Privacy Notice and Terms of Service desktop are one slice each** (first viewport only), and mobile is about 1.3 viewports. Structure beyond that is taken from the raw text (518 and 378 lines).
> - **Robotics desktop shows the OneTrust cookie bar** across the hero/benefits seam (y≈560–600 at 960 scale). Other pages captured without it.
> - Mobile slices are rendered at roughly 3× density (a 320–375px viewport scaled to 960px wide), so type looks very large. Judge proportions, not absolute sizes.

---

## 0. Batch at a glance

These 14 pages show the **"rest of the site"** behind the homepage and job board: SEO-driven vertical landers, company and press pages, a research hub, two side businesses (robotics footage, referrals), lead capture, and legal. The visual system is very consistent. It is a **Tailwind-flavoured, Inter-only, white-canvas SaaS kit** with:

- **Indigo `#4F46E5` (Tailwind indigo-600)** as the only action colour. Solid 6px-radius buttons.
- **Light-weight (400) display type** in near-black `#111827`, with slight negative tracking (-1.2px at 48px). Grey `#4B5563`/`#6B7280` body.
- **A signature "light-prism" motif.** Blurred indigo glass slabs (expert heroes), a pink→indigo ribbon (mission), vertical light bars (robotics), a misty staircase (research), and grainy gradient orbs (referrals).
- **Isometric lilac 3D icon illustrations** in pale gradient cards. The same set is reused across mission, expert and robotics pages.
- **A single dark-navy band (`#1F2433`-ish) with outline pill tags** on the expert pages, and a near-black newsletter card on Research.
- **The same 4-column footer** everywhere (Experts / Research / Enterprise / Company), plus the "Your Privacy Choices" toggle.

The design is clean and restrained. The **credibility problems are content problems**: the same metric changes from page to page (experts 100K vs 4M vs 5M; fields 300+ vs 1000+; Fortune 500 vs 2000; average pay $95 vs $106), pay ranges contradict each other within one page, a role carousel can fail to load, and the sweepstakes rules ship with **unfilled `[ten]`/`[five]`/`[fourteen]`/`[thirty]` template brackets and a named employee's email**.

---

## A. Expert vertical landing template — `/experts/lawyers`, `/experts/management-consultants`, `/experts/software-engineers`

**Purpose:** SEO/acquisition pages ("AI Training Jobs for Lawyers | Mercor"). They convert a professional searching for AI side work into an applicant, and show live roles for their field. **Audience:** Mid-to-senior practitioners (attorneys, MBB/Big-4 consultants, senior SWEs). **IA position:** Children of the "Experts" mega-menu, siblings of the `/experts` hub. The primary CTA goes off-site to `work.mercor.com` (apply/listings). All three pages are the same template with different copy, roles and tags. One entry covers all three.

### Wireframe (top to bottom)

| # | Band | Layout and contents |
|---|------|---------------------|
| 1 | **Global nav** | 64px white bar. Indigo gradient "M" logo on the left. Four text items with chevrons: Research / Enterprise / Experts / Company (14px, grey-900). Right side: an outlined "Log in" button (white, 1px grey border, 6px radius). **There is no "Apply" or "Find work" button in the nav** on these pages, even though they are recruitment pages. Compare Robotics, which adds a nav CTA. |
| 2 | **Hero (2-col, 50/50)** | Left: H1, 48px/400, 2–3 lines, left-aligned ("Explore open AI roles for lawyers" / "…training roles for management consultants" / "…roles for software engineers"). A field-specific provocation subhead, 16–18px grey, about 4 lines max ("Any model can fill a slide. Only a consultant can tell you whether the hypothesis was right to begin with."). A single indigo button "Apply to the network →". Right: an abstract **blurred indigo glass-slab sculpture**, about 300px tall, floating on white, with no frame. About 120px of white padding below. |
| 3 | **Role carousel** (Lawyers, Consultants; **missing on SWE**) | Centred H2, 28–30px ("Current open roles for lawyers & legal experts"). A centred grey subhead **containing the pay range** ("Earn $55–$150+/hour to help"). Small prev/next square chevron buttons sit top-right of the grid. A **4×2 grid of role cards**: white, 1px grey-200 border, 6px radius, about 200×92px. Each card has a 15px title (truncated with an ellipsis: "Partner & General Counsel - Lega…"), a grey 13px rate ("$100-$150/hr"), and a footer row with either a ✦ indigo dot + "New opportunity" or a **stack of 3 coloured initial avatars + "37 hired recently"**, with a right-aligned text link "Apply". |
| 4 | **"Why Mercor"** | Full-bleed `#F9FAFB` band. Centred H2. **4 equal cards** with an isometric lilac illustration bleeding out of the card top (gear block / $ chart / checklist with shield / database cylinder), then a 16px/500 title and 14px grey body. Titles: Work at the frontier of AI · Earn top-tier compensation · Flexible, remote work · Apply deep [field] expertise. |
| 5 | **"The work"** | White. Centred H2 plus a one-line subhead ("…typically contribute in four ways:"). **4 bordered cards**, each with a 32px pale-indigo square icon tile (gear / dotted-circle / shield / clipboard) and an **Evaluate · Create · Test · Review** title. The body is field-specific and concrete ("Review AI-generated strategy decks… where recommendations wouldn't survive a partner review"). |
| 6 | **Testimonials** | Left-aligned H2 ("Legal expert testimonials" / "Testimonials" / "Expert perspectives"). A **3-column grid**: quote card · video card · quote card. Quote cards have an indigo double-quote glyph, grey 14px quote, and a **placeholder lilac gradient circle instead of a photo**, with a role-only attribution ("Litigation Attorney Expert", "McKinsey alum, Deloitte AI & Data"). The video card holds a 16:9 still with a play button bottom-right and a "Meet Michael / Corporate attorney" caption. Lawyers has a **4th quote card that wraps alone onto a second row**, leaving two-thirds of that row empty. |
| 7 | **"How Mercor uses [field] expertise"** | **Full-bleed dark navy band** (`~#1F2433`), the only dark section. White H2 (30px) plus a grey 2-line intro. Then **5 hairline-separated rows**. Left: a 15px white sub-area title ("Litigation & case analysis") and 3–4 lines of grey description. Right: right-aligned **outline pill tags in uppercase tracked 10–11px** (LITIGATION · APPELLATE LAW · JUDICIAL CLERKSHIPS; CUDA · C++ · RUST; COBOL · ABAP · MAINFRAMES). |
| 8 | **FAQ** | Centred H2 ("Frequently Asked Questions" on Lawyers; "FAQs" on SWE; consultants slice shows the heading). A 520px centred accordion. The first item is open by default and uses **"—" / "+" glyphs** (not chevrons). Questions are 16px, with hairline dividers. Lawyers/SWE have 5 Qs, Consultants 6 (Who can apply / How do I get paid / Time commitment / Firm background / Application process / What if I don't see a role). |
| 9 | **Footer** | Hairline. 4 link columns (Experts: Find work, Explore listings, Help center, Resources, Stories · Research: APEX Benchmarks, APEX-Agents, APEX-Accounting, APEX-SWE, Off-the-shelf data · Enterprise: Enterprise AI, Human data, Data monetization, Robotics, Contact sales · Company: Mission, Careers, Security, Newsroom, Blog). Then a row with © 2026 Mercor / Terms of Service / Privacy Notice / "Your Privacy Choices" toggle icon. Then a hairline, a "➤ San Francisco, CA" location, and 4 grey social icons (X, YouTube, LinkedIn, Instagram). |

**No closing CTA band.** After the FAQ the page goes straight to the footer. The only "Apply to the network" button is in the hero.

### Components
Mega-menu nav (dropdown chevrons) · split hero with abstract 3D art · paginated role-card grid with social-proof avatar stacks · illustrated benefit cards · icon feature cards · mixed quote/video testimonial grid · dark "capability matrix" band with pill tags · accordion FAQ · fat footer.

### Visual design
- **Type:** Inter only. H1 48px/400 with tight tracking. H2 28–32px/400. Card titles 15–16px/500. Body 14–16px/400 in `#4B5563`. The tag pills use 10–11px uppercase with about +0.08em tracking, the only uppercase style on the page. The scale is calm and editorial, but **every heading is the same weight (400)**, so hierarchy comes from size alone.
- **Colour:** White/`#F9FAFB` alternating bands. One indigo `#4F46E5` for the CTA, icons and quote glyphs. One dark-navy band for contrast. Avatar initials use an extra palette (violet/pink/orange).
- **Spacing:** Generous: about 120px between bands, 16px card gutters, 1140px content width (37–913px at 960 scale ≈ 56–1370px at 1440).
- **Imagery:** Abstract glass-slab hero (identical on all three pages, so it says nothing about law vs code). Isometric lilac icon set. One real-person video still per page. No real expert photos on the quote cards.
- **Motion cues:** Carousel arrows. Video play affordance. The accordion is the only interaction.

### Copy and CTA hierarchy
- **Primary:** "Apply to the network →" (hero only) → work.mercor.com.
- **Secondary:** Per-card "Apply" text links (to specific listings). Carousel arrows.
- **Tertiary:** FAQ, footer "Find work / Explore listings".
- **Proof:** "37 / 22 / 68 hired recently" avatar stacks, the pay range in the carousel subhead, and testimonials with credential-style attributions ("McKinsey alum", "Fortune 500 Strategy Leader"). The copy is the template's strongest asset. It speaks each profession's language ("dispositive issue", "controlling vs persuasive precedent", "MECE thinking", "issue tree", "kernel optimization").

### Mobile
Not captured. The 4-col grids and the right-aligned tag clusters in the dark band are the at-risk elements.

### Issues
1. **Carousel failure on SWE.** The highest-value section (live roles) is absent from the capture, and the page jumps from the hero to "Why Mercor". There is no skeleton, fallback or "Browse all roles" link to catch the failure.
2. **Pay claims contradict each other within a page.** Consultants: the hero/carousel subhead says "$50–$180/hr", but a visible card shows "Pharma Commercial Forecasting… $130–$210/hr" and the "Compensation & Equity" card shows "$50–$200/hr". The FAQ says "$50/hr generalist to $80–$120/hr specialized". SWE: the subhead says "$80–$200/hr" while the raw roles include "$2k", "$500" and "$100–$500" (fixed-price, not hourly) and "$200–$250/hr". Lawyers: the subhead says "$55–$150+", the Why-card says "$55–$150+/hour", and cards show "$60–$150/hr".
3. **Truncated role titles** ("Private Detectives and…", "Medical and Health Services…") with no tooltip. A "Private Detectives" role on the lawyers page also dilutes the premium positioning.
4. **Faceless testimonials.** The lilac placeholder circle in place of a headshot, plus role-only names, reads as fabricated next to the one real video person.
5. **The hero art is generic and identical across verticals.** It's a missed opportunity to show the actual work (a redlined contract, a code diff, a slide).
6. **No closing CTA.** Users who reach the FAQ must scroll back up or use the footer.
7. **Orphaned 4th testimonial** on Lawyers (a single card on its own row).
8. **Inconsistent headings across the template** ("Frequently Asked Questions" vs "FAQs"; "Legal expert testimonials" vs "Testimonials" vs "Expert perspectives").
9. Accessibility: the grey 13px rates and 12px "New opportunity" labels on white are around 4.5:1. The dark band's grey description text at 13px on navy is borderline. The card "Apply" link is the only thing that says "Apply" eight times with no unique accessible name.

### Patterns worth adopting
- **Profession-native copy.** Write each vertical in the field's own vocabulary and give 4 concrete task types (Evaluate/Create/Test/Review) with field-specific examples. This is the single best thing in the batch.
- **Pay range in the section subhead, right above the live roles.** It sets expectations before the click.
- **Role cards with "N hired recently" avatar stacks** as live social proof. They're cheap to build and very persuasive (make sure the numbers are real).
- **The "capability matrix" band.** Sub-domains as rows, with skill tags on the right. It lets a specialist find themselves ("COBOL · ABAP · Mainframes") in seconds. On our site the tags should link to filtered listings.
- **The FAQ "Is this prompt engineering?"** addresses the #1 misconception head-on.

### Patterns to avoid
- Client-only rendering of the role list with no SSR or fallback.
- One abstract hero image for every profession.
- Placeholder avatars on testimonials. Use real, consented photos or drop the avatar.
- Ending a conversion page on an FAQ with no CTA.

**Scores (1–5):** Clarity 4 · Credibility 3 · Conversion design 3 · Visual craft 4 · Mobile n/a (not captured)

---

## B. Mission — `/mission`

**Purpose:** The company "About" page: narrative, credibility (awards, investors, press), offices, and a careers hook. **Audience:** Mixed. Prospective employees, enterprise buyers, press, and curious experts. **IA position:** Company → Mission (the first item in the Company footer column).

### Wireframe

| # | Band | Layout and contents |
|---|------|---------------------|
| 1 | Nav | Global nav (as in A). |
| 2 | **Hero (centred)** | H1 56–60px/400, 2 lines, "Organizing human intelligence / to power the AI economy". A 2-line grey subhead aimed at **labs and enterprises** ("If your team is building or evaluating AI models, we can help"). A single indigo button, "Get in touch". |
| 3 | **Prism ribbon** | A full-bleed **peach → pink → violet → indigo light ribbon** sweeping left-to-right, about 300px tall, purely decorative. It works as the page's "breath". |
| 4 | **Positioning statement** | Left-aligned H2, 26px, 3 lines ("We're a leading AI data company, building the layer between human expertise and frontier models."), then a 14px grey paragraph with the claims: founded 2023, **"Millions of domain experts… paid over $4 million per day"**, APEX, Fortune 500. |
| 5 | **4 pillar cards** | Work · Build · Hire · Evaluate. Each card is a large isometric illustration (laptop with code chip, robot arm, row of profile tiles, dashboard) above a title and a 2–3-line description. Equal 4-col. **The cards are not links.** |
| 6 | **Founder letter** | Eyebrow "Mercor founding story" plus H2 "A note from Brendan & Adarsh". A **big #F8FAFC panel** with a 520px centred column of **22px/400 text in pale grey**, with one bold sentence ("Mercor is organizing human intelligence to power the AI economy."). Signed "— Brendan Foody & Adarsh Hiremath, Co-founders & Co-CEOs". No photos. |
| 7 | **Awards table** | Eyebrow "Mercor awards" plus H2 "Recognized for the work". A **6-row hairline table**: year (12px grey) · award title (16px) · source (right-aligned bold 11px): TIME100 AI, Newsweek America's Greatest Startup Workplaces, Bloomberg 24 AI Startups to Watch, Forbes AI 50, Forbes Cloud 100, LinkedIn Top Startup. |
| 8 | **Investors** | "Backed by / Our investors". A **3+2 grid of bordered logo tiles** (Benchmark, General Catalyst, Felicis, Robinhood Ventures, Menlo Ventures). The second row has an empty third slot. |
| 9 | **Press grid** | "Mercor in the news / Read more about us". A **3×3 grid**: grey `#F8FAFC` logo tile (CNBC, TIME, The Verge, Fast Company, WSJ, TechCrunch, CNN, Bloomberg, FT) above a 16px/500 headline. |
| 10 | **Offices** | "Mercor offices / Work alongside exceptional talent across our hubs". **3 square photo tiles** (Golden Gate, Empire State, Big Ben) with a dark overlay and a centred white city name. SF carries a tiny "HQ" superscript. |
| 11 | **Careers banner** | A rounded 12px card with a **pink-to-indigo vertical gradient** and an ascending bar-chart "staircase" of light bars on the right. White eyebrow "We're hiring across every team", H2 "Built for people who thrive in high-velocity environments", and a white "View open roles →" button. |
| 12 | Footer | Standard. |

### Components
Centred hero · decorative gradient ribbon · illustrated pillar cards · long-form letter panel · awards table · logo-tile investor grid · press-logo card grid · photo city tiles · gradient CTA banner.

### Visual design
This is the most "brand" page in the batch. The **prism gradient** appears three times (ribbon, careers banner, staircase). The page relies on soft greys and generous whitespace (about 160px between some bands), and editorial eyebrow + H2 pairs (13px eyebrow in near-black, not indigo). The press logos are full-colour black wordmarks on pale tiles, which reads well. The city photos are stock and dimmed about 30%.

### Copy and CTA hierarchy
- **Primary CTA:** "Get in touch" (hero), aimed at buyers. **Secondary:** "View open roles" (careers banner).
- There is **no expert-facing CTA** on the page, even though the "Work" pillar talks to experts and the card isn't clickable.
- Proof stack: $4M/day paid out, awards, top-tier VCs, 9 press headlines (including "$350M Series C at $10B valuation" and "earning an average of more than $95 an hour").

### Mobile (24 slices)
- Hamburger replaces the nav. The hero centres, with large H1 and full-width-ish button.
- Pillar cards stack 1-col with **huge illustrations** (each card about 1.1 viewports tall). That's 4 cards ≈ 4 screens of scrolling for 4 one-liners.
- **The founder letter in pale grey is even harder to read on mobile.**
- **The awards table keeps its 3 columns at phone width.** The title column gets squeezed to about 35% width, so "TIME100 AI: Brendan Foody, Innovator" wraps to **5 lines** while the year and source columns float in white space. This is a clear responsive bug.
- Investor tiles and press tiles stack 1-col. Each press tile is about 540px tall for a single logo, so the 9 press items take about 7 screens.
- City tiles become 1-col squares. The careers banner keeps its gradient but loses the staircase art.

### Issues
1. **Low-contrast founder letter** (light grey on near-white). Depending on reveal JS to make the core narrative readable is fragile.
2. **Metric drift.** "Millions of domain experts" here vs **5M+** (newsroom/research) vs **4M+** (partner) vs **100,000+** (referrals). "300+ professional fields" (Hire card) vs "1000+ domains" (research) vs "hundreds" (newsroom). "Fortune 500" here vs "Fortune 2000" on newsroom.
3. Pillar cards look clickable but aren't, a dead end for the 4 audiences they name.
4. Mobile awards table squeeze (see above). Mobile press tiles are wildly oversized.
5. Investor grid with a visible empty slot (3+2).
6. Stock landmark photos say nothing about the team. Real office or people photos would.

### Adopt
- **An awards table (year · award · publisher) in hairline rows.** It's denser and more credible than a logo wall. Make it stack to 2 lines on mobile.
- **Press cards that pair the logo with the actual headline.** The headline does the persuading.
- **Pillar cards that map one-to-one to audiences** (Work / Build / Hire / Evaluate). Make each one a link to its funnel.
- A signed founder note with **one bolded mission sentence** as the pull-quote.

### Avoid
- Scroll-reveal text whose resting state fails contrast.
- Tables that don't reflow on mobile.
- Different numbers for the same metric across pages. Keep one source of truth (a stats JSON) for every claim.

**Scores:** Clarity 4 · Credibility 3 · Conversion 2 · Visual craft 4 · Mobile 2

---

## C. Newsroom — `/newsroom`

**Purpose:** The press kit and news hub. **Audience:** Journalists, investors, and candidates doing diligence. **IA position:** Company → Newsroom. It shares modules with Mission (awards, press grid).

### Wireframe

| # | Band | Contents |
|---|------|----------|
| 1 | Hero | Centred H1 "Newsroom" (40px), a grey subhead "News, announcements, and company updates", and an indigo "Contact press team" button. |
| 2 | **Boilerplate (2-col)** | Left: 20px near-black thesis ("Mercor believes the most important problem in the world is what people do every day… the bottleneck isn't compute, it's human expertise."). Right: 17px grey boilerplate paragraph (what Mercor does, founded 2023, investors). This is press-ready "About Mercor" copy. |
| 3 | **Stat cards (4-up)** | Cards with a **soft gradient wash in the top third** (indigo → violet → pink → peach, left to right across the row) and a large 40px/300 numeral: **$4M** paid out daily · **400+** employees (SF, NYC, London) · **$10B** "Backed by Benchmark, Felicis, General Catalyst & Menlo Ventures" · **5M+** domain experts. |
| 4 | Awards table | "Recognized for the work". **5 rows.** Newsweek is missing compared with Mission's 6. |
| 5 | Press grid | "Mercor in the news". The same 3×3 logo + headline grid as Mission. |
| 6 | **Company blog** | H2 plus "All Company Posts →" (indigo, right). A **featured post card**: left half is a pure indigo→pink gradient image, right half has the date "Mar 3, 2026", a 30px headline "Organizing human intelligence to power the AI economy", a dek, and a "Company" tag. Below it, **3 smaller cards** (date, 17px title, tag): "Mercor to acquire Deeptune" (Jul 9, 2026) · "**Update on Mercor security incident**" (Jun 25, 2026) · "Unlocking human potential in the AI economy" (Oct 27, 2025). |
| 7 | Footer | Standard. |

### Visual design
The gradient-washed stat cards are the one new component. They're elegant and on-brand, with the gradient progressing across the row to tie the 4 cards together. Everything else is reused from Mission. Blog cards are text-only (no thumbnails apart from the featured gradient).

### Mobile (18 slices)
Hero centred. Boilerplate stacks (thesis then grey paragraph, readable). Stat cards stack 1-col at about 0.75 viewport each. **The awards table has the same 3-col squeeze bug** (5-line wraps). Press tiles are oversized (about 0.45 viewport each). Blog cards stack. The featured card's gradient image becomes a large block above the text. "All Company Posts →" moves under the H2 (good).

### Issues
1. **"$10B — Backed by…"** labels a valuation as if it were a backing amount, which is misleading phrasing.
2. **Inconsistent with Mission:** awards count differs (5 vs 6). "Fortune 2000" vs Mission's "Fortune 500".
3. **The featured post is older than the cards beside it** (Mar 2026 featured, Jul 2026 listed second). There's no clear sort.
4. **A security-incident post surfaced on the press landing** with no context or link styling. It's honest, but it sits unframed next to marketing claims.
5. There are **no press assets**: no logo downloads, brand guidelines, executive bios/headshots, or press email shown inline (only a button). That's a weak press kit for a $10B company.
6. Blog cards have no excerpt or thumbnail, so they are hard to scan.

### Adopt
- **A 2-col boilerplate band (bold thesis + grey factual paragraph)** that journalists can copy verbatim.
- **Gradient-wash stat cards** with the hue progressing across the row.
- The featured + 3 recent blog layout, with **true reverse-chronological order**.

### Avoid
- Mislabelled metrics. Repeating modules across pages with diverging data.

**Scores:** Clarity 4 · Credibility 3 · Conversion 3 · Visual craft 4 · Mobile 3

---

## D. Research hub — `/research`

**Purpose:** Position Mercor as a research org (benchmarks, RL environments), capture lab leads, and grow an APEX newsletter. **Audience:** AI researchers, lab buyers, technical press, and research hires. **IA position:** Top-nav "Research" landing. It links to APEX benchmark pages, the blog and careers.

### Wireframe

| # | Band | Contents |
|---|------|----------|
| 1 | Hero (centred) | H1 "Frontier data for frontier AI" (36px/400). A 2-line grey subhead. **Dual CTA:** indigo "Get in touch" plus a light-grey filled "View benchmarks". |
| 2 | **Hero image** | A rounded 12px, about 770×305px, **misty pink→indigo render of a staircase ascending into light**. It's a metaphor for "climbing the frontier". |
| 3 | **Stat strip** | 4 stats separated by vertical hairlines, centred: **20M+** Annotations · **5M+** Experts · **1000+** Domains · **3** Benchmarks. Numerals are 28px/400, labels 11px grey. |
| 4 | **"Data, evals, and post-training at the frontier"** | Left H2 plus the claim "Mercor is used by the top 5 AI labs and 6 of the Mag 7." Then a **vertical tab list** (Frontier data · Model improvements · RL environments), where the active tab has a 2px indigo top rule and an expanded description. The right column shows a **diagram per tab**: a Venn of "What models can't do" ∩ "What we want models to do" = "Frontier Data", on a dotted grid with leader-line labels. On mobile, the RL tab shows an isometric 3-layer stack (Data-rich Worlds → Tools & Applications → Tasks & Verifiers). It **auto-advances** (the capture caught different tabs on desktop and mobile). |
| 5 | **Benchmarks** | H2 plus a one-line descriptor. **3 benchmark rows** (APEX-Agents, APEX, APEX-SWE). Left: H3, a 3-line description, and a **row of grey chip links: Blog · Paper · Data · Code · Sample task**. Right: "Read more →" plus a **mini leaderboard of the top 3 models as horizontal bars with error whiskers**, a model-maker logo, name, and "82.4% ± 4.3%". Bars use brand colours (Google blue, Anthropic orange, Meta blue). A shared 0–100% axis. |
| 6 | **Mercor blog** | H2, subhead, prev/next arrows. A **4-card horizontal carousel** where thumbnails are the posts' actual charts (scatter plot, bar chart, line chart, Mercor × Ramp lockup), with a 14px/600 title and a grey date. |
| 7 | **Opportunities** | H2 "Opportunities", one grey line, and a "View All Openings →" text link. It's a very sparse band with about 120px of empty space under it. |
| 8 | **APEX newsletter** | A **near-black (`#050816`) rounded card**: indigo tracked eyebrow "APEX NEWSLETTER", a 28px white H2 "The latest on frontier AI performance, straight to your inbox.", a grey dek, and on the right a **pill input with an inset white "Subscribe" button** and consent microcopy. |
| 9 | Footer | Standard. |

### Visual design
This is the most data-rich page. **Leaderboard bars with confidence intervals** are a credibility device: they show rigour, not just rank. Chip links to Paper/Data/Code read like an academic project page (a good fit for the audience). The dark newsletter card is the only dark surface and anchors the page end. The staircase render is the most evocative image in the batch.

### Mobile (13 slices)
CTAs sit side by side (fits). The hero image becomes square. **Stats stack vertically as 4 centred numerals** (about 1.2 screens). Tabs become an accordion-like list, with the active one expanded and its diagram below. Benchmark chips wrap to 2 rows ("Sample task" orphaned). **The axis labels collide: "90%100%" overprints** on every chart. The blog carousel shows 1 card plus a peek of the next (good), but the chart thumbnail is unreadable at that size. The newsletter card stacks the input under the text, and the input + button still fit inline.

### Issues
1. **"3 Benchmarks"** while the footer lists APEX-Agents, APEX-Accounting and APEX-SWE, the page shows APEX, APEX-Agents and APEX-SWE (no Accounting), and other captured pages show OSS/partner benchmarks. The stat is out of date or defined inconsistently.
2. **"1000+ Domains"** vs "300+ professional fields" (Mission).
3. Axis label collision on mobile. The tiny 9px axis ticks on desktop.
4. Auto-advancing tabs move content while the user reads, and there's no visible pause control.
5. The "Opportunities" band is nearly empty. It could list 3 live research roles.
6. Model names in the leaderboard are fictional or future-dated relative to some readers' context. That's fine, but there's **no "as of" date** on the scores.

### Adopt
- **A benchmark row pattern: description + artefact chips (Paper/Data/Code/Sample task) + a top-3 bar chart with error bars + "Read more".** For our "AI evaluation" credibility pages this is exactly right.
- **Blog cards whose thumbnail is the post's key chart.** It signals substance.
- **A newsletter as a dark inset card** with a pill input and inline button, plus a one-line consent note.
- **A dual hero CTA** with clear visual priority (solid indigo vs grey fill).

### Avoid
- Stat counters that don't match the content below them. Charts without timestamps. Axis ticks that can't fit at 320px.

**Scores:** Clarity 4 · Credibility 4 · Conversion 4 · Visual craft 5 · Mobile 3

---

## E. Robotics — `/robotics`

**Purpose:** Recruit **small hands-on businesses** (auto repair, bakeries, gyms) to have employees wear cameras for paid egocentric video used to train robots. This is a distinct B2SMB funnel. **Audience:** Business owners and operators, plus referrers. **IA position:** Enterprise → Robotics (footer). It's the only page in the batch with a **page-specific nav CTA**.

### Wireframe

| # | Band | Contents |
|---|------|----------|
| 1 | **Nav variant** | The global nav plus a **solid indigo "Check eligibility" button** next to "Log in". |
| 2 | **Hero** | Left-aligned H1 40px "Turn everyday work / into new revenue". A grey subhead that states the deal plainly ("Mercor pays businesses recurring revenue for wearable-camera video of their team at work. That footage helps train next-generation robots."). Dual CTA: indigo "Check eligibility" plus outlined "Refer company". Right/background: **ascending vertical light bars** (indigo/white gradient columns) rising left to right like a revenue chart, bleeding off the right edge and continuing down the page edge. |
| 3 | **"Why business owners partner with us"** | Grey eyebrow plus a centred H2 "Built to fit into a business you're already running". **3 illustrated cards** (calendar/check, person + monitor, $ chart): Fits your shifts · Zero overhead costs · New revenue stream ("A set rate for every approved hour, paid bi-weekly."). Text is centred inside the cards. |
| 4 | **How it works** | Left eyebrow plus H2 "From application to your first paid session". A **4-step horizontal stepper inside one bordered container**. Each cell has a big light-grey numeral (01–04, 28px, `#D1D5DB`), a 15px/500 title, and grey body, with **circular → connectors on the dividers**. Steps: We provide the hardware → Your team captures everyday tasks → We review the footage → You get paid. |
| 5 | **Who qualifies** | 2-col. Left: a grey panel with **3 rows of infinitely scrolling marquee pill chips** (Woodworking & upholstery, Cleaning & janitorial, Manufacturing, Bakeries, Auto repair & body shops, Construction & trades, Gyms & fitness studios, Landscaping…), edge-faded. Right: eyebrow "Who qualifies" plus H2 "Built for hands-on businesses". |
| 6 | **Application form** | A bordered card. Left: H2 "See if your business qualifies" plus "…Most businesses launch in under a week." Right: a **segmented toggle "Apply my business | Refer a business"**, then a 2-col field grid (Business name*, Your name*, Job title, Email*, Phone*, Business category* select, Number of employees select, Number of locations, Country* select), a textarea "Anything else we should know?", and a full-width indigo "Submit application". The light bars from the hero reappear behind the bottom edge of the card. |
| 7 | **FAQ** | Grey eyebrow "Frequently asked questions" plus H2 "Common questions". An **8-item accordion with chevrons** (not +/- as on the expert pages), covering footage use, employee consent, cost, accidental filming of non-consenting people, rate determinants, "approved hour", headcount, and referrals. |
| 8 | Footer | Standard. |

### Copy and CTA hierarchy
"Check eligibility" ×2 (nav + hero) → in-page form. "Refer company" → same form, Refer tab. **The actual rate ($12–$18 per approved hour) appears only inside a collapsed FAQ answer.** The benefit card says "A set rate" without a number.

### Mobile (13 slices)
The nav CTA disappears (hamburger only). The hero is left-aligned with side-by-side buttons (fit). The light bars move below the hero as a band. Cards stack, centred. **The stepper becomes vertical with ↓ connectors**, a good adaptation. Marquee chips are clipped mid-word at both edges ("h repair", "Gyms & fitnes"). The form becomes 1-col with a 2-tab toggle at the top and large touch targets. FAQ chevrons are right-aligned. **The footer "Your Privacy Choices" icon fails to render** on this page's mobile capture (text only, indented).

### Issues
1. **The rate is hidden.** For an owner, "$12–$18/approved hour" is the headline. Instead it's buried in FAQ #5.
2. **Consent and privacy are the elephant in the room** (cameras on staff, customers in frame). They're addressed only in collapsed FAQs. There's no visible privacy/consent assurance band, no mention of face blurring, and no link to a data-use policy.
3. Accordion iconography differs from the rest of the site (chevrons vs +/-).
4. Long form (9 fields + textarea) for a top-of-funnel "check eligibility". It could be a 3-field first step.
5. The cookie banner overlaps the hero/benefits seam on desktop.

### Adopt
- **A page-specific nav CTA** that mirrors the hero primary.
- **A horizontal 4-step stepper with numerals and arrow connectors** that turns into a vertical stepper on mobile.
- **An "Apply | Refer" segmented toggle on a single form.** It serves two intents without two pages.
- **A marquee of qualifying categories.** It helps visitors self-identify quickly. Use it for our expert domains ("Do we need you? Litigators · Oncologists · Rust engineers…").

### Avoid
- Burying the price. Leaving sensitive trust topics to FAQs. A different accordion style per page.

**Scores:** Clarity 4 · Credibility 3 · Conversion 4 · Visual craft 4 · Mobile 4

---

## F. Referrals — `/referrals`

**Purpose:** Turn existing experts and contacts into recruiters ($250–$15,000 per referral). **Audience:** Current Mercor experts and well-networked professionals. **IA position:** Not in the main nav or footer in the captured state. It's reached from the product and campaigns.

### Wireframe

| # | Band | Contents |
|---|------|----------|
| 1 | **Hero (centred)** | A 2-tone H1, 36px: "Know great people?" in near-black / "**Refer them to Mercor.**" in grey `#6B7280`. Subhead "We handle matching, outreach, and placement. You earn when they get hired." Indigo "Refer someone" button. Microproof below: "Referrals are 10× more likely to get hired". |
| 2 | **Earnings promise** | The same 2-tone H2 device: "When they start earning, / you do too." "With each referral you could earn $250-$15,000. Range depends on role type and seniority." Below it, **4 overlapping grainy gradient orbs** (peach → pink → violet → indigo), an abstract "network" image. |
| 3 | **How it works** | Centred H2. **3 cards, each with a mini product-UI mock** in a pale-indigo frame: (1) **monospace action list** (Upload your LinkedIn network · Domain specific referral link · Recommend for a role); (2) a **"Matches / Potential earnings" table** (John M. 2 listings $820…); (3) an **"Expertise / Status / Payout" table with status pills** (Hired / Paid / Review, +$750…). Captions: Refer great talent · Mercor reviews fit · Track progress and rewards. |
| 4 | **Proof band** | `#F9FAFB`. 2-tone H2 "Millions paid to experts every day. / **192,000+ roles filled.**" and a meta line "Average pay **$106/hr** · Experts **100,000+**". |
| 5 | FAQ | 6 questions, +/- glyphs (first open). |
| 6 | Footer | Standard. |

### Mobile (9 slices)
A strong adaptation. Hero and orbs scale well. The 3 how-it-works cards stack, and **the mini tables stay legible at full width** (monospace headers, status pills). The proof band wraps cleanly. FAQ questions wrap to 2–3 lines with the +/- glyph aligned to the first line.

### Issues
1. **"Experts 100,000+"** here vs **5M+ / 4M+ / "millions"** elsewhere. This is the starkest inconsistency on the site. "Average pay $106/hr" vs the FT headline "$95 an hour" (Mission/Newsroom).
2. **The mechanics are buried.** The FAQ reveals "You earn **20% of everything your referral earns until you reach your Earnings Cap**". That is the actual offer, but the page only shows "$250–$15,000". The cap isn't quantified.
3. "10× more likely to get hired" has no source or baseline.
4. Mock data uses a misspelled name ("Charls LeFranc") and inconsistent name formats ("John M." vs full names).
5. **No closing CTA.** The only "Refer someone" is in the hero.

### Adopt
- **Two-tone headlines** (statement in ink, payoff in grey) as a lightweight emphasis device that needs no extra colour.
- **Mini dashboard mocks inside how-it-works cards.** They preview the product (status pills, payout column) and make the promise tangible.
- A proof band with **one big claim + inline meta stats**.

### Avoid
- Hiding the commission formula. Unsourced multipliers. Stats that contradict the rest of the site.

**Scores:** Clarity 4 · Credibility 2 · Conversion 3 · Visual craft 4 · Mobile 4

---

## G. Partner (enterprise lead form) — `/partner`

**Purpose:** Enterprise demo/lead capture. **Audience:** Buyers (labs, Fortune 500/2000). **IA position:** The target of "Contact sales" / "Get in touch".

### Wireframe (single viewport)
A **split card** with a 12px radius and 1px border, spanning the content width.
- **Left (white):** H2 26px/600 "Leverage human intelligence at the scale of AI", grey subhead, then a **4-item icon list** with outline icons (chip, people, sliders, flask). Each item has a 15px/600 title and 2 lines of grey copy: Build ("Custom agents… In production in 4 to 6 weeks") · Hire ("…placed inside your team in days. **4M+ experts in network.**") · Train ("Contribute operational data… Get paid") · Evaluate ("…with APEX").
- **Right (`#F8FAFC`):** H2 "Talk to the Mercor team", a subhead, a **progress bar (about 20% filled indigo)**, one field "What's your work email?*", consent microcopy ("By continuing you agree to Mercor's Privacy Policy. We'll never share your details."), and a full-width indigo "Continue →".

Footer below.

### Mobile (3 slices)
**The entire left value column is dropped.** Mobile shows only the form card (H2, subhead, progress bar, email, Continue). That's efficient, but the buyer loses all context on why to talk to Mercor.

### Issues
"4M+" (vs 5M+ elsewhere). "Privacy Policy" (the site's document is called "Privacy Notice"). There's no customer logo or proof beside the form. The progress bar doesn't say how many steps.

### Adopt
- **A multi-step form that starts with one field (work email) and a progress bar.** It has very low initial friction and allows email-domain enrichment before more questions.
- **A split layout: value props left, form right**, in one bordered card.

### Avoid
Dropping all value copy on mobile. At least keep a 3-bullet summary above the form.

**Scores:** Clarity 4 · Credibility 3 · Conversion 4 · Visual craft 4 · Mobile 3

---

## H. Sales interest form — `/sales-interest-form`

**Purpose:** An embedded third-party form (Typeform-style "welcome screen"). **Audience:** Companies. **IA position:** An orphan URL, likely linked from campaigns.

### Wireframe
**No site nav and no footer.** A small "M" logo top-left on a blank white page. Centred: "Thanks for your interest in Mercor" (20px), "This form is for companies looking to engage with Mercor's platform and talent", a **black** "Get Started" button (not brand indigo), and "⏱ Takes 30 sec". On mobile the order flips: "Takes 30 sec" sits above a full-width black button, with about 0.5 viewport of white above the text.

### Issues
Off-brand button colour and type rendering (a different design system). "Thanks for your interest" as a heading **before** the user has done anything reads like a confirmation page. There's no way back to the site. It duplicates `/partner`, so there are two enterprise lead paths with different UX.

### Adopt
The "Takes 30 sec" time-cost label next to a form start CTA.

### Avoid
Third-party form shells that break brand and navigation. Duplicate lead-capture flows.

**Scores:** Clarity 3 · Credibility 2 · Conversion 3 · Visual craft 2 · Mobile 3

---

## I. Supported Countries & Regions — `/supported-countries`

**Purpose:** A compliance list of where Mercor engages contractors. **Audience:** International applicants checking eligibility. **IA position:** Utility page, linked from help/apply flows (not in the footer).

### Wireframe
Centred H1 (30px) "Supported Countries & Regions", then a grey 3-line legal sentence referencing "our Supported Regions Policy" (**not a link**). Then **a 3-column centred list of about 110 country names** in 13px grey, ordered alphabetically **row-wise** (Albania, Algeria, Angola across the first row). That makes columns non-alphabetical when scanned vertically. Footer.

**Mobile (10 slices):** a single centred column. About 8 screens of country names with no search, no A–Z jump, and no flags.

### Issues
- No search or filter. Row-major ordering breaks vertical scanning.
- Centred alignment for a long list hurts scanability.
- **Dead end:** no "Apply" CTA for users who find their country, and no guidance or waitlist for users who don't.
- The policy is referenced but not linked.
- Notable omissions (for example, no Canada provinces caveat or EU-wide statement) can only be found by scanning.

### Adopt (by contrast)
Publishing eligibility openly is good practice. Do it with **a searchable combobox ("Check your country") that returns ✓ eligible → Apply / ✗ not yet → Join waitlist**, plus a left-aligned, column-major A–Z list underneath.

**Scores:** Clarity 3 · Credibility 3 · Conversion 1 · Visual craft 2 · Mobile 2

---

## J. Legal document templates

### J1. "Program rules" template — `/incentive-terms`, `/sweepstakes-rules`

**Purpose:** Terms for expert incentive programs (hours-milestone bonuses) and a survey sweepstakes ($100 × 5 × 3 periods). **Audience:** Registered experts.

**Wireframe:** **Logo-only header** (no nav). A 520px centred column. An indigo 12px eyebrow ("Terms and Conditions" / "Official Rules"), an H1 26px/700 (**the only bold H1 style on the site**), and grey "Last updated date: 10/16/25" / "09/01/26". The intro paragraph uses bolded defined terms. Then **each clause is a list item with an indigo filled check-circle bullet**, a bold run-in heading ("Eligibility.", "Prizes.") and **fully justified** body text. Sub-bullets are plain discs. Standard footer.

**Mobile (14 + 9 slices):** Same structure. **Justified text at phone width produces severe rivers** (for example, "Pulse   Survey   Sweepstakes   (the", "send   a   request   to"). The check-circle bullets keep a deep hanging indent, which narrows the text measure further.

**Issues:**
- **Check-mark bullets on legal clauses** (Indemnification ✓, Ineligibility for Payment ✓) imply "benefit/approved". That's semantically wrong and slightly manipulative.
- **Sweepstakes rules contain unfilled drafting placeholders:** "within **[ten]** business days", "within **[five]** business days", "within **[fourteen]** days", "within **[thirty]** days". These are published live and look unfinished, which is a real credibility and legal-quality red flag.
- **A named individual's work email** (`adenbarton@...`) is used as the winners-list contact instead of a role address.
- Date format differs from the other legal docs (MM/DD/YY vs "August 26, 2026").
- Incentive terms say the program can change "at any time without prior notice" and "milestones… adjust[ed] at any time". There's no plain-language summary of what the incentive actually pays.
- No nav means no way back except the logo or footer.

### J2. Full-nav document template — `/privacy-notice`, `/terms-of-service`

**Wireframe:** The global nav. A 520px centred column. H1 30px/400 ("Website Privacy Notice", "Terms of Service"), grey "Last updated: August 26, 2026", justified 14px body, inline indigo underlined links (www.mercor.com, "Region-Specific Disclosures", "SECTION 15.2"), an italic cross-reference paragraph ("…please refer to our Expert Privacy Notice"), and H2s at 18px/500 ("Our Role in Processing Personal Data"). ToS has the **arbitration notice in ALL CAPS** over about 12 justified lines. Mobile switches to left-aligned (not justified) text, which reads well.

**Issues:** No table of contents or sticky section nav on 380–520-line documents. The all-caps block is hard to read (it's a legal convention, but it could be a styled callout). Two legal sub-templates on one site (bold H1 + check bullets vs regular H1 + headings), so there's no single legal design system. There are separate Website vs Expert privacy notices, which is good, but only cross-referenced in italic text.

**Adopt:** "Last updated" directly under the H1. Separate website and worker/expert privacy notices. Inline anchor links to sections. **Add:** a sticky TOC, a plain-language summary box per section, left-aligned text everywhere, and role-based contact emails.

**Scores (J combined):** Clarity 3 · Credibility 2 · Conversion n/a (1) · Visual craft 3 · Mobile 2

---

## Site-level synthesis (batch 2 lens)

### IA / sitemap as observed

```
www.mercor.com
├── Research (mega-menu)
│   ├── /research  ← hub: stats, tabs (Frontier data / Model improvements / RL environments), benchmark rows, blog, newsletter
│   ├── APEX Benchmarks · APEX-Agents · APEX-Accounting · APEX-SWE (footer)  → leaderboards / sample tasks
│   └── Off-the-shelf data
├── Enterprise (mega-menu)
│   ├── Enterprise AI · Human data · Data monetization
│   ├── /robotics  ← SMB wearable-camera program (Apply | Refer form)
│   └── Contact sales → /partner (1-field multistep form)   [+ orphan /sales-interest-form (Typeform shell)]
├── Experts (mega-menu)
│   ├── /experts (hub) → work.mercor.com (Find work / Explore listings)
│   ├── /experts/lawyers · /experts/management-consultants · /experts/software-engineers  (vertical landers)
│   ├── Help center · Resources · Stories
│   └── /referrals (not in nav; campaign/product-linked)
├── Company (mega-menu)
│   ├── /mission · Careers · Security · /newsroom · Blog
└── Utility / legal
    ├── /supported-countries (not in footer)
    ├── /terms-of-service · /privacy-notice (+ Expert Privacy Notice, cross-ref only)
    ├── /incentive-terms · /sweepstakes-rules (logo-only doc template)
    └── "Your Privacy Choices" (OneTrust)
```

The structure follows **four audiences**: researchers, enterprise buyers, experts, and press/candidates. The expert funnel deliberately leaves the marketing site for `work.mercor.com` (the app). Referrals, supported countries and program terms are **orphans** that you can't reach from global nav or the footer.

### Design-system summary

| Token | Observed |
|---|---|
| Font | **Inter only** (147–190 nodes per page; no secondary face). Weights mostly 400, with 500 for card titles and 600–700 only on legal H1s and Partner. |
| Display scale | 64 (home H1) / 48 (vertical H1) / 36–40 (section heroes) / 28–32 (H2) / 24 / 18 / 16 / 15 / 14 (UI) / 13 / 12 / 10–11 (uppercase tags). Tracking -1.2px at 48px, -2.56px at 64px. |
| Colour | Ink `#111827`, body `#4B5563`, muted `#6B7280`/`#9CA3AF`; surfaces `#FFFFFF`, `#F9FAFB`, `#F3F4F6`, `#F8FAFC`; **action indigo `#4F46E5`**; dark band about `#1F2433`; newsletter `#050816`. Brand gradient: peach `#FBC682` → pink `#E6836C`/`#C65F76` → violet `#8274FF` → indigo. |
| Radius | 6px buttons and inputs; 8–12px cards and banners; 9999px pills/tags. |
| Elevation | Almost none. A 1px `#E5E7EB` border does the work; one soft shadow `0 2px 19px -4px rgba(1,1,63,.1)`. |
| Spacing | About 120–160px between bands (desktop); 16px grid gutters; 1140px container; 520px reading column for legal and FAQ. |
| Iconography | Isometric lilac 3D illustrations (feature cards); outline 1.5px icons (Partner list); pale-indigo square icon tiles (The work); indigo check-circle bullets (legal). |
| Imagery | Abstract light/prism renders (glass slabs, ribbon, light bars, staircase, orbs); stock city photos; one real video testimonial per vertical; press/investor logos. |
| Components | Mega-menu nav · outlined "Log in" · solid indigo primary / grey-fill secondary / outlined tertiary · role card with avatar stack · benefit card · icon card · quote + video testimonial · dark capability band with pill tags · +/- accordion (and chevron variant) · stat strip / gradient stat cards · awards table · logo tiles · press cards · blog featured + grid · leaderboard bar rows with CI whiskers · artefact chips · 4-step stepper · marquee chips · segmented toggle form · 1-field progressive form · dark newsletter card · fat 4-col footer + OneTrust toggle. |
| Motion | Carousels, auto-advancing tabs, chip marquee, scroll-reveal text (founder letter), video play. |
| Dark mode | None. Light-only, with one dark band per page used as contrast. |

### The 10 best patterns (adopt)

1. **Profession-native vertical landers.** Field-specific hero provocation, 4 task types (Evaluate/Create/Test/Review) written in the profession's jargon, and a "How we use your expertise" matrix with skill tags. Build one per expert domain.
2. **Pay range stated in the subhead directly above live role cards**, with per-card hourly rates.
3. **Role cards with "N hired recently" avatar stacks** for live, specific social proof.
4. **Benchmark rows: description + Paper/Data/Code/Sample-task chips + top-3 bars with error whiskers + "Read more".** This is rigour you can see.
5. **One-field progressive enterprise form with a progress bar** (work email → Continue), with value props beside it.
6. **"Apply | Refer" segmented toggle on one form.** It serves two intents with zero extra pages.
7. **A 4-step numbered stepper with arrow connectors** that turns into a vertical ↓ stepper on mobile.
8. **Mini product-UI mocks inside how-it-works cards** (status pills, payout tables). They preview the dashboard and make the payout feel real.
9. **An awards table (year · award · publisher) and press cards pairing the outlet logo with the actual headline.** They're more credible than bare logo walls.
10. **A cohesive light/prism art direction plus one action colour.** Abstract renders make an expensive-feeling brand without stock clichés, and a single indigo means the CTA is never ambiguous.

### The 10 worst problems (avoid)

1. **Metric drift across pages:** experts 100K+ / 4M+ / 5M+ / "millions"; fields 300+ / 1000+ / "hundreds"; Fortune 500 vs 2000; avg pay $95 vs $106; "3 benchmarks" vs 4+ named. This is the single biggest credibility leak.
2. **Contradictory pay ranges within one page** (Consultants: $50–$180 subhead vs $130–$210 card vs $50/$80–$120 FAQ; SWE "/hr" range vs fixed "$2k" gigs).
3. **Unfilled legal template brackets** ("[ten]", "[five]", "[fourteen]", "[thirty]") and a personal employee email published in the sweepstakes rules.
4. **Client-rendered role carousel that can fail silently** (SWE page), taking the page's core content with it.
5. **Key economics hidden in collapsed FAQs**: robotics $12–$18/hr, the referral "20% until Earnings Cap".
6. **Scroll-reveal founder letter whose resting state is low-contrast grey.**
7. **Non-responsive tables and charts on mobile**: the awards table squeezes to 5-line wraps, benchmark axis labels overprint ("90%100%"), and press tiles are oversized.
8. **Conversion pages end without a closing CTA** (vertical landers, referrals). Supported Countries is a pure dead end with no apply/waitlist path.
9. **Inconsistent components and templates**: +/- vs chevron accordions, two legal doc templates (one with ✓ bullets on indemnity clauses and justified text that rivers on mobile), and an off-brand black-button Typeform shell duplicating `/partner`.
10. **Faceless testimonials** (lilac placeholder avatars plus role-only names) and identical generic hero art across professions. Both weaken the "real experts" story.

### Overall scores (this batch)

| Criterion | Score | Note |
|---|---|---|
| Clarity | **4** | Plain, specific copy. Every page has one obvious job. |
| Credibility | **3** | Strong proof assets (VCs, press, benchmarks) undermined by inconsistent numbers and legal sloppiness. |
| Conversion design | **3** | Good form patterns (Partner, Robotics), but hero-only CTAs, hidden economics and dead-end utility pages. |
| Visual craft | **4** | A cohesive, premium, restrained system. The research page is best in class. |
| Mobile | **3** | Stacking is mostly sensible (steppers, forms, referral mocks), but tables, charts and illustration-heavy cards are poorly adapted, and justified legal text rivers. |

### Implications for our build (quick list)
- Keep **one canonical stats source** feeding every page. Show "as of" dates on all numbers and charts.
- Put **the rate/economics in the hero or the first card**, never only in an FAQ.
- **Server-render role lists**, with skeletons plus a "Browse all N roles" fallback.
- Give every page a **closing CTA band** that matches its hero CTA.
- Use **one accordion, one legal template, and left-aligned body text**, with a TOC and plain-language summaries for legal documents.
- Turn **country eligibility into a search box** that branches to Apply or Waitlist.
- Use **real expert photos and names (with consent)** in testimonials, and **field-specific hero art that shows the actual work.**
