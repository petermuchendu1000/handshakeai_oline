# Handshake AI — UX/UI Teardown

Scope: the Handshake AI program pages on joinhandshake.com/ai/ (fellowship landing, opportunities index plus the opportunity detail template, fellow stories, FAQ, referral invite, enterprise, data partnerships with its license, referral and gallery sub-pages).
Evidence: every desktop slice of the 18 assigned page captures and all 12 mobile slices of `/ai/`, plus raw page text in `competitor_research/raw/handshake/` and computed styles in `design_tokens/computed_styles.json`.
Capture caveats: `/ai/data-partnerships/license/` returned "upstream request failed" (blank capture), so it is described from page text only. `/ai/datagallery/` is a password wall. Only `/ai/` has mobile captures.

---

## 0. Context in one paragraph

Handshake is a 10-year-old campus-recruiting network that has bolted an AI-data business on top of itself. The `/ai/` section has three different jobs:

1. **Supply side (the "Fellowship")**: recruits students, PhDs and professionals to do RLHF and evaluation work. This includes the landing page, opportunities, the opportunity template, stories, FAQ and the referral invite.
2. **Demand side**: an "Enterprise" agent and model-training offering. This is a visually separate microsite.
3. **Data acquisition**: Handshake buys company operational data and pays out "$100K to $4M+". This has its own page plus license and referral funnels.

The fellowship pages share one coherent system: a cyan-to-white gradient, Noi Grotesk type, glassy 3D icons, and a dark-teal footer with a giant lime wordmark. Enterprise is a completely different brand: grey-mauve, Helvetica, orange, monospace and pixel icons. The data-partnership pages sit in between. Most of the credibility problems come from claims that conflict across these three silos.

---

## 1. `/ai/` — Handshake AI Fellowship landing (desktop + mobile)

**Purpose / audience / IA position**
- Top-of-funnel acquisition page for the Fellowship. It is the "Handshake AI" item in the global Handshake nav.
- Audience: US-based students, grad students, PhDs and working professionals. The positioning is "no AI experience required".
- It is the parent of opportunities, FAQ and stories. The footer "Handshake AI" column links to it as "Fellowship Program".

**Wireframe (top to bottom)**
1. **Global header** (transparent over the gradient)
   - Left: Handshake wordmark in italic condensed display type.
   - Centre: 6 text links (Employers / Job seekers / Career centers / AI Skills Studio / Handshake AI / Research). The current section is not highlighted.
   - Right: "Log in" (outline) and "Sign up" (solid near-black), both 8px radius.
2. **Hero**: centred, single column, on a cyan (#7AF3FF to white) vertical gradient.
   - Pill "proof chip" above the H1: two cyan dots with "$100M payouts made · 750k+ fellows". It has a thin gradient border (cyan to lime).
   - H1 "Get paid to advance AI" (72px, Noi Grotesk Regular, tight negative tracking).
   - Two-line subhead: "...train and improve cutting edge AI — no AI experience required".
   - One CTA: "Sign up now" (black, 16px radius).
   - No imagery in the hero.
3. **Trending opportunities**: left-aligned H3, then a 4-column by 2-row card grid at 1440 (it is a marquee/carousel in the DOM; the raw text repeats the list three times).
   - Each card holds the role title (16–20px), "Up to $X/hr" in 60% grey, degree chips as a dotted list ("Bachelor's · Master's · Ph.Ds · Postdocs") bottom-left, and an outline "Apply" button bottom-right.
   - The 8th cell is a ghost card "View all opportunities →".
   - Hover state: light grey fill (visible on "Game Developer/Designer").
4. **Benefits**: small boxed eyebrow label "Benefits", centred H1 "What you can expect", then 3 equal cards with 24px radius and a faint top gradient.
   - Each card has a glassy 3D cyan/green icon (map pin, cash stack, laptop), a title and a one-line body: Work from anywhere / Earn competitive pay / Gain experience in AI.
5. **Eligibility fine print**: about 11px centred grey text covering US-only, F-1 CPT/OPT and "STEM OPT not supported", with a blue "See our Help Center" link.
6. **University logo wall**: "Join a community of 750k+ students, professionals, and experts from top institutions", then 5 monochrome university logos (Cornell, Brown, Northwestern, Michigan State, CMU).
7. **Testimonial carousel**: full-bleed horizontal scroller of large-quote cards (light grey #F8F8F8, 24px radius, quote at about 24px, avatar and "Brian K. / PhD, Music" at the bottom). The 4th card is cropped at the right edge to signal scroll. Desktop has no visible arrows.
8. **How it works**: two columns.
   - Left: a huge iridescent 3D "sparkle" (4-point star) bleeding off the left edge.
   - Right: eyebrow "The process", H2, then a vertical timeline (cyan dots on a 1px grey rail) with 5 numbered steps: Apply & verify (with "Start now →" text link), Get matched, Training, Contribute, Get paid.
   - The step text is light grey and the steps have no descriptions.
9. **FAQ teaser**: 4 accordion rows (white pill cards, 1px border, black circular "+" toggles), then the outline button "Discover more FAQs".
10. **Closing CTA**: overlapping avatar stack (5 diverse headshots on coloured circles), H2 "Join a community of 750k+ shaping the future of AI", subline, and "Sign up now". The cyan gradient returns at the bottom to frame the footer.
11. **Footer**: dark teal (#052326), top corners rounded 24px, so it reads as a sheet sliding up.
    - Left: "The career network for the AI economy" and app-store badges.
    - Right: 4 link columns (Students / Employers / Company / Handshake AI / Career centers / Support).
    - A full-width lime (#D3FB52) italic "Handshake" wordmark fills the bottom third.
    - Legal row and social icons.

**Components**: global nav, proof chip, opportunity cards with inline Apply, benefit cards with 3D icons, fine-print block, logo wall, quote carousel, numbered vertical timeline, accordion, avatar-stack CTA, mega-footer with wordmark.

**Visual design**
- Type: Noi Grotesk Regular is used for nearly everything, with Medium used sparingly.
  - Weight 400 dominates (177 of 193 nodes), which gives the page a calm, editorial, almost "Apple-lite" voice.
  - Scale: 72 / 56 / 40 / 32 / 28 / 24 / 20 / 16 / 14 / 12.
  - Body is 16px/22px with -0.24 to -0.32px tracking.
- Colour:
  - Ink #14151C, with secondary text at 60% alpha.
  - Surfaces are #FFF and #F8F8F8.
  - Accent cyan #7AF3FF / #00D3D8 for dots, chips and gradients; lime #D3FB52 for brand and the mobile CTA; footer #052326.
- Radii: 8 (buttons), 16 (CTA), 24 (cards), 100% (avatars and toggles).
- Shadows: almost none; separation comes from borders and fills.
- Density is airy. Sections sit about 120–160px apart.
- Imagery: glassy, grainy 3D renders in a cyan-to-lime palette, plus real (non-stock-looking) headshots in the testimonials.
- Motion: marquee rows and a carousel. The sparkle likely parallaxes.

**Copy & CTA hierarchy**
- Primary: "Sign up now", used three times (hero, closing CTA, and the timeline "Start now"). It leads to Handshake signup.
- Secondary: per-card "Apply" goes to the opportunity detail page; "View all opportunities" goes to `/ai/opportunities/`; "Discover more FAQs" goes to `/ai/faq/`.
- Header "Sign up" duplicates the primary CTA.
- Trust and proof: $100M paid out, 750k+ fellows, university logos, named PhD testimonials, and the Handshake parent brand.

**Mobile (from 12 slices)**
- Header becomes a floating white rounded "pill" bar with the lime "H" app-icon logo, Log in, Sign up and a hamburger.
- The proof chip stays on one line. The H1 wraps to 2 lines at about 48px.
- The hero CTA becomes a **full-width lime button**, a different colour from desktop's black.
- Trending opportunities becomes a single-card swipe carousel with dot pagination and a full-width black "View all".
- Benefit cards stack. Eligibility text becomes 16px body, which is much more readable than on desktop.
- The logo wall shows only 2 logos per row (marquee).
- Testimonials become one card at a time with prev/next square arrow buttons.
- How it works stacks, with the sparkle moved beside the heading.
- FAQ accordions go full-width and "Discover more FAQs" becomes a full-width outline button.
- The footer turns into accordion sections (Students / Handshake AI / Employers / ...), followed by the lime wordmark, badges and socials.
- Tap targets are generous and nothing overflows. This is a good mobile adaptation.

**Issues**
- The meta description claims "Earn up to $100/hr" while the cards on the same page say up to $125/hr. The fellow-stories meta says "20K+ scholars" while the page says 750k+.
- There are two H1s ("Get paid to advance AI" and "What you can expect").
- Eligibility, the single most important disqualifier (US-only, no STEM OPT), is in roughly 11px grey text below the fold on desktop.
- Timeline steps are grey-on-white with no explanatory copy, so step 2, "Get matched", hides the real uncertainty about waitlists.
- Testimonials have no video, no dates and no project or earnings detail. They are generic sentiment.
- Desktop and mobile primary CTAs use different colours (black vs lime), so the brand accent is not systematised.
- Rates are shown only as "Up to", with no floor or typical value.

**Adopt**
- The proof chip above the H1: two hard numbers in a pill, before the headline.
- Opportunity cards with inline rate and Apply directly in the hero fold, which turns the landing page into a job board teaser.
- The "View all" card occupying a grid cell instead of a separate link.
- Footer sheet with rounded top corners and the giant wordmark, which gives a memorable brand close.
- Mobile: full-width CTAs and a single-card swipe for roles.

**Avoid**
- "Up to" ceilings without ranges.
- Burying eligibility in fine print.
- Mismatched meta claims.
- Process steps with no detail.

**Scores**: Clarity 4 · Credibility 3 · Conversion 4 · Visual craft 4 · Mobile 4

---

## 2. `/ai/opportunities/` — Opportunities index

**Purpose**: browsable list of all open fellowship roles (14 pages of 16).
- Audience: fellowship candidates with a domain in mind.
- IA: child of `/ai/`; footer link "Opportunities".

**Wireframe**
1. Global header (as on `/ai/`).
2. **Hero split**:
   - Left: H1 "Open projects to advance your AI skills" (72px, 2 lines).
   - Right: the small 3D sparkle pair and two big stat blocks, "$100M Payouts made" and "750k+ Fellows" (40px number over a grey label).
3. **Filter bar**: left, a search input with a lime square search button; right, "Degree" and "Domain" dropdowns plus a sort icon button.
   - Sort options from the DOM: "Trending 🔥 / Highest pay 💸 / Recently Added 🆕".
   - Domain list has about 30 entries.
4. **Card grid**: 4 columns by 4 rows, the same card component as the landing page (title, "Up to $80/hr", degree list, outline Apply).
5. **Pagination**: "‹ Previous · 1 2 3 … 14 · Next ›" with the current page shown as a black filled square.
6. **Cross-sell band**: rounded photo (two smiling students over a notebook) on the left; on the right, eyebrow "Explore testimonials", H2 "Want to learn more?", "Hear from people just like you.", and the button "Browse Stories".
7. Footer.

**Components**: search, two filter dropdowns, sort menu, card grid, numbered pagination, image+CTA split band.

**Visual**: same tokens; 16/14px text dominates. Radii are mostly 8px and 4px chips. The lime colour appears only on the search button.

**CTA hierarchy**
- Per-card "Apply" goes to the detail page; there is no global sign-up CTA above the fold except the header.
- "Browse Stories" is secondary.

**Issues**
- Cards show no domain, no project type, no hours, no "remote/US-only" or OPT eligibility, and no posting date. Nearly every card reads "Up to $80/hr · Bachelor's · Master's · Ph.Ds · Postdocs", so the grid is monotonous and hard to scan.
- No result count and no active-filter chips.
- Typo in the domain filter: "Philosopy".
- Emoji in sort labels is off-tone next to the restrained type.
- Pagination instead of "load more" on a 220-item list, with no URL-visible filters (can't confirm).
- The duplicated stats ($100M / 750k) repeat landing-page proof but add nothing role-specific.

**Adopt**: search plus 2 facets plus sort in one bar; the lime "search" affordance as the only accent; a cross-sell band to testimonials at the end of the list.

**Avoid**: undifferentiated cards. Add domain tag, time commitment, location and "new" badges to the card.

**Scores**: Clarity 3 · Credibility 3 · Conversion 3 · Visual craft 4 · Mobile n/a (not captured)

---

## 3. `/ai/opportunities/<slug>/` — Opportunity detail template

Samples viewed: 2D Design Expert, CAD Tool Specialist, Digital Illustrator, FP&A Analyst, Learning & Development Expert (renders as "Education Professional"), Music Expert (Master's), Private Detectives & Investigators, and Retail Marketing Manager.

**Purpose**: the job description and conversion page for a single role. This is the SEO landing target with about 220 slugs, including country variants (_india, _canada, _mexico, _germany).

**Wireframe**
1. Global header. On 2D Design Expert the compact pill header with a hamburger rendered at desktop width, so two header variants are live.
2. **Title block** in a centred about 615px column offset left:
   - H1 in **ALL-CAPS condensed grotesk** (a different display face from the rest of the site, roughly 60px), e.g. "PRIVATE DETECTIVES AND INVESTIGATORS – AI TRAINER (CONTRACT)" wrapping to 3 lines.
   - Below it, a small black "Sign up now" pill, then a full-width hairline divider.
3. **Two-column body**:
   - **Left rail (about 140px)**: icon + label meta list, covering pay ("Up to $125/hr / Depending on the project"), degrees, Remote, "Part-time / Flexible hours", "OPT/CPT Eligible", and sometimes "4+ Years of experience". Icons are 16px line icons. It is **not sticky**.
   - **Main column**:
     - 16:9 rounded video thumbnail "About Handshake AI" (a presenter in a home office, large white overlay title, white circular play button). It is the same video on every role.
     - Then the long-form JD: bold labels "Overview", "Details" (bullets), "Qualifications" (nested bullets of tools or roles).
4. **Work authorization information**: an H3 and a paragraph about F-1, CPT/OPT and STEM OPT, with a blue Help Center link.
5. **The application process**: 4 small grey tiles with tiny icons, connected by arrows: Sign up and create an account → Verify your identity → Join and onboard into relevant projects → Start working and earning.
6. Full-width black "Sign up now" button (column width).
7. Footer.

**Components**: condensed display H1, meta rail with icons, video poster, rich-text JD, process tiles, block CTA.

**Visual**: JD body is 13–14px grey (60% ink) in a narrow column, so it reads small at 1440. The display H1 is striking but stylistically alien to the rest of the system, which never uses all-caps elsewhere. There is lots of dead whitespace in the left rail below the meta.

**CTA hierarchy**: "Sign up now" at the top and bottom, both going to generic Handshake signup, not a role-specific application. The cards elsewhere say "Apply" but the detail page says "Sign up". There is no secondary CTA such as "Ask a question" or "See similar roles".

**Issues observed across samples**
- **Broken media**: on 2D Design Expert the video renders as an empty box with a stray play icon.
- **Empty field**: on "Education Professional" the degree row shows an icon with no text.
- **Slug/title mismatch**: `learning_development_expert` renders "Education Professional", and its qualifications list "Archivists" among teacher roles (copy-paste residue).
- **Duplicate content**: Digital Illustrator's overview and qualifications are word-for-word the same as 2D Design Expert (GIMP, Inkscape, Krita, LibreSprite).
- **Inconsistent requirements phrasing**: "1+ year of work experience" vs "1+ years of full-time work experience" vs "Minimum **5 years**" vs "At least 4 years".
- **Inconsistent hours**: some pages say "no minimum commitment", others "most average 5–20 hrs".
- The same generic video on every role means no role-specific proof: no sample task, no reviewer, no project example.
- Pay is "Up to" only, with no description of what drives the rate.
- No posted date, no closing status and no "positions open" signal, so a candidate cannot tell if a role is live.
- The meta rail isn't sticky and the CTA isn't sticky, so on long JDs (Private Detectives) the user scrolls past both.
- On the hamburger-header variant, the process arrows render as down arrows while the tiles stay in a row, which is a responsive glitch.

**Adopt**
- The icon meta rail (pay, education, location, schedule, visa) as a scannable key-facts block.
- The 4-step "application process" strip on every JD.
- Explicit work-authorization block on the JD itself.

**Avoid**
- All-caps condensed H1 for long titles (3-line wraps).
- The generic video.
- "Sign up" vs "Apply" vocabulary drift.
- Templated copy without QA.

**Scores**: Clarity 3 · Credibility 2 · Conversion 3 · Visual craft 3 · Mobile n/a

---

## 4. `/ai/fellow-stories/` — Fellow stories

**Purpose**: social proof hub of video testimonials. It is linked from the opportunities index ("Browse Stories"); there is no top-nav entry.

**Wireframe**
1. Global header.
2. Centred H1 "Real stories from real fellows" (72px, 2 lines) and a subhead.
3. **Filter pills**: All (cyan filled) / Masters / PhDs / Professionals.
4. **Video card grid**: 3 columns by 2 rows of tall portrait cards (about 300×320, 24px radius).
   - Each has a full-bleed headshot or video still and a play button top-left (black square, or white square on the "quote" variants).
   - The bottom has a name and credential in white over a dark gradient.
   - Every third card swaps the name for a pull-quote in large white text.
   - Pagination 1 / 2 / 3.
5. **Expertise band**: eyebrow "Our expertise", then a giant centred statement "Join 750K+ students, experts, and professionals shaping the future of AI." (about 72px). Floating coloured-dot domain tags (Medicine, Biology, Engineering, Humanities; the DOM has 16) drift around the text. Then "Sign up now".
6. **Fellowship news**: eyebrow "Latest", H2, then 3 blog cards (image top; title; "5 min read"; "Read more →").
   - Card images: a gradient "Handshake AI" title card, a "WHY I JOINED HANDSHAKE" typographic card, and a real group photo.
7. **Cross-sell band**: the same photo split as the opportunities page: "Explore opportunities / Start shaping the future of AI / See job opportunities".
8. Footer.

**Visual**: the most human page in the set. Real, unpolished webcam stills read as authentic (one is a dim, low-res selfie). The quote-on-photo variant gives rhythm. The floating domain tags add light motion.

**Issues**
- Portrait photos vary wildly in quality and lighting. One is visibly a low-light webcam grab, which hurts polish even if it helps authenticity.
- Quote cards hide the speaker's name and credential.
- No transcript or captions indicated on the videos (accessibility).
- Filters don't include domain, which is what candidates actually care about.
- No outcome data in stories (earnings, hours, projects).
- The meta description says "20K+ scholars"; the page says 750K+.

**Adopt**
- Segment filter pills on testimonials.
- Alternating "face card" and "quote card" rhythm.
- The giant statement with floating domain tags as a breadth-of-expertise visual.
- Blog cards as a "Fellowship news" freshness signal.

**Avoid**: unedited low-quality stills; anonymous quote cards.

**Scores**: Clarity 4 · Credibility 4 · Conversion 3 · Visual craft 4 · Mobile n/a

---

## 5. `/ai/faq/` — FAQ

**Purpose**: full support FAQ for candidates and fellows (about 45 questions). It is linked from the "Discover more FAQs" buttons.

**Wireframe**
1. Global header.
2. Centred H1 "Frequently Asked Questions" (72px).
3. **Tool row**: left, a search input with a lime search button; right, a "Jump to section" dropdown. Both are about 220px wide on an about 770px content column.
4. **Six sections**, each with an H3 left-aligned over a stack of accordion cards (white, 1px border, 16px radius, about 64px tall, black circular "+"):
   - Getting started with Handshake AI (8)
   - Being an AI trainer (7)
   - How to apply and what to expect (11)
   - After you apply (7)
   - Support and next steps (8)
   - Handshake AI referrals (3)
5. **Closing split band**: a rounded photo (two people at a laptop, teal sweater) on the left; on the right, eyebrow "Get started", H2 "Join a thriving community", a paragraph and "Apply now".
6. Footer.

**Components**: FAQ search with an empty state ("No results found / We couldn't find any item that matches your search"), section jump select, grouped accordions, image CTA band.

**Strengths**: good candid coverage, e.g. "I applied a while ago and haven't been staffed — what now?", "What happens if someone violates fraud guidelines?" and "How can I confirm my application went through?". The questions read as real support tickets.

**Issues**
- The FAQ content is not in the server-rendered text; questions and answers load client-side. That is bad for SEO and AI-answer engines, and there is no FAQPage schema evidence.
- It is a very long page of identical rows with no visual anchors, and the "Jump to section" dropdown is the only wayfinding. There is no sticky sidebar TOC.
- All answers start collapsed, with no "expand all".
- The closing CTA says "Apply now", the rest of the site says "Sign up now", and the cards say "Apply".
- The "Join a thriving community" copy promises mentors and a network, which the rest of the site doesn't substantiate.

**Adopt**
- Search plus jump-to-section above grouped accordions.
- Ticket-derived "what now?" questions.
- A dedicated referrals section.

**Avoid**: client-only FAQ rendering; no sticky TOC on a 45-item page.

**Scores**: Clarity 4 · Credibility 4 · Conversion 3 · Visual craft 3 · Mobile n/a

---

## 6. `/ai/referral/` — Referral invite landing (candidate)

**Purpose**: the destination for referral links that fellows share ("You've been invited to join the Handshake AI Program" in the title). It is effectively a re-skinned copy of `/ai/`.

**Wireframe**
1. Header.
2. Hero:
   - Chip "Join the program".
   - H1 "Get paid for remote AI work" (72px).
   - CTA "**Accept invite**".
   - It drops the subhead and the stats chip.
3. Benefits ("What you can expect", 3 cards).
4. Eligibility fine print.
5. University logos.
6. Trending opportunities (4×2 grid with a View all cell).
7. How it works (sparkle + timeline).
8. **Testimonials**, now with an eyebrow and H2 "Hear from current fellows".
9. FAQs: 6 different, more anxious questions ("Is personal information I share in the application secure?", "How long will it take for me to hear back?").
10. Avatar-stack CTA "Sign up today".
11. Footer.

**Notes**
- The "Accept invite" verb is a smart framing for referred traffic, and reordering the FAQ to security and timeline questions fits a cold referral.
- But there is **no personalisation**: no referrer name, no "Maria invited you", no referral-bonus mention.
- The CTA wording changes again ("Accept invite", "Start now", "Sign up today").

**Adopt**: a dedicated invite variant with an "Accept invite" CTA and FAQs tuned to trust objections.
**Avoid**: generic invite pages with no referrer identity.

**Scores**: Clarity 4 · Credibility 3 · Conversion 4 · Visual craft 4 · Mobile n/a

---

## 7. `/ai/enterprise/` — Handshake AI Enterprise

**Purpose**: B2B pitch for building, evaluating and training agents and custom models ("sovereign AI").
- Audience: enterprise AI and operations leaders.
- IA: an **isolated microsite**. It has its own header (no global Handshake nav; only "Research" and "Benchmarks" in a dark pill), its own footer, and its own logotype "Handshake AI Enterprise".

**Wireframe**
1. **Hero**:
   - Flat mauve-grey (#A19494) block.
   - Bottom-left: a giant white H1 "Own your own intelligence" (110px Helvetica Neue, 2 lines).
   - Bottom-right: a 3-line value prop and a black square monospace CTA "TALK TO OUR TEAM".
   - Header CTA is the same.
2. **Feature tabs**: left, H2 "Handshake accelerates your sovereign AI journey" and 3 vertical tab rows (Accelerate deployment / Improve agent performance and cost [active, orange arrow, description, "Explore Benchmarks →" mono link] / Train your own models). Right, a dotted-grid line-chart illustration showing a "hill-climb" with an orange point.
3. **Stats**: three huge orange monospace numerals: "8/8", "30M+", "200+".
   - The captions ("largest frontier labs train with Handshake AI datasets" etc.) and the H2 "We train the leading frontier LLMs…" were **not rendered** in the capture, likely a scroll-triggered reveal. The numbers floated context-free over large white gaps.
4. **Problems we solve**: mono eyebrow, H2 "Delivering growth and efficiency in core operations", then 3 grey case cards. Each has an orange pixel-art icon, a mono category label (AGENT BUILD / AGENT PERFORMANCE / MODEL OPTIMIZATION), a title and a result. Examples: "reduced time … by 78%, hillclimbed agents from 60% to over 95%"; "saved over 90% in inference costs".
5. **Differentiator row**: 4 cards with an orange header bar and a black body: Proven at the frontier / On-demand experts / Research engine (ICLR, NeurIPS, COLM) / Enterprise track record (70% of Fortune 100). Then "LEARN MORE".
6. **Logo marquee**: "Brought to you by Handshake / The careers network trusted by 1M+ employers", with greyscale UBS, Toyota, Bank of America, JPMorgan Chase, J&J and Amazon. These are employer customers of the recruiting product, not AI customers.
7. **Lead form** on a dark panel: H2 "Book a scoping session" (64px) on the left; on the right, mono-placeholder fields (first, last, email, company), a select "Where are you on your agentic journey?" (Just exploring / Evaluating vendors / Piloting agents / Scaling in production), a textarea "What are you trying to automate?" and a grey "SUBMIT".
8. Minimal black footer.

**Visual**: an "AI-lab brutalist" aesthetic. It uses Helvetica Neue, Geist Mono, Geist Pixel and DM Mono, with orange #F94F00 as the only accent, square corners and pixel icons. It is well executed in isolation but shares nothing with the fellowship design system.

**Issues**
- **Claims conflict**: "30M+ experts in our network" vs "750k+ fellows" on `/ai/`; "70% of the Fortune 100" here vs "97% of the Fortune 500" on data-partnerships. Case studies are anonymous.
- The logo wall borrows recruiting customers to imply AI credibility, which is misleading-adjacent.
- Stats without visible captions at load (reveal animation) look like decoration.
- The mauve hero is a low-contrast, muddy colour against the white H1. The contrast is borderline at smaller sizes.
- The submit button is grey (looks disabled), and the dark form has low-contrast placeholder-as-label inputs (accessibility).
- Large empty white bands between sections make the page feel unfinished.

**Adopt**
- Tabbed capability list paired with a diagram.
- Quantified mini case cards (before→after %).
- A qualifying select in the form ("where are you on your journey") to route leads.

**Avoid**
- Placeholder-only labels.
- Borrowed logos.
- Unreconciled scale claims.
- Scroll-reveal that hides captions.

**Scores**: Clarity 3 · Credibility 2 · Conversion 3 · Visual craft 4 · Mobile n/a

---

## 8. `/ai/data-partnerships/` — Company data licensing

**Purpose**: persuade companies (owners and operators) to sell de-identified operational data, and get them into the intake form.
- IA: under `/ai/` but not in the main nav. It uses the **compact pill header** (lime "H" logo, Log in, Sign up, hamburger) even at desktop width, and the accordion (mobile-style) footer.

**Wireframe**
1. Pill header.
2. **Hero**: centred on the cyan gradient.
   - Chip "Earn up to $4M+".
   - H1 "Your company data may be worth millions".
   - Two-line explanation.
   - Two CTAs: "Get started" (black) and "Refer a company" (outline).
3. **How it works**: H2 (the 3D sparkle icon **overlaps and obscures the heading text**, "H[icon]t works"), an intro line ("Partnerships can range from $100K to $4M+"), then a 3-step timeline (Scope / Preparation / Confidential delivery) with real descriptions.
4. **Why work with Handshake AI**: 3 cards with 3D icons (lock, cursor, shield-check): A decade of institutional trust (97% Fortune 500, 92% US universities) / Direct access at the ready / We handle everything.
5. **Payout estimator** (card about 400px wide):
   - "Estimated payout range: $383,083 – $896,969" in large type, rendered with odd spaces around the commas ("$383 , 083").
   - Sliders: Number of employees (100), Years of operation (10).
   - Country segmented control: USA / Canada / Europe / Other.
   - Black "Get started".
   - Below it, a fine-print disclaimer that it is not an offer.
6. **The process**: two cards with lime numbered circles ("1 Submit the form" with an inline "intake form" link; "2 Chat with a member of our team").
7. **FAQs**: 6 accordions on value, pricing, payment terms, who sees the data, publicity and timeline.
8. **Closing CTA**: "The future of AI starts with real experience" and "Partner with us".
9. Two paragraphs of legal de-identification disclaimer in tiny grey text.
10. Footer (accordion style at desktop).

**Strengths**
- **The interactive payout estimator** is the single most persuasive device in the entire Handshake AI set. It turns an abstract offer into a personal number in two slider moves.
- The data-handling steps are concrete.
- The legal disclaimers are honest about residual re-identification risk.

**Issues**
- The sparkle icon collides with the "How it works" H2 (layout bug).
- Number formatting bug in the estimator.
- Mobile-pattern header and footer on desktop make the page feel off-brand and unfinished next to `/ai/`.
- Claims vary: "$4M+" (chip) vs "$100K to $4M" (license page); "$250M paid out to partners" (license/referral) vs "$100M payouts made" (fellowship); "1K+ partner companies" with no logos or case studies.
- The estimator's precision ($383,083) implies false exactness from 3 inputs.
- There are no examples of the data types bought on this page; they appear only on the license page.

**Adopt**
- An estimator with sliders and a segmented control, immediate output and an honest disclaimer.
- A paired primary and "refer" CTA in the hero.
- Numbered process cards with lime index circles.

**Avoid**: false-precision outputs; inconsistent payout totals across sibling pages; overlapping decorative icons.

**Scores**: Clarity 4 · Credibility 3 · Conversion 4 · Visual craft 3 · Mobile n/a

---

## 9. `/ai/data-partnerships/license/` — Data license intake (text only; capture failed)

**Purpose**: the "Get started" funnel step.

**Structure from text**
- Title "Get paid for your company data" and "Payouts range from $100K to $4M".
- Stat row: $250M paid out to partners / 1M+ Handshake employers / 1K+ partner companies.
- "What to know" checklist: 20+ FTEs and 3+ years in operation; you decide what's shared; de-identified.
- "Examples of sources we buy" as a tool-logo list: AutoCAD, Dropbox, Figma, Gmail, Google Drive, Outlook, Monday.com, NetSuite, Notion, Paychex, QuickBooks, ServiceTitan, Slack, "+1K more".
- "Estimated payout: —".
- Form "Find out what yours is worth": first and last name, email, phone (optional), company, website (optional), country, then "Continue" (multi-step).
- Disclaimer.
- A site-wide promo banner appears here: "Taro 🤝 Handshake AI: We're hiring software engineers…", which is an irrelevant cross-promo in a B2B funnel.

**Issues**
- The capture returned "upstream request failed", so the page may be intermittently unavailable.
- Listing Gmail, Slack and Outlook as "sources we buy" raises obvious privacy alarm without adjacent reassurance.

**Adopt**: a "sources we accept" logo strip, which makes an abstract ask concrete. Also a multi-step form starting with low-friction fields.

**Scores** (text-based): Clarity 4 · Credibility 3 · Conversion 4 · Visual craft n/a · Mobile n/a

---

## 10. `/ai/data-partnerships/referral/` — Refer a company ($10K)

**Wireframe**
- Pill header.
- **Left-aligned compact layout** on a soft multi-colour mesh gradient (white to cyan to lime):
  - H1 "Refer a company, get $10K" (about 32px, much smaller than the other heroes) and a subline.
  - Divider-ruled 3-column stat row: $250M / 1M+ / 1K+.
  - "What to know" with 3 check-circle bullets.
  - "How it works" with 4 numbered grey-circle steps ("Our team reaches out within 1-2 days"; "Your $10K bonus is paid when their deal closes").
  - A full-width black "Get started".
- The referral form itself (your name and email, referral contact, company, industry, size, years, country, website) is behind the button.
- Accordion footer.

**Assessment**
- This page is clear and honest about payout timing ("paid when their deal closes").
- But it looks like an unstyled internal tool page: tiny H1, no imagery, and the full-viewport-width CTA bar.

**Adopt**: explicit "when you get paid" in the steps, and SLA ("1–2 days").

**Scores**: Clarity 5 · Credibility 3 · Conversion 4 · Visual craft 2 · Mobile n/a

---

## 11. `/ai/datagallery/` — Data Gallery (password wall)

- A centred minimal gate: gradient lime/cyan "H" app icon, "Data Gallery", "Enter the password to continue.", a password field and a black "Enter" (Inter font, not Noi Grotesk).
- It is a private sales-enablement asset (presumably sample datasets for labs).
- It is publicly indexed but empty, which is a dead end for anyone who finds it.
- **Pattern**: a gated sample-data gallery for buyers is worth copying, but put it behind auth on the app domain with a "Request access" path, not a bare password field.
- **Scores**: Clarity 2 · Credibility 3 · Conversion 1 · Visual craft 3 · Mobile n/a

---

## 12. Site-level synthesis

### 12.1 Observed IA / sitemap

```
joinhandshake.com (global nav: Employers · Job seekers · Career centers · AI Skills Studio · Handshake AI · Research)
└── /ai/  Handshake AI Fellowship (landing)
    ├── /ai/opportunities/                 index: search, Degree, Domain, sort, 14 pages
    │   └── /ai/opportunities/<role-slug>/ ~220 JD pages (+ country variants _india/_canada/_mexico/_germany/_eu/_latam)
    ├── /ai/fellow-stories/                video testimonials + fellowship news (blog)
    ├── /ai/faq/                           ~45 Qs in 6 sections, search + jump
    ├── /ai/referral/                      invite variant of landing ("Accept invite")
    ├── /ai/data-partnerships/             B2B data licensing + payout estimator
    │   ├── /license/                      intake form (multi-step)
    │   └── /referral/                     refer-a-company ($10K)
    ├── /ai/datagallery/                   password-gated
    └── /ai/enterprise/                    separate microsite (own header: Research, Benchmarks; own footer)
Footer "Handshake AI" column: Fellowship Program · Opportunities · Legal · Help center
Off-site: Help Center (eligibility), Handshake app signup, /research/ai, /blog/*
```

Wayfinding gaps:
- There is no local sub-nav for the AI section, so FAQ, Stories and Data partnerships are reachable only via in-page buttons.
- Enterprise is not cross-linked from the fellowship pages, and vice versa.

### 12.2 Design-system summary

| Token | Fellowship / data pages | Enterprise microsite |
|---|---|---|
| Display / body font | Noi Grotesk Regular (400) and Medium; JD titles in an all-caps condensed grotesk; footer wordmark in italic heavy condensed | Helvetica Neue Regular; Geist Mono, DM Mono and Geist Pixel for labels and icons |
| Type scale | 72 / 56 / 40 / 32 / 24 / 20 / 16 / 14 / 12; body 16/22, tracking -0.24 to -0.96px | 110 / 90 / 64 / 40 / 24 / 18 / 16 / 14 / 12 |
| Ink | #14151C; secondary rgba(20,21,28,.6); #252630 | #000, white, 50–70% alpha |
| Accents | cyan #7AF3FF / #00D3D8 / #99EEFF; lime #D3FB52; footer teal #052326 | orange #F94F00; mauve #A19494; #0F0F0F / #202020 |
| Surfaces | #FFF, #F8F8F8 cards, cyan to white vertical gradients top and bottom | white, #F7F7F7, black panels |
| Radii | 8 (buttons), 12–16 (inputs, CTA), 24 (cards, footer top), pill chips, circle toggles | 0 (square), 999 for the nav pill |
| Elevation | essentially none; 1px #EEE borders | none |
| Iconography | glassy, grainy 3D renders (pin, cash, laptop, sparkle, lock, shield); 16px line icons on JDs | pixel-art orange squares |
| Photography | real webcam and headshot stills; warm lifestyle stock for cross-sell bands | none (diagram only) |
| Components | proof chip, opportunity card, benefit card, quote card, vertical timeline, accordion, avatar stack, estimator, image-split CTA band, mega-footer with wordmark | tab list + diagram, mono stat, case card, header-bar card, dark lead form |

The two systems share nothing except the "Handshake" name. Data partnerships uses fellowship tokens with a mobile header and footer. Opportunity JDs introduce a third display face.

### 12.3 The 10 best patterns (to adopt)

1. **Proof chip above the H1** ("● $100M payouts made ● 750k+ fellows"). Two hard numbers in a gradient-bordered pill before the headline.
2. **Live opportunity cards in the landing hero fold**, each with rate, degree eligibility, inline Apply, and a "View all" card as the last grid cell.
3. **Interactive payout estimator** (sliders + segmented control → instant range + honest disclaimer). Adapt it as an "earnings estimator" for experts: domain × hours/week, giving a range.
4. **JD key-facts rail** with icons for pay, education, location, schedule and visa eligibility, plus a **4-step application strip** at the end of every JD.
5. **Work-authorization block on each JD** with a Help Center link, so eligibility is stated where the decision happens.
6. **Grouped FAQ with search, "jump to section" and an empty state**, seeded with real support-ticket questions ("applied a while ago and haven't been staffed — what now?").
7. **Audience-tuned FAQ subsets**: the landing, referral and data pages each show 4–6 questions matched to that visitor's objections.
8. **Referral-invite landing variant** with an "Accept invite" CTA. Upgrade it with the referrer's name and the bonus.
9. **Testimonials with segment filters** (Masters / PhDs / Professionals) and an alternating face-card and quote-card rhythm, plus a "Fellowship news" freshness strip.
10. **Brand-closing footer sheet**: rounded top corners over the gradient and an oversized wordmark. On mobile, an accordion footer and full-width CTAs.

Honourable mentions: the enterprise qualifying select ("Where are you on your agentic journey?") and quantified mini case cards; the "sources we buy" tool-logo strip.

### 12.4 The 10 worst problems (to avoid)

1. **Contradictory numbers across pages**:
   - $100M vs $250M paid out.
   - 750k fellows vs 30M experts vs "20K+ scholars" (meta).
   - Up to $100/hr (meta) vs $125/hr (cards).
   - 97% Fortune 500 vs 70% Fortune 100.
   - $4M+ vs "$100K to $4M".
2. **Templated JD copy without QA**: duplicate role bodies (2D Design = Digital Illustrator), a slug/title mismatch ("learning development" renders "Education Professional"), stray "Archivists", empty degree field, and inconsistent experience and hour requirements.
3. **"Up to $X/hr" only**: no floor, typical rate or rate drivers, so every role reads the same ($80) and pay transparency is illusory.
4. **Eligibility buried** in about 11px grey fine print on desktop landing pages, although US-only and no-STEM-OPT disqualify a large share of visitors.
5. **Three unreconciled visual systems** (fellowship, enterprise microsite, data pages with mobile chrome on desktop), plus a third display face on JDs, so the "Handshake AI" brand is incoherent.
6. **Broken or fragile media and layout**: an empty video box on a JD, the sparkle icon overlapping the H2, estimator number spacing, a failed page load (license), enterprise stat captions missing until scroll, and process arrows flipping direction.
7. **Generic proof**: the same "About Handshake AI" video on every role; anonymous enterprise case studies; recruiting-customer logos (UBS, Amazon…) repurposed as AI credibility; no lab partners named.
8. **CTA vocabulary drift**: Sign up / Sign up now / Apply / Apply now / Start now / Accept invite / Sign up today / Get started / Partner with us / Talk to our team. Card "Apply" leads to a page whose CTA is "Sign up", with no role-specific application.
9. **Opportunity index cards lack differentiators** (domain, hours, date, status, location), there's no result count or active-filter chips, a "Philosopy" typo, and emoji sort labels.
10. **Accessibility and SEO gaps**:
    - Multiple H1s on the landing page.
    - FAQ content rendered client-side only.
    - Placeholder-as-label dark form inputs and a grey, disabled-looking submit (enterprise).
    - Low-contrast grey timeline text.
    - No video transcripts indicated.
    - A publicly reachable but useless password page.

### 12.5 Overall scores (1–5)

| Page | Clarity | Credibility | Conversion | Visual craft | Mobile |
|---|---|---|---|---|---|
| /ai/ landing | 4 | 3 | 4 | 4 | 4 |
| Opportunities index | 3 | 3 | 3 | 4 | – |
| Opportunity template | 3 | 2 | 3 | 3 | – |
| Fellow stories | 4 | 4 | 3 | 4 | – |
| FAQ | 4 | 4 | 3 | 3 | – |
| Referral invite | 4 | 3 | 4 | 4 | – |
| Enterprise | 3 | 2 | 3 | 4 | – |
| Data partnerships | 4 | 3 | 4 | 3 | – |
| Data license (text) | 4 | 3 | 4 | – | – |
| Data referral | 5 | 3 | 4 | 2 | – |
| Data gallery | 2 | 3 | 1 | 3 | – |
| **Site overall** | **3.5** | **2.8** | **3.6** | **3.4** | **4 (landing only)** |

**Bottom line for our build**
- Match Handshake's calm, airy fellowship aesthetic and its "jobs in the hero" conversion pattern.
- Beat it on **truthful, consistent numbers** (one source of truth for stats), **real pay ranges with drivers**, **upfront eligibility**, **role-specific proof** (sample task, reviewer quote, live/closed status), and **one coherent design system** across the expert, client and data audiences.
