# Handshake AI — positioning, fellow framing, pay, FAQ promises, data licensing

**Scope:** All 241 scraped files in `competitor_research/raw/handshake/` whose names start with `joinhandshake_com_ai` were read. That is 231 opportunity listings plus 10 program pages: `/ai/`, `/ai/opportunities/`, `/ai/faq/`, `/ai/fellow-stories/`, `/ai/referral/`, `/ai/enterprise/`, `/ai/data-partnerships/` (+ `/license/`, `/referral/`) and `/ai/datagallery/`. The site was scraped 2026-10-08 (file mtimes). Structured fields were pulled from all 231 listings by script, and every listing's unique text was then read.

**Live fetches on 2026-10-08.** The FAQ page, the fellow-stories page and the data-partnership FAQ accordions were empty in the scrape because they render from Framer's CMS on the client side. I recovered their text from Framer's public assets:
- the FAQ CMS chunk: `framerusercontent.com/cms/XTMiLiPjFxYrXQKrKjD3/.../RZAVUqXdM-chunk-default-0.framercms`
- the testimonials chunk: `.../cxOIJT3MC-chunk-default-0.framercms`
- the data-partnerships page bundle and its `DataAcq_PricingCalculator` module

The site's own published content is the source for all of these, so quotes from them are attributed to the page URL where they render.

**Evidence labels:** **Known** means verbatim on the page. **Strongly supported** means derived from page code or arithmetic. **Plausible**, **Uncertain** and **Speculative** mean inference, in increasing degrees.

---

## 1. One-paragraph summary

Handshake AI runs three businesses on one brand.
1. **The "Handshake AI Fellowship"** is an expert and generalist AI-trainer marketplace. It claims "750k+ fellows" and "$100M payouts made".
2. **"Enterprise AI"** sells custom agents and models to companies under the line "Own your own intelligence". It claims "8/8 largest frontier labs train with Handshake AI datasets" and "30M+ experts in our network".
3. **"Data Partnerships"** buys companies' internal operational data (Gmail, Slack, Outlook, Google Drive, Notion, Paychex, QuickBooks…) for $100K–$4M+ and resells it to frontier labs. It claims "$250M paid out to partners".

The moat behind all three is the same: a decade-old career network that reaches "92% of US universities", "97% of the Fortune 500" and "1M+ employers". Students and professionals are recruited as "fellows", and employers are recruited as data sellers.

---

## 2. Positioning by audience

### 2a. Fellows (trainers): "Get paid to advance AI"
- **Core promise (Known):** "Get paid to advance AI" and "The Handshake AI Fellowship provides the opportunity to train and improve cutting edge AI—no AI experience required." — https://joinhandshake.com/ai/
- **Three benefits (Known):** "Work from anywhere / Remote, part-time work you can do anytime." · "Earn competitive pay / Get paid hourly for high-impact work, no matter your background." · "Gain experience in AI / Earn credentials and grow AI skills—no AI experience required." — https://joinhandshake.com/ai/ and https://joinhandshake.com/ai/referral/
- **Proof points (Known):** "$100M payouts made" and "750k+ fellows" (https://joinhandshake.com/ai/, https://joinhandshake.com/ai/opportunities/). The SEO description calls it the "most trusted research community of experts" and says "Earn up to $100/hr" (meta description, https://joinhandshake.com/ai/).
- **Closing CTA (Known):** "Join a community of 750k+ shaping the future of AI / Get paid to turn your expertise into impact." — https://joinhandshake.com/ai/
- **Low barrier to entry.** "no AI experience required" appears on the homepage, the referral page, the FAQ and dozens of listings. Handshake positions the fellowship as an on-ramp for people from outside tech. A Gabriella Garcia testimonial (§5) does this work directly.
- **Students as the base.** The FAQ defines the fellowship as connecting "current undergraduate job seekers, graduate job seekers, and professionals with paid, project-based AI opportunities." Joining "also gives you access to the jobs, employers, and employer events on Handshake" (https://joinhandshake.com/ai/faq/, CMS). The fellowship is framed as an extension of the career platform, not as gig work.

### 2b. Labs and enterprises: "Own your own intelligence"
- **Headline (Known):** "Own your own intelligence" / "We empower enterprises to shape their AI future. Our frontier LLM capabilities accelerate your agent deployments, delivering performance, efficiency and model ownership." — https://joinhandshake.com/ai/enterprise/
- **"Sovereign AI" framing (Known):** "Handshake accelerates your sovereign AI journey" and "We build with your team, inside your environment, preserving your IP." — same URL
- **Credibility stack (Known, all from /ai/enterprise/):**
  - "We train the leading frontier LLMs, with a proven data factory and world class technical AI talent."
  - "8/8 largest frontier labs train with Handshake AI datasets"
  - "30M+ experts in our network, across every professional domain"
  - "200+ in-house researchers and engineers, from Google, Microsoft, MIT and Meta"
  - Research "featured at ICLR, NeurIPS, and COLM"
  - "70% of the Fortune 100 run their early talent operations on Handshake."
  - "The careers network trusted by 1M+ employers"
- **Lab pitch (Known):** "The leading frontier labs partner with Handshake to stress-test their models against real-world expert workflows and eliminate critical failure modes." — same URL
- **Case studies (Known, all anonymous):**
  - "Collision cost recovery … deliver millions to the bottom line"
  - Client review slides: "reduced the time … by 78% … hillclimbed agents from a 60% success rate to over 95%"
  - "saved over 90% in inference costs"
  - No client is named.
- **Lead-qualification form (Known):** "Where are you on your agentic journey? Just exploring / Evaluating vendors / Piloting agents / Scaling in production"

### 2c. Universities: no dedicated pitch on these pages
- Universities appear only as a **trust credential**: "We've built 10+ years of trust with companies and universities, including 97% of the Fortune 500 and 92% of US universities" (https://joinhandshake.com/ai/data-partnerships/, **Known**). Notably, this credential sits on the page that sells *company* data.
- The homepage says "students, professionals, and experts from top institutions". Some listings gate on institution prestige:
  - "from a top 100 US university" (https://joinhandshake.com/ai/opportunities/ai-ml-researcher/, https://joinhandshake.com/ai/opportunities/statistical-modeling-researcher/)
  - "Must be at or have graduated from a top 20 undergraduate institution" (https://joinhandshake.com/ai/opportunities/biomedical-engineering-expert-(bachelor-s)-ai-trainer/)
  - "Must have a … PhD from a US institution" (pharmacy, medicine, psychology listings)
- **Gap (Known by absence):** none of the 241 pages has a career-center or university-partner page for Handshake AI. Nothing tells universities what they get, such as revenue share, student-outcome data or credit-bearing CPT. One complication is spelled out: "If your school requires a CPT course, Handshake AI may not meet your school's requirements" (common block on most listings). **Plausible opening:** a competitor could offer career centers a co-branded, CPT-compatible, outcome-reporting program.

### 2d. Companies as data sellers: "Your company data may be worth millions"
See §7.

---

## 3. The "fellow" identity framing

**Definitions (Known, https://joinhandshake.com/ai/faq/, CMS):**
- "A fellow is the title we use to describe a member of the Handshake AI fellowship program. Fellows are trained, certified, and then matched to AI projects that match their expertise."
- Earning it: "Apply and complete a profile", "Complete the general and project-specific training", "Pass the practice task", then "you officially become a fellow and will be eligible to get staffed on live projects."
- After training: "When complete, you will be officially Handshake AI certified."

**How it flatters (Strongly supported, by pattern across pages):**
1. **Academic prestige words** instead of gig vocabulary: "Fellowship", "fellows", "research community", "scholars" ("why 20K+ scholars choose Handshake", meta description of https://joinhandshake.com/ai/fellow-stories/), "cohort", "certified".
2. **Lifelong network** (Known): "Connect with peers who challenge and inspire you. Grow with mentors who've walked your path. This is a world-class network of experts you'll have for the rest of your career." — https://joinhandshake.com/ai/faq/
3. **Beating the machine.** Listings repeatedly ask for: "People who believe their knowledge and reasoning skills can challenge today's most advanced AI systems" (generalist and Canada listings); "Believe your expertise can outmatch current AI systems in understanding and explaining key concepts in your field" (17 listings); "Belief that your creative insight can surpass current AI" (https://joinhandshake.com/ai/opportunities/visual-design-professional/).
4. **"Not a job."** "This is not a traditional job" appears on most professional listings (e.g. https://joinhandshake.com/ai/opportunities/physics-expert-mexico/). It is often paired with "help AI reason like a practicing physicist/engineer/mathematician."
5. **Selectivity:** "Selection for each project is limited to a small cohort chosen for their disciplinary and research expertise. We are seeking experts in new research areas to test the limits of the world's top LLMs…" (7 listings). The STEM professor bar is "H-index greater than 20", "More than 2,000 total citations", "At least one publication from 2025 or 2026" (https://joinhandshake.com/ai/opportunities/stem-professor/). The philosophy bar is a moral-philosophy article in *Phil Review*, *JPhil*, *Noûs*, *Mind*, *Ethics*, etc. (https://joinhandshake.com/ai/opportunities/philosophy-expert/).
6. **Brand-name employers as signals:** "GS, JPM, Centerview, Morgan Stanley, Evercore, Lazard, Moelis, PJT" (banking-expert); "Bain, BCG, McKinsey, Deloitte, Strategy&, or L.E.K." (management-consultant); "Qualcomm, TI, Intel, NVIDIA, GE, Siemens" (electrical-engineering-expert).
7. **A career ladder:** "There are opportunities to grow into reviewer roles and specialist positions" (FAQ). One testimonial comes from a "chem domain lead".
8. **A research-credit carrot:** "Potential opportunity to publish alongside our research team." — https://joinhandshake.com/ai/opportunities/mathematics-expert/ (single listing)
9. **Mission, for national-security experts** (Known, https://joinhandshake.com/ai/opportunities/intelligence-expert-(bachelor-s-master-s-and-phds)-ai-trainer-copy/): "Contribute to cutting-edge safety research with direct national security implications" and "Generous hourly compensation for high-impact, mission-driven work."

**The tension inside the identity (Strongly supported):** Prestige is sold up front. The FAQ fine print describes precarious contractor work:
- "Status: Independent contractor (not a full-time employee role)" (18 listings)
- "You'll join the project as a 1099 independent contractor" (https://joinhandshake.com/ai/opportunities/engineering-expert-(bachelor-s)-ai-trainer/)
- "fellows may be removed from a project if expectations are not met" (FAQ)
- "Handshake does not control project availability or duration" (FAQ)

---

## 4. Pay rates by role and country

### 4a. Distribution (Strongly supported: script extraction across all 231 listings)
- Every listing shows "Up to $X/hr — Depending on the project". **No listing shows a floor**, with one exception. The adversarial-prompt listing says: "Hourly rates start at $45 and extend up to $65 depending on prior experience with adversarial testing" (https://joinhandshake.com/ai/opportunities/adversarial-prompt-expert/).
- Across all 231 listings the posted maximum ranges from $15 to $300/hr. The median is $80 and the mean is $92.5.
- Most common caps: $75 (40 listings), $80 (39), $85 (27), $125 (19), $100 (14), $120 (14).
- 207 listings are US by default or explicitly US. 24 are non-US.
- 171 of 231 carry the "OPT/CPT Eligible" tag. 31 are "4+ Years of experience" professional listings with no degree tag.

**US medians by credential tag (Strongly supported):**

| Tag | Listings | Median cap | Range |
|---|---|---|---|
| Associate's/Bachelor's generalist | 3 | $30 | $30–40 |
| Master's only | 9 | $55 | $50–100 |
| 4+ yrs professional, no degree | 31 | $75 | $60–300 |
| Bachelor's only (professional) | 37 | $80 | $50–300 |
| Mixed BA–PhD | 100 | $85 | $40–200 |
| PhD/Postdoc only | 14 | $105 | $75–150 |
| Master's+ (MS/PhD) | 13 | $120 | $75–200 |

**Top of the range (Known):**
- $300/hr: anesthesiologists, neurologists, ophthalmologists, radiology, "medical professional", nuclear expert
- $200/hr: psychiatrists, physician ("medicine-expert-(master-s)"), intelligence/natsec red-teamer
- $175/hr: investment banking
- $150/hr: banking expert, biology PhD, chemistry PhD, finance (bachelor's), legal professional, quant analyst, quant-finance researcher, STEM professor
- Each figure is on its listing at `https://joinhandshake.com/ai/opportunities/<slug>/`

**Bottom of the range (Known):**
- $15/hr: AI Evaluation Specialist Canada ("Up to $15/hr (~$21/hr CAD)"); Bahasa Indonesian evaluator
- $25/hr: Spanish evaluator, Mexico; Software Engineer, India (invite-only, coding assessment)
- $30/hr: US generalist "AI Trainer"; Japanese and Korean evaluators; STEM PhD LATAM
- $40/hr: US generalist "AI Evaluation Specialist"; in-person NYC hand-tracking study ("$120 for completing the session", up to 3 hours)

### 4b. Same role, different country (Known caps; ratios Strongly supported)

| Role | US | Canada | Germany/EU | Mexico | India | Other |
|---|---|---|---|---|---|---|
| Physics (MS/PhD) | $125 (`physics-expert-2`) | — | — | $63 | $63 | — |
| Mathematics (PhD) | $125 | — | — | — | $47 | — |
| Computational chemistry | $125 | — | — | — | $47 | — |
| Bioinformatics | $75 | — | — | — | $47 | — |
| Linguistics | $80 | — | $65 (Germany) | — | $47 | — |
| Mechanical CAD | $75 | — | — | — | $47 | — |
| Robotics | $75 | — | — | — | $47 | — |
| Software engineer | $120 | — | — | — | $25 | — |
| Civil / mechanical engineer | $90 | $72 | — | — | — | — |
| EE / embedded-RF / power / semiconductor | $120 | $96 | — | — | — | — |
| Biology PhD | $125–150 | $61 | — | — | — | — |
| STEM PhD (generic) | (STEM professor $150) | — | $48 (EU/UK) | — | — | $30 (LATAM) |
| Generalist / personalization evaluator | $30–40 | $15 USD | — | $25 | — | Japan $30, Korea $30, Indonesia $15 |

**Pattern (Strongly supported):**
- Canada is paid a flat **80%** of the US rate for engineering roles.
- India is paid **~38–63%** of US for science roles and **~21%** for software engineering.
- Germany linguistics is paid 81% of US linguistics.
- The posted Canada generalist rate ($15 USD) is half the US generalist rate.
- Rates are quoted in USD even for Canada.
- This is classic geographic arbitrage. Handshake does not mention it anywhere.

### 4c. Pay mechanics and promises (Known)
- "Yes, all Handshake AI projects are paid. … You'll be able to earn from $17/hr to $150+/hr (depending on the project)." — https://joinhandshake.com/ai/faq/ (CMS)
- "Fellows are paid competitively for their time and expertise—up to $150/hr depending on the project. Pay is always disclosed upfront. Fellows can also earn a referral bonus up to $700 per accepted referral." — FAQ
- "Fellows are paid through our payment platform every Wednesday. The pay schedule is weekly from Monday to Sunday…" — FAQ
- "Payment is made weekly through Stripe per task completed." — https://joinhandshake.com/ai/opportunities/engineering-expert-(bachelor-s)-ai-trainer/ (single listing)
- Time: "Most projects are 5–20 hrs/week" and "Most projects last between 2 weeks and 2+ months" (FAQ). Several listings instead say "a commitment of approximately 10 to 20 hours per week" (STEM professor and 6 others) or "ideally able to commit 10+ hours per week" (adversarial prompt).

---

## 5. Fellow stories: who and what outcomes

These are the same 14 testimonials on https://joinhandshake.com/ai/, https://joinhandshake.com/ai/referral/ and https://joinhandshake.com/ai/fellow-stories/. The fellow-stories page plays each as a video (CMS chunk recovered; each has an `.mp4` asset). All are company-selected testimonials, so treat them as **anecdotal, curated, not independent**.

| Fellow | Credential shown | Theme | Verbatim (≤2 sentences) |
|---|---|---|---|
| Brian K. | PhD, Music | belonging / optimism | "I think there's a place for everyone here, and if they're willing to try — I think they're going to do fantastic." |
| Volkan C. | PhD, Chemistry | faster feedback than academia | "It's everything I want from academia." |
| Theresa F. | PhD, Medicine | parenting flexibility | "I work when I want to work. I get stuff done while my kids are at school, stop to make dinner, then come back for an hour or two." |
| Michelina S. | PhD, Medicine (credential in CMS only) | flexibility | "If you have kids or other obligations, there's a big reason why a lot of us do this — we all have busy lives and want flexibility in our workday." |
| Gabriella Garcia | Masters, Supply Chain, Logistics, and Operations | outsider-to-tech access | "Before Handshake AI, I thought working in tech was never an opportunity for me." |
| Adam Hunter | Masters, Corporate Finance | cross-disciplinary learning | "I've knocked the rust off old skills I used to use regularly, and I get to discover new ones — and that's enlightening." |
| David Nagel | Masters, English Literature | creativity / peer community | "The people are such a talented group — I learn from them, and they tell me they learn from me." |
| Alli Marrier | Masters, Nursing | patient impact / compassion | "AI allows me to impact how my patients feel." |
| Brian Elizondo | — | real expertise, choice | "We're asked to do things that actually require expertise, and that makes it fun." |
| Adhithiya Tavorath | Masters, Music | musicians entering tech | "As musicians, we rarely get to interact with the tech world." |
| Tosha Laughin | (chem domain lead) | progression / reviewer role | "As a chem domain lead, I get to apply my knowledge and explore it in more depth as I help as a reviewer…" |
| Nasser Heyradi | PhD, Mathematics | fit / using "life skills" | "I can use not only my math skills here, but also my life skills — because we want to make the model learn something new." |
| Guga Gogia | PhD, Physics | **pay stability vs. competitors** | "I've had other gigs where pay rates changed mid-project. At Handshake, rates are posted upfront. They never move, never change…" |
| Kat Mueller | PhD, Cell & Molecular Biology | well organized, pay | "It's really well organized. The pay is awesome." |

**What the stories do (Strongly supported):**
- 6 of 14 are PhDs and 5 are Master's.
- The dominant outcomes are flexibility (especially for parents), intellectual stimulation, belonging and "access to tech".
- None states an earnings figure, hours worked or a career outcome such as a job offer.
- Only one (Gogia) takes on the industry's main pain point, rate cuts mid-project, and it does so by contrast with "other gigs".
- No testimonial comes from a non-US fellow, a generalist or a professional without a graduate degree, even though most listings target those groups.
- The fellow-stories meta description still says "20K+ scholars". The same page's H2 says "750K+". That is a stale number (**Known**).
- The "Fellowship news" cards link to blog posts outside this file set: "Introducing Handshake AI", "A letter from our Chief Strategy and Innovation Officer of Handshake AI", "Inside the Handshake AI Fellowship: Voices from the experts". Elsewhere (https://joinhandshake.com/blog/our-team/handshake-ai-employer-data-program/, outside this scope) Handshake says "Fellows have used those earnings to cover tuition, support their families, and more." This is unquantified.

---

## 6. FAQ promises (verbatim, https://joinhandshake.com/ai/faq/ via CMS chunk; Known)

**What the FAQ promises**
- Paid: "all Handshake AI projects are paid … from $17/hr to $150+/hr"
- Transparency: "Pay is always disclosed upfront."
- Weekly pay: "paid through our payment platform every Wednesday"
- Training: "No prior AI background or skills are required! Handshake provides the training you need…"
- Certification: "you will be officially Handshake AI certified"
- One-time onboarding: "Once accepted, you will automatically be invited to new projects … no need to reapply each time." Onboarding runs through the learning platform "Canvas". Identity is verified "through Persona".
- Support: "While you won['t have a manager] in the traditional sense, you will receive clear guidelines, feedback, and support throughout projects."
- Community: "virtual events, roundtables, and local gatherings"; "occasional in-person meet ups"
- Advancement: "grow into reviewer roles and specialist positions"
- Referral: "Fellows earn up to $700 per referral when their referral is accepted into the program." Referral must happen *before* the friend applies.
- Data security: "All information you share is secure, and will never be shared or sold. It is only used to confirm your identity and strengthen your candidacy."

**What the FAQ hedges (the fine print that undercuts the promises)**
- "Project and task availability is subject to change. Projects may start, pause, or end quickly based on our partner lab's needs. These changes can happen suddenly and with short notice."
- "Handshake does not control project availability or duration."
- "projects are subject to change, and some updates may occur on short notice."
- "Assessments may be required to access or continue working on a project … Continued participation in projects may depend on meeting assessment requirements."
- "fellows may be removed from a project if expectations are not met. Each project has its own quality standards, which may evolve…"
- "work completed in violation of these guidelines may not be paid."
- "We recommend jumping into a project as soon as you are allocated to one."
- Staffing wait: "could be a matter of a couple days or a couple months"; "Some fellows are matched with a project within a week of applying, while others may wait longer…"
- Eligibility: "open to US-based and Canada-based bachelor's, master's and doctoral students, candidates, and recent graduates with valid work or training authorization (e.g., F-1/OPT)" … "unable to accommodate candidates on STEM OPT who require an i-983."
- Application needs a resume, education history, work authorization and "Proof of identity with a government-issued ID".

**Housekeeping tell (Known):** the support links are `mailto:move-support@joinhandshake.com` but display as "fellow-support@joinhandshake.com". One FAQ slug is `who-is-eligible-to-be-a-move-fellow`. "MOVE" looks like a legacy internal program name (**Plausible**).

---

## 7. Data licensing and data-partnership offer

### 7a. What they buy and from whom (Known)
- **Headline:** "Earn up to $4M+ / Your company data may be worth millions" — https://joinhandshake.com/ai/data-partnerships/
- **Offer:** "AI's next leap depends on real business data. Handshake AI buys that data and works with top AI labs to understand how real companies do work—all with data that is scoped, de-identified, and confidential." — same
- **Sources named:** "Examples of sources we buy: AutoCAD, Dropbox, Figma, Gmail, Google Drive, Outlook, Monday.com, NetSuite, Notion, Paychex, Quickbooks, ServiceTitan, Slack, +1K more" — https://joinhandshake.com/ai/data-partnerships/license/
- **Seller criteria:** "companies with 20+ full time employees & 3+ years in operation" — /license/ and /referral/
- **What is most valuable:** "Datasets that reflect real organizational decision-making — hiring logic, business process flows, document-level communications — carry particular value for current frontier model development." — data-partnerships FAQ "What determines the value of my data?" (page bundle). The four value factors listed are "the type of data and its domain relevance…, the volume and time range…, the format and readiness for de-identification, and whether the dataset is available on a recurring or one-time basis."
- **Price:** "Partnerships can range from $100K to $4M+ depending on the data shared." Payment is "typically made 30-60 days after acceptance of the de-identified dataset" and "structured around defined delivery milestones" (FAQ in page bundle).
- **Proof points:** "$250M Paid out to partners", "1M+ Handshake employers", "1K+ Partner companies" (/license/, /referral/)
- **Referral bounty:** "Refer a company, get $10K … Your $10K bonus is paid when their deal closes"; "Our team directly reaches out within 1-2 days" (/referral/). You "don't have to run a company yourself to take part" (employer-data-program blog, outside scope).
- **Uses:** "The prepared dataset goes to frontier AI labs for training and evaluation under contractual confidentiality. Partner companies are never identified." The blog adds: "We use that data to build real-world environments where AI models can learn to execute tasks." The FAQ says "The work typically includes building task sets from the data…".

### 7b. The payout calculator (Strongly supported: reverse-engineered from `DataAcq_PricingCalculator` on the page, and checked against the page's default output)
- Estimate = (base $140,000 + $2,333 × employees + $11,667 × years in operation + $15.75 × GB) × region multiplier. The lower bound uses ×0.75 and the upper bound ×1.25, each then ×1.01.
- Data volume is assumed at **1–14 GB per employee-year**.
- Region multipliers: US 1.0, Canada 0.75, Europe 0.75, Other 0.3.
- **Check:** the page's default of 100 employees and 10 years in the US gives $383,083–$896,969, exactly as displayed.
- **Implication (Plausible):** pricing scales with *employee-years of activity*. Handshake is pricing the accumulated digital exhaust of individual workers (email, chat, docs, payroll), not curated corporate knowledge bases.

### 7c. Consent language: who consents? (Known text; analysis Strongly supported)
- **The company is the only party asked:** "You decide what data you share." "Data partners remain responsible for ensuring that their transfer to Handshake AI complies with applicable legal requirements." — https://joinhandshake.com/ai/data-partnerships/
- **Nothing addresses the employees, customers or correspondents** whose emails, Slack messages, files and payroll records are in the data. No page mentions employee notice, employee consent, opt-out or works-council review. The words "consent" and "employee consent" appear nowhere on the data pages except: "We won't share any information without your consent", which refers to the *intake form* (/license/).
- **De-identification is hedged twice (Known):**
  - "This process is designed to reduce the risk of re-identification; however, no de-identification process eliminates that risk entirely."
  - "Handshake takes commercially reasonable steps to de-identify … However, it may be possible for a third party to re-identify the personal information in combination with other data sources."
- **Handling (Known, FAQ in page bundle):** "Data is processed by Handshake AI's internal team under strict access controls … delivered to the specific frontier lab partner … No other parties receive access. Handshake AI does not store raw data beyond the period required for processing." Also: "used exclusively for the training and evaluation of private AI models … prohibit publication, or external sharing."
- **"Hiring logic" deserves attention (Plausible risk).** Handshake's core business is early-career hiring. Its 1M+ employer customers are the obvious data sellers ("1M+ Handshake employers" is a headline stat on the sales page). Their hiring data likely includes records about the same students and graduates who use Handshake. The pages do not say whether Handshake-platform data or applicant data is in scope or excluded. **Uncertain:** no page says it buys university or student data directly. The university angle is limited to the "92% of US universities" trust credential.

### 7d. Fellow-side data collection (Known)
- **ChatGPT history as a condition of work.** Personalization evaluators in Japan, Korea, Mexico and Indonesia must be "Comfortable sharing your own ChatGPT conversation history for research and product improvement purposes (handled confidentially)". The Japanese listing adds: "You're welcome to delete anything you'd prefer not to share before submitting. We just ask that at least 41 conversations remain afterward." It also says the history is "used only for research and product improvement". — https://joinhandshake.com/ai/opportunities/japanese-ai-evaluation-specialist/
- **A best-practice counterexample, same site.** The NYC hand-tracking study says: "Every question explains why the information is being requested" and "Participation is completely voluntary and will not affect your eligibility for future Handshake AI projects." It promises "we'll send you a full consent form … before you decide whether to participate." — https://joinhandshake.com/ai/opportunities/research-study-participant-paid-in-person/
- **Contradiction (Strongly supported):** the FAQ promises applicant information "will never be shared or sold". The ChatGPT-history projects collect private conversations "for research and product improvement". The listing does not name who receives them, presumably a lab client.

### 7e. Data gallery
- https://joinhandshake.com/ai/datagallery/ is an empty shell in both the scrape and the live fetch (no title, only "Skip to content"). It is probably gated or unreleased (**Uncertain**). It may be a buyer-facing dataset catalogue, which would point to a productized data-resale business (**Speculative**).

---

## 8. The distribution advantage they claim

The numbers vary by page and audience:

| Claim | Where |
|---|---|
| "750k+ fellows" / "community of 750k+ students, professionals, and experts" | https://joinhandshake.com/ai/, /opportunities/, /referral/, /fellow-stories/ |
| "20K+ scholars" | meta description, /fellow-stories/ (stale) |
| "30M+ experts in our network, across every professional domain" | /enterprise/ |
| "22 million job seekers. 92% of U.S. universities. 97% of Fortune 500 companies." | employer-data-program blog (outside scope, for cross-check) |
| "92% of US universities", "97% of the Fortune 500" | /data-partnerships/ |
| "70% of the Fortune 100 run their early talent operations on Handshake" | /enterprise/ |
| "1M+ employers" / "1M+ Handshake employers" | /enterprise/, /data-partnerships/license/ |
| "8/8 largest frontier labs train with Handshake AI datasets" | /enterprise/ |
| "$100M payouts made" (to fellows) vs "$250M paid out to partners" (data sellers) | /ai/ vs /data-partnerships/license/ |

**Analysis (Strongly supported):**
- The distribution moat is the campus network. Its reach is 92% of US universities, its job seekers (22M per the blog) are re-labelled "30M+ experts" for buyers, and its employer relationships double as a data-supply channel.
- The "30M+ experts" figure is the career network's whole user base, not vetted experts. That is about 40× the fellow count.
- **Uncertain:** whether "$250M paid out to partners" includes fellow payouts. Read literally, Handshake has paid data-selling companies 2.5× what it has paid its 750k fellows.

---

## 9. Exact taglines and recurring phrases (Known)

| Phrase | Page(s) |
|---|---|
| "Get paid to advance AI" | /ai/ |
| "Get paid for remote AI work" | /ai/referral/ |
| "Get paid to turn your expertise into impact." | /ai/, /ai/referral/ |
| "Join a community of 750k+ shaping the future of AI" | /ai/, /ai/referral/ |
| "Start shaping the future of AI" | /ai/faq/, /ai/fellow-stories/ |
| "Open projects to advance your AI skills" | /ai/opportunities/ |
| "Real stories from real fellows" | /ai/fellow-stories/ |
| "no AI experience required" | /ai/ and throughout |
| "most trusted research community of experts" | /ai/ meta description |
| "The career network for the AI economy" | footer, all pages |
| "Own your own intelligence" | /ai/enterprise/ |
| "Handshake accelerates your sovereign AI journey" | /ai/enterprise/ |
| "Your company data may be worth millions" / "Earn up to $4M+" | /ai/data-partnerships/ |
| "Get paid for your company data" | /ai/data-partnerships/license/ |
| "Refer a company, get $10K" | /ai/data-partnerships/referral/ |
| "The future of AI starts with real experience" | /ai/data-partnerships/ |
| "Real compensation, simple process, fully secure." | data-partnerships meta description |
| "This is not a traditional job" | most professional listings |
| "help AI reason like a practicing [physicist/engineer/…]" | technical listings |
| "Taro 🤝 Handshake AI: We're hiring software engineers to shape what's next in AI-powered hiring." | banner on /data-partnerships/license/ and /referral/. **Uncertain:** it suggests a Taro partnership or acquisition; not explained. |

---

## 10. Onboarding and assessment flow (Known)

1. Apply.
2. Upload a resume and verify identity through Persona with a government ID.
3. Complete general training on the "Canvas" learning platform.
4. Pass the practice task. This makes you a "fellow" and "Handshake AI certified".
5. Get auto-invited to projects, or fill in a project interest form.
6. Complete project-specific onboarding and assessments.
7. Work and get paid weekly.

Sources: FAQ and listing blocks ("Create a Handshake account / Upload your resume and verify your identity / Get matched and onboarded into relevant projects / Start working and earning").

Variants:
- Software Engineer India: "Applicants will be required to pass a coding assessment" and "this project is invite-only" (https://joinhandshake.com/ai/opportunities/software-engineer-(india)/).
- Generalists: "We'll provide a brief training, and you'll take a single assessment before starting." (generalist listings)

---

## 11. Contradictions (all Known text; the reading is Strongly supported)

1. **Eligibility geography.**
   - Homepage and referral page: "you must be based in the U.S."
   - FAQ: "US-based and Canada-based".
   - Yet 24 live listings target Canada, India, Mexico, Germany, Japan, South Korea, Indonesia, the EU/UK and LATAM.
2. **Headline pay vs. listings.**
   - Homepage and opportunities meta description: "Earn up to $100/hr".
   - FAQ: "$17/hr to $150+/hr" in one answer and "up to $150/hr" in another.
   - Listings go up to **$300/hr**.
   - The posted floor of $17 is contradicted by $15/hr listings in Canada and Indonesia.
3. **"Hourly" vs. per-task.** "Get paid hourly for high-impact work" and listings say "flexible, hourly contract work". One listing says "Payment is made weekly through Stripe per task completed." **Uncertain:** which model applies to which projects.
4. **Rate stability.** The Gogia testimonial says rates "never move, never change". The FAQ says projects "may start, pause, or end quickly … with short notice", "Handshake does not control project availability or duration", and standards "may evolve". Rates may stay fixed, but the hours available do not.
5. **"No minimum hours" vs. commitment asks.** Most listings promise no minimum. Some require "approximately 10 to 20 hours per week" (STEM professor and 6 others) or "ideally … 10+ hours per week" (adversarial).
6. **Data privacy.** The FAQ promise that applicant data is "never … shared or sold" conflicts with requiring ChatGPT histories (≥41 conversations) "for research and product improvement".
7. **Network size.** The figures are "20K+ scholars", "750k+ fellows", "22 million job seekers" and "30M+ experts". The last is used for enterprise buyers.
8. **Payout figures.** "$100M payouts made" (fellows) vs "$250M Paid out to partners" (data sellers).
9. **Template errors that undercut a "rigorous expert" image:**
   - "OPT/CPT Eligible" tags appear on Canada, EU and LATAM listings (`civil-engineer-canada`, `biology-expert-phd-canada`, `stem-phd-eu`, `stem-phd-latam`).
   - The psychology PhD listing requires "a master's from a US institution".
   - The physics "Bachelor's" listing requires "a master's degree in physics".
   - The web-developer and HR listings carry a "data expert … corporate storytelling … board-level presentations" boilerplate.
   - The technical-support listing opens "recruiting Administrative and Support Professionals".
   - The hospitality "undergraduates" listing requires "4 years of work experience in hotel, motel, and resort desk clerks".
   - The electrical-engineering description and body describe different roles.
   - The nuclear-expert listing is tagged Bachelor's at $300/hr.
   - Typos and stray artifacts: "indusrtial", "eveluation", "LTspcie", "Philosopy", "-copy" in the intelligence listing slug, "#indhp" tracking tags, and a "24 Hz or 48 Hz microphone" (presumably kHz) on the vocal-arts listing.
10. **Visa language drifts.** The homepage says CPT/OPT only. Several listings say "(e.g., F-1/OPT, J-1, H-1B)". The GRE instructor listing says "This opportunity is not eligible for CPT or OPT participation".

---

## 12. Gaps (what they do not say)

- **No pay floor** on 230 of 231 listings ("Up to"). No typical earnings and no data on hours available.
- **Nothing on project droughts.** The only acknowledgement is "a couple days or a couple months" and "We recommend jumping into a project as soon as you are allocated."
- **No content-wellbeing support.** The natsec red-team listing asks candidates to "simulate and evaluate how malicious actors might leverage large language models (LLMs) to plan and enhance acts of violence, terrorism, targeted assassinations…". It also asks them to be "comfortable reviewing sensitive or graphic content". Neither page mentions wellbeing support or opt-out.
- **No named lab customers on these pages.** The language is "leading AI labs", "8/8 largest frontier labs". **Exception:** the personalization listings say workers will "share your own real-world experience using ChatGPT". That implies, but does not state, an OpenAI-linked project (**Plausible**).
- **No IP or attribution terms for fellows.** One listing offers "publish alongside our research team" but gives no terms.
- **No dispute or appeal process** for removal, failed assessments or unpaid "violation" work.
- **No employee or third-party consent mechanism** for licensed company data, and no statement on whether Handshake-platform or applicant data is excluded.
- **No university-facing offer** for Handshake AI.
- **Thin international testimony.** All testimonials are from apparently US-based fellows with graduate degrees.
- **The data gallery page is blank.**

---

## 13. Openings for a competitor (Plausible, for the playbook)

1. **Rate floors and earnings transparency.** Publish "from $X" plus median actual earnings and hours available. This answers the industry's main fear, and Handshake's fine print does not.
2. **Plain-language, no-regional-discount pay.** Alternatively, explain regional rates openly. Handshake's India SWE rate is 21% of its US rate and is never discussed.
3. **Consent-first data sourcing.** For a company data program, require employee notice and opt-out and name third-party re-identification risk up front. That contrasts with Handshake's "data partners remain responsible". Handshake's own NYC study consent language shows a higher standard is feasible.
4. **A university partnership product.** Offer a CPT-compatible, credit-bearing, outcome-reporting program for career centers. Handshake has the reach but no visible offer.
5. **Real community and credit.** Handshake promises a career-long network, mentors and publication with the research team, but shows little evidence. A competitor could guarantee authorship or acknowledgement norms and named alumni outcomes.
6. **Wellbeing commitments** for red-team and graphic-content work.
7. **Clean, accurate listings.** Error-free requirements signal the rigor that Handshake's sloppy templates undercut.

---

## Appendix A. All 231 opportunity listings (script-extracted)

Pay is the posted "Up to" cap. URL = `https://joinhandshake.com/ai/opportunities/<slug>/`. **US\*** = no explicit location on the listing; the homepage says the fellowship is US-based.

| # | Role (page title) | Max pay | Degree / experience tags | Location / authorization | OPT/CPT tag | URL slug |
|---|---|---|---|---|---|---|
| 1 | Anesthesiologists Ai Trainer | ≤ $300/hr | 4+ Years of experience | US* | Y | `anesthesiologists-ai-trainer` |
| 2 | Neurologists Ai Trainer | ≤ $300/hr | 4+ Years of experience | US* | Y | `neurologists-ai-trainer` |
| 3 | Medical Professional | ≤ $300/hr | BA/BS | US* | Y | `medical-professional-ai-trainer` |
| 4 | Nuclear Professional | ≤ $300/hr | BA/BS | US* | Y | `nuclear-expert` |
| 5 | Ophthalmologists | ≤ $300/hr | 4+ Years of experience | US* | Y | `ophthalmologists-ai-trainer` |
| 6 | Radiology Professional | ≤ $300/hr | BA/BS | US* | Y | `radiology-expert` |
| 7 | Psychiatrists Ai Trainer | ≤ $200/hr | 4+ Years of experience | US* | Y | `psychiatrists-ai-trainer` |
| 8 | Intelligence Expert (Bachelor's, Master's and PhDs) - AI Trainer | ≤ $200/hr | — | US* | Y | `intelligence-expert-(bachelor-s-master-s-and-phds)-ai-trainer-copy` |
| 9 | Physicians | ≤ $200/hr | MA/MS, PhD | US* | Y | `medicine-expert-(master-s)` |
| 10 | Investment Bankers | ≤ $175/hr | BA/BS | US* | Y | `investment-banking-expert-ai-trainer` |
| 11 | Banking Expert | ≤ $150/hr | BA/BS, MA/MS | US* | Y | `banking-expert` |
| 12 | Biology Expert | ≤ $150/hr | PhD, Postdocs | US* | Y | `biology-expert` |
| 13 | Chemistry Expert | ≤ $150/hr | PhD, Postdocs | US* | Y | `chemistry-expert` |
| 14 | Finance Expert | ≤ $150/hr | BA/BS | US* | Y | `finance-expert(bachelor-s)` |
| 15 | Legal Professionals | ≤ $150/hr | BA/BS | US* | Y | `legal-professional-ai-trainer` |
| 16 | Quantitative Analyst | ≤ $150/hr | BA/BS, MA/MS, PhD, Postdocs | US* | Y | `quantitative-analyst-2` |
| 17 | Quantitative Finance Researcher | ≤ $150/hr | BA/BS, MA/MS, PhD, Postdocs | US* | Y | `quantitative-finance-researcher` |
| 18 | STEM Professor | ≤ $150/hr | PhD, Postdocs | US* | Y | `stem-professor` |
| 19 | Healthcare and Nursing Professionals | ≤ $140/hr | BA/BS | US* | Y | `healthcare-and-nursing-professionals-ai-trainer` |
| 20 | 2D Design Expert | ≤ $125/hr | BA/BS, MA/MS, PhD, Postdocs | US* | Y | `2d-design-expert` |
| 21 | 3D Slicer Specialist | ≤ $125/hr | BA/BS, MA/MS, PhD, Postdocs | US* | Y | `3d-slicer-specialist` |
| 22 | AEC Specialist | ≤ $125/hr | BA/BS, MA/MS, PhD, Postdocs | US* | Y | `bim-tool-specialist` |
| 23 | Audio Engineers | ≤ $125/hr | BA/BS, MA/MS, PhD, Postdocs | US* | Y | `audio-engineers-ai-trainer` |
| 24 | Biology Expert  | ≤ $125/hr | MA/MS, PhD, Postdocs | US (Work authorization information) | Y | `biology-expert-phd` |
| 25 | CAD Drafter | ≤ $125/hr | BA/BS, MA/MS, PhD, Postdocs | US* | Y | `cad-drafter` |
| 26 | CAD Tool Specialist | ≤ $125/hr | BA/BS, MA/MS, PhD, Postdocs | US* | Y | `cad-tool-expert` |
| 27 | Chemistry Expert | ≤ $125/hr | MA/MS, PhD, Postdocs | US (Must have US work authorization) | Y | `computational-chemistry-expert` |
| 28 | Digital Illustrator | ≤ $125/hr | BA/BS, MA/MS, PhD, Postdocs | US* | Y | `digital-illustrator` |
| 29 | Game Developer/Designer | ≤ $125/hr | BA/BS, MA/MS, PhD, Postdocs | US* | Y | `game-developer-designer` |
| 30 | Mathematics Expert | ≤ $125/hr | PhD, Postdocs | US (Must have US work authorization) | Y | `mathematics-expert` |
| 31 | Medicine Expert (MD) | ≤ $125/hr | PhD, Postdocs | US* | Y | `medicine-expert-ai-trainer` |
| 32 | PCB Tool Specialist | ≤ $125/hr | BA/BS, MA/MS, PhD, Postdocs | US* | Y | `pcb-designer-ai-trainer` |
| 33 | ParaView Specialist | ≤ $125/hr | BA/BS, MA/MS, PhD, Postdocs | US* | Y | `paraview-specialist` |
| 34 | Physics Expert | ≤ $125/hr | MA/MS, PhD, Postdocs | US (Must have US work authorization) | Y | `physics-expert-2` |
| 35 | QGIS Specialist | ≤ $125/hr | BA/BS, MA/MS, PhD, Postdocs | US* | Y | `qgis-specialist-ai-trainer` |
| 36 | Spatial Data Analyst | ≤ $125/hr | BA/BS, MA/MS, PhD, Postdocs | US* | Y | `spatial-data-analyst` |
| 37 | Technical Design Expert | ≤ $125/hr | BA/BS, MA/MS, PhD, Postdocs | US* | Y | `technical-design-expert-ai-trainer` |
| 38 | Video Editors | ≤ $125/hr | BA/BS, MA/MS, PhD, Postdocs | US* | Y | `video-editors` |
| 39 | Air Traffic Cont Ai Trainer | ≤ $120/hr | 4+ Years of experience | US* | Y | `air-traffic-cont-ai-trainer` |
| 40 | Economics Teacher Ai Trainer | ≤ $120/hr | 4+ Years of experience | US* | Y | `economics-teacher-ai-trainer` |
| 41 | Data Scientist | ≤ $120/hr | BA/BS, MA/MS, PhD, Postdocs | US* | Y | `data-scientist` |
| 42 | Electrical Engineering Expert | ≤ $120/hr | MA/MS, PhD, Postdocs | US* | Y | `electrical-engineering-expert` |
| 43 | Embedded Systems & RF Engineer | ≤ $120/hr | MA/MS, PhD, Postdocs | US* | Y | `embedded-systems-rf-engineer` |
| 44 | Government Professionals | ≤ $120/hr | BA/BS | US* | Y | `government-professionals-ai-trainer` |
| 45 | Government Quantitative Professional | ≤ $120/hr | BA/BS | US* | Y | `government-quantitative-expert` |
| 46 | Manufacturing Professionals | ≤ $120/hr | BA/BS | US* | Y | `manufacturing-professionals-ai-trainer` |
| 47 | Marketing and Sales Professional | ≤ $120/hr | BA/BS, MA/MS, PhD, Postdocs | US* | Y | `business-expert` |
| 48 | Philosophy Expert | ≤ $120/hr | PhD, Postdocs | US* | Y | `philosophy-expert` |
| 49 | Power Systems Engineer | ≤ $120/hr | MA/MS, PhD, Postdocs | US (Based in the United States) | Y | `power-systems-engineer-expert` |
| 50 | Semiconductor & Chip Design Engineer | ≤ $120/hr | MA/MS, PhD, Postdocs | US (Based in the United States) | Y | `semiconductor-chip-design-engineer` |
| 51 | Software Engineer | ≤ $120/hr | BA/BS, MA/MS, PhD, Postdocs | US (Based in the United States) | Y | `software-engineer` |
| 52 | Visual Design Professional | ≤ $120/hr | BA/BS, MA/MS, PhD, Postdocs | US* | N | `visual-design-professional` |
| 53 | Management Consultant | ≤ $115/hr | BA/BS | US (Based in the United States) | Y | `management-consultant` |
| 54 | Finance and Insurance Professionals | ≤ $110/hr | BA/BS | US* | Y | `finance-and-insurance-professionals-ai-trainer` |
| 55 | Lawyers | ≤ $110/hr | PhD | US* | Y | `law-expert-ai-trainer` |
| 56 | Data Expert  | ≤ $105/hr | BA/BS, MA/MS, PhD, Postdocs | US* | Y | `data-expert` |
| 57 | Music Expert | ≤ $105/hr | MA/MS, PhD | US* | Y | `regional-music-expert` |
| 58 | Web Developing Expert | ≤ $105/hr | BA/BS, MA/MS, PhD, Postdocs | US* | Y | `web-developing-expert` |
| 59 | Health And Safety Engineer | ≤ $100/hr | 4+ Years of experience | US* | Y | `health-and-safety-engineer` |
| 60 | Aviation Professional | ≤ $100/hr | BA/BS | US* | Y | `aviation-professionals` |
| 61 | Communication Professionals | ≤ $100/hr | BA/BS | US* | Y | `communication-professionals-ai-trainer` |
| 62 | Engineering Professional | ≤ $100/hr | — | US* | Y | `engineering-professional-ai-trainer` |
| 63 | Environmental Science Professional | ≤ $100/hr | BA/BS | US* | Y | `environmental-science-professional-ai-trainer` |
| 64 | Financial Services Professionals | ≤ $100/hr | BA/BS | US* | Y | `financial-services-professionals` |
| 65 | Firefighting Captain and Supervisors | ≤ $100/hr | 4+ Years of experience | US* | Y | `firefighting-captain-ai-trainer` |
| 66 | GRE/GMAT Quantitative Instructor | ≤ $100/hr | BA/BS, MA/MS | US* | N | `gre-instructor` |
| 67 | Geoscience Teachers, Postsecondary | ≤ $100/hr | 4+ Years of experience | US* | Y | `geoscience-teachers-ai-trainer` |
| 68 | Geoscientists | ≤ $100/hr | 4+ Years of experience | US* | Y | `geoscientists-ai-trainer` |
| 69 | Music Professional | ≤ $100/hr | MA/MS, PhD, Postdocs | US* | Y | `music-expert-ai-trainer-(ph-ds-or-postdocs)` |
| 70 | Pharmacy Expert | ≤ $100/hr | MA/MS | US* | Y | `pharmacy-expert-(master-s)` |
| 71 | Pharmacy Expert | ≤ $100/hr | PhD, Postdocs | US* | Y | `pharmacy-expert-(phd)` |
| 72 | Technical Writers | ≤ $100/hr | BA/BS | US* | Y | `technical-writing-expert` |
| 73 | Electrical Engineering Expert (Canada) | ≤ $96/hr | MA/MS, PhD, Postdocs | Canada (Have Canadian work authorization) | N | `electrical-engineer-expert-canada` |
| 74 | Embedded Systems & RF Engineer (Canada) | ≤ $96/hr | MA/MS, PhD, Postdocs | Canada (Based in Canada) | N | `embedded-systems-rf-engineer-canada` |
| 75 | Power Systems Engineer (Canada) | ≤ $96/hr | MA/MS, PhD, Postdocs | Canada (Based in Canada) | N | `power-systems-engineer-expert-canada` |
| 76 | Semiconductor & Chip Design Engineer (Canada) | ≤ $96/hr | MA/MS, PhD, Postdocs | Canada (Based in Canada) | N | `semiconductor-chip-design-engineer-canada` |
| 77 | Civil Engineering Expert | ≤ $90/hr | BA/BS, MA/MS, PhD, Postdocs | US (Based in the United States) | Y | `civil-engineering-expert` |
| 78 | Mechanical Engineering Expert | ≤ $90/hr | BA/BS, MA/MS, PhD, Postdocs | US (Based in the United States) | Y | `mechanical-engineer` |
| 79 | Table Games Managers | ≤ $90/hr | 4+ Years of experience | US* | Y | `casino-professionals` |
| 80 | Music Expert | ≤ $88/hr | MA/MS | US* | Y | `music-expert-ai-trainer-(master-s)` |
| 81 | Billing Analyst | ≤ $85/hr | BA/BS, MA/MS, PhD, Postdocs | US* | N | `billing-analyst` |
| 82 | Completions Engineer | ≤ $85/hr | BA/BS, MA/MS, PhD, Postdocs | US* | N | `completions-engineer` |
| 83 | Customer Ops Analyst | ≤ $85/hr | BA/BS, MA/MS, PhD, Postdocs | US* | N | `customer-ops-analyst` |
| 84 | Distribution Ops Analyst | ≤ $85/hr | BA/BS, MA/MS, PhD, Postdocs | US* | N | `distribution-ops-analyst` |
| 85 | Drilling Engineer | ≤ $85/hr | BA/BS, MA/MS, PhD, Postdocs | US* | N | `drilling-engineer` |
| 86 | Drilling Superintendent | ≤ $85/hr | BA/BS, MA/MS, PhD, Postdocs | US* | N | `drilling-superintendent` |
| 87 | Drilling/Production Engineer | ≤ $85/hr | BA/BS, MA/MS, PhD, Postdocs | US* | N | `drilling-production-engineer` |
| 88 | Electrician | ≤ $85/hr | BA/BS, MA/MS, PhD, Postdocs | US* | N | `electrician` |
| 89 | Energy Accountant | ≤ $85/hr | BA/BS, MA/MS, PhD, Postdocs | US* | N | `energy-accountant` |
| 90 | Environmental Analyst | ≤ $85/hr | BA/BS, MA/MS, PhD, Postdocs | US* | N | `environmental-analyst` |
| 91 | Estimator | ≤ $85/hr | BA/BS, MA/MS, PhD, Postdocs | US* | N | `estimator` |
| 92 | GIS Analyst | ≤ $85/hr | BA/BS, MA/MS, PhD, Postdocs | US* | N | `gis-analyst` |
| 93 | Generation Asset Analyst | ≤ $85/hr | BA/BS, MA/MS, PhD, Postdocs | US* | N | `generation-asset-analyst` |
| 94 | Maintenance Planner | ≤ $85/hr | BA/BS, MA/MS, PhD, Postdocs | US* | N | `maintenance-planner` |
| 95 | Meter Data Analyst | ≤ $85/hr | BA/BS, MA/MS, PhD, Postdocs | US* | N | `meter-data-analyst` |
| 96 | Plant Performance Engineer | ≤ $85/hr | BA/BS, MA/MS, PhD, Postdocs | US* | N | `plant-performance-engineer` |
| 97 | Pre-construction Manager | ≤ $85/hr | BA/BS, MA/MS, PhD, Postdocs | US* | N | `pre-construction-manager` |
| 98 | Process Safety Engineer | ≤ $85/hr | BA/BS, MA/MS, PhD, Postdocs | US* | N | `process-safety-engineer` |
| 99 | Production Engineer | ≤ $85/hr | BA/BS, MA/MS, PhD, Postdocs | US* | N | `production-engineer` |
| 100 | Project Engineer | ≤ $85/hr | BA/BS, MA/MS, PhD, Postdocs | US* | N | `project-engineer` |
| 101 | Psychology Expert | ≤ $85/hr | PhD, Postdocs | US* | Y | `psychology-expert-(phd)` |
| 102 | REC Trader | ≤ $85/hr | BA/BS, MA/MS, PhD, Postdocs | US* | N | `rec-trader` |
| 103 | Regulatory Analyst | ≤ $85/hr | BA/BS, MA/MS, PhD, Postdocs | US* | N | `regulatory-analyst` |
| 104 | Reliability Engineer | ≤ $85/hr | BA/BS, MA/MS, PhD, Postdocs | US* | N | `reliability-engineer` |
| 105 | Solar Design Engineer | ≤ $85/hr | BA/BS, MA/MS, PhD, Postdocs | US* | N | `solar-design-engineer` |
| 106 | Utility Technician | ≤ $85/hr | BA/BS, MA/MS, PhD, Postdocs | US* | N | `utility-technician` |
| 107 | Well Cost Analyst | ≤ $85/hr | BA/BS, MA/MS, PhD, Postdocs | US* | N | `well-cost-analyst` |
| 108 | Nuclear Engineer | ≤ $80/hr | 4+ Years of experience | US* | N | `nuclear-engineer` |
| 109 | Occupational Health Specialist Ai Trainer | ≤ $80/hr | 4+ Years of experience | US* | Y | `occupational-health-specialist-ai-trainer` |
| 110 | Category Manager | ≤ $80/hr | Assoc., BA/BS, MA/MS, PhD, Postdocs | US* | Y | `category-manager` |
| 111 | Construction Project Manager | ≤ $80/hr | Assoc., BA/BS, MA/MS, PhD, Postdocs | US* | Y | `construction-project-manager` |
| 112 | Corporate Finance Analyst | ≤ $80/hr | BA/BS, MA/MS, PhD, Postdocs | US* | Y | `corporate-finance-analyst` |
| 113 | Demand Planner | ≤ $80/hr | Assoc., BA/BS, MA/MS, PhD, Postdocs | US* | Y | `demand-planner` |
| 114 | ESG Analyst | ≤ $80/hr | BA/BS, MA/MS, PhD, Postdocs | US* | Y | `esg-analyst` |
| 115 | Energy Auditor | ≤ $80/hr | BA/BS, MA/MS, PhD, Postdocs | US* | Y | `energy-auditor` |
| 116 | Energy Professional | ≤ $80/hr | BA/BS, MA/MS, PhD, Postdocs | US* | Y | `energy-professional` |
| 117 | Energy Project Estimator | ≤ $80/hr | BA/BS, MA/MS, PhD, Postdocs | US* | Y | `energy-project-estimator` |
| 118 | FP&A Analyst | ≤ $80/hr | Assoc., BA/BS, MA/MS, PhD, Postdocs | US* | Y | `fpa-analyst` |
| 119 | Finance Professional | ≤ $80/hr | BA/BS, MA/MS, PhD, Postdocs | US* | Y | `finance-professional` |
| 120 | Fine Art and Music Professionals | ≤ $80/hr | BA/BS | US* | Y | `creative-industry-expert` |
| 121 | Inventory Control Manager | ≤ $80/hr | Assoc., BA/BS, MA/MS, PhD, Postdocs | US* | Y | `inventory-control-manager` |
| 122 | Land Administrator | ≤ $80/hr | BA/BS, MA/MS, PhD, Postdocs | US* | Y | `land-administrator` |
| 123 | Linguistics Expert | ≤ $80/hr | MA/MS, PhD, Postdocs | US (Must have US work authorization) | Y | `linguistics-expert` |
| 124 | Logistics Manager | ≤ $80/hr | Assoc., BA/BS, MA/MS, PhD, Postdocs | US* | Y | `retail-logistics-manager` |
| 125 | Materials Modeling Engineer | ≤ $80/hr | BA/BS, MA/MS, PhD, Postdocs | US* | Y | `materials-modeling-engineer` |
| 126 | Media Production Professionals | ≤ $80/hr | BA/BS | US* | Y | `media-production-professionals-ai-trainer` |
| 127 | Merchandise Planner | ≤ $80/hr | Assoc., BA/BS, MA/MS, PhD, Postdocs | US* | Y | `merchandise-planner` |
| 128 | Merchandising & Category Management Specialist | ≤ $80/hr | Assoc., BA/BS, MA/MS, PhD, Postdocs | US* | Y | `merchandising-category-management-specialist` |
| 129 | Power Market Analyst | ≤ $80/hr | BA/BS, MA/MS, PhD, Postdocs | US* | Y | `power-market-analyst` |
| 130 | Power Systems Engineer | ≤ $80/hr | BA/BS, MA/MS, PhD, Postdocs | US* | N | `power-systems-engineer` |
| 131 | Pricing Analyst | ≤ $80/hr | Assoc., BA/BS, MA/MS, PhD, Postdocs | US* | Y | `pricing-analyst` |
| 132 | Process Engineer | ≤ $80/hr | BA/BS, MA/MS, PhD, Postdocs | US* | Y | `process-engineer` |
| 133 | Procurement & Contracts Manager | ≤ $80/hr | Assoc., BA/BS, MA/MS, PhD | US* | Y | `procurement-manager` |
| 134 | Project Controls Engineer | ≤ $80/hr | BA/BS, MA/MS, PhD, Postdocs | US* | Y | `project-controls-engineer` |
| 135 | Renewable Energy Analyst | ≤ $80/hr | BA/BS, MA/MS, PhD, Postdocs | US* | Y | `renewable-energy-analyst` |
| 136 | Renewable Energy Engineer | ≤ $80/hr | BA/BS, MA/MS, PhD, Postdocs | US* | N | `renewable-energy-engineer` |
| 137 | Reservoir Engineer | ≤ $80/hr | BA/BS, MA/MS, PhD, Postdocs | US* | N | `reservoir-engineer` |
| 138 | Retail Finance Director | ≤ $80/hr | Assoc., BA/BS, MA/MS, PhD, Postdocs | US* | Y | `retail-finance-director` |
| 139 | Retail Marketing Manager | ≤ $80/hr | Assoc., BA/BS, MA/MS, PhD, Postdocs | US* | Y | `retail-marketing-manager` |
| 140 | Retail Operations Manager | ≤ $80/hr | Assoc., BA/BS, MA/MS, PhD, Postdocs | US* | Y | `retail-operations-manager` |
| 141 | Revenue, Demand & Supply Planning Professional | ≤ $80/hr | Assoc., BA/BS, MA/MS, PhD, Postdocs | US* | Y | `demand-supply-pricing-planner` |
| 142 | Security Engineer | ≤ $80/hr | BA/BS, MA/MS, PhD, Postdocs | US* | Y | `cyber-security-expert` |
| 143 | Store Manager | ≤ $80/hr | Assoc., BA/BS, MA/MS, PhD, Postdocs | US* | Y | `store-manager` |
| 144 | Store Operation Manager | ≤ $80/hr | Assoc., BA/BS, MA/MS, PhD, Postdocs | US* | Y | `store-operation-manager` |
| 145 | Subsurface & Reservoir Engineer | ≤ $80/hr | BA/BS, MA/MS, PhD, Postdocs | US* | Y | `subsurface-reservoir-engineer` |
| 146 | Thermal Plant Performance & Emissions Analyst | ≤ $80/hr | BA/BS, MA/MS, PhD, Postdocs | US* | Y | `thermal-plant-performance-analyst` |
| 147 | Advertising Sales Ai Trainer | ≤ $75/hr | 4+ Years of experience | US* | Y | `advertising-sales-ai-trainer` |
| 148 | Archivist Ai Trainer | ≤ $75/hr | 4+ Years of experience | US* | Y | `archivist-ai-trainer` |
| 149 | Archivists Ai Trainer | ≤ $75/hr | 4+ Years of experience | US* | Y | `archivists-ai-trainer` |
| 150 | Brokerage Clerks Ai Trainer | ≤ $75/hr | 4+ Years of experience | US* | Y | `brokerage-clerks-ai-trainer` |
| 151 | Calibration Technologists Ai Trainer | ≤ $75/hr | 4+ Years of experience | US* | Y | `calibration-technologists-ai-trainer` |
| 152 | Credit Counselors Ai Trainer | ≤ $75/hr | 4+ Years of experience | US* | Y | `credit-counselors-ai-trainer` |
| 153 | Order Clerks Ai Trainer | ≤ $75/hr | 4+ Years of experience | US* | Y | `order-clerks-ai-trainer` |
| 154 | Private Detectives Ai Trainer | ≤ $75/hr | 4+ Years of experience | US* | Y | `private-detectives-ai-trainer` |
| 155 | Procurement Clerks Ai Trainer | ≤ $75/hr | 4+ Years of experience | US* | Y | `procurement-clerks-ai-trainer` |
| 156 | Therapy Professional Ai Trainer | ≤ $75/hr | 4+ Years of experience | US* | Y | `therapy-professional-ai-trainer` |
| 157 | AI & Machine Learning Researcher | ≤ $75/hr | BA/BS, MA/MS, PhD, Postdocs | US* | Y | `ai-ml-researcher` |
| 158 | Administrative & Support Professionals | ≤ $75/hr | BA/BS | US* | Y | `administrative-and-support-expert` |
| 159 | Aerospace Engineering Professional | ≤ $75/hr | BA/BS | US* | Y | `aerospace-engineering-professional` |
| 160 | Bioinformatics/Computational Biology Expert | ≤ $75/hr | MA/MS, PhD, Postdocs | US (Must have US work authorization) | Y | `bioinformatics-computational-biology-expert` |
| 161 | Career and Technical Education Professors | ≤ $75/hr | 4+ Years of experience | US* | Y | `career-and-technical-education-professors` |
| 162 | Cartographers and Photogrammetrists | ≤ $75/hr | 4+ Years of experience | US* | Y | `cartographers-ai-trainer` |
| 163 | Claims Specialist | ≤ $75/hr | 4+ Years of experience | US* | Y | `insurance-clerks-ai-trainer` |
| 164 | Compensation Analyst | ≤ $75/hr | — | US* | Y | `compensation-specialists-ai-trainer` |
| 165 | Computer Science Expert | ≤ $75/hr | PhD, Postdocs | US* | Y | `computer-science-expert-ai-trainer-(ph-ds-or-postdocs)` |
| 166 | Cost Estimators | ≤ $75/hr | BA/BS | US* | Y | `cost-estimating-expert-ai-trainer` |
| 167 | Credit Processor | ≤ $75/hr | 4+ Years of experience | US* | Y | `credit-clerks-ai-trainer` |
| 168 | Education Professional | ≤ $75/hr | — | US* | Y | `learning-development-expert` |
| 169 | Engineering Expert | ≤ $75/hr | PhD, Postdocs | US* | Y | `engineering-expert-ai-trainer-(ph-ds-or-postdocs)` |
| 170 | Engineering Expert  | ≤ $75/hr | BA/BS | US* | N | `engineering-expert-(bachelor-s)-ai-trainer` |
| 171 | Fundraising Professionals | ≤ $75/hr | BA/BS | US* | Y | `fundraising-expert` |
| 172 | Geological Technicians | ≤ $75/hr | 4+ Years of experience | US* | Y | `geological-technicians-ai-trainer` |
| 173 | Healthcare Administrative Professional | ≤ $75/hr | BA/BS | US* | Y | `healthcare-administration-expert` |
| 174 | Human Resources Professional | ≤ $75/hr | BA/BS, MA/MS, PhD, Postdocs | US* | Y | `human-resources-professional` |
| 175 | Logistics & Planning Professionals | ≤ $75/hr | BA/BS | US* | Y | `logistics-and-planning-expert` |
| 176 | Machine Learning Expert | ≤ $75/hr | PhD, Postdocs | US* | Y | `machine-learning-expert` |
| 177 | Math Expert | ≤ $75/hr | PhD, Postdocs | US* | Y | `math-ai-trainer` |
| 178 | Mechanical CAD Expert | ≤ $75/hr | BA/BS, MA/MS, PhD, Postdocs | US (Must have US work authorization) | Y | `mechanical-cad-expert` |
| 179 | Mechanical Engineering Expert | ≤ $75/hr | BA/BS | US* | Y | `mechanical-engineering-expert(bachelor-s)` |
| 180 | Physics Expert | ≤ $75/hr | PhD, Postdocs | US* | Y | `physics-expert` |
| 181 | Robotics Engineering Expert | ≤ $75/hr | BA/BS, MA/MS, PhD, Postdocs | US (Must have US work authorization) | Y | `robotics-engineering-expert` |
| 182 | Sociology Professor | ≤ $75/hr | MA/MS, PhD, Postdocs | US* | Y | `sociology-professor-ai-trainer` |
| 183 | Statistical Modeling Researcher | ≤ $75/hr | BA/BS, MA/MS, PhD, Postdocs | US* | Y | `statistical-modeling-researcher` |
| 184 | Statistician | ≤ $75/hr | BA/BS, MA/MS, PhD, Postdocs | US* | Y | `statistician` |
| 185 | Technical Support Expert | ≤ $75/hr | BA/BS | US* | Y | `technical-support-expert` |
| 186 | Wholesale Professionals | ≤ $75/hr | BA/BS | US* | Y | `wholesale-professionals-ai-trainer` |
| 187 | Civil Engineer (Canada) | ≤ $72/hr | BA/BS, MA/MS, PhD, Postdocs | Canada (Have Canadian work authorization) | Y | `civil-engineer-canada` |
| 188 | Mechanical Engineering Expert (Canada) | ≤ $72/hr | BA/BS, MA/MS, PhD, Postdocs | Canada (Based in Canada) | N | `mechanical-engineer-canada` |
| 189 | Adversarial Prompt Expert | ≤ $65/hr | BA/BS, MA/MS, PhD, Postdocs | US* | Y | `adversarial-prompt-expert` |
| 190 | Linguistics Expert (Germany) | ≤ $65/hr | MA/MS, PhD, Postdocs | Germany (Must have German work authorization) | N | `linguistics-expert-(germany)` |
| 191 | Retail Professionals | ≤ $65/hr | BA/BS | US* | Y | `retail-professionals-ai-trainer` |
| 192 | Physics Expert (India) | ≤ $63/hr | MA/MS, PhD, Postdocs | India (Must have Indian work authorization) | N | `physics-expert-india` |
| 193 | Physics Expert (Mexico) | ≤ $63/hr | MA/MS, PhD, Postdocs | Mexico (Must have Mexican work authorization) | N | `physics-expert-mexico` |
| 194 | Biology Expert (Canada) | ≤ $61/hr | PhD, Postdocs | Canada | Y | `biology-expert-phd-canada` |
| 195 | Real Estate Concierges Ai Trainer | ≤ $60/hr | 4+ Years of experience | US* | Y | `real-estate-concierges-ai-trainer` |
| 196 | Telemarketer Ai Trainer | ≤ $60/hr | 4+ Years of experience | US* | Y | `telemarketer-ai-trainer` |
| 197 | Telephone Operators Ai Trainer | ≤ $60/hr | 4+ Years of experience | US* | Y | `telephone-operators-ai-trainer` |
| 198 | Hospitality Expert | ≤ $60/hr | BA/BS | US* | Y | `hospitality-expert(bachelor-s)` |
| 199 | Rental and Leasing Professionals | ≤ $60/hr | BA/BS | US* | Y | `rental-and-leasing-professionals-ai-trainer` |
| 200 | Biology Expert | ≤ $55/hr | MA/MS | US* | Y | `biology-expert-ai-trainer-masters` |
| 201 | Engineering Expert  | ≤ $55/hr | MA/MS | US* | Y | `engineering-expert-ai-trainer-(master-s)` |
| 202 | Psychology Expert | ≤ $55/hr | MA/MS | US* | Y | `psychology-expert-(master-s)` |
| 203 | Biomedical Engineering Expert | ≤ $50/hr | BA/BS | US* | N | `biomedical-engineering-expert-(bachelor-s)-ai-trainer` |
| 204 | Chemistry Specialist  | ≤ $50/hr | MA/MS | US* | N | `chemistry-expert-ai-trainer-(master-s)` |
| 205 | Industrial Engineering Expert | ≤ $50/hr | BA/BS | US* | Y | `indusrtial-engineering-expert(bachelor-s)` |
| 206 | Math Specialist | ≤ $50/hr | MA/MS | US* | Y | `math-expert-ai-trainer-(master-s)` |
| 207 | Music Content Analyst - AI Trainer | ≤ $50/hr | BA/BS | US* | Y | `music-content-analyst-ai-trainer` |
| 208 | Nursing Expert | ≤ $50/hr | BA/BS | US* | Y | `nursing-expert(bachelor-s)` |
| 209 | Photo Editing Expert | ≤ $50/hr | BA/BS | US* | Y | `photo-editing-expert` |
| 210 | Physics Expert | ≤ $50/hr | MA/MS | US* | Y | `physics-expert-ai-trainer-(master-s)` |
| 211 | Physics Specialist | ≤ $50/hr | MA/MS | US* | N | `physics-expert-(bachelor-s)-ai-trainer` |
| 212 | Quantitative Finance Researcher (Master's) | ≤ $50/hr | BA/BS, MA/MS | US* | Y | `quantitative-finance-specialist` |
| 213 | Theater and Vocal Arts Expert | ≤ $50/hr | BA/BS, MA/MS, PhD, Postdocs | US* | Y | `vocal-arts-expert` |
| 214 | STEM PhD (EU) | ≤ $48/hr | PhD, Postdocs | EU/UK | Y | `stem-phd-eu` |
| 215 | Bioinformatics/Computational Biology Expert (India) | ≤ $47/hr | MA/MS, PhD, Postdocs | India (Must have Indian work authorization) | N | `bioinformatics-computational-biology-expert-india` |
| 216 | Computational Chemistry Expert (India) | ≤ $47/hr | MA/MS, PhD, Postdocs | India (Must have Indian work authorization) | N | `computational-chemistry-expert-india` |
| 217 | Linguistics Expert (India) | ≤ $47/hr | MA/MS, PhD, Postdocs | India (Must have Indian work authorization) | N | `linguistics-expert-india` |
| 218 | Mathematics Expert (India) | ≤ $47/hr | PhD, Postdocs | India (Must have Indian work authorization) | N | `mathematics-expert-india` |
| 219 | Mechanical CAD Expert (India) | ≤ $47/hr | BA/BS, MA/MS, PhD, Postdocs | India (Must have Indian work authorization) | N | `mechanical-cad-expert-india` |
| 220 | Robotics Engineering Expert (India) | ≤ $47/hr | BA/BS, MA/MS, PhD, Postdocs | India (Must have Indian work authorization) | N | `robotics-engineering-expert-india` |
| 221 | AI Evaluation Specialist | ≤ $40/hr | Assoc., BA/BS | US* | N | `generalist-bachelor-ai-eveluation-specialist` |
| 222 | Research Study Participant (Paid, In-Person) | ≤ $40/hr | Assoc., BA/BS, MA/MS, PhD, Postdocs New York, NY | US* | N | `research-study-participant-paid-in-person` |
| 223 | AI Trainer - Generalist | ≤ $30/hr | Assoc., BA/BS | US* | N | `generalist-bachelor-ai-trainer` |
| 224 | Generalist | ≤ $30/hr | Assoc., BA/BS | US* | N | `generalist-bachelor-s2` |
| 225 | Japanese AI Evaluation Specialist (Japan) | ≤ $30/hr | BA/BS | Japan | N | `japanese-ai-evaluation-specialist` |
| 226 | Korean AI Evaluation Specialist (South Korea) | ≤ $30/hr | BA/BS | South Korea | N | `korean-ai-evaluation-specialist` |
| 227 | STEM PhD (LATAM) | ≤ $30/hr | PhD, Postdocs | LATAM | Y | `stem-phd-latam` |
| 228 | Software Engineer (India) | ≤ $25/hr | (invite-only) | India | N | `software-engineer-(india)` |
| 229 | Spanish AI Evaluation Specialist (Mexico) | ≤ $25/hr | BA/BS | Mexico | N | `spanish-ai-evaluation-specialist` |
| 230 | AI Evaluation Specialist | ≤ $15/hr (~$21/hr CAD) | Assoc., BA/BS, MA/MS | Canada (Must be based in Canada) | N | `ai-evaluation-specialist-canada` |
| 231 | Bahasa Indonesian AI Evaluation Specialist (Indonesia) | ≤ $15/hr | BA/BS | Indonesia | N | `bahasa-indonesian-ai-evaluation-specialist` |