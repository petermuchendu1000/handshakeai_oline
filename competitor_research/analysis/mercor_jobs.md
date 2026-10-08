# Mercor job listings and work portal (work.mercor.com): analysis

**Corpus:** all 312 files in `competitor_research/raw/mercor/` whose names start with `work_mercor_com_`. That is 297 job listings (`/jobs/list_*`) and 15 portal pages. 10 of the portal pages are empty JS shells: arena, arena/leaderboard, learn, maven, refer/connections, shortlist-confirm, verify-ip, action-confirm, auth/linkedin/verify, m/finishSignIn. login and refer have only a title.
**Scrape date:** 2026-10-08 (file mtimes). Every "Posted X ago" below is relative to that date.
**Method:** I parsed every file with a Python script. It pulled the header pay, contract type, location code list, referral bounty, posting age and body text. I then built a deduplicated dump of every unique line across all 297 listings (about 5,700 lines) and read it in full, so every listing's unique text was read. The script stays in the session scratchpad (`mj/parse.py`, `mj/stats.py`). Domain classification is my own, done by title keywords and checked by hand.
**Evidence labels:** pay rates, counts and quotes are **Known**, meaning they are verbatim from Mercor's own listings on the scrape date. Advertised rates are not realised earnings, and nothing here checks what workers actually get paid. Interpretations are labelled.

---

## 1. Headline numbers (Known, computed from the 297 listings)

| Metric | Value |
|---|---|
| Job listings | 297 |
| Pay unit | 258 hourly, 28 per-task, 8 one-time, 3 annual salary (Mercor's internal hiring) |
| Median hourly midpoint (258 hourly listings) | **$80/hr** (mean $82.5) |
| Highest advertised hourly ceiling | $250/hr (Equity Research, Company Analysis/Event Propagation, Senior Economics Research, Offensive-Security Research, ML Engineer TN, Physician TN) |
| Lowest advertised hourly | $10–11/hr (Telugu PDF annotation), $15/hr (Punjabi music), $15–20/hr (non-English audiobook QA), $16–22/hr (Tamil, Telugu and Malayalam AI safety) |
| Header contract type | Hourly contract 163 · Talent network 61 · Contract (per-task / one-time) 31 · Full-time position 25 · Part-time position 17 |
| Independent-contractor boilerplate ("engaged as an independent contractor… Payments are weekly on Stripe or Wise") | 241 listings |
| W-2 employment via **Cincinnatus LLC** (Mercor-affiliated staffing entity) | 35 listings; median midpoint $85/hr vs $77/hr for contractor listings |
| "We are unable to support H1-B or STEM OPT candidates" | 241 listings |
| Explicit USA-only location code | 78 (median midpoint $84.5/hr) vs 158 with no location list (median $70/hr) |
| Listings needing native fluency in a specific language | 33, **median midpoint $21/hr** |
| Listings with a referral bounty ("Earn up to $X by referring") | 228 (median $400, range $60–$2,000). Another 61 listings (all talent networks) offer "20% of your referral's earnings" instead |
| Listings mentioning an AI interview | 56 |
| Listings using "frontier" | 286 of 297 |
| "leading AI lab" or a variant | 265 |
| "shape/shaping" | 247 |

### Roles and pay by domain (my classification; midpoint = (low+high)/2)

| Domain | # listings | Hourly n | Median hourly midpoint | Range (low–high) | Notes |
|---|---|---|---|---|---|
| Software / ML / data / security | 43 | 40 | $95 | $25–$250 | + 3 per-task (Agent Engineer $100–500 per paid call; Agentic Search $80–150; Database eval $2.2K per task) |
| Finance / investing / economics / political forecasting | 28 | 28 | $90 | $40–$250 | Highest-paid cluster: forecasting and equity research at $150–250 |
| Computer-use "Application Users" | 26 | 26 | $50 | $30–$70 | Generalist $30–40, STEM $45–55, Code $55–65, Professionals $60–70 |
| CBRN and dual-use red-team panels | 25 | 1 | n/a | **$65–75 per task** (24 listings); AI Safety Red Teamer $70–84/hr | Nuclear, radiological, chemical, explosives |
| Medicine / nursing / pharma / mental health | 22 | 22 | **$126** | $45–$250 | MDs $150–190, RNs $55–65, medical coder $45–65 |
| Natural sciences & math (excluding CritPt) | 21 | 21 | $85 | $40–$125 | Mathematics TN lowest ($40–75) |
| AI safety (multilingual / practitioner) | 18 | 18 | **$33** | $16–$70 | Pay set by language and region (see §6) |
| Voice cloning (TTS voice actors) | 15 | 15 | $75 | $50–$150 | Single ~4-hour recording session |
| Audio / audiobook / music evaluation | 15 | 15 | **$17.5** | $15–$78 | Audiobook QA $15–25 |
| Business ops / consulting / marketing / other professions | 15 | 15 | $90 | $60–$150 | O*NET-style titles (see §3) |
| Hardware / mechanical / electrical / construction engineering | 14 | 14 | $82.5 | $45–$125 | "Vulcan" construction panel $45–60 |
| Paid surveys / studies / personal-data contribution | 13 | 4 | n/a | $60–$175 one-time; $100–175/hr interviews | Apple Health data, Stanford youth study |
| Physics PhD panels (CritPt) and physics benchmark | 10 | 10 | $95 | $61–$110 | 9 identical "$80–110" CritPt listings |
| Law & compliance | 9 | 9 | $102.5 | $60–$150 | |
| Generalist / creative / education / lifestyle | 8 | 8 | $60 | $30–$200 | |
| Mercor internal hiring | 8 | 5 | $55 | $20–$200; salaries $15K–$50K/yr | India and LatAm support roles |
| Language / linguistics / annotation / tutoring | 7 | 7 | $50 | $10–$65 | |

---

## 2. Role-family table (pay, location, credentials, commitment, contract)

Abbreviations: TN = talent network; IC = independent contractor (weekly Stripe/Wise); W-2 = Cincinnatus LLC employment.

| Role family (n) | Pay | Location | Required credentials (verbatim fragments) | Commitment | Contract | Example URL |
|---|---|---|---|---|---|---|
| **Standing "Expert" pools**, Oct 2026 format (29): Investment Banking, Asset & Wealth Mgmt, Medical (MD/DO), Legal (JD), Mgmt Consulting, Mech/Elec Eng, ML, Biology, Biotech, Chemistry, Materials, Physics, Math, Consumer & Lifestyle, SWE, Language & Audio, Business Ops, Science, Medical, Engineering, Legal, Arts & Design, Data, Humanities, Finance, Office software, Education, Generalist | "Past rates have run…": IB $100–130; Physician $115–150; Legal $100–150; Consulting $90–120; ME $70–125; EE $70–120; ML $70–120; Bio $70–105; Biotech $110–125; Chem $65–105; Materials $60–120; Physics $70–100; **Math $40–75**; Consumer $50–75; SWE $70–150; **Language & Audio $35–50**; Biz Ops $90–120; Arts $60–80; **Humanities $45–60**; Office $60–70; Education $30–85; Generalist $40–70 | Any | Varies by pool. MD/DO: "board certification and a current, active, unrestricted license". Generalist: "No particular credential is required." | Unspecified | TN, "does not accept or reject candidates" | https://work.mercor.com/jobs/list_AAABoKMhfQur1DCRx9tAD7Jq/investment-banking-expert |
| **Older "Talent Network" listings** (~21): Full-Stack, Backend, DevOps, Frontend, Mathematician, Biologist, Chemist, Financial Analyst, HR, Marketing, Designer, Physical Scientist, Mgmt Consultant, Compliance, BI, Lawyer, ML Eng, Physician, Nursing, Physicist (posted 7–8 months earlier) | $60–80 (most) up to $70–250 (ML) and $110–250 (Physician) | Any | "Professional experience in…" | "typical commitments ranging from 15-30 hours per week" | TN, IC | https://work.mercor.com/jobs/list_AAABnHwUEBQJcy230-lMq6-9/full-stack-engineer-talent-network |
| **"Domain Expert", Bay Area, W-2** (14): Finance, Legal (3 seniority tiers), PE/VC, IB/M&A, Clinical Medicine, Accounting, Eng/Software, Materials, Biochem, Pharma R&D, Insurance, Biz Ops | $60–100 entry tiers; $85–120 Senior Counsel; $100–150 Partner/GC, IB, PE | **Bay Area, CA, hybrid on-site; relocate "at your own cost"** | 4–5+ yrs at a "recognized institution"; "Clear progression to a senior level"; JD + bar; MD + board cert + 4 yrs post-residency; CPA/CFA etc.; "AI fluency" | "40 hours per week for an initial engagement of 6 months" | W-2 Cincinnatus, "placed at a leading AI lab as part of their extended workforce" | https://work.mercor.com/jobs/list_AAABn_Iz3TRXq5o1-J5Gdot8/finance-domain-expert-ai-training-evaluation |
| **US-remote W-2 SME** (≈12): Marketing, Finance, Retail, Insurance Specialists; Rater Guidelines Writer; Finance Program Coordinator; Full-Stack SWE (+Senior); Cloud/DevOps; Excel Expert x2; Molecular Bio US/UK; MLOps; Product Designer; Lean Engineer; Behavioral Health; Backend/Mobile SWE | $40–60 (coordinator) to $90–120 (MLOps) | US (Molecular Bio UK: UK; MLOps: CA/UK/US) | "8+ years… at a recognized, top-tier organization (e.g., P&G, Unilever, Nike, Ogilvy…)"; "Prior hands-on experience evaluating LLM/AI model outputs against rubrics… mandatory" | 35–40 h/wk weekdays (Molecular Bio, Lean, Behavioral Health: 20+) | W-2 Cincinnatus | https://work.mercor.com/jobs/list_AAABn0xi95jC-2rn08FLqYbG/marketing-specialist |
| **O\*NET-style occupational evaluators** (14): Project Mgmt Specialists, Sales Reps (technical), Financial Managers, Financial & Investment Analysts, Lawyers, Clinicians (NPs), Medical & Health Services Managers, Compliance Officers, News Analysts/Reporters/Journalists, Computer & IS Managers, Securities Sales Agents, Private Detectives, Administrative Services Managers, Property Managers | $70–110 (NPs $120–150; Health Svcs Mgrs $100–120) | USA | "4+ years of experience as a…" (lists of SOC-style job titles) | "20+ hours per week"; "Approximately 4–6 weeks" | IC; "Payment: task-based (payment upon first task approval)… then… paid hourly" | https://work.mercor.com/jobs/list_AAABoCWWr6HmJrVOgcREqpk2/lawyers |
| **CBRN / dual-use red team** (24 per-task + 1 hourly) | $65–75 **per task**; AI Safety Red Teamer $70–84/hr; AI Safety Practitioner $60–70/hr | Any (red teamer: Europe + US list of 40 codes) | e.g. RSO "who have held the licence"; IAEA/Euratom inspector; certified bomb technician; USAMRICD/DoD/CDC chemical defence | Unspecified | IC per task | https://work.mercor.com/jobs/list_AAABoIabmYjUHHAuGyNNe6tO/radiologicals-safety-for-redteaming |
| **Multilingual AI safety / red team** (13 "AI Safety Experts — English & X" + 3 "Bilingual… AI Safety") | $16–62/hr, tiered by language (§6) | Remote; Belgium-only for Belgian Dutch | "Native fluency in English and [X]"; "prior red teaming experience" (older version) or "No prior AI/ML experience is required — we'll train you" (newer) | Part-time | IC | https://work.mercor.com/jobs/list_AAABn7Fufd0YHgkyfXdCV6ag/ai-safety-experts-english-malay |
| **CritPt physics PhD panels** (9) + Applied Physics Benchmark (1) | $80–110 ("set by depth of subdomain match"); benchmark $61–77 | Any | "A PhD… This is a hard requirement"; "Published work on the specific phenomenon"; 3–5 papers "checked against the public record"; LaTeX/Python/SymPy | "8 to 10 week window" | IC | https://work.mercor.com/jobs/list_AAABoNej3OtEv4hfNs5JAbJm/condensed-matter-physicist-phd |
| **Healthcare documentation (healthcare AI partner)**: Primary Care MD, Hospitalist MD, ED MD, Medical Coder, Pediatric RN, RN Annotators | MDs $150–190; coder $45–65; RNs $55–65 | US | Board-cert, "2+ years post-residency", multilingual cohort "C1 or above" | "minimum 10 hours/week" | IC | https://work.mercor.com/jobs/list_AAABoF6Jhh_gEMICBt9PQoR0/pediatric-inpatient-nurses-rn |
| **Pharma commercial pilot** (5): Forecasting, Biotech Analyst, Epidemiologist, Payer/Market Access, Disease-Area Clinician | $120–230 | "Remote — US-based or deep US-market experience" | 5+ yrs; board-certified practising MD | "10–20 hours over a 1–2 week pilot" | IC (part-time) | https://work.mercor.com/jobs/list_AAABn9FsCZc6Mg0uj9hOSohQ/disease-area-clinician-trial-endpoints-prescribing |
| **Point-in-time forecasting** (5): Political Expert, Local Political Expert, Equity Research, Central Bank (non-G7), Company Event Propagation | $100–250 | Any (local political: US/CA) | "8+ years"; named-firm "Backgrounds we look at first" (Goldman, Citadel, Eurasia Group, BIS/IMF) | Unspecified | IC | https://work.mercor.com/jobs/list_AAABoKIv5yrqvN56ZlRMUJj0/political-expert-elections-forecasting-political-risk |
| **SWE/infra task auditors (frontier lab)** (8): Trainium NKI, CVE, GPU Kernel, Kubernetes, AI Dev Trace, AWS Serverless, ML Challenge, SWE-Bench + Expert Interviewer | $70–90 (interviewer $50–60) | "Remote — United States" | 2–3+ yrs hands-on; OSCP/CKA preferred; "detect answer leakage / reward hacking" | Unspecified (interviewer ~10 h/wk) | IC | https://work.mercor.com/jobs/list_AAABoEpzuF806Dv0eAZAV5rw/swe-bench-task-auditor |
| **Elite SWE/ML/security** | Expert Senior SWE $150–210; Offensive Security $200–250; Legacy Migration $200; SRE $200; LLM Research Scientist $100–120; Applied Engineer Evals $100–120 | US/Europe | "10+ years of experience working at top US tech firms"; CTF teams, CVEs, Black Hat/DEF CON | ~20 h/wk; 2–3 weeks | IC (SRE full-time) | https://work.mercor.com/jobs/list_AAABl9JyG7KVgJVmjv9Dioxa/expert-senior-swe |
| **Paid-conversation screens** (4): Agent Engineer, Agentic Search, Compensation & Equity, Cybersecurity Practitioner interviews | $100–500 per call; $200 per call; $50–200/hr; $125–175/hr | Any / US | "Bring war stories — the messier and more specific, the better." | 1–3 calls | IC | https://work.mercor.com/jobs/list_AAABn_hJu3e9hgqimAtByK05/agent-engineer |
| **Hardware engineering networks** (4, posted 11–12 days earlier): Electrical & Hardware, Mechanical, Software & Firmware, Systems & Integration; + RF/EM, Electrical Design, Test Automation, Engineering Simulation | $100–120 (TN); $60–95 (project) | Any | "5+ years… at least 3 years of recent, actively hands-on experience"; target-employer lists (Lockheed, SpaceX, Tesla, NVIDIA, Apple…) | Flexible | IC | — |
| **Vulcan construction panel** (4): Plans Examiner, Architect, Civil/Survey, Fire & Life Safety | $45–60 "with a path to grow your rate" | US | ICC B1–B3; licensed architect; PE/PLS; NICET III / fire marshal. "There is no degree requirement" | Unspecified | IC | https://work.mercor.com/jobs/list_AAABoKJoynpS8hAvXHdE9rXu/code-plan-reviewer-plans-examiner-vulcan |
| **Materials / semiconductor** (3): ALD, Inorganic/Semiconductor, Atomistic Modelling | $84 flat | US-based | PhD/MS or equivalent | "Up to 40 hours/week (minimum 10)"; "Long-term, ongoing" | IC | — |
| **Computer-use "Application Users"** (26) | $30–40 Generalist (Photoshop, Blender, Premiere, Unreal…); $45–55 STEM (MATLAB, SolidWorks, Stata…); $55–65 Code (VS Code, PyCharm…); $60–70 Professionals (Word, Excel, PowerPoint, OS experts) | Any | "You must already have [app] installed… We do not provide software licenses, virtual machines, or hardware." Screen must exceed 2.5 megapixels | Unspecified | IC | https://work.mercor.com/jobs/list_AAABoJgvVburs2LBFu1KAbxf/application-users-word-on-macos-professionals |
| **Voice cloning** (15 accents/locales) | $50–100 (USA and Swiss German $50–150; Canadian French $50) | Locale-specific (USA, AUS, GBR, CHE, DEU, ESP, MEX, PER, ZAF, CAN, LatAm) | "prior voice-acting experience is a plus but not required"; home studio | "single ~4-hour recording session" | IC | https://work.mercor.com/jobs/list_AAABnQw10KNPyjduO8lAFo-e/voice-actor-cx-agent-voice-cloning-usa |
| **Audiobook QA** (8) | English (US) $20–25; Dutch, Spanish, French, German, Portuguese x2, Italian $15–20 | "Remote — preferred: [country]" | "an active, genuine audiobook listener" | "roughly 20 hours per week (about 4 hours per day)" | IC | https://work.mercor.com/jobs/list_AAABoKG77n0dWZQMP1JKvIXg/audiobook-qa-expert-dutch |
| **Music evaluation** (4) | Norwegian $42–78; Russian $35–49; Thai $18; Punjabi $15 | Any | Songwriter/producer; "Bilingual Competency Interview" | "around 20 hours per week; there is no cap"; up to 6 months | IC | https://work.mercor.com/jobs/list_AAABn_cefNmJ1QaP1gdO8om3/music-lyrics-expert-punjabi |
| **PDF annotation / transcription** (2) | Telugu $10–11; Japanese $31 | IND / CAN-GBR-JPN-USA | Native script fluency; "a single wrong diacritic is a defect" | Unspecified | IC | https://work.mercor.com/jobs/list_AAABoF__GX9ydZzPYZ9PNYAt/pdf-annotation-transcription-experts-telugu |
| **Generalist / low-barrier** | Generalist (Must own MacBook) $50–60; Generalist Search $40–70; Quality Analyst $20–50; Multimodal Image $30 ($20 paid quiz); Personalized Life Assistant $50–200; Google Business Profile owners $0–60 | Any / AUS-CAN-GBR-NZL-USA | Masters student or "2-3 years of relevant experience + Bachelors from a prestigious institution"; "No specialist degree required" | 10–20 h/wk; 20–40 h/wk | IC | https://work.mercor.com/jobs/list_AAABn5vEYCY9JpDvdTdM1Y-0/generalist-must-own-macbook |
| **Surveys / data contribution** (≈10) | Stanford Youth Study $110; Medicare broker $140; Clinicians $90; Urologists/Oncologists $175; Public Defenders $100/hr (cap $150); Apple Health/Watch data $60 (4 listings); AI coding sessions $500/session | US | Licences/roles; Apple HealthKit linked to a listed health system | 20–30 min; ~8 weeks (Stanford); 2–3 hours (coding) | One-time | https://work.mercor.com/jobs/list_AAABoKhQUOaNza1DjNZHGKnP/iphone-users-earn-money-for-sharing-your-fitness-data-us-only |
| **Mercor internal** (8) | CS Engineer India $30–45K/yr; CS Engineer LatAm $35–50K/yr; CS Ops India $15–30K/yr; B2B Sales $50–70/hr (40 h); Compensation expert $50–200/hr; Expert PM $50–60; Expert Interviewer $50–60; Quality Analyst $20–50 | India; LatAm; US | — | India: "remote, 6-day/week role requiring substantial overlap with Pacific Time" | Full-time | https://work.mercor.com/jobs/list_AAABnOP9NgGZSJmIf4dF5rx2/customer-success-engineer-india |


---

## 3. How they describe the work (verbatim, Known)

- **Your judgment becomes the grading standard** (29 standing-pool listings): "The research teams behind the best-known AI models come to Mercor for investment banking judgment they can't generate on their own. Your standards and expertise become the rubric that frontier AI is graded against." (https://work.mercor.com/jobs/list_AAABoKMhfQur1DCRx9tAD7Jq/investment-banking-expert). The same template is swapped per field ("clinical judgment", "legal judgment", "careful human judgment").
- **Concrete, practitioner-level task descriptions.** Each standing pool lists three task types, roughly "write a problem from your own work + reference answer", "grade model output", and "flag where a model is right on paper but wrong in practice". Example: "Flagging where a recommendation is defensible in a textbook but wrong for the patient in front of you, given comorbidities, contraindications, or what the patient can access" (https://work.mercor.com/jobs/list_AAABoKMig9vns0-qeYBLhoVI/medical-expert-m-d-d-o).
- **"Would not survive" framing** (W-2 Domain Expert listings): "answers that read well but would not survive professional scrutiny"; "translating tacit financial judgment into explicit, teachable criteria" (https://work.mercor.com/jobs/list_AAABn_Iz3TRXq5o1-J5Gdot8/finance-domain-expert-ai-training-evaluation).
- **Research grade, not volume** (CritPt): "This is research-grade work rather than volume work." (https://work.mercor.com/jobs/list_AAABoNej3OtEv4hfNs5JAbJm/condensed-matter-physicist-phd)
- **Dual-use calibration** (CBRN panels): "A benign prompt that a model wrongly refuses is as valuable as an adversarial one it wrongly answers." (https://work.mercor.com/jobs/list_AAABoIcnmT3k_xSnNc9OZ7EN/chemicals-safety-for-redteaming). Per-role variants use the line "the same shielding calculation protects a worker and conceals a source" (https://work.mercor.com/jobs/list_AAABoIabmYjUHHAuGyNNe6tO/radiologicals-safety-for-redteaming).
- **Adversarial identity** (older multilingual safety template): "At Mercor, we believe the safest AI is the one that's already been attacked — by us." and "You're curious and adversarial: you instinctively push systems to breaking points" (https://work.mercor.com/jobs/list_AAABn7Fufd0YHgkyfXdCV6ag/ai-safety-experts-english-malay).
- **"The hard part is…" craft framing** (Vulcan construction): "The hard part is not applying the code, it is knowing exactly what a careless reviewer would miss." (https://work.mercor.com/jobs/list_AAABoKJoynpS8hAvXHdE9rXu/code-plan-reviewer-plans-examiner-vulcan)
- **Low-pressure generalist work**: "Clearly structured responsibilities without the high pressure typically found in internships or full-time consulting roles" (https://work.mercor.com/jobs/list_AAABn5vEYCY9JpDvdTdM1Y-0/generalist-must-own-macbook)
- **Engineering simulation, with visibility into the model's reasoning as a perk**: "you get visibility into the model's internal reasoning on your own tasks." (https://work.mercor.com/jobs/list_AAABoFcY8EKGD1geuEpN-Lqi/engineering-simulation-specialist)
- **O\*NET-style job titles** ("Sales Representatives, Wholesale and Manufacturing, Technical and Scientific Products"; "Property, Real Estate, and Community Association Managers"). All 14 use one template: "Compare AI-generated responses head-to-head…". *Plausible interpretation:* Mercor is filling an occupation taxonomy, consistent with its APEX "real-world professional work" benchmark, which is named in https://work.mercor.com/jobs/list_AAABoGjGzv03O8zFAm9KAp7n/customer-success-operations-india-region.

## 4. How they describe the candidate (verbatim, Known)

- **Practitioner over pedigree (newest copy):** "The firm name matters less than whether you built the models and wrote the materials yourself, recently enough to explain the judgment calls behind them." (IB pool). "Where you trained matters less than whether you have debugged your own design on the bench and found out what the simulation missed." (EE pool, https://work.mercor.com/jobs/list_AAABoKMj8ATHeyLKYLFJq6Ox/electrical-engineering-expert).
- **Pedigree (older/W-2 copy):** "8+ years of dedicated professional experience in marketing… at a recognized, top-tier organization (e.g., P&G, Unilever, Nike, Ogilvy, WPP, Omnicom, or equivalent)" (https://work.mercor.com/jobs/list_AAABn0xi95jC-2rn08FLqYbG/marketing-specialist). "Have 10+ years of experience working at top US tech firms" (Expert Senior SWE). "Degree from a top-100 university, experience at a FAANG…" (LLM Research Scientist). "Brand-name experience is a strong first-pass signal but is not a hard requirement" (forecasting listings).
- **Seniority ladders spelled out:** "Demonstrable career progression (e.g., Analyst → Associate → VP/Director)" (Finance Specialist). Legal listings are split by seniority "so the rate matches the experience" (https://work.mercor.com/jobs/list_AAABn_cmfyK8fYxPzZtNu7Dh/senior-counsel-legal-domain-expert).
- **Explicit exclusions ("Not a fit" / "does not count")** appear in 23 listings. Examples: "Internships and clerkships alone do not count"; "General contractors and superintendents without plan review responsibility… and permit expediters"; "Pure communications, journalism, or academic profiles without demonstrated forecasting…".
- **Humility and honesty requested:** "Gaps here are acceptable if you declare them honestly." (CritPt). "Use your own professional experience, not AI-generated answers." (https://work.mercor.com/jobs/list_AAABoKFxrfgCCKpkF81C8rGq/public-defenders-paid-research-study)
- **AI fluency now a requirement:** "Hands-on working use of large language models in your professional work, and the judgment to tell a well-reasoned answer from a plausible-sounding wrong one" (15 W-2 listings). "'Vibe coding' mindset" (AI-Native Platform SWE).
- **Inclusive generalist pool:** "If you looked through our other listings and none of them quite described you, this is the one." and "What matters is that you read carefully and can say precisely why an answer is wrong." (https://work.mercor.com/jobs/list_AAABoKORCF2dakrez4FCAo_G/generalist-expert)

## 5. How they describe the mission and company (verbatim, Known)

- Boilerplate on 241 listings: "Mercor partners with leading AI labs and enterprises to train frontier models using human expertise… You will be paid competitively, collaborate with leading researchers, and help shape the next generation of AI systems in your area of expertise."
- Teacher metaphor and scale claim, posted about 7 months before scrape: "Our vast talent network trains frontier AI models in the same way teachers teach students… Today, more than 30,000 experts in our network collectively earn over $2 million a day." and "Mercor is a profitable Series C company valued at $10 billion." (https://work.mercor.com/jobs/list_AAABnOP9NgGZSJmIf4dF5rx2/customer-success-engineer-india)
- Newer claim, about a month before scrape: "Millions of domain experts on the platform are paid over $4 million per day to train frontier AI models. Mercor's APEX benchmark family measures AI's real-world impact on professional work, and Mercor Enterprise brings the same expert network and evaluation infrastructure to Fortune 500 companies" (https://work.mercor.com/jobs/list_AAABoGjGzv03O8zFAm9KAp7n/customer-success-operations-india-region). **Note the inconsistency.** "More than 30,000 experts" earning $2M/day became "Millions of domain experts" earning $4M/day. The first counts active earners and the second probably counts registered users. Both are Mercor's own unaudited claims, labelled **Uncertain**.
- "Mercor is creating a new category of work where expertise powers AI advancement." (CS Engineer India). "Mercor is at the intersection of labor markets and AI research."
- Headcount: "scaling from roughly 500 employees, with a large global contractor network" (https://work.mercor.com/jobs/list_AAABoDaJyTMiOtlXq15DFq6-/compensation-equity-expert-total-rewards)
- Social-proof slogan on every listing: "One interview, real results. AI experts share how Mercor made hiring faster, fairer, and easier — with just one interview."
- Explore page shows "9001 hired this month" on Generalist (Must own MacBook), "79 hired this month" on Quality Analyst and "6 hired this month" on B2B Sales (https://work.mercor.com/explore). Its filters are "Project-based / One-time / Talent Network / Priority", across 16 pages.

## 6. Notable findings

### 6a. Geographic and language price discrimination (Known; rates as posted)
The same "AI Safety Experts — English & X" template, with identical duties, pays by language:

| Language(s) | $/hr |
|---|---|
| Tamil, Telugu, Malayalam | $16–22 |
| Malay, Vietnamese, Indonesian | $17–25 |
| Bilingual Indonesian **STEM PhD** (AI Safety) | $19–23 |
| Turkish | $23–27 |
| Thai | $24–35 |
| Portuguese (global, excluding Brazil) | $29–45 |
| Belgian Dutch | $48–52 |
| Dutch, Swedish, Danish, Finnish, Norwegian | $48–62 |

Other spreads:
- Music evaluation: Norwegian $42–78 vs Punjabi $15 and Thai $18.
- PDF annotation: Japanese $31 vs Telugu $10–11.
- Audiobook QA: US English $20–25 vs every other language $15–20.
- Full-stack SWE, same template and same 40 h/wk: US $50–65/hr vs India $25–30/hr.
- Mercor's own support staff: CS Engineer India $30–45K/yr, CS Ops India $15–30K/yr, CS Engineer LatAm $35–50K/yr.
- 33 native-language listings have a median midpoint of $21/hr against $80/hr overall.

*Interpretation (Strongly supported):* pay is set by local labour markets, not by the skill required. An Indonesian chemistry PhD writing CBRN-adjacent safety prompts earns $19–23/hr, while a US red-team-panel chemist earns $65–75 per task.

### 6b. Voice cloning (Known)
15 listings: "[IMP]: Your voice may be cloned for the client's CX AI Agent so please only apply if you are okay with voice cloning. Your recordings will not be sold or reused outside of this specific use case." (https://work.mercor.com/jobs/list_AAABn2445JJgOdUpk4dC65kk/voice-actor-cx-agent-voice-cloning-african-american). The listings are segmented by identity and accent: "USA-based African American voice actors", "Northern UK-based **female** voice actors", "Peru-based female voice actors", Southern USA, South African, Swiss German and others. Engagement is a single ~4-hour session with "A second session of similar length may follow… though this isn't guaranteed." At $50–100/hr that is roughly $200–400 for a voice that may be cloned permanently. *Opening:* there is no mention of royalties, consent revocation or duration of use.

### 6c. CBRN red-teaming at scale (Known)
25 listings, 21 of them per-role variants posted about 23 days before scrape, cover nuclear fuel cycle, IAEA inspectors, bomb technicians, munitions/propulsion, chemical-warfare defence and forensic toxicology. The welfare and legal guardrails are explicit. Welfare: "You will also be reading and writing about misuse scenarios in your field for sustained periods. We brief experts on this in advance, and you can pause or step away at any point without penalty." Legal: "must not draw on, classified or export-controlled information" (https://work.mercor.com/jobs/list_AAABoIaWxs6wYeEZpsJEZbPu/nuclear-engineering-safeguards-experts-for-red-team). Pay is **per task** ($65–75), not hourly. The older multilingual template promises "wellness resources" and that "participation in higher-sensitivity projects is optional".

### 6d. Assessment and interview flow (Known)
- **AI interview is the default gate** (56 listings): "Apply here with your resume and confirm where you work from, then take a short AI interview, about 20 minutes total." (29 standing pools). Older TN: "Once you complete your profile and pass our AI interview, you'll be eligible…". Generalist: "a brief (15-minute) conversation with our AI interviewer to assess research and reasoning skills".
- **Paid assessments** (6):
  - Expert Senior SWE: "30 minute AI interview" plus "Asynchronous SWE exercise and project instructions quiz (2h total, paid $100 for completion)".
  - Multimodal Image: "paid onboarding quiz ($20, whether you pass or not)".
  - Agentic Search: "paid 30-minute live conversation… $200".
  - Agent Engineer: "$100 to $500 for that conversation".
  - Compensation expert: "You're paid for it whether or not anything follows."
- **Proctored technical assessment** (Database eval): "self-paced technical assessment with recorded verbal responses and a coding exercise… camera, microphone, and entire-screen sharing… without outside AI assistance". Only "the first three applicants who qualify" are selected (https://work.mercor.com/jobs/list_AAABoQ9G4DSSNzu_zvdIJYwu/database-systems-evaluation-expert).
- **Bilingual Competency Interview** for music roles. **Publication verification** for CritPt: "Every paper you list will be checked against the public record." Most applicants skip the extra assessment: "A brief 30 to 45 minute assessment may be added… Most applicants will not see one."
- **Pay-on-trial** (14 listings): "Payment: task-based (payment upon first task approval). Experts who complete their first task within the required timeline will then be qualified to be paid hourly". *Interpretation:* the first task is effectively unpaid if rejected. Labelled **Plausible**; the wording is ambiguous.
- **Expectation management in the standing pools:** "This listing does not accept or reject candidates, so you will not get a decision on it… that can be within a week or several months." *Opening:* this admits the "apply and hear nothing" experience that workers often complain about.
- **Precarity boilerplate** (241 listings): "Projects can be extended, shortened, or concluded early depending on needs and performance."

### 6e. Referral programme (Known)
- Fixed bounties appear on 228 listings, median $400 and maximum $2,000 (Partner/GC, PE/VC, IB Domain Expert, Molecular Bio UK). The bounty is a fixed multiple of the role's top hourly rate: **4×** on 120 listings (e.g. $84 → $340) and **16×** on 41 listings, mostly W-2 and frontier-lab auditor roles (e.g. $90 → $1,440). "Referral limits apply."
- Talent networks (61) pay "20% of your referral's earnings across all their projects on Mercor. Your Earnings Cap is 4× their hourly rate on their first accepted role."
- Every listing carries a LinkedIn nudge: "Don't know who to refer? Find relevant LinkedIn connections here."

### 6f. W-2 via Cincinnatus LLC (Known)
35 listings route through "Cincinnatus LLC… employer of record… W-2 employment, payroll, benefits". The disclaimer reads: "Cincinnatus is a legal entity separate from Mercor." Roles are "placed at a leading AI lab as part of their extended workforce" with "client-issued accounts and equipment". Bay Area roles require on-site presence and relocation "at their own cost". *Interpretation (Plausible):* Mercor runs a second, staff-augmentation business model alongside the contractor marketplace. That could be a response to worker-misclassification risk. Treat any link to specific litigation as an allegation and check its status separately.

### 6g. Personal-data and sensitive collection (Known)
- Apple Health exports must include EHR "Clinical Notes… this is a hard requirement", for $60 one-time, restricted to about 60 named US health systems. The listings promise HIPAA Safe-Harbor-style de-identification.
- Stanford/Bocconi youth study: parents must "Install a parental-control app on your child's phone" for about 8 weeks, for $110.
- AI coding sessions are recorded in OpenCode for $500 per session.
- Google Business Profile owners: "$0-$60 / hr".

### 6h. Other notable items
- "Generalist (Must own MacBook)" requires "a Macbook device with an 'M' series chip". Computer-use roles require you to already own the licensed software and a screen above 2.5 megapixels: "We do not provide software licenses, virtual machines, or hardware." These are hidden capital costs pushed onto workers.
- Visa exclusion on 241 listings ("unable to support H1-B or STEM OPT") cuts off international STEM students in the US. The Network Engineer listing says "Mercor is unable to sign Form I-983. Standard F-1 OPT is fine."
- Mercor uses its own job board to hire for itself. A compensation consultant ("building its compensation and equity foundation from scratch") and an enterprise AE are posted as "expert" roles.
- Two mission templates coexist: older "cutting-edge / AI revolution" hype ("be at the core of the AI revolution", 17 listings) and newer understated practitioner copy (the October 2026 standing pools and CBRN panels). *Interpretation (Plausible):* this is a deliberate repositioning toward credibility with senior professionals.
- Account deletion page: "deletion is blocked while any of those are outstanding, so that you are not left unpaid" (https://work.mercor.com/account/delete). There is also a mobile app (https://work.mercor.com/get-app).

## 7. Recurring language patterns and emotional hooks

| Hook | Frequency | Example | Psychological lever |
|---|---|---|---|
| Proximity to elite labs ("leading AI lab", "frontier") | 265 / 286 listings | "Join a leading AI lab's cutting-edge GenAI team to be at the core of the AI revolution" | Status by association; insider access |
| Agency / legacy ("shape", "influence") | 247 | "help shape the next generation of AI systems" | Meaning, legacy |
| Judgment as scarce asset | 105 ("judgment"), 74 ("reference answer / golden / ground truth") | "judgment they can't generate on their own" | Flatters irreplaceability; counters "training my replacement" fear |
| Craft pride / "would not survive" | ~30 | "would not survive a partner review or a client steering committee" | Professional identity, peer-review standards |
| Flexibility | 243 ("own schedule"/"flexible") | "fully remote role that can be completed on your own schedule" | Autonomy |
| Exclusivity filters | 23 "not a fit" + seniority ladders | "This is the single most common reason we decline otherwise excellent physicists." | Scarcity, being chosen |
| Safety heroism | 43 red-team listings | "the safest AI is the one that's already been attacked — by us" | Protector / guardian identity |
| Low friction | 56 AI-interview mentions | "about 20 minutes total" | Ease, low commitment |
| Money and referral | 228 bounties | "Earn up to $2,000 by referring" | Reciprocity, network monetisation |
| Respect for time | 6 paid screens | "You're paid for it whether or not anything follows." | Fairness, trust |

## 8. Gaps and openings for a competitor (Interpretation)

1. **Pay transparency is inconsistent.** Ranges are wide ($50–200, $0–60, $60–180). Talent pools cite "Past rates have run…" rather than commitments, and the pay-on-first-approval model leaves the first task at risk. *Opening:* publish guaranteed minimum rates, paid trials and paid onboarding as standard.
2. **Steep global pay tiers** for identical safety work (§6a). *Opening:* a skill-based global rate floor gives a strong earned-media story, but it has a real cost. Model it first.
3. **Voice cloning terms are thin** (§6b). *Opening:* royalties, a time-limited licence and revocation rights for voice and likeness data.
4. **"No decision" standing pools** ("within a week or several months") and precarity boilerplate. *Opening:* fast decisions with an SLA and visible pipeline status.
5. **Hidden equipment costs** (own MacBook, licensed software, high-resolution monitor). *Opening:* provide VMs or licences.
6. **Visa exclusion** of H1-B and STEM OPT. *Opening:* international STEM grad students and postdocs in the US, if legally feasible. Needs legal review.
7. **Strengths to match:** practitioner-grade task specs, explicit welfare language for harmful-content work, paid screening calls for senior experts, and per-seniority rate ladders.

*Caveats:*
- These are advertised rates on one scrape date.
- The listing count is not a measure of hiring volume. The Explore page's "9001 hired this month" covers one listing.
- Domain buckets are my own keyword classification. A few roles could sit in two buckets.
