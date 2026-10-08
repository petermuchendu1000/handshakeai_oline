# Mercor (www.mercor.com) — UX/UI Teardown, Part 1 (core pages, batch 1)

Competitor set: **Mercor**, Handshake AI, Outlier, Alignerr/Labelbox
Scope: the 27 captures in `lists/mercor_core1.txt` (17 distinct URLs; mobile captured for 10 of them). All slices were viewed in order. Copy was checked against `competitor_research/raw/mercor/*.md`. Tokens come from `design_tokens/computed_styles.json` (`https://www.mercor.com/`, `https://www.mercor.com/experts/`).

| # | Template | Pages |
|---|---|---|
| 1 | Homepage (split hero + "router" list) | `/` |
| 2 | Brand / press kit | `/brand` |
| 3 | Careers (ATS embed) | `/careers` |
| 4 | Off-the-shelf data catalogue | `/data` |
| 5 | Docs hub ("Building with human data") | `/docs` |
| 6 | Docs article (long-form guide) | `/docs/blackbox-vs-open-box`, `/docs/designing-a-data-pipeline`, `/docs/incentive-structure`, `/docs/types-of-data`, `/docs/why-humans-are-needed`, `/docs/writing-great-instructions` |
| 7 | Enterprise AI product page | `/enterprise` |
| 8 | Event landing (summit) | `/enterprise/ai-summit` |
| 9 | Evals product page | `/enterprise/evals` |
| 10 | Experts hub (talent-side landing) | `/experts` |
| 11 | Expert vertical landing | `/experts/business-operations`, `/experts/creative`, `/experts/finance`, `/experts/healthcare` |

Notes on capture: desktop slices are 1440px pages scaled to 960px; mobile slices are ~3x density, so judge proportions, not absolute sizes. Live-data modules (role carousels, video) vary between desktop and mobile captures because they were taken at different moments.

---

## 1. Homepage — `https://www.mercor.com/`

**Purpose / audience / IA.** Root of the marketing site. It is a four-audience router: experts (supply), AI labs (research/evals), enterprises (deploy agents, data monetisation) and press/investors. Top nav: Research, Enterprise, Experts, Company (all dropdowns), plus "Log in" (ghost) and "Get in touch" (solid indigo). The talent product itself lives on `work.mercor.com`.

**Wireframe (desktop, 4 slices).**
1. **Sticky top bar**, 64px, white. Gradient "M" logo (lilac→indigo) left. Four text dropdowns with chevrons, ~14px grey-900. Right: outlined "Log in" and solid indigo "Get in touch" (6px radius, 8×24 padding).
2. **Split hero** on a 12-col grid with lots of white. Left 6 cols: a 64px H1 at weight 300–400, -2.56px tracking. "**Mercor** is organizing human intelligence to power the AI economy." Only the word "Mercor" is set in a heavier weight. There is no subhead and no button. Right 5 cols: a **"router list"** of four rows, each a 24px label with a chevron and a 13px grey description, separated by hairlines: Find work / Evaluate AI / Build evals / Deploy agents. This router *is* the CTA set.
3. **Full-bleed dark "Experts" video band**, ~540px tall, with a blurred warm-toned office/people video behind. Top-left label "Experts" and a mute toggle top-right. Bottom-left: a **vertical stat stack** of three large numerals (48px, light) with small-unit suffixes: "$108/hr Average contracted rate", "510k Roles created", "$4M+ Daily payouts", split by hairlines. Bottom-right: a **"Latest roles" ticker card** with three rows (title, "N recently hired", pay range right-aligned), 3-dot pager and a glassy "View all roles" button. **In the desktop capture the video failed: a centred "Player error — Send Error Log / Reload Player" overlay (cyan vendor buttons) sits in the middle of the band.**
4. **Research / APEX Benchmarks**: small grey eyebrow "Research", 48px H1 "APEX Benchmarks", a two-line grey lede, then **3 columns** (APEX-Agents, APEX-Accounting, APEX-SWE). Each column is a mini-leaderboard: lab logo + model name + grey effort tag ("Max", "High", "Medium"), % right-aligned, and a thin gradient bar (orange for Anthropic models, blue for Google). Under two columns sits "In partnership with Ramp / Cognition" with the partner logo. Columns are split by vertical hairlines.
5. **Enterprise band** on a very light slate (#F8FAFC) background. Eyebrow, 48px H1 "Frontier AI, built on your expertise", lede, then **3 columns** each with an isometric lilac 3D illustration (charts + person badge; grid + $ chip; server stack), a 24px title with chevron, three grey dot bullets and one button. CTAs: "Talk to research" (solid indigo), "Estimate payout" (indigo outline), "Book demo" (indigo outline).
6. **News module**: one large horizontal feature card (left half is an indigo→pink gradient image, right half has the date, a 40px title "Mercor to acquire Deeptune", a dek and a "Company" tag), then 3 text-only cards with date, 20px title and category tag.
7. **Press logo wall as cards**: 4 square pale-grey tiles holding the CNBC, Forbes, TIME and Bloomberg wordmarks, each with the article headline (16px) and the outlet in grey under it.
8. **Footer**: 4 link columns (Experts, Research, Enterprise, Company), a row with © 2026 Mercor, Terms, Privacy Notice and the "Your Privacy Choices" toggle icon, then "San Francisco, CA" and pale-grey X/YouTube/LinkedIn/Instagram icons.

**Components.** Sticky nav with dropdowns; text-only hero; router list; video band with mute toggle; stat stack; live role ticker with pager; mini bar-chart leaderboards; isometric-illustration feature columns; feature + 3 news cards; press tiles; 4-col footer; privacy-choices toggle.

**Visual design.** Inter only. Scale is 64 / 48 / 33.6 / 24 / 18 / 16 / 15 / 14 / 13 / 12px, with weight 400 dominant (128 nodes) and 500 used sparingly. Grey-900 `#111827` headings, grey-600 `#4B5563` and grey-500 `#6B7280` body. Indigo `#4F46E5` is the only action colour. Surfaces are white, `#F9FAFB` and `#F3F4F6`. Radii: 6px buttons, 8px cards, pills at 9999px. Density is very airy (120–160px section gaps). The one dark moment is the video band. Model-logo orange and Google blue are the only saturated colours apart from indigo.

**Copy & CTA hierarchy.** The nav's "Get in touch" is the only solid CTA above the fold, and it is sales-oriented. Expert acquisition relies on the router row "Find work" (a text link) and on "View all roles" inside the dark band. Proof is layered: pay stats → live hires → benchmark leadership with partner logos → news → tier-1 press. That is a strong credibility stack.

**Mobile (18 slices).** Hamburger plus logo. H1 wraps to 4 lines at a very large size. The router list loses its descriptions and becomes 4 large tappable rows. The video becomes a short ~16:9 block with **the stats moved below it as a 3-up row**, then the role list (titles truncated with ellipses: "Applied Physics Benchmark Speci…") and "View all roles". APEX columns stack (about 2.5 screens). Enterprise columns stack, each with its own button. News cards stack full-width. **Each press tile becomes a near-square ~280px grey box with just a logo**, about 4 screens of scrolling for 4 headlines. Footer becomes 2×2 columns.

**Issues.**
- **Broken hero media in production**: the "Player error" overlay with off-brand cyan buttons sits in the most valuable band. There is no poster-image fallback.
- **Inconsistent scale claims on the same page**: "30k+ experts" (Enterprise bullets) vs "Mercor's five million experts" (Deeptune card). The role ticker also differs between captures, which is fine, but the numbers are not reconciled.
- News cards are not in date order (Aug 8, Sep 4, Aug 27). Two of three cards have no dek, so they read as empty boxes.
- "Estimate payout" sits under "Data monetization" (for enterprises) but reads like an expert pay CTA. This label is ambiguous.
- Low-contrast grey descriptions (13px `#6B7280` on white is fine, but `#9CA3AF` hints such as "Max" and "High" fail AA). Footer social icons are very pale.
- Mobile press tiles waste about 4 screens.
- The H1 says what Mercor does in the abstract but never says "get paid to train AI". Experts have to decode "Find work".

**Adopt.** (a) The **text-only hero plus a 4-row audience router**: very clear, fast and elegant. (b) **Stats with unit suffixes in smaller type** ("$108/hr", "510k"). (c) **Live "Latest roles" ticker with pay range and "N recently hired"** as social proof inside the hero zone. (d) **Benchmark mini-leaderboards** as research credibility. (e) **Press tiles with the actual headline**, not just logos.
**Avoid.** Autoplay video without a fallback; contradictory scale numbers; square logo tiles on mobile; ambiguous CTA labels.

**Scores.** Clarity 4 · Credibility 4 (minus 1 for the player error and contradictory numbers) · Conversion design 3 · Visual craft 4 · Mobile 3

---
## 2. Brand / press kit: `https://www.mercor.com/brand`

**Purpose / audience / IA.** A self-serve asset page for press, partners and customers' marketing teams. It is reached from the footer (it is not in the footer columns but is linked from Company/press) and sits under Company. **Note the nav: the "Get in touch" CTA is missing and only "Log in" shows**, so nav CTAs differ per template.

**Wireframe (desktop, 3 slices).**
1. Nav. Then a **centred hero**: 40px "Brand" H1, a 3-line grey lede (16px, centred, about 520px measure), and a CTA pair: solid indigo "Download brand kit" with a download icon, and white outline "Browse assets".
2. **Two-column definition layout** inside a narrower ~770px container. A section label (24px, "Logo", "Logotype", "Colors", "Fonts", "Kits and Assets") sits in the left ~170px rail. The right column has rows: a **186×128 preview tile** (white, black or indigo background) and, to its right, the asset name (16px) plus a row of small outline chip-buttons "⤓ PNG / ⤓ PDF / ⤓ SVG". Rows are separated by hairlines and sections by full-width rules.
3. Assets: Primary logo (gradient M on white), Primary logo dark (M on navy square inside a black tile, a visible nested-square artefact), Secondary logo (white M on indigo), Primary/Secondary logotype ("M MERCOR", wide-tracked caps). Colours: Mercor Indigo **#4F46E5**, Mercor Black **#020817**, Mercor White #FFFFFF, with hex values in monospace grey and no copy button. Fonts: "Aa**Aa**" Inter specimen with an "Open font" external-link chip. Kit: an empty pale tile with a grey download glyph and the chip "mercor-brand-kit.pdf".
4. The standard 4-column footer, inset to the narrower container here (it is misaligned with the nav's 1440 grid).

**Visual design.** This is the most literal expression of the design system: Inter only, indigo plus near-black, 8px radius tiles with 1px `#E5E7EB` borders, chip buttons at 6px radius with 13px grey labels. No imagery other than the assets.

**Copy & CTA.** One clear primary (download the zip/pdf kit) and a secondary that scrolls to the anchor. Per-asset format chips are efficient.

**Mobile (10 slices).** The centred hero holds, and the two CTAs stack, primary over secondary (secondary stays narrower, not full-width). The left label rail becomes a stacked heading. Each preview becomes a full-width ~16:9 tile with the name and chips under it. That is good, but it takes 9 screens for 7 assets. Footer is 2×2.

**Issues.** The dark-logo tile shows a mismatched navy square on black (the asset was exported with a background). There is no clear-space or misuse guidance even though the lede promises "usage guidelines". Hex values can't be copied with one click. Only 3 colours are listed, while the site visibly uses greys, lilac and pink gradients, so the kit under-documents the real system. Dead-end page: no press contact or newsroom link above the footer.

**Adopt.** The label-rail + preview-tile + format-chip row pattern for any downloadable asset list (also useful for our "resources for experts" or data-sample downloads).
**Avoid.** Promising guidelines you don't show; exporting assets with baked-in backgrounds.

**Scores.** Clarity 5 · Credibility 4 · Conversion design 4 (for its job) · Visual craft 4 · Mobile 4

---

## 3. Careers: `https://www.mercor.com/careers`

**Purpose / audience / IA.** Full-time employee recruiting (not contractors). Under Company. It carries a **top announcement bar that redirects contractors**: "Looking for remote, flexible work across all domains of expertise? **Explore contract opportunities →**". That is a smart deflection for the very common mis-routed visitor.

**Capture note.** Desktop was captured as one viewport and mobile as about 1.3 viewports, so only the hero and the top of the photo rendered. The structure below the photo is taken from the raw text (1,381 lines).

**Wireframe.**
1. **Announcement bar** (pale slate `#F8FAFC`, 13px, bold link with arrow).
2. Nav (Log in only).
3. **Centred hero**: outline pill badge with a rocket icon, "The fastest-growing company in the world". 48px H1 "Organize human intelligence to power the AI economy" (an imperative version of the homepage H1). Solid indigo "View open roles" (anchor link).
4. **Wide rounded team photo** (~800px, 8px radius). It is a candid, bright office photo of a diverse team at monitors. This is the only real-people photography in my batch.
5. From the raw text: "Working at Mercor" (3 proof points: $10B valuation / profitable Series C; in-person SF, NY, London; frontier AI). **Benefits grid** (Equity, Meals, Proximity bonus "Generous annual housing support", Equinox, Unlimited PTO, 401k match, Parental leave, Wellness, "And more…"). Culture bullets. **Values** (6: Can-Do Attitude, User Obsession, High Standards, Intensity, Simplicity, Time Travelers). **Open Roles** with **two filter dropdowns (All departments: 11 incl. Deeptune, Research | Internships; All locations: SF/NYC/London)** and roles grouped by department with counts ("Engineering (62 roles)"). Each row reads Title · Dept · Location · Full time · Onsite · **salary band** ("$160K – $500K"). Then a "Linkedin Top Startup" badge, "Mercor in the news" press, and the footer.

**Visual design.** Same kit. The pill badge plus centred H1 plus single CTA is the generic SaaS pattern. The photo adds warmth that the rest of the site lacks.

**Mobile.** The announcement bar is shortened to just "Explore contract opportunities →" (good copy-trimming). The badge wraps to full-width. The H1 runs 3 lines, centred. The CTA is not full-width.

**Issues.** "The fastest-growing company in the world" is an unsourced superlative. The H1 duplicates the homepage, so there is no employer-specific message. Some salary bands are too wide to be informative ($160K–$500K). Several non-engineering roles ("Client Services Lead, Finance", "Chief of Staff, Product") are filed under Engineering, which suggests ATS mis-tagging and makes the counts look inflated.

**Adopt.** (a) The **contractor deflection bar** on employer pages, which we need because experts will land on our Careers page. (b) **Salary band on every row** plus department/location filters with counts.
**Avoid.** Unsourced superlatives; miscategorised roles.

**Scores.** Clarity 4 · Credibility 3 · Conversion design 4 · Visual craft 4 · Mobile 4 (hero only observed)

---
## 4. Data monetization: `https://www.mercor.com/data`

**Purpose / audience / IA.** Supply-side B2B. It asks SMBs and enterprises to license their operational data (Slack, Gmail, Salesforce, GitHub…) to frontier labs. Enterprise menu → "Data monetization". **The URL is `/data` but the footer item "Off-the-shelf data" (Research column) suggests a dataset catalogue**, so the slug and the label meanings collide. The nav CTA here is "Get a quote", the third different nav CTA in the batch (Get in touch / none / Get a quote).

**Wireframe (desktop, 3 slices).**
1. Nav with "Log in" + solid "Get a quote".
2. **Hero, left-aligned**: 48px "Monetize your data", a 2-line grey lede ("We license it, package it, and pay you for it."), solid "Get a quote" plus outline "Refer a business". **Right side and bleeding off-canvas: a big diagonal isometric field of glassy indigo keycaps**, some embossed with faint SaaS logos (Slack, Notion, Salesforce cloud…). It is the strongest hero visual in the batch and reads instantly as "your tools → data".
3. **Interactive stepper card overlapping the hero art** (white, 8px radius, soft shadow, ~880px). Left: a vertical 4-step accordion (01 Scope / 02 Connect / 03 Process / 04 Payout) with indigo numerals for the active step and grey for the rest. The active step has a description and an indigo progress underline. Right: **"Which tools does your team run on?" with a 3×3 grid of selectable tool tiles** (Slack, MS Teams, Gmail, Confluence, Salesforce, Outlook, GitHub, Drive, Notion) using full-colour brand logos, plus a "0 selected" counter. From the raw text, the tiles animate "Connecting… → Connected" with a per-tool description ("Repositories, commits, PRs, and issues"). It is a toy configurator and **is not connected to the quote form**.
4. **Security strip**: centred 32px H2 "Our trusted infrastructure built for the frontier of AI" and a lede, then **4 cards** with isometric lilac 3D icons that break out of the card top (sliders, padlock, key, shield): "You scope what moves", "Encrypted in transit", "Credentials isolated", "SOC 2 Type II".
5. **Target Industries bento**: one rounded container. A large intro cell (H2, lede, solid "Check if you qualify") spans 2×2, then an 8-cell grid of industries, each with a circular outline icon, a 18px title and grey examples of the data ("Contracts, case files, discovery docs").
6. **Referral sub-section**: centred H2 "Do you know someone who runs a company?", a 3-step horizontal card (01 Refer a company / 02 They onboard / 03 You get paid, with pale numerals), then a centred solid "Refer a company".
7. **FAQ accordion**: 5 questions in a ~600px column with chevrons ("How is compensation calculated?", "Are there any fees…", "Who actually sees our raw data?", "When do we get paid?").
8. Footer. **The privacy-choices toggle icon is missing here** (text only, misaligned).

**Visual design.** This page is more illustrated and saturated than the homepage. The indigo keycap field is reused as a background behind the industries bento on mobile. Card radii are 8–12px; icon circles are white with hairline borders. The type scale stays light-weight Inter.

**Copy & CTA.** Primary "Get a quote" is repeated (nav + hero), plus "Check if you qualify" (the same intent with a different label) and a referral track (secondary). The copy is concrete about data types per industry, which is excellent for self-qualification. The payout amount is never quantified, though, and there are no examples or ranges.

**Mobile (13 slices).** **The OneTrust cookie modal covers the hero CTAs** on first load (it takes about 1.3 screens: × button, long paragraph, Customize / Reject All / Accept All). The keycap hero art is **dropped from the hero** and reappears as the indigo background behind the industries list, which turns into a long single-column list (8 rows, ~3 screens). Tool tiles stay as a 3-col grid (good). Security cards stack, each with a ~250px illustration, about 4 screens for 4 short claims. The FAQ is fine.

**Issues.** A tool configurator that does nothing downstream ("0 selected" is a dead end). A SOC 2 claim with no link to the trust centre. Three labels for the same lead action. The cookie modal blocks the mobile hero. The slug/label collision with "Off-the-shelf data". It also asks businesses to hand over employee Slack/Gmail with no mention of employee consent. That is a credibility and ethics gap a careful buyer will notice.

**Adopt.** (a) The **step accordion + live selectable-tile configurator** as an engagement device, but wire it to the form (pre-fill the selection). (b) The **industry bento with concrete "what data/what work" examples**, which maps well to our expert domains ("Clinical notes, claims…"). (c) Security claims as 4 short iconised cards.
**Avoid.** Interactive widgets that don't carry state forward; several labels for one CTA; huge illustrations per card on mobile.

**Scores.** Clarity 4 · Credibility 3 · Conversion design 4 · Visual craft 5 · Mobile 3

---
## 5. Docs hub: `https://www.mercor.com/docs` ("Mercor Guides")

**Purpose / audience / IA.** A buyer-education knowledge base for AI research and ML-ops teams ("how to run a human data programme"). It is a **separate docs app** (Mintlify-style) mounted under `/docs`, with its own chrome: no marketing nav, no 4-column footer, a different logo treatment, and its own top links (Tutorials, Blog, Support). **`/docs` has no landing or index page. It renders the first article, "When Humans Are Needed", which is identical to `/docs/why-humans-are-needed`.** That is duplicate content on two URLs with no canonical evidence.

**Wireframe (desktop, 2 slices).**
1. **Docs top bar**: M logo far-left over the sidebar; a centred **search field "Find something…" with a ⌘K/"Ctrl K" hint**; right-aligned text links Tutorials / Blog / Support, a divider, and a solid indigo **"Hire Experts"** button with an icon (the only conversion point).
2. **Left sidebar (~200px)**: "Mercor Guides" group label and 6 articles. The active article expands to show its H2s as an indented in-page TOC (truncated with ellipses: "Less helpful for building fro…"). An indigo left-border marks the active item. **The sidebar's right border stops at about y=600**, which looks like a fixed-height bug.
3. **Article column (~530px measure, left-aligned, no right-hand TOC)**: 20px bold H1, a grey lede, bullet lists, 16px bold H2s, **pale-indigo blockquote callouts with a 3px indigo left rule** for prompt examples, inline link in indigo underline, numbered lists.
4. **Minimal footer**: "© Copyright 2026. All rights reserved." and dark X/YouTube/LinkedIn icons. No company name, links or legal.

**Mobile (9 slices).** The top bar becomes hamburger + **a broken-image icon where the logo should be** (the logo asset fails to load on mobile) + search icon. The H1 jumps to a very heavy bold. Body text has generous ~2.0 line-height, so reading is comfortable but long (8 screens). The sidebar and TOC are hidden behind the hamburger with no in-article TOC. The footer is centred copyright plus icons.

See §6 for the article template, issues, adopt/avoid and scores (the hub is the same template).

---

## 6. Docs article template: 6 guides under `/docs/*`

Pages viewed: `blackbox-vs-open-box` (2 slices), `designing-a-data-pipeline` (4), `incentive-structure` (3), `types-of-data` (4), `why-humans-are-needed` (2), `writing-great-instructions` (8).

**Purpose / audience.** Thought-leadership and SEO for lab/enterprise buyers, written as practitioner guides. Each one ends up arguing for Mercor's model: "Open Box", hourly cost-plus pricing, contractor classification handled by Mercor. These are **the most useful pages on the site for understanding Mercor's operating model**, and also for our expert-side product (task stages, claims, rubrics, instruction versioning).

**Template wireframe.** The same chrome as §5. The article column uses these content components:
- **H1 + lede paragraph** (lede in grey `#4B5563`, body in near-black).
- **Bold-lead bullets** ("**Pro: Vendor efficiency** – …", "**Con: Skewed distribution** – …"), which make for very scannable pro/con argumentation (Incentive Structure).
- **Comparison table** (Black Box vs Open Box): 3 columns (Criteria / Black Box / Open Box), bold row labels, bulleted cells, hairline rules, pale header row.
- **Info callout**: rounded 8px pale-indigo box with an ⓘ icon and indigo text ("In summary, the per-task model incentivizes cost efficiency, at the expense of data quality and time to data.", "We highly recommend adopting a graph approach to task stages…").
- **Highlighted conviction quote**: an indigo-ruled blockquote holding the Mercor pitch ("Our goal at Mercor is to help our clients achieve the best of both worlds with an 'Open Box' approach…").
- **Inline code chips** (`claimed_by`, `claimed_until`, `claimed_limit`) in pale grey mono pills.
- **Link cards** (pale-indigo card with title, one-line description and a link icon top-right): "Introducing the Model Spec", "RLHF sample documents".
- **Large rubric table** (Writing great instructions): 5 columns (Category / Component / Description / Grade / Grade criteria) with Major error(s) / Minor error(s) / Perfect rows. It is very long (about 3 desktop screens) because category cells are not merged visually and the empty cells repeat.
- **Example blocks**: Good Example / Bad Example pairs of Prompt/Response.

**Visual design.** A docs-default look that departs from the marketing system: 14px body at about 1.7 line-height, 20px/16px bold headings (bold 600–700, whereas marketing uses light 400 display), no imagery, indigo used only for links, callouts and the CTA. The cookie consent is a **floating bottom-left OneTrust card** here ("We Value Your Privacy", language selector, Accept / Reject / Customize). It overlaps the sidebar and part of the article, a different style from the marketing site's banner.

**Copy & CTA.** One CTA ("Hire Experts") in the top bar. **There is no end-of-article CTA, no "next article" pager, no related links and no author or date.** "Designing a Data Pipeline" ends "we'd love to chat more about this with you!" with no link. That is a dead end at the moment of highest intent.

**Issues (credibility-heavy).**
- **Broken images**: "Designing a Data Pipeline" has three empty `<img>` boxes (structure diagram, tasks diagram, subtasks diagram), and "Types of Data" has two, one right after "As seen in the above diagram…". The mobile logo is also broken.
- **Duplicated content**: in Pipeline, the "Inputs and Outputs / Metrics / Types of Stages" blocks are repeated verbatim under Subtasks. In Writing great instructions, the **Language "Good Example" and "Bad Example" are identical**, and there are two "Example rubric" headings.
- **Stale or contradictory facts**: "We have **300k+ experts**" (Black Box) vs "30k+" (homepage) vs "five million" (homepage news); "There's not a great way of doing this **in 2024**"; examples centre on GPT-3/ChatGPT/Alpaca/Vicuna (2023-era).
- First-person "I" voice with no author ("I highly encourage instructions to be versioned").
- `/docs` = duplicate of `/docs/why-humans-are-needed`; "Black Box vs. Open Box" (sidebar) vs `blackbox-vs-open-box` (slug) vs "Building a Best-in-Class Data Pipeline" (H1) vs "Designing a Data Pipeline" (sidebar). Labels don't match titles.
- Truncated sidebar TOC labels; no right-hand "On this page"; mobile has no TOC at all.
- Rubric table unreadable on narrow screens (no mobile capture of articles, but a 5-column table at 530px is already cramped on desktop).

**Adopt.** (a) **Practitioner guides as a content pillar**. Our equivalent should be expert-facing ("How rubrics work", "How task review stages affect your pay") as well as buyer-facing. (b) The **pro/con bold-lead bullet** format and the **Black Box vs Open Box comparison table** as a positioning device. (c) **Info callouts for the one-line takeaway**. (d) ⌘K search in the docs header. (e) The content model itself (Project → Campaign → Batch → Task → Stage, claims with `claimed_until`, instruction versioning). It is a good blueprint for our task UI.
**Avoid.** Broken diagrams; undated, unauthored articles; contradictory numbers; dead-end endings; a docs app that drops the global nav and footer (users lose the way back to "Find work").

**Scores (template).** Clarity 4 · Credibility 2 · Conversion design 2 · Visual craft 3 · Mobile 3 (hub only observed; broken logo)

---
## 7. Enterprise AI: `https://www.mercor.com/enterprise`

**Purpose / audience / IA.** The flagship B2B product page for "Mercor for enterprises" (consulting plus Forward Deployed Engineers plus platform). It is the first item under the Enterprise menu. Nav CTA: **"Book a demo"**. This page shows Mercor pivoting from labs-only human data to selling agents to enterprises.

**Wireframe (desktop, 8 slices).**
1. **Hero**: left-aligned 48px two-line H1 "Enterprise AI / meets human intelligence", a 4-line grey lede ("Mercor helped the world's leading AI labs… Now we use that same expertise to help enterprises…"), solid "Book a demo" plus outline "See our offerings". Background: **giant translucent isometric glass slabs/tiles** in lilac→indigo that recede to the right and bottom, the same "glass prism" art family as `/data`. **The OneTrust cookie bar (a full-width strip with Cookie Policy / Customize / Reject All / Accept All) cuts across the hero/next-section seam on desktop.**
2. **"Selected engagements" case-study grid** inside a large white rounded container overlapping the hero art: centred eyebrow, a 32px H2 "How we help enterprises put AI to work.", a lede, then **3 case cards**. Each has an "Industry | Engagement type" eyebrow (Technology | Agent Deployment), a title (Site Reliability Engineering), a hairline, a **big outcome metric** (50%+ / $7–9M / 25), a metric label and a short narrative. A second row is **blurred out under a "View more" pill**, which is progressive disclosure through a frosted fade.
3. **"Our approach / Built for Enterprise AI"**: left text column; right a stack of 3 bordered cards (eyebrow + 20px statement: "Business Expertise: We understand how enterprise work actually gets done." / Forward Deployed Engineers / Mercor Enterprise Platform). Lots of empty whitespace on the left.
4. **"Our offerings / How we partner with enterprises."**: pill eyebrow, H2, lede, then a **large neon-tube infinity-loop (∞) illustration** with a centred pill tab bar "01 Discover / 02 Deploy / 03 Improve / 04 Monetize". It reads as a lifecycle diagram and an anchor nav.
5. **Four alternating feature rows** (text left, product mock right on an indigo gradient panel): each row has an eyebrow "01 Discover · Agent Diagnostics", a 32px H2, a paragraph, "What you get:" and 4 bullets. **The mocks are high-fidelity faux-UI**: a Workflow Discovery org-tree with "AI Potential: High" nodes and a detail drawer (People 6, Sources 38, Frequency 5.2K runs/yr, "Open deep-dive"); a Deployment evaluation run (Score 96%, Verifiers 5/8, Duration 52.4s, verifier rows tagged "LLM judge"/"Agent"); an Optimization **effectiveness-vs-cost scatter** plus per-task score bars (green/amber/red); and a Data-licensing tool picker ("6 of 9 selected", "Ready for review", "Customer approval required", "Review opportunity"). These are the most persuasive visuals on the site.
6. **Security strip**: centred H2 "**Your security team is going to ask about us.**" (great copy), plus 4 isometric-icon cards (Flexible Deployment, Scoped Access, Enterprise Controls, Monitoring & Auditability). It is the same card component as `/data`.
7. **"Where AI creates value" bento**: an intro cell plus 8 function cells (Security & IT, Software Engineering, Finance, Private Equity, Customer Operations, Talent, Legal & Compliance), each with 4 grey bullet use-cases, over the glass-slab background.
8. **Closing CTA**: pill "Ready to Move?", H2 "Think fast. Deploy faster.", lede "…nothing escapes the sandbox.", solid "Book a demo".
9. **FAQ** on a pale slate band: a left sticky label/H2 "Your enterprise AI questions, answered." and a right accordion of 9 questions.
10. **Newsletter + blog card**: a big rounded container with centred H2 "Insights from the frontier, shared to your inbox.", an email field + solid "Subscribe", then "Latest from enterprise" with an "All enterprise posts →" link and 3 cards with **indigo-and-white engraved/blueprint illustrations** (brain, folded paper, isometric building).
11. Standard footer.

**Visual design.** This is the most art-directed page: glass-slab 3D background art, indigo gradient mock panels, an engraved-illustration blog style, isometric icon cards. Type stays light-weight Inter at 48/32/20/16. Metrics in the case cards use 32px light numerals. The palette adds status green/amber/red only inside the mocks.

**Copy & CTA.** CTA hierarchy is clear and consistent ("Book a demo" ×3, plus "See our offerings" as an anchor). Proof comes through anonymised case metrics. **There are no customer logos, names or testimonials anywhere**, so "Selected engagements" are unverifiable ("A PE firm", "Technology").

**Mobile (29 slices).** The cookie modal again covers the hero, **and the glass hero art is dropped** (it reappears only behind the use-case bento). Case cards stack, one card visible plus the blurred "View more". The infinity loop shrinks and its **step pill is clipped to "01 Discover 02 Deplo|y"**, a horizontal-scroll tab with no affordance. **The product mocks are re-composed for mobile** (crop to the key panel, larger type), which is good craft. Security cards each take about 1.3 screens because of the large icons. The bento becomes one long bordered list (about 3.5 screens). FAQ, newsletter (full-width input and button) and blog cards stack. At 29 screens it is too long.

**Issues.** Anonymous case studies; cookie bar overlapping content on desktop and blocking it on mobile; "Our approach" text-only cards with large dead whitespace; repeated isometric-icon card grids (the same component appears 3 times across pages with near-identical claims); the infinity tab bar clipped on mobile; very long mobile page; "Talent: Candidate Screening, Interview Evaluation" sits uneasily next to Mercor's own expert-hiring business.

**Adopt.** (a) **Hi-fi faux-product mocks on gradient panels**, re-cropped for mobile. (b) **Outcome-metric case cards** (eyebrow, title, big number, label, narrative) with a "View more" frosted fade. (c) The security headline "Your security team is going to ask about us." as a confident objection-handling pattern. (d) Left-label + right-accordion FAQ. (e) Function-by-use-case bento.
**Avoid.** Unnamed proof; 3D decoration duplicated across pages; horizontal tab bars without overflow cues; letting the cookie banner own the first mobile viewport.

**Scores.** Clarity 4 · Credibility 3 · Conversion design 4 · Visual craft 5 · Mobile 3

---
## 8. Frontier Summit (event): `https://www.mercor.com/enterprise/ai-summit`

**Purpose / audience / IA.** A landing page for an invitation-only, ~45-person executive summit (Sep 28–29, 2026, Aman New York). It sits under Enterprise but is not in the nav menus (it is reached by direct link or email). It is an exclusivity and relationship-marketing asset for enterprise and lab leaders.

**Wireframe (desktop, 4 slices; no mobile capture).**
1. **No standard nav.** Instead an **editorial masthead**: wide-tracked indigo "MERCOR" wordmark top-left in a white notch, and a gradient M logo in a notch top-right. Both sit on the corners of a full-width **indigo-duotoned photo of the Aman terrace and Manhattan towers** (~170px tall). A white notch bottom-right holds "Sep 28–29 | Aman New York" in indigo.
2. **Giant display H1 "Frontier Summit"** in indigo, about 130px and edge-to-edge (the biggest type on the site). This is a poster/magazine treatment unlike the rest of the site.
3. **Two columns**: left, a 26px H2 "A private, off-the-record gathering of enterprise AI leaders and researchers." plus 3 grey paragraphs. Right, a **definition list of facts** split by hairlines (Date / Location (underlined link) / Size ~45 attendees / Format "Invitation only, private, off the record" / Travel "Mercor covers lodging and transportation for invited guests").
4. **"Who's in the room"** lede and **"What we'll talk about" as outline pill chips** (9 topics: "Moving agents from pilot to production", "Build vs. buy", …).
5. **Agenda card** on a white→indigo vertical gradient band: a two-column card per day (left: "Day 1: Monday, September 28 / Arrive and open"; right: a timeline of time + hairline connector + session title + duration/location). The footnote "Agenda is subject to change…" is set in white on the indigo gradient.
6. **Format**: 4-up bordered cards (Small-group breakouts, Curated 1:1s, Cross-disciplinary programming, Dinner and unstructured time).
7. Standard footer (inconsistent with the masthead-only header).

**Copy & CTA.** **There is no CTA at all**: no RSVP, "request an invite" or contact. It works only if the visitor already holds an invitation link, and even then there's no "Confirm attendance". Copy is restrained and confident ("No press and limited stage time").

**Issues.** No conversion path, no way to request an invite, and no "add to calendar". The agenda is generic ("Breakout session 1…4") with no speakers or named attendees, which weakens the exclusivity claim. The cookie bar overlaps the facts list. The footer gives back the full marketing IA while the header removes it.

**Adopt.** (a) **Editorial masthead + giant display title + facts definition list** for our own events and cohort launches (e.g. "Expert Fellowship"). (b) The **timeline agenda card** layout. (c) Topic pill chips.
**Avoid.** Event pages with no action; generic agendas.

**Scores.** Clarity 5 · Credibility 3 · Conversion design 1 · Visual craft 5 · Mobile n/a (not captured)

---
## 9. Evals: `https://www.mercor.com/enterprise/evals`

**Purpose / audience / IA.** A product page for custom agent evaluations (expert staffing, production rubrics, APEX benchmarks), aimed at AI product and engineering leaders at enterprises and AI-native companies. Enterprise menu. Nav CTA: **"Talk to our team"**, the fifth nav-CTA label in this batch.

**Wireframe (desktop, 5 slices).**
1. **Hero**: left-aligned 40px two-line H1 "**Your agent is only as good as your evals**", a two-line lede ("Most teams ship agents without knowing if they work or what they cost to run…"), one solid CTA. Right: a **giant ascending staircase of translucent indigo glass slabs** running off the top-right. It is a literal "raising the bar" metaphor and the same glass art family as `/enterprise` and `/data`. Cookie bar across the fold.
2. **"The era of evals / Evals are the new PRD"** in a white card overlapping the art. Centred H2, lede, then a 3-up row of **big pale numerals (01/02/03) above questions** ("What model should you use?", "What tools or context improve the agent?", "Is your agent actually working?"), split by vertical hairlines.
3. **"Case studies / Agents meet real work"**: **2 named-customer cards** with tinted gradient tops (Ramp lime-yellow tint, Cognition blue tint), logo + name + category chip, an 18px title with ↗, a description, and a **3-stat strip** (160 Expert-built tasks / 6 wks To a reusable suite / 3× Faster model iteration). This is the best proof module in the batch: named, quantified and linked.
4. **"Working together / Three ways to work with us"**: 3 cards with large isometric illustrations breaking out of the card top (people tiles, robotic arm stacking blocks, dashboard), an eyebrow ("Embedded experts" / "Grounded in production" / "Built in simulation") and a title (Expert staffing / Production Rubrics / APEX Benchmarks) with copy.
5. **"Cost x Performance / The right model for the job, at the lowest cost."**: text left with 2 icon-bullets (Model selection, Inference spend). Right: a **clean annotated chart card**, a price-performance frontier curve with a dashed "Your quality bar" line and a highlighted "Cheapest model above your bar" dot, captioned "Each dot is a model on your workload. Pick the cheapest one that clears your bar." It is an excellent explanatory diagram.
6. **"Why Mercor"** bordered panel: H2 "The network, expertise, and operations behind every eval" plus a 3-col row of icon cells (Expert network "The largest and most diverse expert talent network in the world", Trusted evals partner, Operations team).
7. **Closing CTA**: "Your next release deserves a real bar", "…a reusable eval suite you own, in four to six weeks.", solid "Talk to our team".
8. **FAQ**: centred, 10 questions ("Do we keep the eval suite afterward?", "What's the difference between production rubrics and APEX benchmarks?").
9. Footer.

**Copy & CTA.** One CTA label used consistently on the page. The copy is sharp and benefit-led ("Evals are the new PRD", "Stop overpaying"). The time-to-value promise (4–6 weeks) reduces risk.

**Mobile (15 slices).** The cookie modal covers the hero CTA, and **the staircase art is dropped**. The 01/02/03 questions stack centred with hairlines. Case cards stack (the stat strip wraps to 2+1, so the "3×" sits orphaned on its own row). The three ways-to-work cards each carry a ~300px illustration. **The cost-performance chart is dropped entirely on mobile**: the text and bullets appear with no diagram, losing the page's key explanatory visual. The FAQ is fine. In the footer, **the Privacy-choices icon is missing and the label is misaligned**.

**Issues.** "The largest and most diverse expert talent network in the world" is an unsubstantiated superlative. The page contradicts itself over Ramp: it is presented as a customer case study here, while on the homepage Ramp is an APEX benchmark "partner". The chart is hidden on mobile, the hero art is dropped on mobile, and the stat strip is orphaned.

**Adopt.** (a) **Named case cards with tinted brand tops and a 3-stat strip.** (b) **The annotated decision chart** ("pick the cheapest that clears your bar"), which is a model for explaining our pay/quality tiers to experts. (c) A numbered "three questions" framing. (d) A concrete delivery timeline in the closing CTA.
**Avoid.** Hiding key diagrams on mobile; superlatives without numbers.

**Scores.** Clarity 5 · Credibility 4 · Conversion design 4 · Visual craft 5 · Mobile 3

---
## 10. Experts hub: `https://www.mercor.com/experts`

**Purpose / audience / IA.** **The main talent-acquisition landing page** and the page most directly comparable to what we are building. Experts menu → "Find work". The nav CTA changes to **"Start working"** (solid indigo) and the actual signup and job board live at `work.mercor.com`.

**Wireframe (desktop, 4 slices).**
1. **Gradient hero** (full-bleed, about 440px): an indigo top that fades to **pink/magenta then white**, a soft aurora. Centred **stat pill-bar** (a glassy segmented capsule: "Average contracted rate **$108/hr** | Roles created **510.4K** | Daily payouts **$4M+**"). 40px white H1 "**Get paid to work on AI projects**", a two-line white lede ("Join thousands of professionals working remotely… Get matched to high-paying contract opportunities…"), and a **white pill button "Search roles" with an indigo "5k" count badge** on its corner.
2. **"Latest roles" carousel straddling the hero edge**: label left, ‹ › arrows right, 2 rows × 4 white cards (8px radius, light shadow). Each card has a title (truncated "Medical and Health Services…"), a pay range in grey, a **3-avatar initial stack + "N hired recently"** and a text "Apply". The second row is partly hidden under the cookie bar in the capture.
3. **"Why experts work with Mercor"**: centred H2 and 3 cards with isometric illustrations (laptop + cursor, $ + chart, server stack): Work remotely / Earn competitively ("Get paid weekly…") / Advance AI.
4. **"Where experts power AI innovation"**: left H2 + lede ("Doctors. Lawyers. Engineers. Creators. Operators. Hobbyists…"), right "View all stories →". Then **3 video-still cards with real people** in warm home settings (Meet Ruby: Biotech research scientist / Matt: PhD candidate, literature / Natasha: Finance leader). This is high-production testimonial video.
5. **"How it works / Get your first offer instantly in 3 easy steps"**: left a vertical step accordion (1. Create a profile, active with description; 2. Take AI assessments; 3. Find opportunities). Right, a **product mock panel that changes per step** (step 1: a profile sidebar Resume/Work authorization/Work preferences/Availability/Communication/Account plus a "CV.pdf" upload with progress bar; step 3 on mobile: a Current listings/Talent network listings tab with role rows and Apply).
6. **(Missing on desktop)**: per the raw text and the mobile capture there should be a **"Join the Mercor talent network / Apply once and receive offers that match your qualifications." band with "Sign up →"** and a list of talent-network cards with a ✦ "New opportunity" badge. On desktop it rendered as **a large empty white gap**, a lazy-load failure.
7. **"Expert resources"** with "View all resources": 3 text cards (indigo category label + read time, 20px title, 3-line excerpt): "New jobs emerging due to AI in 2026", "14 best entry-level AI jobs", "DPO vs. RLHF".
8. **FAQs**, centred: lede "We love that you are curious… support@mercor.com". Accordion with **+/– icons** (a different icon from the chevrons elsewhere), first item open ("What is Mercor?"), 10 questions including "What is the AI interview?" and "How much do I get paid?".
9. Footer.

**Visual design.** The warmest page: the indigo→pink aurora hero, real-people video stills, and initial-avatar stacks in warm colours (red/orange/yellow). The stat pill-bar is a reusable trust device. Cards are white with an 8px radius and subtle shadow; type is the usual light Inter.

**Copy & CTA.** The primary is "Search roles" (hero) and "Start working" (nav); the secondary is "Sign up" (talent network) and per-card "Apply". **Three different verbs for entry** (Start working / Search roles / Sign up) plus "Apply" might go to three different destinations. "Get your first offer instantly" is a strong but risky claim given the AI-interview step. Proof is strong: pay stats, live hire counts, named video testimonials.

**Mobile (19 slices).** The cookie modal covers the hero below the H1. **The stat pill-bar collapses to a single stat ("Average contracted rate $108/hr")**, which is a good prioritisation. Role cards become a vertical stack of 2 (the carousel turns into a list, and the hidden ones are lost). Why-cards each take about 1.2 screens (illustration-heavy). Story cards become tall crops, one per screen. **The How-it-works accordion keeps the active-step mock under the steps.** The talent-network section renders on mobile with 9 "New opportunity" cards (about 3 screens). Resources and FAQ stack. Total length is acceptable for a key page, but the illustrations are wasteful.

**Issues.** The lazy-loaded section failed on desktop (an empty gap where the main signup band should be). There is no sticky CTA on mobile despite a 19-screen page. Several entry verbs. "Roles created 510.4K" vs homepage "510k" (rounding inconsistency only). Truncated role titles on cards. Avatar-initial stacks are decorative, not real people, which reads as fake social proof on close inspection. "Hobbyists" in the lede undercuts the "expert" positioning.

**Adopt.** (a) The **glassy stat pill-bar** in the hero (collapse to the single best stat on mobile). (b) **A primary CTA with a live count badge** ("Search roles · 5k"). (c) **Role cards with pay range + hires-recently + Apply** directly in the hero zone. (d) **Step accordion with a synced product mock** (shows the actual onboarding UI and reduces fear of the AI interview). (e) **Real expert video testimonials** with role labels. (f) FAQ with a support email in the intro.
**Avoid.** Lazy-loaded critical sections; multiple CTA verbs; decorative fake avatars; no sticky mobile CTA.

**Scores.** Clarity 5 · Credibility 4 · Conversion design 4 · Visual craft 4 · Mobile 3

---
## 11. Expert vertical landing template: `/experts/{business-operations, creative, finance, healthcare}`

**Purpose / audience / IA.** SEO-driven, domain-specific recruiting pages ("Explore AI training roles for finance experts") under the Experts menu. They are siblings of `/experts/lawyers`, `/management-consultants` and `/software-engineers` (covered in mercor_core_2.md). Meta descriptions are pay-led ("Earn $60-$120/hr putting your creative skills to work training AI… Apply for free today!"). **The nav right side shows only "Log in"**, with no nav CTA on these acquisition pages.

**Template wireframe (desktop, 4 slices each; no mobile capture).**
1. **Split hero**: left, a 40px 2–3 line H1 ("Explore open AI roles for healthcare & clinical experts"), a 3–4 line domain-specific lede written in the voice of the profession ("Taste isn't innate—it's earned…", "The most valuable finance professionals don't predict the future…", "Medicine is built on judgment…"), and solid **"Apply to the network →"**. Right: a **blurred stack of translucent indigo glass panes** (a motion-blur "prism"). It is identical across all four verticals, so it carries no domain imagery.
2. **"{Domain} opportunities" role carousel**: centred H2, lede ("Get matched to remote, paid projects starting at $50/hr"), ‹ › arrows, 2×4 role cards (title truncated, pay range, ✦ "New opportunity" badge or avatar stack + "370 hired recently", "Apply"). **It rendered only on Finance.** On Business Operations, Creative and Healthcare the raw text contains the roles but the screenshots go straight from hero to "Why Mercor": a client-render failure (same as the Software Engineers page in Part 2).
3. **"Why Mercor"** on a pale slate band: 4 cards with isometric illustrations breaking out of the top (gears/flow, $ + chart, grid + check, server). Titles and copy are tailored per domain ("Your rubric becomes the grading standard", "Improve patient outcomes", "Earn competitive rates: $60–$120/hr, paid weekly via Stripe or Wise", "Most engagements run 15–20 hours per week").
4. **"The work"**: 4 small-icon cards (Evaluate / Create / Test / Review), each with domain-specific copy ("Write gold-standard clinical responses, realistic patient cases and evaluation rubrics…"). This consistent 4-verb task taxonomy is shared across all verticals.
5. **Testimonials** (3-col grid, varying count): **quote cards** (large indigo “ glyph, 14px grey quote, a **lilac gradient circle in place of a photo**, and a role-only attribution such as "Senior Lighting TD, 16 years in film and VFX" or "Internal Medicine Physician") mixed with **video cards** (washed-out still with a play button, "Meet Milton / Interventional radiologist"). Healthcare has 4 cards in a 3-col grid, leaving **one orphan card on a second row**. Finance has 6 (3 quotes, 3 videos). Video stills appear greyed or desaturated.
6. **Dark navy band "How Mercor uses {domain} expertise"** (`#1F2433`-ish): an optional lede, then 5–6 rows split by hairlines, each with a sub-domain title + 2–3 line description on the left and **outline uppercase tracked pill tags** right-aligned (e.g. "INTERNAL MEDICINE · EMERGENCY MEDICINE · FAMILY MEDICINE · SPECIALTY CARE"). This is the most distinctive and useful component: it lets a visitor find themselves by specialty. The copy is unusually specific ("A change that clears Title VII and FLSA in the US can still trigger consultation obligations under EU labor directives").
7. **FAQ** (centred, +/– icons, first open): the open answer often contains **Evaluate / Create / Test / Review sub-headed bullet lists**. Questions repeat across verticals ("Is this prompt engineering?", "What makes a strong {domain} expert?", "How much does the work pay?").
8. Footer. **There is no closing CTA band**: the only "Apply to the network" is in the hero (plus per-card Apply where the carousel renders).

**Visual design.** A consistent light/dark rhythm: white hero → slate why → white work → white testimonials → **navy expertise band** → white FAQ. Light Inter type; 12px uppercase tracked pill tags in the dark band; 8px card radii; illustration family reused from the hub.

**Copy & CTA.** The domain-voiced ledes are excellent and make each page feel written for that profession. **Pay claims conflict within a page**: Finance says "starting at $50/hr" and "Rates range from $50–$180/hour", but its cards show $150–$250/hr. Healthcare says "$50–$180/hour", while the hub ticker shows Clinicians at $120–$150/hr and the Physician Talent Network at $110–$250/hr. Testimonials are anonymous (role only, no name or photo) except for the videos.

**Issues.** The role carousel fails to render on 3 of 4 pages, so the most concrete proof (live roles and pay) is missing. The generic hero art is identical per domain. There is a single CTA with no repeat at the bottom (the user finishes the FAQ and hits the footer). The orphan testimonial row, faceless gradient-dot avatars and washed-out video thumbnails all weaken the proof. Pay ranges are inconsistent.

**Adopt.** (a) **Domain-voiced hero ledes.** (b) **"How we use {domain} expertise" navy band with specialty pill tags**, the best self-identification pattern in the competitor set, which should become our vertical-page backbone. (c) **The Evaluate / Create / Test / Review task taxonomy** to explain the work. (d) **Domain-specific FAQ with structured answers.** (e) A concrete pay + hours + payout-rail fact ("15–20 hours per week", "paid weekly via Stripe or Wise").
**Avoid.** Client-rendered role lists without SSR fallback; identical abstract hero art; anonymous gradient-dot testimonials; conflicting pay numbers; no closing CTA.

**Scores (template).** Clarity 4 · Credibility 3 · Conversion design 3 · Visual craft 4 · Mobile n/a (not captured; the hub suggests 3)

---
## 12. Site-level synthesis (batch 1; read alongside mercor_core_2.md and mercor_work.md)

### 12.1 IA / sitemap as observed

```
www.mercor.com  (marketing; Inter + indigo; 4 nav dropdowns + Log in + contextual CTA)
├── /                         Homepage: 4-audience router (Find work / Evaluate AI / Build evals / Deploy agents)
├── Research ▾
│   ├── APEX Benchmarks (+ APEX-Agents, APEX-Accounting, APEX-SWE)   [footer]
│   └── Off-the-shelf data                                           [footer; label collides with /data]
├── Enterprise ▾
│   ├── /enterprise           Enterprise AI (Discover → Deploy → Improve → Monetize)
│   ├── /enterprise/evals     Evals (expert staffing, production rubrics, APEX)
│   ├── /enterprise/ai-summit Frontier Summit (unlinked, invite-only event)
│   ├── /data                 Data monetization (license your company data)
│   ├── Human data, Robotics, Contact sales                          [footer]
│   └── /docs  ──► separate docs app "Mercor Guides" (own header, no global nav/footer)
│         ├── when-humans-are-needed (= /docs, duplicate)
│         ├── blackbox-vs-open-box · types-of-data · designing-a-data-pipeline
│         └── incentive-structure · writing-great-instructions
├── Experts ▾
│   ├── /experts              Talent hub (stats, latest roles, stories, how it works, FAQ)
│   ├── /experts/{business-operations, creative, finance, healthcare, lawyers,
│   │             management-consultants, software-engineers}   vertical landers
│   ├── Explore listings, Help center, Resources, Stories             [footer → work.mercor.com / blog]
│   └── "Start working" / "Search roles" / "Apply" ──► work.mercor.com (job board + signup)
└── Company ▾
    ├── /careers (FT jobs; contractor-deflection bar) · /brand (press kit)
    └── Mission, Security, Newsroom, Blog                             [footer]
Legal: Terms, Privacy Notice, Your Privacy Choices (OneTrust)
```

The IA is **audience-first** (Research = labs, Enterprise = companies, Experts = supply, Company). The expert product is split out to a subdomain, so marketing pages act as feeders. Enterprise has grown into three overlapping offers (Enterprise AI, Evals, Data monetization) plus an off-nav event. Docs is an orphaned sub-app.

### 12.2 Design-system summary

- **Type**: Inter only. Display at weight 300–400 with negative tracking (64px/-2.56px H1; 48px/-1.2px H2). Section H2s are 32–48px, card titles 18–24px, body 14–16px, meta 12–13px. Weight 500 is used sparingly; bold appears only in the docs app. Monospace appears only for hex values and code chips.
- **Colour**: Mercor Indigo `#4F46E5` (sole action colour), Mercor Black `#020817`/`#111827`, greys `#4B5563` / `#6B7280` / `#9CA3AF`, surfaces `#FFFFFF` / `#F8FAFC` / `#F3F4F6`, a dark navy band `~#1F2433`. Accent gradients run indigo → violet → pink (experts hero, news art). Status green/amber/red appear only in product mocks. Model-brand colours (Anthropic orange, Google blue) appear in the benchmark bars.
- **Shape and depth**: 6px buttons, 8px cards, 12px large containers, 9999px pills and tags. Hairline `#E5E7EB` borders do most of the work; shadows are rare and soft (`0 2px 19px -4px rgba(1,1,63,.1)`).
- **Illustration system** (strongest asset): (1) **isometric lilac 3D icons** in pale-gradient cards, the same set reused everywhere; (2) **large translucent glass-slab / staircase / keycap / prism hero art** in indigo; (3) **engraved blueprint illustrations** for blog cards; (4) **hi-fi faux-product mocks** on indigo gradient panels; (5) a small amount of real photography and video (team photo, expert testimonials, summit venue).
- **Recurring components**: sticky top nav with a contextual solid CTA; split hero; centred section header (eyebrow, H2, lede); 3- or 4-up isometric-icon cards; numbered step accordion with synced visual; outcome-metric case cards; FAQ accordion (two icon styles: chevrons and +/–); dark navy "expertise rows + pill tags" band; newsletter card; news/blog cards; 4-col footer with a privacy-choices toggle; OneTrust cookie bar (desktop strip / mobile bottom sheet / docs floating card).
- **Spacing**: very airy, with 120–160px between sections on desktop and long single-column stacks on mobile (15–29 screens per page).

### 12.3 The 10 best patterns (to adopt, adapted)

1. **Text-only homepage hero plus a 4-row audience router** (label + chevron + one-line description). Instant self-routing without carousels.
2. **Glassy stat pill-bar** ("$108/hr | 510.4K roles | $4M+ daily payouts") that collapses to the single strongest stat on mobile.
3. **Live role cards with pay range, "N hired recently" and inline Apply** right in the hero zone. **A primary CTA with a live count badge** ("Search roles · 5k").
4. **Step accordion with a synced product mock** (profile → AI assessment → listings), which demystifies onboarding before signup.
5. **The "How we use {domain} expertise" dark band** with sub-domain rows and specialty pill tags, the best "find yourself" pattern for multi-domain expert recruiting.
6. **The Evaluate / Create / Test / Review work taxonomy**, repeated consistently, plus domain-voiced hero ledes.
7. **Named, quantified case cards** (Ramp, Cognition: tasks built, weeks to suite, ×faster) and anonymised outcome-metric cards with a frosted "View more".
8. **Annotated explanatory charts** (price-performance frontier with "your quality bar") and **benchmark mini-leaderboards**. Data-viz as persuasion.
9. **Hi-fi faux-product mocks on gradient panels, re-cropped for mobile.**
10. **Practitioner docs/guides** (pro/con bold-lead bullets, comparison tables, info callouts, ⌘K search), plus small details: the **contractor-deflection bar on Careers** and the **press tiles that show the actual headline**.

### 12.4 The 10 worst problems (to avoid)

1. **Broken or failed media in production**: homepage video "Player error" overlay; empty `<img>` diagrams in docs; broken docs logo on mobile; role carousels not rendering on 3 of 4 vertical pages; the "Join the talent network" band blank on desktop `/experts`.
2. **Contradictory scale and pay claims**: 30k+ vs 300k+ vs "five million" experts; "$50–$180/hr" next to $150–$250/hr cards; Ramp as both "partner" and "customer".
3. **Inconsistent CTA vocabulary**: nav CTA changes per page (Get in touch / Get a quote / Book a demo / Talk to our team / Start working / none). Expert entry uses Start working / Search roles / Apply to the network / Sign up / Apply.
4. **The cookie consent owns the first mobile viewport** on most pages (a full-width sheet over the hero CTAs) and overlaps content on desktop.
5. **Mobile drops the key visuals** (hero art on /data, /enterprise and /evals; the cost-performance chart on /evals), while keeping ~300px decorative isometric icons per card, which leads to 15–29-screen pages with no sticky CTA.
6. **Anonymous or decorative social proof**: gradient-dot avatars, initial-letter avatar stacks, unnamed enterprise case studies, superlatives ("largest and most diverse network", "fastest-growing company in the world") with no sourcing.
7. **Dead ends**: the Summit page with no CTA; docs articles with no next step or CTA; the brand page with no press contact; the data-tool configurator whose selection goes nowhere.
8. **A docs sub-app that breaks the IA**: no global nav or footer, a duplicate `/docs` URL, sidebar labels that don't match H1s, undated and unauthored 2023-era content.
9. **Label and slug collisions**: `/data` = monetisation vs footer "Off-the-shelf data"; "Estimate payout" (enterprise) reads like an expert CTA; ATS roles misfiled under Engineering.
10. **Low-contrast meta text and pale icons** (`#9CA3AF` tags, pale social icons, washed-out video stills) and component inconsistencies (two FAQ icon styles, missing privacy icon on some footers, orphan grid rows).

### 12.5 Overall scores (batch 1)

| Dimension | Score | Note |
|---|---|---|
| Clarity | **4.3** | Audience routing and per-page messaging are very clear; enterprise offers overlap |
| Credibility | **3.2** | Strong proof (APEX, Ramp/Cognition, press, video) undercut by broken media and contradictory numbers |
| Conversion design | **3.4** | Good expert hub; inconsistent CTA labels, missing closing CTAs, cookie-blocked mobile heroes |
| Visual craft | **4.5** | Cohesive, premium indigo-glass system; best-in-class mocks and illustration |
| Mobile | **3.0** | Stacks cleanly but drops key visuals, keeps decorative ones, very long pages, no sticky CTA |

**Takeaway for our platform.** Match Mercor's restraint and illustration quality, and beat it on **reliability** (server-render role lists and pay, so nothing depends on a client widget), **consistency** (one expert CTA verb, one verified set of numbers, named proof), and **mobile** (sticky "Find work" CTA, a compact consent banner, key diagrams kept and decoration dropped).
