# Outlier (outlier.ai) — UX/UI Teardown

Competitor set: Mercor, Handshake AI, **Outlier**, Alignerr/Labelbox
Scope: all 10 public pages in the capture set (Home, About Us, Meet Our Experts, FAQ, and six legal pages), desktop and mobile where captured. That is 66 slices, all viewed in order. Copy was checked against `competitor_research/raw/outlier/*.md`. Tokens come from `design_tokens/computed_styles.json`.

> **Capture caveats (read first).**
> - On every capture, a OneTrust cookie banner covers the bottom third of the first desktop viewport and about 60% of the first mobile viewport.
> - **About Us desktop rendered almost empty.** Only the section eyebrows and H2s painted. Every card, stat, carousel and form inside them stayed invisible. This is almost certainly scroll-triggered reveal animation that never fired in a headless full-page capture. The mobile capture shows the real content. The risk is real anyway: users with reduced motion, slow JS or print/reader modes can hit the same thing.
> - **Desktop Home was truncated** after the FAQ block. The closing CTA band and footer exist (visible on mobile) but were not captured.
> - The **Privacy Policy, Terms of Use and DPA** desktop captures are one slice each (first viewport only). Their structure is taken from the raw text.

---

## 0. Site at a glance

Outlier is Scale AI's consumer-facing contributor-recruitment brand. The public site is a **4-page marketing shell** around one action: "View Opportunities", which goes to an off-site app and signup. There is no job browser, no blog, no domain pages, no pay calculator and no enterprise/customer side. Visually it is a clean, Inter-only, white-canvas SaaS template with three signature devices:

1. A **mauve-to-teal blurred gradient "aura"** behind every page header.
2. **Orange pill CTAs** (#F7803C).
3. **Monoline hand-drawn illustrations** inside soft grey gradient cards.

Its best ideas are product-literal: an **animated "task preview" carousel** and an **embedded fake signup form** that shows step 1 of onboarding. Its worst problems are trust-eroding inconsistencies: stats that disagree page to page, headings duplicated by a rendering bug, a leaked CMS shortcode, and invisible reveal-animated content.

---

## 1. Home — `https://outlier.ai/`

**Purpose:** Convert visitors into applicants. **Audience:** Graduate-educated generalists and specialists (coding, STEM, languages) looking for flexible side income. Messaging is pitched broad ("MAs, PhDs, and college graduates… No AI experience needed"). **IA position:** Root. Every other page funnels back to its CTA.

### Wireframe (top to bottom)

| # | Band | Layout and contents |
|---|------|---------------------|
| 1 | **Header** | On desktop Home the header is **logo-left + hamburger-right only**. The inner pages show a full nav (About Us / Our Experts / FAQs + Login ghost pill + orange "View Opportunities" pill). The homepage is inconsistent with the rest of the site, and Login is hidden behind the menu on Home. The header is transparent over the aura. |
| 2 | **Hero** | Full-bleed blurred gradient (dusty rose on the left, slate-teal on the right, with grain). Centred H1 "Become the expert / that AI learns from" (Inter 600, 54px, tight -1px tracking). Two-line grey subhead with the 900K+ claim. One orange pill CTA, "View Opportunities". |
| 3 | **Hero collage / proof ribbon** | A horizontally scrolling **masonry ribbon of portrait cards** (about 140×230px at 960 scale, 12px radius, staggered by half a card height). Each card is a real-looking photo with a **colour-tinted gradient footer** (blue, purple, green, yellow, orange) holding the name and role ("Robin Francis, Math Expert, US"). **Stat tiles** are interleaved at the same size: "$500M+ paid to experts", "700K+ PhD, MS students onboarded", "50 Countries", "4.1/5 rated by 3k+ experts on Trustpilot". The ribbon bleeds off both edges, which reads as an endless marquee. *Not visible on mobile: the hero goes straight from CTA to the next section (the cookie banner covers the zone).* |
| 4 | **"What you will do as an AI trainer"** | Orange eyebrow (all caps, tracked) → H2 "How real experts like you improve AI models" → subhead. Then a **large framed product-mock carousel**: a peach-tinted outer frame holding a white "app window". The window has a title bar ("Write Challenging Prompt"), skeleton text lines, and an orange-bordered "Prompt Checklist" panel with three rows: a green check plus two dashed "pending" circles. The lower half fades to a pale-blue "explanation" area: H3 "Write a Challenging Prompt", then **Why** / **How** labelled paragraphs. Prev/next circular grey buttons sit below. Slides in the DOM: Write a Challenging Prompt, Create Grading Rubrics, Rate and Rank Answers. |
| 5 | **"Why join Outlier"** | Eyebrow → H2 "Gain hands-on experience. More freedom. And an extra paycheck." → subhead. A **2×2 benefit card grid**: light grey vertical-gradient cards, 12px radius, 1px border. Each has a monoline doodle top-left (desk, cash with circular arrows, globe, woman at laptop) and a bold 20px benefit statement bottom-left. Lots of empty card space. |
| 6 | **Testimonials** | Eyebrow → H2 "Outlier experts growing their careers in tech and AI" → a horizontal carousel that alternates **vertical video cards** (black letterbox with a landscape clip inside, burned-in serif captions) with **quote cards** (round avatar, quote with bolded key phrase, name + role at the bottom). The last card is cut off at the right edge, with a floating next-arrow over it. |
| 7 | **"How to apply"** | Eyebrow → **H2 renders as "Outlier experts growing their careers in tech and AI" (duplicate; the DOM says "Start in 4 simple steps")**. A **static mock of the signup form** in a cyan-to-peach gradient-bordered frame: Create profile → Legal name (first/last), helper "as it appears on your government ID", Country / State selects, phone with flag, pre-checked orange SMS consent, full-width orange "Next →". Below: "STEP 1 / Create your profile" with prev/next arrows. It is a 4-step carousel (Create profile → Import and review skills → Verify identity → Verify skills and start earning). |
| 8 | **FAQ** | Eyebrow "Frequently asked questions" → **H2 again renders as "Outlier experts growing their careers…" (third time)**. Eight bordered accordion rows (12px radius, about 490px column, chevron right), then an outline pill "See all FAQs". |
| 9 | **Closing CTA** (mobile only in capture) | A rounded card with a horizontal **cyan-to-pink gradient**, H2 "Ready to impact the future of AI?" and a large orange pill "View Opportunities". |
| 10 | **Footer** | Light grey vertical gradient. Big "Outlier" wordmark plus "powered by Scale AI" (underlined link). Two link columns: site (Home, About Us, Our Experts, FAQs) and legal (6 links). "© 2026 Smart Ecosystems." No social links, no contact, no language switcher. |

### Components
Transparent header with hamburger, gradient-aura hero, auto-scrolling portrait/stat marquee, product-mock carousel with Why/How caption, 2×2 illustrated benefit cards, mixed video/quote testimonial carousel, embedded faux-form step carousel, card-style accordion, gradient CTA card, two-column footer, OneTrust banner.

### Visual design
- **Type:** Inter everywhere (120 of 126 text nodes). Scale: 54 (H1) / 40 (H2) / 36 (H3) / 28 / 24 / 20 (body-large, the most common) / 16 / 13 (eyebrow). Weights 600/500/400. Negative tracking (-0.1 to -1px) gives it a tight, Apple-ish look. Eyebrows are 13px all caps, wide-tracked, in burnt orange #BA561D or #CF6325.
- **Colour:** Black text on white. Greys #333 / #444 / #707A75. Brand accent orange **#F7803C** (CTA fill, checkbox, form border). Burnt orange for eyebrows. Gradient endpoints cyan **#63DDFF**, pink **#F7C7C8**, plus the hero's muted rose/teal. Cookie UI uses a foreign deep aubergine #1B0030.
- **Shape:** 12px radius on cards and inputs (64 uses), 120px pills on buttons, 100% radius on avatars and arrows. Shadows are almost absent (one 24px soft glow).
- **Density:** Generous. Sections are about 160–200px apart, centred single-column headings, max content width about 850px inside a 1440 canvas.
- **Imagery:** Two coexisting styles: (a) candid, natural-light photo portraits and short testimonial videos, and (b) black monoline doodles. No 3D, no abstract AI imagery on Home.
- **Motion:** Marquee ribbon, carousels, accordions, scroll-reveal (see About).
- **Theme:** Light only.

### Copy and CTA hierarchy
- **Primary:** "View Opportunities" (orange pill) in the header, hero and closing card. It goes off-site to the app/signup.
- **Secondary:** "See all FAQs" (outline pill) → /faq. The faux-form "Next →" looks like a primary CTA but is inert.
- **Trust/proof:** 900K+ contributors, $500M+ paid, 700K+ PhD/MS onboarded, 50 countries, Trustpilot 4.1/5 (3k+), named and photographed experts with country, video testimonials, "powered by Scale AI".

### Mobile
Single column. H1 wraps to 2 lines at about 44px. The hero CTA is centred, not full-width. The marquee collage is absent. Task carousel and benefit cards stay 2-up: the benefit cards **remain 2 columns at 375px**, so the 20px bold statements wrap one or two words per line ("Work flexibly / from / anywhere,") and the cards grow very tall. The testimonial carousel shows one video card at full width with a large next-arrow overlapping the video. Faux form keeps its 2-column name/country fields (cramped). FAQ accordions are full-width with large tap targets. The footer stacks centred. No sticky mobile CTA. The cookie banner covers about 60% of the first screen, with three stacked full-width buttons.

### Issues
- **Duplicated H2:** "Outlier experts growing their careers in tech and AI" appears as the Testimonials, How-to-apply and FAQ heading on both desktop and mobile, while the DOM/extracted copy carries the correct headings. This looks like a CMS/hydration bug, and it makes the page look unfinished.
- **Header inconsistency:** Home desktop uses a hamburger where every other page has a full nav. Login is hidden.
- **Faux form ambiguity:** A realistic form with a pre-checked SMS consent box and an orange "Next" invites typing. If it is non-interactive, it is a false affordance. If it is interactive, pre-checked SMS consent is a dark pattern.
- **Stats conflict** with About (see the site synthesis): "$500M+ / 50 countries" here vs "$600M+ / 52 countries" on About. Also "700K+ PhD, MS students" vs "900K+ MAs, PhDs, and college graduates".
- **Video testimonials** are black letterboxed vertical frames containing landscape footage, so about 55% of each card is black. The captions are burned in.
- **Benefit copy** has a stray-spaced "quality - based". The model-name drop ("GPT5 Deep Research, Claude Sonnet") will date quickly.
- **Carousels hide content:** Only 1 of 3 task types and 1 of 4 apply steps are visible without interaction.
- **Contrast:** The #CF6325 eyebrow on white is about 3.9:1, below AA for 13px text. The grey subhead over the rose/teal aura is around 4:1.

### Patterns worth adopting
- **Product-literal task preview:** Show the actual unit of work (a checklist of prompt-quality criteria with checked and pending states), paired with a **Why / How** micro-explanation. This is the clearest "what will I actually do" device in the competitor set.
- **Portrait + stat interleaved marquee:** Mixing real faces (name, discipline, country) with hard numbers in one ribbon makes the proof feel human and quantitative at once.
- **Showing step 1 of onboarding** right on the landing page (with the "as it appears on your government ID" helper) sets expectations about ID verification before the click.
- **Colour-tinted card footers** per persona: cheap, distinctive, readable over any photo.

### Patterns to avoid
Repeating section headings; hiding nav on the homepage only; pre-checked consent; carousels as the only way to see core content; 2-column cards at 375px.

**Scores:** Clarity 4 · Credibility 3 · Conversion design 4 · Visual craft 4 · Mobile 3

---

## 2. About Us — `https://outlier.ai/about-us`

**Purpose:** Mission, scale proof, Scale AI parentage, values, and then the same apply funnel. **Audience:** Prospects doing diligence ("is this legit?"). **IA position:** Primary nav item 1.

### Wireframe (mobile is the reliable source; desktop rendered empty)
1. **Hero:** Aura gradient. H1 "Outlier connects human brilliance with artificial intelligence". Subhead "We pay thousands of experts…" No CTA in the hero.
2. **Impact:** Eyebrow "Impact" → H2 "Our impact across the globe" → a **dotted orange world map** (halftone dots fading at the edges) with stats overlaid: **$600M+ Paid Out · 52 Countries · 900K+ Outlier Experts**.
3. **Our vision:** H2 "Why we built Outlier" → two **left-aligned** body paragraphs with bolded key phrases at a loose ~1.9 line-height → H3 "Scale and Outlier Partnership" → a **horizontally scrolling ticker of body text** ("Outlier is proudly powered by Scale, blending…"), clipped at both edges mid-word → a list of Scale content links with dark 3D-render thumbnails ("Advancing Safe and Reliable AI…", "Scale's Role in Building a Safer Internet", "Humanity's Last Exam – A Fireside Chat"), then a 3-dot pagination pill.
4. **Testimonials:** H2 "Meet our experts" → a single large quote card carousel (big black quote glyph, quote with bold emphasis, greyscale circular headshot, name / country / discipline in grey). Side arrows overlap the card edges.
5. **Our values:** H2 "What we promise our experts" → a carousel of tall cards, each with a centred doodle (star burst), a title ("People first", "Quality matters", "Serious about safety") and centred copy.
6. **Why join us:** H2 "Our commitment to contributors" → a carousel of three doodle cards (flower bouquet, steaming jug): "Opportunity on your terms", "A rewarding experience", "A community of experts".
7. **Become an Outlier expert:** H2 "Join our network of 900K+ experts working from home" → a **horizontal ticker of job cards**: tinted icon tile (microscope on cream), title ("Biology…", "…ing expert"), "Up to $X/hr • Remote". Rates in the DOM: $50, $40, $15, $27.5/hr. Then an outline "View Opportunities" pill.
8. **Application process:** "Start in 4 simple steps" (the heading is correct here), followed by the same faux form step-carousel as Home.
9. **FAQ:** **Wrong heading again** ("Outlier experts growing their careers…"). Same 8 accordions plus "See all FAQs".
10. **Footer.**

### Components
Dotted world map with stat overlay, text marquee, linked resource list with thumbnails, single-card quote carousel, value/benefit doodle carousels, job-card ticker, faux form carousel, accordions.

### Visual design
The same system as Home. Body copy here is grey #444 at a generous ~32px line-height with **bold-run emphasis** inside sentences (a recurring Outlier copy device). Greyscale headshots, unlike Home's colour photos. The 3D black torus thumbnail is a third, unrelated image style (borrowed from Scale).

### CTA hierarchy
Only an outline "View Opportunities" mid-page plus the header CTA. The hero has no CTA and there is no closing CTA card.

### Mobile
Readable. Values and commitments become one-card carousels with arrows overlapping the text column. The job ticker clips cards mid-word ("…ing expert", "Biology I"), which looks broken in a static frame. The marquee paragraph is unreadable as moving text.

### Issues
- **Desktop shows only headings.** Scroll-reveal content failed to paint across the whole page, leaving about 3,500px of white space with floating H2s. Even if this only happens in captures, it shows content is gated behind JS animation with no `prefers-reduced-motion` or no-JS fallback.
- **Numbers conflict** with Home ($600M+/52 vs $500M+/50). "Opportunity on your terms" copy says it "lets **millions** of people earn", but the stated network is 900K+.
- **Pay ticker undermines the expert positioning:** "Up to $15/hr Coding expert" sits next to a PhD-heavy pitch. It is also unclear which rate belongs to which card, because the ticker order in the DOM does not match the visual pairing.
- **Running body text in a marquee** is an accessibility failure (WCAG 2.2.2 Pause, Stop, Hide) and unreadable.
- **Too many carousels:** Five on one page. Values and commitments are just 3 short items each and would fit in a static 3-up grid.
- The duplicated FAQ heading bug recurs.

### Adopt
- **Dotted halftone world map plus three headline stats.** A strong, low-cost "global network" visual. Use our own verified numbers and keep one source of truth.
- **Representative pay-rate job cards on the About page** ("Up to $X/hr • Remote" with a discipline icon). This bridges the brand story into concrete opportunity. Make it a static grid and link each card.
- **Parent-company credibility block** that links to research content. For us: partners, research, published evaluations.

### Avoid
Motion-gated content, text marquees, stat drift, 5+ carousels on a page, three unrelated illustration styles.

**Scores:** Clarity 3 · Credibility 3 · Conversion design 2 · Visual craft 3 · Mobile 3

---

## 3. Meet Our Experts — `https://outlier.ai/meet-our-experts`

**Purpose:** Social proof hub. **Audience:** Hesitant prospects ("is it real, does it pay?"). **IA position:** Primary nav "Our Experts".

### Wireframe
1. **Hero:** Aura. H1 "900K+ experts are earning from their expertise on Outlier" with a subhead. No CTA.
2. **Success stories:** Eyebrow → H2 "Hear from **o**utlier experts thriving in remote roles" (lowercase brand name) → **one wide bordered card**: a landscape video on the left (Andrew M. working on a laptop on a rooftop with a city skyline) and a pull-quote on the right ("There's a real sense of purpose…", 24px semi-bold) with name and role at the bottom. Outline circular prev/next arrows below.
3. **Trustpilot reviews:** Eyebrow → H2 "Trusted by experts across the globe" → a **Trustpilot summary card** (cyan-to-pink gradient, "Great", 4/5 green star blocks, "Based on 3,082 reviews", Trustpilot logo) followed by a horizontally scrolling row of review cards. Each card has green star blocks, a bold title, a 3–4 line body, and an initials avatar in a pastel circle with the first name. Cards fade and clip at both edges.
4. **Footer.** **No CTA band, no "View Opportunities" in the page body.**

### Visual design
The best photo on the site (a natural, aspirational location shot). The review cards use Trustpilot's literal green star tiles, which borrows recognisable trust equity.

### Mobile
The video stacks above the quote. Review cards are about 85% width and clipped both left and right. The Trustpilot card goes full-width and works well.

### Issues
- **Dead end:** Peak-persuasion page with no in-body CTA. The user must scroll back to the header.
- Only **one** success story is visible, and nothing indicates how many exist.
- A review that says "earn upward of 1000$ per week **if they assign you a good project**" is surfaced on the page. Honest, but it signals inconsistent work availability.
- Trustpilot "Great" with 4 stars vs Home's "4.1/5". Fine, but presented differently.
- "outlier" lowercase in the H2. Video controls need contrast over the bright footage.

### Adopt
- **Third-party aggregate rating card** (score, review count, platform logo) **leading a review carousel**. It is verifiable and outperforms self-authored quotes.
- **Split video plus pull-quote story card** with location context.

### Avoid
Proof pages without a conversion exit. Single-item carousels with no count indicator.

**Scores:** Clarity 4 · Credibility 4 · Conversion design 1 · Visual craft 4 · Mobile 3

---

## 4. FAQ — `https://outlier.ai/faq`

**Purpose:** Objection handling and pre-application support. **Audience:** Applicants and contributors. **IA position:** Nav "FAQs", linked from every page's FAQ block via "See all FAQs".

### Wireframe
1. **Hero:** H1 "Frequently asked questions" with a two-line intro. **The aura gradient continues down behind the first category**, so the first five accordion rows sit on a grey-washed rose/teal background.
2. **Six categories** as H3 (36px): About Outlier (5) · Working on Outlier (11) · Getting Started (3) · Payment (3) · Expert Reviews (2) · Support (1). The column is about 560px wide and centred. Rows are **divider-style** (no boxes, 1px grey rule, chevron right). This differs from the boxed accordions on Home and About.
3. **Footer.** No search, no CTA, no "still have questions? contact" block.

### Content highlights (good)
Concrete answers: payments are weekly on Tuesdays for the Tue–Mon (UTC) period via PayPal, Airtm or ACH; onboarding takes 30–90 min; independent-contractor status; no visa sponsorship; associate degree minimum; "You'll always see the tasking rate before starting any project".

### Issues
- **Contradictions with marketing:** Home says "No AI experience needed… college graduates", the FAQ says "Yes, you need at least an associate degree". The Home FAQ says "apply even if you're uncertain", while here the process is "selective… deep knowledge, significant experience".
- **Mis-categorisation:** "How can I ask questions or provide feedback?" sits under "Expert Reviews". Onboarding is answered twice with different content ("What does the onboarding process look like?" vs "What is the onboarding process on Outlier?").
- "How much does Outlier pay?" dodges with "Rates vary". There is no range, even though About shows up-to rates.
- 25 questions with no search or jump links.
- **SEO:** The `<title>` is identical to Home's ("Train the Next Generation of AI as a Freelancer").
- Gradient behind the first rows lowers contrast and makes the category look disabled.
- No closing CTA.

### Mobile
Clean. Full-width divider rows with roughly 90px-tall tap targets and good spacing. Best mobile page on the site.

### Adopt
- **Categorised FAQ with operational specifics:** pay day, pay window, payout rails, onboarding duration, employment status, visa policy. This is exactly the anxiety list for expert contributors. Mirror it and go further, with **pay ranges by domain**.
- Divider-row accordion style for long lists, and boxed style for short teaser lists.

### Avoid
Duplicate questions, a catch-all "reviews" category, no search, no exit CTA.

**Scores:** Clarity 4 · Credibility 3 · Conversion design 2 · Visual craft 3 · Mobile 4

---

## 5. Legal template — six pages

`/legal/community-guidelines`, `/legal/cookies-policy`, `/legal/data-processing-addendum`, `/legal/flexible-working-guidelines`, `/legal/privacy-policy`, `/legal/terms-of-use`

**Purpose:** Policy and contractual terms. **Audience:** Contributors (and regulators). **IA position:** Footer-only, as the second column. All desktop-only in the capture.

### Template wireframe
1. Standard header (full nav + Login + orange CTA, so a conversion CTA sits above legal text).
2. Aura gradient behind the top roughly 550px. **The body text starts inside the gradient**, so the first few paragraphs are black on a mid-grey rose/teal (reduced contrast).
3. Centred H1 (54px). "Effective Date:" label in black with the date in light grey.
4. Single reading column about 535px wide (at 960 scale; about 800px real), 16–18px Inter, about 1.5 line-height. Section headings are **underlined H2s at ~24px**, which look like links. Body links in orange, underlined. Bulleted lists with standard discs.
5. Footer.

No table of contents, no sticky section nav, no anchor links, no "last updated / what changed" summary, no print/PDF option, no back-to-top.

### Page-specific notes

| Page | Effective date | Notes |
|---|---|---|
| **Community Guidelines** | May 11, 2026 | Seven sections: Complete Tasks with Integrity; No Harassment; Keep our Community Safe; Respect Confidentiality; Keep Our Systems Secure; Report Concerns Promptly; Permitted Countries. Discloses that guidelines span **"Outlier, Remotasks, HFC"** (all Scale platforms). Strict confidentiality rules (no screenshots, no printing, no discussing projects off-channel). **Permitted Countries** lists sanctioned locations as a bare "Ukraine, Cuba, Iran, North Korea, Sudan, Syria". Listing "Ukraine" without "(Crimea, DNR, LNR regions)" is likely inaccurate and alienating. Security contact security@tryoutlier.com. |
| **Cookies Policy** | May 15, 2023 | **A raw CMS shortcode `[cookie-preferences]` is rendered as visible text** where the preferences widget should be. "Change your preferences in your Cookie Preferences" has no link. The browser list still includes **Internet Explorer**. Names Google Analytics and HubSpot. `<title>` typo "ussage". |
| **Data Processing Addendum** | May 15, 2023 | A long contract (about 57KB of text) between **"Smart Ecosystem, Inc."** and the contributor as *processor*. Bullet-styled "Definitions" heading. Numbered clauses (10.1, 10.2…) as plain paragraphs. No ToC. |
| **Flexible Working Guidelines** | Jul 15, 2026 | Explains location verification via government ID and "Primary Location", relocation, and a VPN ban. Then a **2-column bordered table of ~115 permitted countries** (filled column-first A→J then J→V, which breaks row-wise scanning). It contradicts the "50 / 52 countries" marketing stats. |
| **Privacy Policy** | Mar 13, 2026 | Twelve numbered sections. Identifies the controller as **Scale AI, Inc. and affiliates incl. Smart Ecosystem, Inc. dba Outlier AI**. |
| **Terms of Use** | May 11, 2026 | About 61KB. Fourteen sections incl. Independent Contractor Agreement, Work Product, Arbitration Agreement and SMS consent. Covers outlier.ai, remotasks.com and platform.hfc.scale.com. |

### Issues
- Legal entity naming drifts: the footer says "Smart Ecosystems", the legal pages say "Smart Ecosystem, Inc.", and the policies say "Scale". Effective dates span 2023–2026 with no change log.
- Underlined H2s are mistaken for links. There is no navigation aid on 60KB documents.
- The leaked shortcode and IE link signal neglected maintenance on exactly the page a privacy-conscious expert checks.

### Adopt
- A **plain-language "Flexible Working Guidelines" page** that combines location rules with a permitted-countries table. Do it as a searchable list or a country picker ("Can I work from ___?").
- Effective date shown prominently under the H1.

### Avoid
Gradient behind body copy, no ToC, underlined headings, unrendered shortcodes, marketing CTA dominance over legal text.

**Scores (template):** Clarity 3 · Credibility 2 · Conversion design n/a (2) · Visual craft 3 · Mobile n/a (not captured)

---

## 6. Site-level synthesis

### 6.1 Observed IA / sitemap

```
outlier.ai
├── /                        Home  (hamburger-only header on desktop)
├── /about-us                About Us
├── /meet-our-experts        Our Experts (nav label ≠ slug)
├── /faq                     FAQs
├── [Login]                  → off-site app
├── [View Opportunities]     → off-site app / signup (primary conversion)
└── /legal/
    ├── terms-of-use
    ├── privacy-policy
    ├── community-guidelines
    ├── cookies-policy
    ├── flexible-working-guidelines
    └── data-processing-addendum
Footer: Home · About Us · Our Experts · FAQs | 6 legal links | "powered by Scale AI" (external)
```

Depth is 1. There are no domain or discipline landing pages, no public job listings, no blog/resources, no referral page, no contact page and no customer/enterprise path. All discovery happens behind the signup wall.

### 6.2 Design-system summary

| Token | Value |
|---|---|
| Font | **Inter** only (cookie UI uses system sans) |
| Type scale | 54 / 40 / 36 / 28 / 24 / **20 (default body-large)** / 16 / 13 (eyebrow, caps, +tracking) |
| Weights | 600 headings · 500 UI · 400 body |
| Tracking | -0.1px body, -0.5 to -1px display |
| Text | #000 primary · #333/#444 body · #707A75 muted · #777 meta |
| Accent | **#F7803C** orange (CTA fill, checkbox, focus frames) · #BA561D / #CF6325 eyebrow orange |
| Gradients | Hero aura (dusty rose #9A7275-ish → slate teal #5F8590-ish, blurred and grainy) · CTA/proof cards: cyan **#63DDFF** → pink **#F7C7C8** · form frame: cyan → peach border |
| Surfaces | White canvas; cards #F5F5F5 → white vertical gradient; footer white → #EEE |
| Radius | 12px cards/inputs · 120px pills · 100% avatars and arrow buttons |
| Elevation | Effectively none (borders over shadows) |
| Buttons | Primary: orange pill, black 16–20px/600 label, padding 12×20 → 20×54. Secondary: white pill with 1px black outline. Carousel arrows: 40–48px grey (#EEE) circles |
| Section pattern | Orange caps eyebrow → centred 40px H2 → optional grey subhead → component |
| Illustration | Black monoline doodles (desk, cash, globe, stars, flowers, jug) + candid photo portraits + video; Scale 3D renders on About |
| Motion | Marquees (photos, text, jobs), carousels, scroll-reveal, accordions |
| Theme | Light only |

### 6.3 Ten best patterns (to adopt or adapt)
1. **Task-preview mock with Why/How caption.** Show a stylised UI of the real task (checklist with pass/pending states) plus a two-line rationale. It explains the job better than any copy.
2. **Faces + numbers marquee.** Real expert portraits (name, discipline, country) interleaved with stat tiles in one staggered ribbon.
3. **Colour-coded persona footers** on photo cards. A cheap, ownable visual system.
4. **Onboarding step 1 previewed in-page** (legal-name/ID helper text, 4 labelled steps). This sets expectations about ID and phone verification before signup. Make ours an honest static stepper rather than a fake form.
5. **Third-party rating card leading a review carousel** (Trustpilot score, count, logo).
6. **Eyebrow → H2 → sub section rhythm** with one accent colour. Simple and highly scannable.
7. **Operationally specific FAQ:** pay day, pay window, payout rails, onboarding duration, contractor status, visa policy.
8. **Dotted world map with three headline stats** for the global-network story.
9. **Pay-rate job cards** ("Up to $X/hr • Remote" with a discipline icon) on brand pages, which bridge story to opportunity.
10. **Persistent primary CTA** in the header on every page (orange pill) plus a gradient closing CTA card. Consistent single conversion goal.

### 6.4 Ten worst problems (to avoid)
1. **Inconsistent proof numbers:** $500M vs $600M paid; 50 vs 52 vs ~115 countries; 700K vs 900K vs "millions". This is the biggest credibility leak.
2. **Duplicated section heading bug:** "Outlier experts growing their careers in tech and AI" on Testimonials, How-to-apply and FAQ (Home and About).
3. **Content gated behind scroll-reveal animation.** The About desktop render was almost blank, with no reduced-motion or no-JS fallback.
4. **Leaked CMS shortcode `[cookie-preferences]`** and stale content (Internet Explorer, 2023 dates) on legal pages.
5. **Carousel overuse:** core content (tasks, steps, values, commitments, stories) hidden behind arrows; 5+ carousels on About; a single-item carousel on Experts.
6. **Text and job marquees:** moving paragraphs and cards clipped mid-word; a WCAG 2.2.2 issue.
7. **False affordance / dark pattern:** a realistic faux signup form with a **pre-checked SMS consent** box.
8. **Dead-end pages:** Meet Our Experts and FAQ have no in-body CTA. About has no hero or closing CTA.
9. **Message contradictions:** "No AI experience needed / college graduates" vs "associate degree required, selective, deep expertise". Low "$15/hr" job cards beside a PhD-focused pitch. A pay FAQ that answers nothing.
10. **Inconsistent chrome and contrast:** hamburger-only header on Home vs full nav elsewhere; gradient aura bleeding behind FAQ rows and legal body text; sub-AA orange eyebrows; underlined legal headings that read as links; duplicate `<title>` on Home and FAQ.

### 6.5 Overall scores (1–5)

| Dimension | Score | Rationale |
|---|---|---|
| Clarity | **3.5** | The value proposition and "what you'll do" are very clear. The IA is thin and pay is vague. |
| Credibility | **3** | Strong ingredients (Scale AI, Trustpilot, real faces, weekly-pay specifics) undercut by number drift, render bugs and a leaked shortcode. |
| Conversion design | **3** | Single clear CTA, faux form and step preview work. Dead-end proof pages and carousel-hidden steps don't. |
| Visual craft | **3.5** | A cohesive, modern Inter/orange/aura system with good doodles. Uneven execution (letterboxed video, three image styles, clipped tickers). |
| Mobile | **3** | Readable and tap-friendly, but 2-col cards at 375px, clipped marquees, a huge cookie sheet and no sticky CTA. |
| **Overall** | **3.2 / 5** | A polished template with the best "show the work" device in the set, let down by QA and consistency. |

### 6.6 Implications for our build
- Own a **single verified stats source** (a CMS singleton) and render every proof number from it.
- Steal the **task-preview + Why/How** idea and go deeper: one interactive example per domain (e.g. a rubric item for medicine, a failing test case for code).
- Replace carousels with **static grids or steppers on desktop**. Use swipe only on mobile, with visible counts.
- Publish **pay ranges by domain** and a **"Can I work from ___?"** country checker. These are Outlier's two biggest unanswered questions.
- Every page ends with a **contextual CTA**. Add a **sticky mobile apply bar**.
- Write a reveal-animation policy: content must be visible by default, and motion is only an enhancement that respects `prefers-reduced-motion`.
