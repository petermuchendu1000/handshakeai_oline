# Mercor content-layer teardown: APEX benchmarks/leaderboards, Blog, Resources, Stories

Scope: 40 captures (www.mercor.com) covering the APEX research hub and leaderboard templates, the blog index and posts, the Resources SEO library (APEX + Experts tracks), and the Stories (expert testimonials) index and detail pages. Desktop slices were captured at 1440px and scaled to 960px; mobile slices are about 390px wide. Measurements below are in desktop CSS px unless noted.

Global chrome on every page in this set (described once here, then referenced):
- **Top nav**: white bar, about 64px tall, hairline bottom border. Gradient indigo/violet "M" logomark on the left (no wordmark). Four text dropdowns: Research / Enterprise / Experts / Company (14px Inter, grey-900, small chevrons). A single ghost "Log in" button on the right (white, 1px grey border, 6px radius). The nav has **no primary CTA** (no "Apply" or "Find work") anywhere.
- **Breadcrumb** (Home > Section > Page): 12-13px grey, sits under the nav on most content templates.
- **Footer**: a 4-column link grid (Experts / Research / Enterprise / Company), then a row with copyright, Terms, Privacy Notice and "Your Privacy Choices" (CCPA toggle icon), then "San Francisco, CA" and four grey social icons (X, YouTube, LinkedIn, Instagram). Grey-on-white, very low contrast (icons about #D1D5DB). No newsletter in the global footer; APEX pages add their own.
- **Mobile**: logo plus hamburger only, breadcrumb kept. Footer becomes a 2x2 column grid.
- **Tokens** (from computed_styles.json, www.mercor.com): Inter only. Weights 400 and 500 (no bold anywhere; display headings are 400 with -1.2 to -2.56px tracking). Text colours: #111827 / #4B5563 / #6B7280 / #9CA3AF (Tailwind grey). Single accent: indigo-600 #4F46E5 (buttons, links). Radii: 6px buttons, 8px cards, 9999px chips. Near-zero shadows (one soft 0 2px 19px -4px rgba(1,1,63,.1)). Body 14-15px / 22.5px. Display sizes 48 / 64px.

---

## 1. APEX Benchmarks hub: `/apex` (desktop 9 slices, mobile 22 slices)

**Purpose / audience / IA**: This is the flagship research page. It shows every benchmark Mercor runs with live top-5 model standings. The audiences are AI labs and enterprise buyers (who are pushed toward "Work with us" and off-the-shelf data), researchers, press, and indirectly experts ("All tasks are built with Mercor experts"). It sits under Research > APEX Benchmarks and is the parent of every `/apex/...` leaderboard page. Footer links to APEX-Agents, APEX-Accounting and APEX-SWE also point here.

**Wireframe (desktop, top to bottom)**
1. Nav plus breadcrumb "Home > APEX".
2. **Hero**: centred and text-only, with no imagery. H1 "APEX Benchmarks" (about 48px, regular weight, near-black). A 2-line grey subtitle (about 17px, max-width about 560px). One indigo filled button "Work with us" (small, about 36px tall). About 120px of whitespace above and below.
3. **"Our benchmarks"**: left-aligned H2 (about 33px) plus a 2-line grey description. Then 4 full-width **split cards** stacked vertically with a 16px gap (APEX-Agents, APEX-Accounting, APEX-SWE, APEX-1). Each card has a 1px #E5E7EB border, 8px radius, and roughly a 60/40 split with a vertical divider.
   - Left pane: grey pill chips ("240 Tasks", "3 Domains"), an optional "In partnership with [ramp / Cognition logo]" top-right, the H3 benchmark name (about 28px), a one-line tagline (about 17px, dark), and a 2-line grey description. At the bottom: an indigo "View Leaderboard ->" text link on the left and grey chip buttons on the right (Paper / Data / Code / Blog).
   - Right pane: a **top-5 mini leaderboard**. Each row has a provider glyph (Google G, Anthropic A\, OpenAI knot, Meta infinity, Kimi, GLM, DeepSeek), the model name (15px), a grey effort tag ("High", "Max", "xHigh", "Max · Pro"), the score in **monospace** (82.4%), a light-grey "±4.3%" CI, and below that a thin (4px) horizontal bar coloured by provider (Google blue gradient, Anthropic orange gradient, OpenAI yellow, Meta light-blue, others grey) with a **CI whisker** drawn on the bar end.
4. **"Partner benchmarks"**: the same split-card pattern for FrontierCode (Cognition logo above the title) and Harvey LAB (Harvey serif wordmark). FrontierCode shows "±0.0%" on every row, which looks like a data artefact.
5. **"Mercor-extended benchmarks"**: a **4-column card grid** (10 cards over 3 rows, the last row only 2 wide). Each card has two chips ("100 Mercor tasks" in an indigo tint plus "130 public tasks" in grey), a 2-line title, a 3-line truncated description (ellipsis), and 5 rows each showing the model, an effort tag (often truncated "GPT 6.1 Sol..."), a grey public-score / indigo Mercor-score pair ("86.6% / 73.0%"), and a **dual bar** (grey = public, indigo = Mercor extended), followed by a "More info ->" link. The visual point is that models score lower on Mercor's tasks.
6. **"Off-the-shelf data" promo banner**: a full-width, low-height card with a subtle gradient tint, an indigo "New" pill, a title, a one-line description ("50K+ tasks across 30+ domains"), and an indigo "Learn more ->" button on the right. This is the page's only commercial upsell.
7. **"Open-source benchmarks"**: a 4-column grid of **25 cards** (SciCode ... τ³-Banking), each with a single grey chip "65 public tasks" and grey (uncoloured) bars. The last row has one orphan card. This section is about 3.5 screen-heights of near-identical cards.
8. **"Read the blog"**: 3 text-only cards with no thumbnails (date, title at about 18px, and an indigo "Research" category at the bottom). Equal heights leave lots of empty space.
9. **"Benchmarking methodology"**: H2 plus a one-line subtitle and a grey secondary button "See the methodology ->". The section is otherwise empty.
10. **FAQ accordion**: centred, about 550px column. "Frequently Asked Questions" (about 18px, oddly small next to the 33px H2s). 6 items, the first expanded, with +/- icons on the right and hairline separators.
11. **Newsletter band**: a near-black (#030712) rounded panel (8px). Eyebrow "APEX NEWSLETTER" (indigo-300, tracked caps), a white 3-line H2 (about 28px), grey sub-copy, and on the right a dark pill input with a white "Subscribe" button docked inside it, plus consent microcopy.
12. Footer.

**Components**: breadcrumb, text hero, chip/badge, split benchmark card, mini leaderboard row with CI whisker, dual-bar comparison row, partner co-brand lockup, promo banner, text blog card, accordion FAQ, dark newsletter capture.

**Visual design**: Extremely restrained Tailwind/shadcn aesthetic: white canvas, grey hairlines, one indigo accent. The colour comes entirely from data (provider-coloured bars), which works well because the leaderboards are the imagery. Monospace numerals give a "terminal / research" feel and keep columns aligned. Density varies a lot: the split cards are airy, the 4-up grids are dense at 13px with truncation. No motion is visible apart from carousels on mobile.

**Copy and CTA hierarchy**: The primary CTA is "Work with us" (hero, small, single). Secondary CTAs are "View Leaderboard" on each card, the artefact chips (Paper/Data/Code/Blog), "Learn more" (off-the-shelf data), "See the methodology", and Subscribe. There is **no expert-recruiting CTA** even though experts build the tasks, which is a missed cross-sell. Trust comes from the partner logos (Ramp, Cognition, Harvey), CIs on scores, task counts, Paper/Data/Code links (reproducibility), and FAQs such as "Can I reproduce APEX results myself?".

**Mobile**: The hero scales well (H1 about 40px). Split cards stack: text, then the link and chips, then the leaderboard. The **task/domain chips are dropped on mobile** for the main cards. The 4-up grids become **horizontal carousels with < > arrow buttons** above them and a peeking next card, which cuts the 25-card section down to a single row. Extended cards truncate names heavily ("Sonnet 5....", "GPT 6.1 S..."), so the effort tag disappears. Blog cards stack. The newsletter becomes a full-width dark card with a stacked input. The footer is a 2x2 grid. Overall it is good, but the page is still about 22 screens long.

**Issues**
- Information overload: about 40 benchmark cards with no search, filter, sort or anchor nav. There is no "jump to section" and no summary such as "which model leads overall".
- Truncation in the 4-up grids hides model names and effort levels. Descriptions are cut at 3 lines with no tooltip.
- The ±0.0% CIs on FrontierCode undermine the rigour story. Open-source cards show no CI at all, which is inconsistent.
- The methodology section is an orphaned heading with one button. The FAQ heading is visually weaker than the section H2s.
- Colour-coding by provider is never explained (there is no legend). The dual bar (grey public vs indigo Mercor) is never explained either; the meaning of "86.6% / 73.0%" has to be inferred.
- The grey effort tags and CI text (#9CA3AF on white) fail WCAG AA contrast.
- Equal-height blog cards with no images or excerpts leave large dead zones.

**Adopt**: (a) A "card = summary + live top-5 + artefact chips" pattern for any ranking or proof surface. For us that could be "top domains by pay" or "projects by expert count". (b) Monospace numerals and CI whiskers to signal rigour. (c) Brand-coloured bars as the only colour on the page, so data becomes the illustration. (d) Desktop grids turning into mobile carousels with explicit arrows. (e) A dark rounded newsletter band as the closing CTA.
**Avoid**: Unfiltered 25-card walls; truncating key labels; legend-less colour encoding; orphan sections; a hero CTA too small for the flagship page.

**Scores**: Clarity 3 · Credibility 4 · Conversion design 2 · Visual craft 4 · Mobile 4

---

## 2. Legacy/alias URL: `/apex/ace-leaderboard/diy` (desktop 9 slices)

**Observation**: All 9 slices are byte-identical (same checksum) to `/apex`. The old ACE ("AI Consumer Index") leaderboard sub-URLs (diy / food / gaming / shopping) now serve the APEX hub with no redirect notice and no breadcrumb change ("Home > APEX"). The page title in the raw text is the hub title.
**Issues**: Users following old links (from press or the "Introducing the AI Consumer Index" blog post) land on a page with no ACE content and no explanation. This is a dead end that looks like a bug, and duplicate content also hurts SEO (no canonical or 301 is visible).
**Adopt / avoid**: Avoid silent aliasing. Our equivalent: when a project or leaderboard is retired, 301 to a "This benchmark has been retired — see X" stub that links to the successor.
**Scores**: Clarity 1 · Credibility 2 · Conversion 2 · Visual craft 4 (inherited) · Mobile n/a

---

## 3. Leaderboard detail template (summary variant): `/apex/apex-v1-leaderboard`, `/apex/mercor-extended/ots-held-out/hle-leaderboard`, `/apex/oss-benchmarks/oss/deepresearch-bench-ii-leaderboard`, `/apex/oss-benchmarks/oss/swe-bench-multilingual-leaderboard` (desktop 3 + 2 + 2 + 2 slices)

**Purpose / audience / IA**: One page per benchmark (about 45 exist), three levels deep with a full breadcrumb (Home > APEX > [Mercor-extended / Open-source benchmarks] > Name). They are SEO landing pages for "[benchmark] leaderboard" searches and sales entry points for labs ("Evaluate my AI"). APEX-1 is the richer "first-party" variant.

**Wireframe (common skeleton)**
1. Nav plus a 3-4 level breadcrumb.
2. **Centred text hero**: H1 benchmark name (about 48px, 400 weight), a one-line tagline ("Frontier multi-disciplinary academic knowledge."), and a CTA pair: primary indigo **"Evaluate my AI"** (HLE, DeepResearch) or **"Get in touch"** (APEX-1, SWE-bench Multilingual, MMLU-Pro), plus a grey secondary "Read research". The CTA label is inconsistent across identical templates.
3. **Stat strip** (not on APEX-1): 2-3 centred big numbers (about 40px) with grey labels, separated by vertical hairlines: "447 Mercor tasks" (in indigo, the brand-owned metric) / "2,158 Public tasks" / "77.3% Highest score".
4. **Two-column leaderboard block**: on the left (about 45%), H2 "The [X] leaderboard" (about 20px), a 1-3 paragraph description, and artefact chips (Paper / Data / Code / Sample task). On the right, a bordered card holding a **top-5 chart**: header row "Model / Score", rows with glyph + name + effort tag (+ "v 2 efforts" disclosure to expand variants), a monospace score, a bar, a **percent x-axis** (0-100% on APEX-1/HLE, but **30-80%** on DeepResearch and **50-100%** on SWE-bench), a footer link "View results for all models ↗" and a grey metric label ("Mean Score" / "Pass@1").
   - The Mercor-extended variant uses the dual grey/indigo bar and a "public / Mercor" score pair. The top row in HLE has no public score, which is unexplained.
   - The OSS variant uses grey monochrome bars (no provider colour), signalling "not ours".
5. **APEX-1 only**: "Jobs covered in APEX-1", a list of 4 rows separated by hairlines (Big Law Associate, Consulting Associate, General Practitioner (MD), Investment Banking Analyst). Each row has a job title, a 2-3 line description, an **"Advised by [named luminary]"** line (Cass Sunstein, Dominic Barton, Eric Topol), "Experts from Latham & Watkins, Skadden, Cravath..." and on the right a **micro top-3 chart** (tiny glyph + name + bar + %) with a "View more" link. Then a 7-question FAQ accordion (e.g. "What do Mean Score and Pass@1 measure?").
6. Large empty gap (about 150px), then the dark APEX newsletter band, then the footer.

**Visual design**: Identical to the hub: Inter 400, grey scale, indigo accents, monospace numbers. The stat strip uses large light-weight numerals for a confident "research report" feel. The pages are short (about 1.5 screens) and much of the left column is empty below the chips.

**Copy / CTA / trust**: The primary CTA is sales-oriented (lab buyers). The strongest trust devices are the named advisors and named employer firms on APEX-1, the explicit metric names, and the "Paper / Data / Code" reproducibility trio. Credibility problems: rescaled axes without warning (a 50-100% axis makes a 95.4 vs 98.2 gap look large), the inconsistent CTA wording, and an unexplained missing public score.

**Mobile**: Not captured. On the hub, the two-column pattern stacks text above the chart.

**Adopt**: Name-dropping the specific advisor and employer firms beside each domain. This is directly transferable to our expert-domain pages ("Experts from Mayo Clinic, Kirkland..."). Also: the stat strip with the brand-owned metric in the accent colour, the "v 2 efforts" progressive disclosure inside a ranked list, and a metric label footer on every chart.
**Avoid**: Truncated axes without a break marker, CTA label drift across the same template, and thin pages with large empty columns.

**Scores**: Clarity 4 · Credibility 4 (APEX-1 5, OSS 3) · Conversion 3 · Visual craft 4 · Mobile n/a

---

## 4. Leaderboard + Sample-task template: `/apex/oss-benchmarks/oss/aa-lcr-leaderboard/sample-task`, `/apex/oss-benchmarks/oss/mmlu-pro-leaderboard/sample-task` (desktop 4 + 3 slices)

**Purpose / IA**: The "View results for all models ↗" and "Sample task" destinations. This is the full ranked list paired with an inspectable example, and it is the most product-like surface in the content estate. Breadcrumb: ... > [Benchmark] > Sample task.

**Wireframe**
1. Centred H1 (benchmark name) plus one indigo CTA ("Evaluate my AI" on AA-LCR, "Get in touch" on MMLU-Pro). There is no tagline or stats.
2. **Master-detail split** under a full-width hairline. The left column (about 45%) holds the **complete leaderboard** (40-55 models). Each row is 46px tall with a glyph, name, effort tag, optional "v 2 efforts", a right-aligned mono score and a grey bar. The selected row (#1) has an indigo-50 fill and rounded highlight. There is an x-axis at the very bottom only (40-100% or 70-100%). The right column (about 55%, divided by a vertical hairline) is a **detail panel**: a header with the selected model, "Score: 87.5%", "Pass@1 | Model release date: September 1, 2026"; then a "Sample task" H3 and a **segmented tab control** (Task / Trajectory / Response); a grey disclaimer ("provided for illustration only..."); a grey-50 rounded **document viewer** with a fade-out mask and a "Read full task" link; and a **result banner**: a red-tinted "Overall result: Fail" (AA-LCR) or a green-tinted "Overall result: Pass" (MMLU-Pro).
3. The detail panel is **not sticky**. Once you scroll past the first screen, the right column is blank white for 2-3 screens while the left list continues. That is a big dead zone.
4. Then the dark newsletter band and the footer.

**Visual design**: Clean, app-like and dense. The colour is limited to the selection tint and the pass/fail banner. The document viewer uses larger headings inside, so the task content looks real.

**Issues**: The non-sticky detail pane wastes space. The axis is visible only at the end of a 50-row list. It is unclear whether clicking other rows changes the sample (it shows #1 by default). Showing a "Fail" sample for the top model is honest but confusing without context. The x-axis is truncated. There is no search or provider filter in a 55-row list.

**Adopt**: The master-detail "ranked list + inspectable example with Task / Trajectory / Response tabs + pass/fail verdict". For our expert platform this maps onto **"see a real example task and how it was graded"** on project or role pages, which builds trust for both experts and buyers. Also adopt the disclaimer microcopy pattern.
**Avoid**: A non-sticky secondary pane, an axis only at the bottom, and long unfiltered lists.

**Scores**: Clarity 4 · Credibility 5 · Conversion 2 · Visual craft 4 · Mobile n/a

---

## 5. APEX newsletter subscribe: `/apex/news/subscribe` (desktop 2 slices)

**Purpose / IA**: A dedicated email-capture landing page (Home > APEX > Newsletter). It is the destination for social and in-post "subscribe" links.

**Wireframe**
1. Centred hero: H1 "APEX newsletter" (about 40px), a 2-line grey value proposition (model releases, leaderboard changes, "what they mean for economically valuable work"), an **inline form** (about 210px email input plus an indigo "Subscribe" button, 36px tall), and a microcopy line "Get the latest AI news – unsubscribe anytime."
2. A hairline divider at a narrower container (about 680px, narrower than the site's 875px).
3. Two columns: on the left, "What are APEX benchmarks?" with 2 paragraphs; on the right, a **live APEX-Agents card** (title, "View ->", subtitle, top-5 rows with provider bars and CIs, axis **60-100%**, "Pass@1" footer). This is a nice "sample of what you'll get".
4. A **sales cross-sell card** with a light indigo gradient on the right: "Want to evaluate models or source training data?" plus an indigo "Talk to our team ->" button.
5. Footer (no dark newsletter band here, correctly).

**Issues**: The form is small and low-contrast (the input border is barely visible). There is no sample issue, no cadence ("weekly?"), and no subscriber count as social proof. The left text column vertically centres against the card, leaving awkward whitespace above it. The 60-100% axis exaggerates the gaps.
**Adopt**: Pair email capture with a live data preview of "what you'll get", plus one secondary B2B cross-sell. For us: an "opportunities digest" signup previewing 3 live roles.
**Avoid**: Missing cadence and sample-issue information; inconsistent container widths.

**Scores**: Clarity 4 · Credibility 3 · Conversion 3 · Visual craft 4 · Mobile n/a

---

## 6. Blog index: `/blog` (desktop 4 slices, mobile 18 slices)

**Purpose / audience / IA**: The company's editorial hub, linked from Company > Blog in the footer and from APEX "Read the blog". It is mixed-audience: investors and press (Company), engineers and recruits (Engineering/Team), labs (Research), enterprise buyers (Enterprise) and experts (Stories). There is no breadcrumb on the blog templates, unlike APEX and Resources.

**Wireframe (desktop)**
1. Nav (no breadcrumb).
2. **Title row**: "Mercor Blog" H1 (about 40px) **inline with a text-tab filter bar** (All / Company / Engineering / Research / Enterprise / Team / Stories). "All" is active, shown in black against grey; there are no pills or underline.
3. **Featured post**: a full-width 50/50 bordered card. On the left is an abstract **indigo-to-pink gradient** panel (no actual image). On the right: date, H2 "Mercor to acquire Deeptune" (about 32px), a 3-line excerpt, and a grey category label at the bottom.
4. **Category shelves**, each with an H2 on the left and an indigo "All [X] Posts ->" link on the right, followed by a 3-up card row:
   - Company / Engineering / Enterprise / Team: **text-only cards** (date, about 18px title, grey category at the bottom; a fixed height of about 180px leaves blank space). One Enterprise card ("Model routing is an evaluation problem") **has no date**.
   - Research: a **featured + list layout**. On the left (about 65%) is a large image (Mercor x Ramp lockup over a blurred leaderboard chart) with the H3 title, excerpt and "Research · Jul 31, 2026" below it. On the right is a stacked column of 3 compact text cards.
   - Stories: a 3-up of **16:9 video-still portraits** (documentary-style, natural light, home interiors) with the caption "Meet Ruby: Biotech research scientist". This is the only human imagery on the page.
5. **"Mercor in the news"**: a 4-up of grey-50 tiles with centred black **publication wordmarks** (CNBC, Forbes, TIME, Bloomberg), the headline below (about 15px) and the source in grey.
6. A **soft expert cross-sell** row: an info icon plus "Looking for remote, flexible work across all domains of expertise? **Explore opportunities ->**". This is the page's only conversion element, and it is tiny.
7. Footer.

**Visual design**: Monochrome typographic cards. The single gradient is the only decorative graphic. Generous 80-100px section spacing. The cards are flat with a 1px border and no hover state visible.

**Mobile**: **Broken layout.** The single-row filter tabs (about 7 items) do not wrap or scroll in a container. They push the layout width, so every card renders at **about 60% of the viewport** with an empty right gutter (the page scrolls horizontally). The sticky header appears mid-capture, overlapping the featured card. "All Engineering Posts ->" wraps beside the H2 into a cramped 3-line link. A **OneTrust-style cookie modal** covers the top of the screen (Customize / Reject All / Accept All, all with equal weight, which is good for compliance). The footer renders full-width, which confirms the overflow is a content-container bug.

**Issues**: The text-only cards have no excerpt, author or reading time, so scanning value is low. There is no search, pagination or RSS. The featured post uses a placeholder-like gradient. There is a missing date. Category labels are grey and not clickable-looking. The expert CTA is buried at the bottom. The headline claim "five million experts" may conflict with figures on other pages. The mobile overflow bug is the most serious defect in this set.

**Adopt**: (a) Category shelves with "All X posts ->" give a newsroom feel and make a mixed-audience blog navigable. (b) The publication-logo "in the news" tiles are a cheap, strong credibility block. (c) Video-still portrait cards for human stories. (d) Featured + compact-list layout for the most important category.
**Avoid**: Inline unwrappable tab rows on mobile; text-only cards without excerpts; gradient placeholders as "imagery"; burying the main audience CTA.

**Scores**: Clarity 3 · Credibility 4 · Conversion 2 · Visual craft 3 · Mobile 1

---

## 7. Blog post template: `/blog/1` (Introducing Mercor), `/blog/ai-underwriting-evals`, `/blog/generalization-results-from-training-on-the-apex-agents-dev-set`, `/blog/introducing-apex-ai-productivity-index`, `/blog/mercor-graduate-fellowship-finalists-and-winners`, `/blog/scaling-data-apex-agents`, `/blog/the-economy-will-become-an-rl-environment-machine`, `/blog/when-volume-grew-10x-in-a-month-and-we-had-one-week-to-fix-it` (desktop 2 / 5 / 4 / 4 / 3 / 4 / 3 / 8 slices)

**Purpose / audience**: Long-form posts. Research posts double as quasi-papers (labs and ML researchers), Engineering posts are recruiting content ("explore our open roles... mercor.com/careers"), Company posts are announcements and thought leadership, and Enterprise posts are insurance/PE buyer education.

**Wireframe (consistent across all 8)**
1. Nav. **No breadcrumb, no category link, no progress bar.**
2. **Centred header**: a meta line "Aug 27, 2026 · Enterprise" (date in black, category in grey, 12px), then the H1 (about 48px, 400 weight, tight -1.2px tracking, centred, 3-4 lines with balanced wrapping). Research launch posts add a **CTA pair under the H1** ("Read the paper" grey button + "View leaderboard ↗" link).
3. **Byline bar** between hairlines in a 600px reading column: 28px circular avatar(s) (overlapping stack for multiple authors), name(s) plus a role subtitle ("Co-founder / CEO", "Researcher", "Software Engineer"), and a right-aligned "Share" (link icon). Contributors are listed in an italic line ("With Brandon Lei, ...").
4. **Body**: a single centred column of about 600px (roughly 75-80 characters per line), 15px Inter at about 28px line-height, in near-black (better contrast than elsewhere). H2 about 20px, H3 about 15px semibold. Lead-in sections such as "In one paragraph" act as a TL;DR. Inline indigo links. Superscript footnote markers linking to a **numbered "Notes" section** with full citations (the underwriting post explicitly says "Mercor was not involved in this work", which is strong integrity signalling).
5. **Rich media used in-column**: lavender flowchart diagrams with a consistent purple palette and captions ("Figure 1. How each file is routed."); research charts (GDPval bar ranking with the model highlighted in indigo, a dumbbell chart of gains by domain, KDE density plots, grouped bar charts); LaTeX-style academic tables pasted as images (APEX v1 domain table with serif typography); styled HTML tables (before/after metrics); **dark code blocks** (Python, syntax-highlighted) as images; an "Example task" callout card (indigo left rule, "GLM-4.7 10/15 / AC-Small 15/15"); a YouTube embed (blog/1); pull-quote blockquotes with a grey left rule and italics; and a mini APEX leaderboard component re-used inside the post (introducing-apex: a 2x2 grid of top-3 bars per job).
6. **Footer row**: hairline, "<- All Blog Posts" on the left, "Share" on the right. **No related posts, no newsletter, no author bio, no CTA module.** Engineering posts rely on inline "mercor.com/careers" text links.
7. Global footer.

**Visual craft**: This is the most polished template on the site, and the typography carries it. The charts mostly share the indigo accent, but several are visibly pasted bitmaps with different fonts (matplotlib-style axes, serif tables) and some are **low-resolution and hard to read** at column width (the system architecture diagram and the GDPval chart labels are about 7px). Code is shown as images, so it cannot be copied or read by screen readers.

**Defects seen**
- Graduate Fellowship post: **two large empty grey image placeholders** (about 440x250px) where the winners' photos should be. These are broken media on a page celebrating people.
- `/blog/1`: a paragraph is split mid-sentence ("which uses AI" / "to assess and match talent..."), which reads like a CMS migration artefact. The 2024 "Redefining Hiring With AI" positioning (AI interviewer, crawlers that pull GitHubs) conflicts with the current "expert AI-training" positioning, and the old post still links to team.mercor.com.
- Inconsistent numbers across posts: "$3M a day" vs a sibling post titled "...$2 million a day"; "five million experts" (index) vs "thousands of PhDs" (fellowship).
- A footnote marker renders as a tiny glyph ("⁶" almost invisible).
- Mobile not captured. The 600px column suggests it will reflow well.

**Copy / CTA / trust**: The tone is confident and specific, with numbers everywhere ("10,000x", "75x", "<0.4% failure rate"). Trust comes from named authors with roles, full citations, CIs in tables, open-sourced code links (github.com/Mercor-Intelligence/archipelago), and partner naming (Applied Compute, Ramp). CTAs are very weak: a mailto ("contact apex@mercor.com") or inline careers links. No post ends with an action for experts.

**Adopt**: (a) Centred editorial header plus byline-bar-with-share inside hairlines. (b) A "In one paragraph" TL;DR opener. (c) Numbered Notes with explicit non-involvement disclaimers. (d) A diagram palette locked to the brand accent, with "Figure N." bold captions. (e) A before/after metrics table as the climax of case-study posts. (f) Re-using live product components (leaderboard bars) inside articles.
**Avoid**: Code and charts as low-res bitmaps; no end-of-post next step; broken image placeholders; leaving legacy posts with contradictory positioning un-annotated (add an "Archived: our positioning has since changed" banner).

**Scores**: Clarity 4 · Credibility 4 · Conversion 1 · Visual craft 4 · Mobile n/a

---

## 8. Resource Center index: `/resources` (desktop 3 slices, mobile 17 slices)

**Purpose / audience / IA**: An SEO content library (about 70 articles across two tracks: **APEX** for enterprise and labs, **Experts** for contractors) plus Stories. It is linked from the footer under Experts > Resources (despite being half enterprise content). There is no breadcrumb on the index.

**Wireframe (desktop)**
1. Title row: "Resource Center" H1 (about 40px) on the left and an indigo **"Get in touch"** button on the right (a sales CTA on an index that also serves experts).
2. **Featured split**: on the left (about 55%), a large abstract **indigo bar-gradient illustration** (vertical bars fading to white, like a stylised leaderboard), then the category tag (indigo, 12px) + "11 mins read" (grey), H2 "How to collect training data for AI models" (about 30px) and a grey 3-line dek. On the right, a stacked list of 3 text items (tag + read time, H3 about 20px, 6-line grey dek), with no dividers.
3. **"Latest Expert resources"** H2 with "View Expert resources" (indigo, no arrow) on the right, then a 3x2 grid of bordered text cards (tag + read time / title about 20px / 4-6 line grey dek).
4. **"Latest APEX resources"**: the same 3x2 grid.
5. **"Stories"**: 3 video-still portrait cards plus "View all stories ->" (the same module as on the blog).
6. Footer.

**Visual design**: Clean and editorial. Indigo category tags are the only colour on the cards. Title type is regular weight at about 20px, so it reads calmly. The dek text is #6B7280 at 13px, which is low contrast and long.

**Mobile**: Works correctly (unlike the blog). The H1 is about 44px, the CTA is a full-size indigo button, the featured image is full-bleed in the gutter, and the cards stack with generous padding. Very long: about 17 screens with no "jump to section", and every dek is shown in full (6-8 lines each on mobile).

**Issues**: The two audiences are mixed on one index with a single sales CTA. Expert visitors get no "Find work" CTA here. There is no search, which is a real gap for a 70-article library. "View Expert resources" has no arrow while "View all stories ->" does (inconsistent). The decks are too long for cards.
**Adopt**: Dual-track shelves ("for experts" / "for AI teams") on one index; category tag + read-time meta; abstract on-brand generated illustrations as a scalable thumbnail system (no stock photos).
**Avoid**: One-size CTA for two audiences; no search; overlong card decks.

**Scores**: Clarity 3 · Credibility 3 · Conversion 2 · Visual craft 4 · Mobile 3

---

## 9. Resource category/hub template: `/resources/apex` (APEX Resources) and `/resources/experts/career-exploration` (desktop 2 + 2 slices)

**Wireframe**: A breadcrumb (Home > APEX Resources, or Home > Expert Resources > Career Exploration). An H1 (about 40px, wraps to 2 lines for "APEX Resources") **inline with a text-tab filter row** (All / Agents / Benchmarks / Evaluation Concepts / Future of work / Industry / Models / **Newsletters** wrapping to a second line). The APEX hub has a right-aligned "Get in touch" button; the Experts hub has none. Then a featured split (large image + 3 stacked list items), then a "Latest resources" 3-column card grid (APEX) or 2 orphan cards on a 3-column grid (Career Exploration has only 6 articles, leaving the right third empty).
- Featured imagery differs by track: APEX uses a **Mercor wordmark on a pale lavender field** (a placeholder-like default thumbnail). Experts uses an **isometric lavender 3D illustration** (bar chart + pie on a platform), friendlier and more "career" in tone.
**Issues**: The filter row wraps awkwardly beside the H1. The default "MERCOR" logo thumbnail is used as the hero of the featured article (it looks unfinished). The Experts hub has **no recruiting CTA** at the category level. Sparse categories create grid holes. The category tabs are plain text with only a colour change for the active state (weak affordance).
**Adopt**: Track-specific illustration styles (enterprise = abstract data gradients; experts = friendly isometric objects); category tabs plus a breadcrumb for two-level taxonomy.
**Avoid**: A logo as the featured image; inline wrapping tab rows; unbalanced grids.

**Scores**: Clarity 3 · Credibility 3 · Conversion 2 · Visual craft 3 · Mobile n/a

---

## 10. Resource article template (SEO guide): `/resources/apex/ai-performance-metrics`, `/resources/apex/best-ai-models-for-management-consulting`, `/resources/apex/how-to-test-ai-models`, `/resources/apex/what-are-llm-benchmarks`, `/resources/apex/will-ai-replace-software-engineers`, `/resources/experts/new-artificial-intelligence-job-opportunities` (desktop 7 / 6 / 7 / 10 / 8 / 7 slices)

**Purpose / audience**: Long-form, search-intent articles (8-28 min reads), each with a question-shaped H2 structure for featured snippets and AI-answer extraction. APEX-track articles target enterprise evaluators and convert to "Build an eval" / "Get in touch". Expert-track articles target job seekers and convert to "Sign up now" / "apply to train AI on Mercor".

**Wireframe (3-column docs layout, about 1100px container)**
1. A 4-level breadcrumb (Home > APEX Resources > Evaluation Concepts > Article).
2. **Header in the right two-thirds**: H1 (about 44px, near-black #111827, 2-3 lines), a hairline, then "Updated On: Oct 7, 2026" on the left (a freshness signal; no author) and "Share:" with LinkedIn / X / Facebook glyphs on the right.
3. **Left sidebar (about 170px)**: an **accordion tree of every category** (Agents / Benchmarks / Evaluation Concepts / Future of work / Industry / Models). The current category is expanded, listing all sibling articles (13 links for Evaluation Concepts) with the current one not highlighted. Below that sits a **lavender promo card**: "APEX Benchmarks — Find out how well frontier AI models perform... [Learn more]" for APEX articles, or "**Join Mercor today** — apply now and help build the future of AI [Sign up now]" for expert articles. **The sidebar is not sticky**, so after the first screen the left third is blank for 6-9 screens.
4. **Hero image** (about 520x290, 8px radius): an abstract indigo gradient (bars, rising staircase, diamond tiles), a Mercor wordmark placeholder ("Best AI models" articles), or an isometric illustration (experts).
5. **Table of Contents card** (bordered, a grey pill tab "Table of Contents"). On the "Best AI models..." variant it is a **2-tab switcher: "Key Takeaways" (default, bulleted summary) / "Table of Contents"**, which is an excellent TL;DR pattern.
6. **Body**: about 520px column at 15px/28px. Question-form H2s (about 20px), H3 subheads, bold-lead bullet lists ("**Verify** how well..."), and numbered "N simple steps" lists. **Bordered HTML tables** are used heavily (metric / what it shows / when it misleads; role x exposed tasks x durable responsibilities x near-term impact x preparation priority; benchmark taxonomy; top-10 leaderboard table with Rank / Agent / Mean Score). Outbound citations go to NIST, OWASP, Stack Overflow, DORA, METR, BLS, Stanford HELM, WEF and Hugging Face, plus internal links to APEX leaderboards, "View full leaderboard (Loop, Pass@1) ->" deep links and job listings ("Explore: Legal Expert - Transactional / Corporate | Radiology Expert | Hedge Fund Expert..." on the experts article, a strong content-to-job bridge).
7. **End-of-article CTA card** (lavender-50 fill, 8px radius): H3 plus a 2-line grey description and an indigo button. Labels vary: "Explore enterprise evals", "Get In Touch" (title case, inconsistent), "Build an eval with Mercor", "Build your engineering eval". Some articles also have a mid-article "Get the full dataset — For teams that need more [Get in touch]".
8. **FAQ accordion** (5-7 questions, first open), on most APEX articles. One page shows a stray "." artefact below the FAQ.
9. **"Related articles"**: 3 cards (tag + read time, title, dek).
10. Footer. On the experts article the "Your Privacy Choices" toggle icon is missing, a small inconsistency.

**Visual design**: Documentation-site calm. Inter only, black body text (good contrast), indigo links, and lavender (#EEF0FB-ish) callout fills. Generous whitespace. Tables use 1px #E5E7EB borders and 13-14px text, which works but is plain (no zebra striping, no sticky headers, no numeric alignment).

**Data/credibility issues**
- The Management-consulting article's Key Takeaways say Opus 5.5 "leads at 84.7%", then a later bullet says "the top agent scores 84.2% Mean Score", which **contradicts itself**. The leaderboard table header reads "Mean Score (ReAct)" while the caption says "Loop harness".
- Leaderboard data is **duplicated as static text** (tables and numbered lists) and drifts from the live leaderboards (rankings "as of June 2026" in the dek vs "Updated Sep 23").
- There is no author or reviewer on any guide (only "Updated On"), which is weak E-E-A-T compared with the blog's named authors.
- The experts "New jobs" article is a generic listicle. "Explore:" job links are the only Mercor-specific value, and the final CTA is a plain sentence with two inline links (no card), weaker than the sidebar.

**Adopt**: (a) **Key Takeaways / TOC tab switcher** at the top of long guides. (b) Question-form H2s mirrored in an FAQ block (snippet and AI-overview friendly). (c) Comparison tables as the core content unit. (d) Inline "Explore: [role] | [role] @ Mercor" job links inside career content: we should render these as live job chips with pay ranges. (e) Track-specific sidebar promo (experts: "Join"; buyers: "Learn more"). (f) Visible "Updated On" date.
**Avoid**: A non-sticky sidebar (make the TOC sticky with scroll-spy instead); static copies of live data; contradictory numbers; anonymous guides; inconsistent CTA casing.

**Scores**: Clarity 4 · Credibility 3 · Conversion 3 · Visual craft 4 · Mobile n/a

---
