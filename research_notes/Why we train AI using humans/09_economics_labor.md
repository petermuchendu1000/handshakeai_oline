# Economics of Human Feedback, AI Development, and Labor/Productivity Effects

Research date: 2026-10-07. Notes on sourcing: every claim has an evidence label (Known / Strongly supported / Plausible / Uncertain / Speculative) and, where relevant, a "dark-secret" level (L1-L6). Items marked **[PK]** come from the researcher's prior knowledge of well-known papers with stable URLs. I did not re-fetch them this session, so report writers should spot-check exact figures. Many 2026 financial figures come from secondary aggregators (getlatka, valueaddvc, saastr and similar) citing The Information, Bloomberg, Reuters or WSJ. I could not open the paywalled originals, so these are labelled Uncertain unless 2+ independent outlets agree.

---

## 1. Spend on human data: what labs pay for and why vendors pivoted to expert data

### Takeaway
Human data is now a multi-billion-dollar annual market, likely around $10B/yr by 2025-26 on one secondary estimate. It is dominated by vendors (Surge, Mercor, Scale, Turing, Handshake and others) selling expert-level judgments, not crowd labels. It is still small compared with compute: hyperscaler capex alone was about $700B in 2026, so human data is probably on the order of 1-2% of capex. Its value lies in what it unlocks (post-training, evals, RL environments, domain reliability), not in its cost share.

### Cited Findings
- **Surge AI** 2024 revenue is reported at "more than $1B" ($1.2B on Wikipedia, citing press). It is reportedly bootstrapped and profitable with about 110 employees, and it focuses on RLHF, RL environments and language annotation. — [Wikipedia: Surge AI](https://en.wikipedia.org/wiki/Surge_AI); [TechBuzz](https://www.techbuzz.ai/articles/meet-the-billionaires-selling-ai-its-training-data). *Strongly supported* (several outlets agree; the original appears to be Reuters/Forbes reporting, mid-2025).
- Surge was reported (Reuters, July 2025) to be raising at about a $15B valuation. Later aggregator figures of $20-30B are *Uncertain*. — [TechBuzz](https://www.techbuzz.ai/articles/meet-the-billionaires-selling-ai-its-training-data); [getlatka (weak source)](https://getlatka.com/companies/surgehq.ai).
- **Scale AI** 2024 revenue was about $870M, "on track for $2B" in 2025 (2025 reporting). — [TipRanks](https://www.tipranks.com/news/article/meta-platforms-meta-bets-14-3-billion-on-superintelligence-to-secure-ai-crown). *Strongly supported* (widely reported, originally Bloomberg).
- **Meta bought 49% of Scale for $14.3B** (about a $29B valuation, June 2025) and hired CEO Alexandr Wang. — [DeepLearning.AI The Batch](https://charonhub.deeplearning.ai/meta-invests-14-3-billion-in-scale-ai-hires-ceo-alexandr-wang/); [Economy Middle East (Reuters)](https://economymiddleeast.com/news/meta-invests-14-3-billion-for-49-percent-in-scale-ai-to-develop-superintelligence-lab). *Known*.
- After the deal, OpenAI phased out Scale work. A spokesperson said OpenAI had determined over the previous 6-12 months that Scale "was not the best fit" because it "needed more data expertise than Scale could provide." [UNVERIFIED: not in TechCrunch, which says "seeking other providers for more specialized data"] Google reportedly planned to end about $200M of 2025 spend with Scale. — [TechCrunch, 18 Jun 2025](https://techcrunch.com/2025/06/18/openai-drops-scale-ai-as-a-data-provider-following-meta-deal); [Fortune, 19 Jun 2025](https://www.fortune.com/2025/06/19/openai-is-phasing-out-scale-ai-work-following-startups-meta-deal). *Strongly supported* (Google figure *Plausible*, from unnamed Reuters sources). This is direct evidence that labs value **expertise** and **confidentiality/neutrality** in data vendors.
- **Mercor:** Series B in February 2025 at $2B; Series C in October 2025 of $350M at a **$10B valuation** (Felicis lead). Reported talks at $20B in July 2026 (Bloomberg, via aggregator; not closed). — [valueaddvc (aggregator)](https://valueaddvc.com/blog/how-does-mercor-make-money-2b-arr-20b-valuation-and-the-expert-data-marketplace-explained); [Big Think Business](https://bigthinkbusiness.substack.com/p/inside-the-meteoric-rise-of-mercor). The $10B figure is *Strongly supported*; the $20B talks are *Uncertain*.
- Mercor revenue: about $500M annualized in September 2025, more than $1B run-rate by February 2026, and a reported $2B+ run-rate by June 2026. One report, citing The Information, puts H1 2026 revenue at about $614-615M, about 90% from OpenAI and other frontier labs. — [valueaddvc](https://valueaddvc.com/blog/how-does-mercor-make-money-2b-arr-20b-valuation-and-the-expert-data-marketplace-explained); [BigGo Finance](https://finance.biggo.com/news/865c23cb-3e0d-4c21-aa0d-6bf2a7fc8d1a). *Uncertain*: run-rate and recognized revenue differ, and an estimated 60-70% of gross passes through to contractors.
- Industry-wide spend: "roughly $10B flowing annually into training-data providers" (secondary estimate, not a disclosed total). — [teahose guide (weak)](https://www.teahose.com/guides/scale-ai-competitors). *Uncertain*. I found no primary, audited figure for total lab spend on human data.
- **Per-task/hour rates for experts:** Mercor's own "Expert Model Trainer" listing pays $50-140/hr. — [Mercor job listing](https://work.mercor.com/jobs/list_AAABlRvLjyMZ_QjpNyhB6r5E/expert-model-trainer). Mercor claims an average of more than $95/hr for tens of thousands of experts. — [Mercor newsroom](https://www.mercor.com/newsroom/). Mercor also claims about $1.5M/day paid to more than 30,000 experts at about $85/hr, and some listings run $130-180/hr for US medical experts. — [HeroHunt guide](https://www.herohunt.ai/blog/mercor-2026-how-it-works-pay-alternatives/); [FourWeekMBA (up to $250/hr, anecdotal)](https://fourweekmba.com/ai-is-hiring-30000-professionals-to-train-their-replacements-and-paying-up-to-250-hour). The listing ranges are *Known*; the averages are *company claims*; the $250/hr figure is *Uncertain*.
- **Compute comparison:** Big-4 hyperscaler 2026 capex guidance is about $695-725B, up about 77% from about $410B in 2025 (FT tally). — [Sherwood News](https://sherwood.news/tech/alphabet-amazon-microsoft-meta-plan-more-than-700-billion-on-capex-this-year/); [AI Weekly (citing FT)](https://aiweekly.co/alerts/amazon-microsoft-alphabet-meta-plan-725b-ai-capex-in-2026). *Strongly supported*.

### Inferences
- If human-data spend is about $10-15B against about $700B in hyperscaler capex plus lab compute, the ratio is about 1-2%. *Plausible* (both numerator and denominator are rough, and capex is multi-year infrastructure rather than per-model cost). "Data is cheap relative to compute" is directionally robust. That makes the strategic question **why labs still pay it at all**. The best answer is that marginal reliability, domain expertise, preference shaping and evals are bottlenecks that compute alone does not resolve. *Plausible*.
- **Why the pivot to experts:** commodity labelling (bounding boxes, simple preference ranking) is increasingly done by models themselves (RLAIF, synthetic data). The residual value is in tasks models cannot yet judge: frontier math, law, medicine, agentic and RL environments. OpenAI's stated reason for leaving Scale (per TechCrunch, it was "seeking other providers for more specialized data") is direct L1 evidence for this shift. *Strongly supported*.
- **Who benefits:** vendor founders (several new billionaires), labs (who outsource employment risk via contractors), and experts (high hourly rates but irregular work). Counter-reading: this could be a transitional bubble. If AI-judged RL and verifiable rewards scale, demand for human data could plateau. *Uncertain*. Evidence that could falsify the "durable human-data demand" thesis: falling vendor revenue or valuations, or labs disclosing that most post-training signal is synthetic or verifier-based.

### Gaps
- No primary disclosure of any lab's human-data budget. OpenAI, Anthropic and Google do not break it out. I found no reliable ratio of human-data spend to training compute for any specific model.
- Surge and Mercor 2026 revenue, and the valuations above $15B (Surge) and $10B (Mercor), rest on paywalled or aggregator reporting.
- Per-task (rather than per-hour) RLHF comparison prices were not found in reliable sources.

---

## 2. Lab economics: revenue, losses, capex, inference cost, enterprise adoption

### Takeaway
Revenue is growing at historically unusual rates (Anthropic and OpenAI run-rates in the tens of billions by mid-2026), while losses and infrastructure commitments are larger still. Unit costs for a fixed capability fall by 10x or more per year. Enterprise ROI evidence is mixed, and the "95% of pilots fail" claim is methodologically weak.

### Cited Findings
- **Anthropic** run-rate revenue: about $9B at end-2025, $14B in February 2026, $19B in March, and $30B in April 2026. Later reports put it at about $47B mid-2026. Q2 2026 preliminary revenue was more than $11.5B, with the first quarter of positive adjusted operating income (reported). — [SaaStr](https://www.saastr.com/anthropic-just-passed-openai-in-revenue-while-spending-4x-less-to-train-their-models/); [The AI Corner](https://www.the-ai-corner.com/p/anthropic-30b-arr-passed-openai-revenue-2026); [Forbes, 21 May 2026](https://www.forbes.com/sites/paulocarvao/2026/05/21/anthropic-openai-enterprise-ai-profitability/). The trajectory is *Strongly supported*; exact figures are *Uncertain* (secondary).
- **OpenAI:** Q2 2026 revenue was $6.7B (up from $5.7B in Q1), and the operating loss including stock-based compensation was $12.3B (up from $9.3B), per WSJ as cited by aggregators. More than $1T in infrastructure commitments; no positive free cash flow projected before 2029. Run-rate is reportedly near $70B (September 2026, conflicting figures). Projections for 2026 losses range from about $14B to $27B in cash burn. — [Luminix fact sheet](https://www.useluminix.com/reports/company-overviews/openai-financial-fact-sheet-june-2026); [valueaddvc](https://valueaddvc.com/blog/openai-revenue-2026-20b-arr-4b-month-path-to-profitability); [PhoneArena (older $14B projection, 2024 The Information)](https://www.phonearena.com/news/openai-financial-losses_id163742). *Uncertain*: run-rate figures conflict, and the quarterly revenue × 4 does not match the $70B run-rate, so flag the inconsistency.
- **Hyperscaler capex 2026 guidance** (after Q1 2026 earnings): Amazon about $200B; Microsoft about $190B; Alphabet $180-190B; Meta $125-145B. Total about $700B+. Analysts (Evercore, BofA) project more than $1T in 2027. — [Sherwood](https://sherwood.news/tech/alphabet-amazon-microsoft-meta-plan-more-than-700-billion-on-capex-this-year/); [TheNextWeb](https://thenextweb.com/news/alphabet-amazon-meta-q1-2026-earnings-ai-cloud). *Strongly supported* (guidance, not realized spend).
- **Inference prices (Epoch AI):** the price to reach a fixed performance level fell 9x-900x/yr depending on the threshold (e.g., GPT-4-level GPQA performance fell about 40x/yr). The median is about 50x/yr, or about 200x/yr using post-2024 data only. Epoch warns the fastest rates may not persist. — [Epoch: LLM inference price trends](https://epoch.ai/data-insights/llm-inference-price-trends). An independent paper estimates a more conservative 5-10x/yr for frontier models, with about 3x/yr from algorithmic efficiency. — [arXiv 2511.23455 "The Price of Progress"](https://arxiv.org/html/2511.23455v1). *Strongly supported* that prices are falling; the rate is *Uncertain*.
- **MIT NANDA "The GenAI Divide: State of AI in Business 2025"** (July/August 2025): "Despite $30-40 billion in enterprise investment… 95% of organizations are getting zero return." — [Fortune, 18 Aug 2025](https://fortune.com/2025/08/18/mit-report-95-percent-generative-ai-pilots-at-companies-failing-cfo); [Virtualization Review](https://virtualizationreview.com/articles/2025/08/19/mit-report-finds-most-ai-business-investments-fail-reveals-genai-divide.aspx).
  - **Methodology critique:** about 300 publicly disclosed initiatives reviewed, 52 organizations interviewed, and 153 survey responses collected at 4 industry conferences (press counts differ). "Failure" was defined as no measurable P&L impact within about 6 months. No organization list or survey instrument was published. The same report found about 90% of employees use "shadow AI" daily. — [Let's Data Science summary](https://letsdatascience.com/news/mit-report-documents-genai-pilot-roi-gap-e0924d7d); [critique mirror](https://neonvagabond.xyz/mirrors/mit-report-lacks-evidence.html). Neutral reading: the evidence is weak on the headline number (*Uncertain*). It is consistent with a real pattern that bespoke enterprise pilots underperform while bottom-up individual use is widespread (*Plausible*). Not peer-reviewed.

| Question | Position A | Position B | Evidence | Uncertainty |
|---|---|---|---|---|
| Do most enterprise GenAI pilots fail? | Yes, 95% zero return (MIT NANDA) | Narrow 6-month P&L definition; small convenience sample; shadow-AI use shows value | NANDA report; critiques above | High: no rigorous representative study found |
| Is the lab business model viable? | Revenue is growing about 3-10x/yr; Anthropic reports a positive adjusted operating quarter | OpenAI losses are widening; more than $1T in commitments; no FCF until 2029 | Secondary reports of WSJ/The Information | High: private companies, unaudited figures |

### Inferences
- Falling inference costs combined with rising revenue mean the **cost of serving** a capability collapses, while the **cost of producing the frontier** (compute plus expert data plus talent) rises. Human data is part of the frontier-production cost. It converts raw pretrained capability into a deployable, enterprise-trustworthy product. *Plausible*. This matches vendor revenue growing in step with lab revenue.
- The "human training is the cost of productizing" thesis would be falsified if labs shipped competitive products with negligible human post-training. Partial evidence against it: RLAIF/constitutional methods and verifiable-reward RL reduce human labels. Partial evidence for it: expert-data vendor revenue still grew sharply through 2026. *Uncertain*.

### Gaps
- Audited figures: none. OpenAI and Anthropic are private. I could not retrieve primary WSJ or The Information articles.
- No rigorous, representative enterprise-adoption failure-rate study was found (Census BTOS adoption rates were not retrieved this session).

---

## 3. Productivity evidence

### Takeaway
Micro-level RCTs and quasi-experiments show sizeable gains on well-defined tasks (14-56%), concentrated among less experienced workers. Gains are negative or null for experts on complex, familiar codebases (METR) and for tasks outside the "jagged frontier." Economy-wide effects so far are small (Denmark: about 3% time savings, earnings effects ruled out above 1-2%). Macro forecasts range from modest (Acemoglu: about 0.7% TFP over 10 years) to large.

### Cited Findings
- **Brynjolfsson, Li & Raymond**, "Generative AI at Work," QJE 2025: 5,179 customer-support agents; resolutions per hour rose about 14% on average and about 34% for novice/low-skilled workers, with minimal effect on the most experienced. — [QJE / NBER w31161](https://www.nber.org/papers/w31161) **[PK]**. *Known*.
- **Noy & Zhang**, Science 2023: 453 college-educated professionals doing writing tasks; ChatGPT cut time about 40% and raised quality about 18%, compressing inequality across workers. — [Science 381:187](https://www.science.org/doi/10.1126/science.adh2586) **[PK]**. *Known*.
- **Dell'Acqua et al.** (HBS/BCG, 2023), "Navigating the Jagged Technological Frontier": 758 BCG consultants; within the frontier, 12.2% more tasks, 25.1% faster, more than 40% higher quality; on an outside-frontier task, AI users were 19 percentage points less likely to be correct. — [HBS WP 24-013](https://www.hbs.edu/faculty/Pages/item.aspx?num=64700) **[PK]**. *Known*.
- **Peng et al.** 2023 (GitHub Copilot): developers completed an HTTP-server task 55.8% faster. — [arXiv 2302.06590](https://arxiv.org/abs/2302.06590) **[PK]**. *Known* (lab task, small n=95).
- **METR (July 2025) RCT:** 16 experienced OSS developers, 246 tasks in their own repos, Cursor plus Claude 3.5/3.7. They expected a 24% speedup and were measured **19% slower**, while still believing AI helped about 20%. — [TechCrunch, 11 Jul 2025](https://techcrunch.com/2025/07/11/ai-coding-tools-may-not-speed-up-every-developer-study-shows); [eWeek](https://eweek.com/news/news-ai-tools-slow-developer-productivity-study). *Known* (small n; perception gap is a robust finding).
  - **2026 update:** METR's larger follow-up (started August 2025) was declared an "unreliable signal" in March 2026. Developers increasingly refused to work without AI (selection bias against the AI benefit), pay fell from $150 to $50/hr, and timing broke down when developers ran multiple agents in parallel. METR switched to a survey of 349 technical workers (February-April 2026). — [conffab mirror of METR post](https://conffab.com/?p=10163); [i-programmer](https://www.i-programmer.info/news/99-professional/18910-perceived-value-of-ai-tools.html). *Strongly supported* that the RCT was abandoned. The finding that "the 19% slowdown no longer describes 2026 tools" is *Plausible* but unmeasured.
- **Humlum & Vestergaard**, "Large Language Models, Small Labor Market Effects" (NBER w33777 / BFI WP 2025-56): 25,000 workers, 7,000 workplaces, 11 exposed occupations, Danish administrative data 2023-24. "No significant impact on earnings or recorded hours in any occupation"; CIs rule out effects above 1% (WP) / 2% (NBER, two years out). Average time saved is about 3%; new tasks are created (oversight, integration). — [BFI WP PDF](https://bfi.uchicago.edu/wp-content/uploads/2025/04/BFI_WP_2025-56-3.pdf); [IDEAS/NBER](https://ideas.repec.org/p/nbr/nberwo/33777.html). *Known* (for the 2023-24 period; older-tool caveat).
- **Acemoglu (2024/2025)**, "The Simple Macroeconomics of AI," Economic Policy: about 0.66-0.71% TFP over 10 years, about 0.9-1.1% GDP; about 4.6% of tasks profitably affected; warns of "bad tasks" (deepfakes, manipulation) and no inequality reduction. — [NBER w32487](https://www.nber.org/papers/w32487) **[PK]**. *Known* (as a model estimate); the contrasting view is Goldman Sachs' about 7% global GDP over 10 years (2023) **[PK]**.

| Question | Position A | Position B | Evidence | Uncertainty |
|---|---|---|---|---|
| Does AI raise worker productivity? | Yes, 14-56% on defined tasks (BLR, Noy-Zhang, Peng, BCG) | Small or negative for experts on real complex work (METR); 3% average time savings in practice (Denmark) | RCTs vs. admin data | Medium: depends on task, skill and tool vintage |
| Macro impact | Modest (Acemoglu ~0.7% TFP/10yr) | Large (Goldman ~7% GDP; agentic tools change task share) | Model assumptions | High |

### Inferences
- The consistent pattern is that **AI compresses skill gaps on codifiable tasks**. The tacit knowledge of top performers is transferred to novices, partly because models were trained on top performers' outputs and human feedback. This is the clearest economic answer to "why train on humans": RLHF and expert data distil expert tacit knowledge into a tool that then lowers the wage premium for that knowledge. *Plausible* (BLR explicitly propose this tacit-knowledge mechanism) **[PK]**.
- The gap between task-level gains and economy-level null effects (Solow-paradox-like) may reflect diffusion lags, complementary investments, and time reallocated to new tasks (Humlum's "new oversight tasks"). *Plausible*.

### Gaps
- No 2026 RCT on agentic coding tools with clean measurement (METR's own failed). Results of METR's 2026 survey were not retrieved.
- No peer-reviewed macro productivity estimate with 2025-26 data was found.

---

## 4. Labor displacement evidence

### Takeaway
There is no broad, economy-wide disruption as of early/mid-2026 (Yale Budget Lab, Denmark, Chicago Fed), but credible evidence of **concentrated** effects: entry-level workers (22-25) in automatable, exposed occupations (Stanford "Canaries": -13% relative), freelance writing and image markets (Upwork), and contractor/translator roles (Duolingo). Corporate "AI layoff" claims are partly "AI-washing," and some AI-substitution moves have been partially reversed (Klarna).

### Cited Findings
- **Brynjolfsson, Chandar & Chen**, "Canaries in the Coal Mine? Six Facts…" (August 2025, revised 13 November 2025): ADP payroll data; workers aged 22-25 in the most AI-exposed occupations saw a **13% relative employment decline** (some versions and coverage report 16%) after controlling for firm shocks. Older workers in the same occupations were stable or growing. Declines are concentrated where AI **automates** rather than **augments**. Results are robust to excluding tech firms and remote-amenable jobs. A February 2026 note argues interest rates do not explain the disproportionate decline. A live dashboard with ADP is maintained. — [Stanford DEL paper page](https://digitaleconomy.stanford.edu/publication/canaries-in-the-coal-mine/); [Feb 2026 follow-up](https://digitaleconomy.stanford.edu/news/canaries-interest-rates-and-timinga-more-on-recent-drivers-of-employment-changes-for-young-workers); [dashboard](https://digitaleconomy.stanford.edu/project/indicators/canaries/). *Strongly supported* as a correlation; causal attribution is *Plausible* (working paper).
- **Yale Budget Lab** (Gimbel et al.; first report October 2025, updated early 2026): "no discernible disruption" in occupational mix or unemployment duration for high-exposure workers about 33 months after ChatGPT; the pace of occupational change is not unusual compared with earlier tech waves. Director Martha Gimbel: the data "doesn't show major macroeconomic effects." Fortune frames Amazon's layoffs in the context of "AI-washing." — [Fortune, 2 Feb 2026](https://fortune.com/2026/02/02/ai-labor-market-yale-budget-lab-ai-washing/); [Allwork](https://allwork.space/2026/02/yale-report-companies-may-be-hiding-behind-ai-instead-of-admitting-layoffs-deeper-causes/). *Strongly supported*.
- A Chicago Fed analysis (reported July 2026) found employment in the most AI-exposed occupations **rose about 4%**. — [Ohio CPA news, 24 Jul 2026](https://ohiocpa.com/get-involved/news/2026/07/24/report--jobs-in-occupations-most-exposed-to-ai-increased-by-4). *Uncertain* (secondary; original not retrieved).
- **Hui, Reshef & Zhou** (Organization Science 2024, 35(6):1977-1989): Upwork freelancers in writing and image occupations saw declines in jobs and earnings after ChatGPT and image-generator releases. Top freelancers were not protected and were possibly hit harder. — [CESifo WP 10601](https://www.cesifo.org/DocDL/cesifo1_wp10601.pdf); [WashU Olin summary](https://olin.washu.edu/about/news-and-media/news/2023/08/study-ai-tools-cause-a-decline-in-freelance-work-and-incomeat-least-in-the-short-run.php). *Known* (published; short-term, single platform). The first WP reported about -2% monthly jobs and -5% earnings for writing **[PK]**.
- **Klarna:** in 2024 it claimed its AI assistant did the work of 700 agents and handled 75% of chats. In May 2025 CEO Siemiatkowski told Bloomberg it would hire humans again because cost-focused AI service gave "lower quality." The CEO denies a reversal, and staffing still falls via attrition. — [Entrepreneur](https://www.entrepreneur.com/business-news/klarna-ceo-reverses-course-by-hiring-more-humans-not-ai/491396); [Tech.co](https://tech.co/news/klarna-reverses-ai-overhaul); [Maginative](https://www.maginative.com/article/klarna-dials-back-its-ai-customer-service-strategy-now-its-hiring-humans-again/). *Known* (as of May 2025; later status not checked).
- **Duolingo:** April 2025 "AI-first" memo by Luis von Ahn to gradually stop using contractors for work AI can do (content, translation). Headcount is added only if a team "cannot automate more"; the company accepts "occasional small hits on quality." About 10% of contract content staff were cut in early 2024. The number of contractors is undisclosed. — [Computing UK](https://www.computing.co.uk/news/2025/ai/duolingo-goes-ai-first-as-it-phases-out-human-contractors); [AI News](https://www.artificialintelligence-news.com/news/duolingo-shifts-to-ai-first-model-cutting-contractor-roles/). *Known*.
- **IBM:** in May 2023 CEO Arvind Krishna said about 7,800 back-office roles could be replaced by AI over 5 years (hiring pause) **[PK]** ([Bloomberg, 1 May 2023](https://www.bloomberg.com/news/articles/2023-05-01/ibm-to-pause-hiring-for-back-office-jobs-that-ai-could-kill)). In 2025 Krishna said AI replaced about 200 HR staff while total headcount rose **[PK]**. *Strongly supported* (older; verify).
- **Exposure estimates:**
  - Eloundou, Manning, Mishkin & Rock, "GPTs are GPTs" (Science 2024): about 80% of US workers have at least 10% of tasks exposed; about 19% have at least 50% exposed. — [Science 384:1306 / arXiv 2303.10130](https://arxiv.org/abs/2303.10130) **[PK]**. *Known* (exposure ≠ displacement; GPT-4 was partly used as a rater, a circularity worth noting).
  - IMF SDN 2024/001 (Cazzaniga et al., January 2024): about 40% of global employment exposed, about 60% in advanced economies, with about half of that likely to be complemented. — [IMF SDN](https://www.imf.org/en/Publications/Staff-Discussion-Notes/Issues/2024/01/14/Gen-AI-Artificial-Intelligence-and-the-Future-of-Work-542379) **[PK]**. *Known* (older, 2024).
  - ILO/NASK WP 140 (20 May 2025): 25% of global employment is in GenAI-exposed occupations (34% in high-income countries). Only 3.3% are in the highest-exposure gradient. Highest-exposure jobs make up 9.6% of female vs 3.5% of male employment in high-income countries. Clerical work is most exposed. "Transformation more likely than replacement." — [ILO WP 140](https://www.ilo.org/node/706766); [Infodocket](https://www.infodocket.com/2025/05/20/new-report-one-in-four-jobs-at-risk-of-being-transformed-by-genai-new-ilo-nask-global-index-shows/). *Known*.

| Question | Position A | Position B | Evidence | Uncertainty |
|---|---|---|---|---|
| Is AI already reducing employment? | Yes for young workers in automatable exposed jobs (Canaries); freelancers (Hui et al.) | No aggregate disruption (Yale BL; Humlum-Vestergaard; Chicago Fed +4%) | ADP payroll vs CPS/admin data | Medium: both can be true (concentrated vs aggregate); confounders (rates, post-COVID tech overhiring) |
| Are "AI layoffs" real? | Firms (Duolingo, IBM, Klarna 2024) state AI substitution | AI-washing; Klarna rehiring; Amazon cites bureaucracy | Company statements | High: self-interested statements both ways |

### Inferences
- Displacement appears first at the **entry level and in contingent work** (freelancers, contractors). These channels are least visible in aggregate statistics and offer the weakest protections. This explains how "Canaries" and "Yale: no disruption" can coexist. *Plausible*.
- Long-run concern: if entry-level jobs (where tacit knowledge is acquired) shrink, the pipeline of future experts, who are also tomorrow's expert data labelers, thins. *Speculative / L4*.

### Gaps
- Translation and illustration market-level data (e.g., ATA surveys, Society of Authors survey, Upwork category data 2025-26) were not retrieved.
- Klarna's 2026 status was not checked; the original Chicago Fed paper was not retrieved.

---

## 5. The paradox: do displaced professionals become AI trainers?

### Takeaway
There is a real but small and anecdotal pipeline. Vendors explicitly recruit lawyers, doctors, writers and journalists, including people laid off. About 30,000+ Mercor experts is tiny relative to the occupations exposed (tens to hundreds of millions). Work is contract-based, volatile and self-liquidating by design. The loop "human labor → training → automation → displaced labor → oversight/training labor" is *Plausible* qualitatively but not a viable mass re-employment path on current evidence.

### Cited Findings
- Mercor recruits "PhDs, management consultants, lawyers, doctors, journalists, financial analysts" for $50-140/hr contracts. — [Mercor listing](https://work.mercor.com/jobs/list_AAABlRvLjyMZ_QjpNyhB6r5E/expert-model-trainer). *Known*.
- Mercor claims about 30,000+ experts paid about $1.5M/day. — [HeroHunt](https://www.herohunt.ai/blog/mercor-2026-how-it-works-pay-alternatives/); [Mercor newsroom](https://www.mercor.com/newsroom/). *Company claim*.
- Anecdote: a laid-off automotive journalist with 20 years' experience now spends 20-30 hours a week critiquing AI-written news. A review calls the "desperate unemployed teaching AI their old jobs" framing over-broad. The main complaint is empty queues (weeks without work). Workers are 1099 contractors with no benefits. A proposed lawsuit was reported by Bloomberg Law (allegations unproven), and there was a March 2026 security incident. — [FourWeekMBA](https://fourweekmba.com/ai-is-hiring-30000-professionals-to-train-their-replacements-and-paying-up-to-250-hour); [HeroHunt](https://www.herohunt.ai/blog/mercor-2026-how-it-works-pay-alternatives/). Anecdotes are labelled first-hand/journalistic; *Uncertain*.
- Humlum & Vestergaard find AI adoption creates new **oversight and integration tasks** for workers who use it (about 8.4% of workers report new tasks **[PK]**). — [BFI WP](https://bfi.uchicago.edu/wp-content/uploads/2025/04/BFI_WP_2025-56-3.pdf). *Strongly supported*.

### Inferences
- **Who benefits?** Labs get expert knowledge on hourly contracts without long-term employment, and the knowledge, once encoded, is owned by the lab. *Strongly supported* structurally (L2), not a "dark secret." Claims that firms *intend* to make experts train their replacements are L3 inference. Vendors' own marketing frames it this way ("train AI on your expertise"), so it is not hidden.
- The loop is **self-limiting**: each round of expert data aims to reduce the need for that data, so demand shifts to ever-narrower frontier specialties. *Plausible*. It would fail as an employment strategy if expert-data demand keeps growing faster than displacement, for which there is no evidence.

### Gaps
- No representative survey of data-trainer backgrounds (what share were displaced vs moonlighting). Outlier/Scale and Handshake AI expert-recruitment numbers were not retrieved.

---

## 6. Historical analogies and where they break

### Takeaway
Past general-purpose technologies show (a) long lags before productivity shows up (Solow paradox, electrification), (b) multi-decade wage stagnation for some groups despite growth ("Engels' pause"), and (c) task reallocation rather than job elimination (ATMs/tellers). AI differs in diffusion speed, in targeting cognitive and entry-level tasks, and in being trained directly on the outputs of the workers it substitutes.

### Cited Findings
- **Engels' pause:** British real wages stagnated about 1790-1840 while output per worker rose; the labor share fell. — [Allen 2009, Explorations in Economic History](https://doi.org/10.1016/j.eeh.2009.04.001) **[PK]**. *Known*.
- **Solow paradox** (1987: "computers everywhere but in the productivity statistics"), resolved partly in the mid-1990s productivity surge. The "productivity J-curve" (Brynjolfsson, Rock, Syverson 2021, AEJ: Macro) attributes the lag to intangible complementary investment. — [NBER w25148](https://www.nber.org/papers/w25148) **[PK]**. *Known*.
- **ATMs and tellers:** US teller employment grew from about 1980 to 2010 as ATMs cut tellers per branch but enabled more branches (Bessen 2015). Teller jobs have declined since about 2010 with mobile banking. — [Bessen, Learning by Doing](https://yalebooks.yale.edu/book/9780300195668/learning-by-doing/) **[PK]**; BLS OOH. *Known*.
- **Task-based framework:** Acemoglu & Restrepo show automation displaces workers from tasks, and only the creation of new tasks restores labor demand. From 1980 to 2016, 50-70% of US wage-structure changes are attributed to automation of routine tasks. — [Acemoglu & Restrepo 2022, Econometrica](https://doi.org/10.3982/ECTA19815) **[PK]**. *Strongly supported*.

### Inferences (where analogies break)
- **Speed:** the internet took about a decade to reach 40% US adult usage. Generative AI reached about 40% in about 2 years (Bick, Blandin & Deming 2024, St. Louis Fed **[PK]**). Lags may be shorter. *Strongly supported*.
- **Cognitive/entry-level targeting:** earlier waves hit routine middle-skill work. GenAI hits novice cognitive work (Canaries) and compresses skill premia (BLR, Noy-Zhang). *Plausible*.
- **Self-reference:** ATMs were not built from tellers' recorded judgments. LLMs are explicitly trained on the outputs and preferences of the workers they may substitute. This is new and creates property and compensation questions. *Strongly supported* as a description.
- **Falling marginal cost:** the marginal cost of AI labor falls 10-100x/yr (Epoch), unlike machinery. If the "new tasks" are also AI-performable, the Acemoglu-Restrepo reinstatement channel weakens. *Speculative*.

### Gaps
- No quantitative study of reinstatement (new-task creation) under GenAI beyond Humlum's early survey.

---

## 7. Scarcity after cheap intelligence; scenarios and early-warning indicators

### Takeaway
When cognitive work gets cheaper, value shifts to complements that stay scarce: energy, chips/compute, data-center land and grid connections, trusted verification and provenance, human attention, authenticity, physical production and in-person care. Distribution outcomes depend on ownership of compute and models, policy (tax, transfers), and whether new task categories emerge.

### Cited Findings
- Capex is now about $700B/yr for four firms, with more than $1T projected for 2027. This shows where scarcity rents are expected (compute, power, land). — [Sherwood](https://sherwood.news/tech/alphabet-amazon-microsoft-meta-plan-more-than-700-billion-on-capex-this-year/). *Strongly supported*.
- IEA (April 2025): data-center electricity is projected to roughly double to about 945 TWh by 2030. — [IEA Energy and AI](https://www.iea.org/reports/energy-and-ai) **[PK]**. *Known* (projection).
- Acemoglu: AI unlikely to reduce inequality; capital-labor income gap may widen. — [NBER w32487](https://www.nber.org/papers/w32487) **[PK]**. IMF 2024: AI likely to worsen overall inequality without policy. — [IMF SDN 2024/001](https://www.imf.org/en/Publications/Staff-Discussion-Notes/Issues/2024/01/14/Gen-AI-Artificial-Intelligence-and-the-Future-of-Work-542379) **[PK]**.
- Within-occupation inequality compression (Noy-Zhang; BLR) contrasts with possible capital/labor-share widening. Both can be true at once. *Plausible*.

### Scenarios (all *Speculative*; prerequisites and indicators are the analyst's framing)
| Scenario | Prerequisites | Early warning indicators |
|---|---|---|
| Broad distribution | Open/cheap models; competition drives prices toward cost (Epoch trend); productivity gains pass through to wages | Falling inference prices; rising real wages in exposed occupations; diffusion to SMEs |
| Concentration | Compute/energy bottlenecks; a few firms own frontier models and distribution | Capex share of top 4-5 firms; lab gross margins; labor share of GDP falling; vendor dependence (e.g., 90% of Mercor revenue from a few labs) |
| UBI/transfer state | Large measurable displacement plus political coalition; taxable AI rents | Rising long-term unemployment among graduates; entry-level hiring (Canaries dashboard); pilot programs |
| New work categories | Reinstatement of tasks (oversight, evaluation, care, physical work) | Growth of AI-trainer/evaluator jobs; Humlum-type new-task shares; new BLS occupational codes |

### Gaps
- No empirical source tested the "authenticity premium" (human-made goods) or attention scarcity in 2025-26. These remain conceptual.
- Labor-share data for 2025-26 not retrieved.
