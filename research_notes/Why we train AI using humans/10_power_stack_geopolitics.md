# The AI Power Stack, Concentration of Control, and the Geopolitical AI Race

Researcher notes, strand 10. Compiled 2026-10-07. Tool budget limited this pass to about 14 searches. Many 2026 figures come from secondary coverage (law-firm alerts, trade press, aggregators). Each claim carries a label: **Known / Strongly supported / Plausible / Uncertain / Speculative**. "Dark-secret" style claims also get a level from L1 to L6. Items marked **[TK]** come from the researcher's training knowledge of 2025 primary documents and were **not re-fetched in this session**. Report writers should verify their URLs before citing them inline.

How this strand bears on the umbrella question ("Why do we REALLY train AI using humans?"): it looks at who owns the human-feedback loop (labor, evaluation, user behavioral data) and at whether that ownership is concentrated. The main finding is that concentration is highest at the physical layers (EUV lithography, leading-edge foundry, HBM, CoWoS packaging, accelerators) and in capital. Behavioral feedback from users is concentrated in a handful of consumer platforms. The model layer is partly contested by open weights, mostly Chinese ones.

---

## 1. Chips: who controls semiconductors, and what have export controls done?

### Takeaway
The chip layer is the most concentrated part of the stack. Every advanced AI accelerator depends on a short chain of near-monopolies: ASML for EUV lithography, TSMC for leading-edge logic and CoWoS packaging, Nvidia for accelerators plus its CUDA software ecosystem, and three HBM makers. US export policy has not tightened in a straight line. It went from strict controls (2022–Jan 2025) to transactional licensing with payments to the government (Aug 2025: H20 at 15%; Jan 2026: H200 case-by-case review at 25%).

### Cited Findings
**Market structure**
- Nvidia holds an estimated **85–92%** of the AI accelerator market as of April 2026. This is an analyst estimate, not a filing. Rival custom silicon is growing: Google TPU, AWS Trainium, Broadcom ASICs. **Plausible/Strongly supported range** — [Motley Fool / Yahoo Finance, Apr 2026](https://finance.yahoo.com/markets/stocks/articles/prediction-ai-chip-stock-become-122000666.html). Digitimes (Oct 2025) expects Nvidia's share to come under pressure after 2026 as Google and AWS scale their own chips — [Digitimes](https://www.digitimes.com/news/a20251022PD236.html).
- HBM revenue share in Q2 2026 (Counterpoint): **SK Hynix 50%** (down from 58% in Q1), **Samsung 33%** (up from 21%), **Micron 18%**. Samsung's jump reflects being first to qualify HBM4 for Nvidia's Rubin platform. **Strongly supported** (single analyst firm, reported via Edaily) — [Counterpoint](https://counterpointresearch.com/insights/global-dram-and-hbm-market-share); [Edaily, Sept 2026](https://en.edaily.co.kr/news/eda202609035608/). Meritz Securities forecast SK Hynix in the "low 60%" range for 2026, which conflicts with Counterpoint's 50%. The difference likely comes from definitions and timing. **Uncertain**.
- Nodes of 7nm and below make up about **74%** of TSMC's wafer revenue. One model projects Nvidia overtaking Apple as TSMC's largest customer in 2026, at about 22% of revenue. That is a forecast. **Plausible** — [Creative Strategies](https://creativestrategies.com/?p=10415). One lower-reliability source reports that Nvidia has secured about 60% of TSMC CoWoS capacity through 2027. **Uncertain** — [metavert.io](https://metavert.io/nvidia-vs-tsmc).
- ASML is the sole supplier of EUV lithography tools, which every sub-7nm volume process needs. **Known [TK]**: ASML annual reports, https://www.asml.com/en/investors/annual-report.

**US export-control timeline** (older facts flagged with dates)
- **7 Oct 2022**: BIS first rule on advanced computing and semiconductor manufacturing items for China. **Known [TK]** — https://www.bis.gov (Federal Register 87 FR 62186).
- **17 Oct 2023**: BIS update closed the A800/H800 loophole by adding performance-density thresholds. **Known [TK]**.
- **2 Dec 2024**: BIS controls on HBM, 24 types of chip-making tools, and about 140 entity listings. **Known [TK]**.
- **13–15 Jan 2025**: the "Framework for AI Diffusion" interim final rule. It set three country tiers, compute caps, and controls on closed model weights. **Known [TK]**.
- **13 May 2025**: BIS announced it would rescind the Diffusion rule before its compliance date. It also issued guidance that using Huawei Ascend chips "anywhere in the world" risks violating US export controls. **Known [TK]** — https://www.bis.gov/press-release/department-commerce-announces-rescission-biden-era-artificial-intelligence-diffusion-rule-strengthens.
- **H20 saga, 2025**: In April 2025 the US imposed a license requirement on the H20, and Nvidia took a roughly $4.5B inventory charge (Nvidia 10-Q, Q1 FY2026). In July 2025 licenses were signalled. In August 2025 Nvidia and AMD agreed to pay **15%** of China H20/MI308 revenue to the US government, an arrangement with no clear statutory precedent. Beijing then discouraged firms from buying the H20. **Known [TK]** (Nvidia 10-Q; widely reported by Reuters/FT/NYT in Aug 2025).
- **15 Jan 2026**: BIS moved H200 and AMD MI325X license review for China from "presumption of denial" to **case-by-case**. Thresholds: TPP < 21,000 and DRAM bandwidth < 6,500 GB/s. Conditions include third-party testing in the US and certification that US supply is adequate. Exports to China are capped at 50% of comparable volume shipped to US customers. A **25%** payment goes to the US government. **Strongly supported** on the core terms (several secondary sources; Federal Register text not fetched) — [Introl](https://introl.com/blog/bis-h200-export-policy-china-case-by-case-controversy-2026); [IFP](https://ifp.org/ai-chip-supply-diversion/); [AI Business Review](https://www.aibusinessreview.org/2026/01/14/nvidia-h200-export-policy-china/). One outlet reported a 15% figure instead, which conflicts with the others and is likely confused with the 2025 H20 deal — [FinancialContent](https://markets.financialcontent.com/stocks/article/tokenring-2026-1-15-us-eases-ai-export-rules-nvidia-h200-chips-cleared-for-china-with-15-revenue-share-agreement).
- H200 sales to China reportedly **stalled** in February 2026 pending Chinese security review. Jensen Huang said at GTC 2026 that there were purchase orders from "many" Chinese customers. Reports also mention BIS guidance on 31 May 2026 targeting Chinese firms that buy through overseas subsidiaries. **Uncertain** (secondary/low-quality sources) — [tech-insider](https://tech-insider.org/nvidia-h200-chip-sales-china-2026/); [Grokipedia — low reliability](https://grokipedia.com/page/2026_Chinese_restrictions_on_Nvidia_H200_chips).

**China's domestic chips**
- Bloomberg (29 Sept 2025) reported, citing people familiar with the matter, that Huawei targets about **600,000** Ascend 910C chips in 2026, roughly double 2025, and up to **1.6 million** Ascend dies across the line. The figures include inventoried dies, so they are not pure fab output. **Plausible** — [Bloomberg](https://www.bloomberg.com/news/articles/2025-09-29/huawei-to-double-output-of-top-ai-chip-as-nvidia-wavers-in-china).
- A US Commerce official put Huawei's 2025 Ascend output at "at or below 200,000", with no stated basis. That is far below industry estimates (e.g. about 700k reported in May 2025). **Uncertain** — [TechNode](https://technode.com/2025/05/18/huawei-to-ship-700000-ascend-ai-chips-in-2025-despite-yield-challenges/).
- SemiAnalysis (industry analysis) estimates SMIC 7nm-and-below capacity at about 45k wafers/month by end-2025. It finds the binding constraints are **HBM** and Huawei's dwindling stock of TSMC-made dies (obtained via intermediaries), not SMIC wafers. **Plausible** — [SemiAnalysis, "Huawei Ascend production ramp"](https://newsletter.semianalysis.com/p/huawei-ascend-production-ramp). TrendForce (Feb 2026) reports China aims to boost 7/5nm output fivefold — [TrendForce](https://www.trendforce.com/news/2026/02/25/news-china-reportedly-aims-to-boost-7nm-5nm-output-fivefold).

### Inferences
- The shift from denial to licensing with a revenue share turns export control into a **rent-extraction and bargaining tool**. Its beneficiaries are the US Treasury, Nvidia (market access), and arguably Beijing (negotiating leverage). Whether it still serves the original national-security rationale is contested. **Plausible**.
- | Question | Position A | Position B | Evidence | Uncertainty |
  |---|---|---|---|---|
  | Do selling H20/H200 chips to China help the US? | Sales keep China hooked on CUDA and fund US R&D (Nvidia, administration) | Sales relieve China's compute shortage and divert supply from US buyers (IFP, many China hawks) | IFP supply-diversion analysis; Huawei ramp data; China's own discouragement of H20 purchases | High: actual 2026 shipment volumes are unknown |
- China's own discouragement of Nvidia purchases suggests Beijing treats domestic chip self-sufficiency as the priority, even at a near-term cost in capability. **Plausible**.

### Gaps
- I did not fetch the Federal Register text of the January 2026 H200 rule. I found no reliable 2026 data on actual H200 shipments to China, or on actual Ascend output.
- I did not find CSET or Epoch primary estimates of Chinese compute share for 2026.
- I could not verify the 31 May 2026 BIS subsidiary guidance from a primary source.

---

## 2. Compute, cloud, energy: who controls data centers and power?

### Takeaway
Capex for the frontier compute layer is concentrated in four US hyperscalers, guiding to about **$700–725B in 2026**, plus OpenAI's Stargate network and a few neoclouds (Oracle, CoreWeave, Crusoe). The frontier labs are locked into the hyperscalers through compute-for-equity arrangements. Electricity is becoming a real constraint, mainly in the US.

### Cited Findings
- Combined 2026 capex guidance across Amazon, Microsoft, Alphabet and Meta is about **$700–725B**, up roughly 77% from about $410B in 2025. Approximate company figures: Amazon about $200B, Microsoft about $190B (of which about $25B it attributed to component price inflation), Alphabet $175–185B, Meta $125–145B (raised in Q1 2026). **Strongly supported** (secondary summaries of Q1 2026 earnings calls) — [Yahoo Finance](https://finance.yahoo.com/sectors/technology/articles/hyperscalers-hit-700-billion-2026-111243744.html); [The Next Web](https://thenextweb.com/news/alphabet-amazon-meta-q1-2026-earnings-ai-cloud); [Om Malik](https://om.co/2026/04/30/what-i-learned-about-hyperscalers-ai-spend/). Analysts (Evercore, BofA) model 2027 capex above $1T. **Speculative**.
- **Stargate**: announced 21 Jan 2025 at $500B and 10 GW, with OpenAI, SoftBank, Oracle and MGX. On 29 April 2026 OpenAI said it had passed the 10 GW US target, adding over 3 GW in the prior 90 days. **Known** (company claim; "secured capacity" is not the same as operating capacity) — [OpenAI](https://openai.com/index/building-the-compute-infrastructure-for-the-intelligence-age/).
- **Abilene**: Epoch AI lists the site as operational at about **421 MW** IT power, with some buildings not confirmed operational. The planned expansion was dropped in 2026 (DCD, citing Bloomberg). **Strongly supported** — [Epoch AI data center directory](https://epoch.ai/data/ai-data-centers/directory/openai-stargate-abilene); [DCD](https://www.datacenterdynamics.com/en/news/oracleopenai-drop-plans-to-expand-flagship-abilene-stargate-site-meta-in-talks-to-pick-up-crusoe-capacity-with-nvidias-help/).
- The WSJ (28 Apr 2026) reported that OpenAI missed internal revenue targets, and that leadership disagreed over whether revenue can support more than **$1.4T** in compute commitments. **Plausible** (relayed via secondary source) — [tech-insider summary](https://tech-insider.org/openai-revenue-miss-friar-altman-stargate-2026/).
- **Microsoft–OpenAI restructuring (28 Oct 2025)**: OpenAI recapitalized into OpenAI Group PBC, controlled by the nonprofit OpenAI Foundation. Microsoft received about 27% (valued around $135B). Microsoft's IP rights were extended to 2032, any AGI declaration is to be verified by an expert panel, and OpenAI made an incremental Azure commitment of about $250B. Microsoft lost its right of first refusal on compute. **Known [TK]** — https://blogs.microsoft.com/blog/2025/10/28/the-next-chapter-of-the-microsoft-openai-partnership/ ; https://openai.com/index/built-to-benefit-everyone/.
- **Anthropic's ties to both Google and Amazon**:
  - Oct 2025: access to up to 1M Google TPUs and more than 1 GW in 2026. April 2026: a multi-GW TPU deal with Google and Broadcom for capacity from 2027, reportedly 3.5 GW per Broadcom's filing.
  - 20 April 2026: an Amazon agreement for up to **5 GW**, with $5B of new equity plus up to $20B more. Anthropic says it uses over 1M Trainium2 chips (Project Rainier).
  - **Known** for Anthropic's own statements; **Plausible** for the Broadcom figure — [Anthropic](https://www.anthropic.com/news/anthropic-amazon-compute); [HPCwire](https://www.hpcwire.com/off-the-wire/anthropic-signs-google-broadcom-deal-to-add-multi-gigawatt-tpu-capacity/); [Futurum](https://futurumgroup.com/insights/anthropics-gigawatt-scale-tpu-deal-with-broadcom-creates-a-structural-advantage/).
- **xAI Colossus** (Memphis): built in about 122 days in 2024 with about 100k H100s, then expanded. Gas turbines there drew local air-permit complaints. **Known [TK]**. 2026 status was not researched this session.
- **Energy (IEA, *Energy and AI*, April 2025, older)**: data centers used about **415 TWh** in 2024, roughly 1.5% of global electricity. The base case projects about **945 TWh by 2030** (slightly more than Japan's current consumption) and about 1,200 TWh by 2035. Electricity use by AI-optimised data centers more than quadruples by 2030. The US accounts for nearly half of its own electricity demand growth to 2030 from data centers. **Known** (as the IEA's projection) — [IEA executive summary](https://www.iea.org/reports/energy-and-ai/executive-summary); [IEA press release](https://www.iea.org/news/ai-is-set-to-drive-surging-electricity-demand-from-data-centres-while-offering-the-potential-to-transform-how-the-energy-sector-works). I found no 2026 IEA revision.
- **Nuclear deals (2024–25, older)**:
  - Microsoft–Constellation: restart of Three Mile Island Unit 1 (Crane), 20-year PPA, Sept 2024.
  - Amazon: investment in X-energy SMRs, and the Talen/Susquehanna supply deal.
  - Google–Kairos Power: SMR agreement, Oct 2024.
  - Meta: nuclear RFP and Constellation Clinton deal, June 2025.
  - **Known [TK]**. Status in 2026 was not verified.
- Cloud market share (AWS about 30%, Azure about 20–24%, Google Cloud about 12–13%, per Synergy Research quarterly data) is **Strongly supported [TK]**. I did not obtain 2026 figures this session.

### Inferences
- Labs are not independent buyers of compute. Equity is paid back as cloud spend: Microsoft→OpenAI, Amazon/Google→Anthropic, Nvidia→OpenAI/xAI. So "frontier lab" and "hyperscaler" are better treated as **coupled units**. **Strongly supported** by the deal structures above.
- Physical scale (gigawatts, land, grid interconnects) is a barrier to entry that open weights cannot dissolve. Training remains centralized even when inference decentralizes. **Plausible**.

### Gaps
- I found no audited figure for compute that is actually operating versus announced across Stargate sites.
- I did not obtain 2026 cloud market share or data center electricity actuals.
- I did not research xAI's 2026 Colossus 2 status or financing.

---

## 3. Capital: concentration, circular deals, bubble debate

### Takeaway
Capital is now more concentrated than at any time in venture history. AI took about **52% of global VC in 2025** and about **80–87% of US VC dollars in H1 2026**, and three labs (OpenAI, Anthropic, xAI) absorbed a majority of Q1 2026 global venture dollars. Vendor financing ("circular deals") is real and documented. Whether it amounts to a bubble is unresolved.

### Cited Findings
- **2025**: AI-related VC was $267.9B, **52%** of all VC and the first time above half (PitchBook via Nikkei). **Strongly supported** — [fnnews summary](https://en.fnnews.com/news/202601221206272688).
- **H1 2026, US**: AI was about $355.9B of $412.7B, about **86%** (PitchBook-NVCA Venture Monitor via SiliconAngle). In Q2 2026 the share was **87.5%**. **Strongly supported** (secondary coverage of PitchBook) — [AI Weekly](https://aiweekly.co/alerts/us-venture-hits-4127b-in-h1-2026-ai-takes-86); [Yellow](https://yellow.com/news/ai-us-venture-dollars-q2).
- **Q1 2026 rounds**: OpenAI $122B (Nvidia reportedly contributed about $30B), Anthropic $30B, xAI $20B. Together that is about $172B, around **58%** of global venture dollars in the quarter. In Q2, Anthropic raised $65B at a reported **$965B** post-money valuation. **Plausible/Strongly supported** (aggregators; totals conflict between $255B and $297B depending on source) — [Angel Investors Network](https://angelinvestorsnetwork.com/market-analysis/ai-venture-capital-81-percent-q1-2026-concentration-risk); [Crowdfund Insider](https://www.crowdfundinsider.com/2026/06/287203-ai-adoption-fuels-record-us-venture-capital-activity-during-q1-2026/).
- **Nvidia–OpenAI**:
  - Sept 2025 letter of intent: up to **$100B** of investment tied to 10 GW of Nvidia systems (**Known [TK]**, https://nvidianews.nvidia.com).
  - The arrangement was later restructured. Nvidia agreed to invest $30B in Feb 2026, and the $100B LOI reportedly "will not proceed as announced".
  - Nvidia put $1.5B into SB Energy for an Ohio campus of up to 8 GW, with 4.25 GW leased to OpenAI for 20 years. Per the WSJ, Nvidia would cover losses of up to about $105B if OpenAI exits the site.
  - Jensen Huang denies that this is "circular financing".
  - **Plausible/Strongly supported** — [Axios, 27 Jul 2026](https://www.axios.com/2026/07/27/nvidia-openai-financing-ai-jensen-huang-ssi); [Benzinga](https://www.benzinga.com/markets/prediction-markets/26/08/61256057/nvidia-openai-deal-circular-financing); [Yahoo/Huang](https://finance.yahoo.com/technology/ai/articles/nvidia-openai-deal-isnt-circular-172204839.html).
- **AMD–OpenAI (Oct 2025)**: 6 GW of Instinct GPUs. OpenAI received a warrant for up to 160M AMD shares (about 10%), vesting on deployment and share-price milestones. **Known [TK]** (AMD 8-K, 6 Oct 2025).
- **Oracle–OpenAI**: about a $300B, roughly five-year cloud contract, reported Sept 2025, which drove Oracle's remaining performance obligations above $450B. **Strongly supported [TK]** (Oracle FY26 Q1 results; WSJ).
- **Bubble debate**:
  - Critics estimate that about $10B of Nvidia investment produces about $35B in GPU purchases or leases. **Speculative** (analyst estimate) — [Columbia blog](https://blogs.cuit.columbia.edu/gjb2124/circular-financing/).
  - Counter-view: Noah Smith argues circular deals are common in capital-intensive industries and not by themselves evidence of fraud — [Noahpinion](https://www.noahpinion.blog/p/should-we-worry-about-ais-circular).

| Question | Position A | Position B | Evidence | Uncertainty |
|---|---|---|---|---|
| Are circular AI deals a bubble signal? | Vendor financing inflates demand signals, and loss backstops (e.g., Nvidia's $105B) shift risk onto suppliers (Columbia blog, Ed Zitron) | It is standard vendor financing; end-user revenue (OpenAI, Anthropic at about $20B run-rate per reports) is real and growing (Huang, Smith) | WSJ reported an OpenAI revenue miss; Anthropic revenue near $20B per [Storyboard18](https://storyboard18.com/brand-makers/anthropic-revenue-nears-20b-as-pentagon-labels-ai-firm-supply-chain-risk-91215.htm); capex is about $700B against far smaller AI revenues | High: the test is whether 2027–28 revenue covers lease obligations |

### Inferences
- When so much capital flows to so few firms, the "frontier" is defined by whoever can raise $10B+ rounds. This gives investors (Nvidia, hyperscalers, SoftBank, Gulf sovereign funds) structural influence over which labs survive. **Strongly supported**.
- Suppliers financing their customers makes the chip vendor the lender of last resort for frontier labs. That deepens Nvidia's control beyond hardware. **Plausible** (L3 inference).

### Gaps
- I did not fetch PitchBook primary reports, and the numbers differ by denominator.
- I did not verify xAI financing terms or SoftBank's leverage.

---

## 4. Open weights: do they decentralize power?

### Takeaway
Open weights have spread *model access*. Chinese labs (Qwen, DeepSeek) now lead in downloads and derivatives. But open weights do not spread compute, training data, or evaluation power. Widder, West & Whittaker argue that "open" AI mostly entrenches large firms. The 2025–26 evidence partly supports them and partly complicates the argument: openness now largely serves Chinese state and industrial strategy.

### Cited Findings
- **DeepSeek-R1** (20 Jan 2025) was released under an MIT license. On 27 Jan 2025 Nvidia lost about **$589B** in market value, the largest one-day loss for a US company at that time. DeepSeek's "$5.6M" figure covered only the final V3 training run and excluded prior research and hardware (SemiAnalysis estimated much larger total capex). **Known [TK]** (DeepSeek-V3 technical report arXiv:2412.19437; R1 paper arXiv:2501.12948, later published in *Nature* in Sept 2025).
- **gpt-oss** (5 Aug 2025): OpenAI's first open-weight models since GPT-2, gpt-oss-120b and 20b, under Apache 2.0. **Known [TK]** — https://openai.com/index/introducing-gpt-oss/.
- **Download shares**:
  - Qwen overtook Llama as the most-downloaded LLM family on Hugging Face in Sept 2025.
  - An MIT–Hugging Face analysis found Chinese developers took **17.1%** of downloads in 2024–25, versus 15.8% for the US.
  - A Hugging Face Spring 2026 report (as cited by Yicai) puts the Chinese share at **41%**.
  - Chinese variants made up 63% of new derivatives by Sept 2025.
  - **Strongly supported** directionally; exact shares **Uncertain** because methods conflict — [MIT Technology Review, 12 Feb 2026](https://www.technologyreview.com/2026/02/12/1132811/whats-next-for-chinese-open-source-ai/); [Yicai](https://www2.yicaiglobal.com/news/chinas-ai-giants-embrace-open-weights-putting-pressure-on-closed-source-rivals).
- DeepSeek reportedly reached #1 by token volume on OpenRouter on 3 Aug 2026. **Uncertain** (single blog) — [grandlinux](https://www.grandlinux.com/en/blogs/china-ai-update-september-2569.html).
- CAISI evaluated **DeepSeek** models, including V4 Pro in 2026, and found they lag US frontier models and carry security and censorship concerns. **Plausible** (secondary) — [letsdatascience](https://letsdatascience.com/news/caisi-evaluates-deepseek-v4-pro-against-frontier-models-c7b2e918). CAISI's Sept/Oct 2025 DeepSeek evaluation is **Known [TK]** (NIST).
- **Widder, West & Whittaker**, "Open (For Business): Big Tech, Concentrated Power, and the Political Economy of Open AI" (SSRN, Aug 2023), later published as "Why 'open' AI systems are actually closed, and why this matters" (*Nature* 635, Nov 2024). Their argument: openness rarely extends to data, compute or labor, and "open" can serve incumbents by commoditizing complements, setting standards, and capturing free developer labor. **Known [TK]** — https://doi.org/10.1038/s41586-024-08141-1.

| Question | Position A | Position B | Evidence | Uncertainty |
|---|---|---|---|---|
| Do open weights decentralize AI power? | Yes: DeepSeek/Qwen let small firms, academics and Global South actors run near-frontier models cheaply, and they cut API margins | No: training compute, data, distribution and evaluation stay concentrated; openness is a strategy for Meta, Alibaba and the Chinese state (Widder et al.) | Download shares; Meta's 2025 pivot away from fully open frontier releases [TK, Plausible]; Chinese state backing of open source in AI+ policy | Medium: depends whether one measures access (decentralized) or control (still concentrated) |

### Inferences
- Open weights move power at the **application and user layer** but not at the **compute and training** layers. They also turn a firm's commercial strategy into a geopolitical one: China gains standard-setting influence through Qwen and DeepSeek adoption. **Plausible**.
- For "why train with humans": open-weight post-training (RLHF/RL) recipes still need preference and verification data, which pushes value toward whoever owns the user feedback loops. **L3 plausible inference**.

### Gaps
- I did not fetch the primary Hugging Face 2026 report or the a16z/OpenRouter usage data.
- Meta's 2026 open-weight stance was not verified.

---

## 5. Who controls evaluation and the definition of "safe"?

### Takeaway
Evaluation is mostly self-run by labs, with **voluntary** pre-deployment access for government institutes. CAISI (US) and the UK AISI depend on labs choosing to share models. The 2026 Anthropic–Pentagon dispute shows that the state can also try to set what "acceptable use" means by coercion, and that a court pushed back.

### Cited Findings
- The **US AI Safety Institute was renamed the Center for AI Standards and Innovation (CAISI)** in June 2025, with a refocus on national security and "standards" rather than safety. The **UK AI Safety Institute was renamed the AI Security Institute** in Feb 2025. **Known [TK]** — https://www.commerce.gov (3 June 2025 statement); https://www.gov.uk/government/news/tackling-ai-security-risks-to-unleash-growth-and-deliver-plan-for-change.
- CAISI has completed **40+** evaluations, some on unreleased models. Anthropic and OpenAI signed agreements in Sept 2025, and Google DeepMind, Microsoft and xAI signed in May 2026, bringing the total to **five labs**. **Participation is voluntary**: CAISI can only test what developers share. **Strongly supported** — [CSA research note, May 2026](https://labs.cloudsecurityalliance.org/research/csa-research-note-caisi-frontier-ai-testing-agreements-20260/); [Cybersecurity Dive](https://www.cybersecuritydive.com/news/nist-ai-model-testing-caisi-google-microsoft/819452/).
- **Anthropic–Pentagon dispute (2026)**:
  - On about 5 March 2026, Defense Secretary Hegseth designated Anthropic a "supply chain risk". This followed Anthropic's refusal to drop limits on use of its models for mass domestic surveillance and fully autonomous weapons. A presidential directive told agencies to stop using Claude, and OpenAI announced a deal to replace Claude in classified environments.
  - On **26 March 2026**, Judge Rita Lin (N.D. Cal.) granted a **preliminary injunction**. She found Anthropic likely to succeed on First Amendment retaliation ("classic illegal First Amendment retaliation"), due process, and APA claims, and found 10 U.S.C. §3252 likely inapplicable.
  - The Pentagon said it still regards Anthropic as a risk. A parallel case is pending in the D.C. Circuit.
  - **Known** (court ruling, via multiple outlets) — [FedScoop](https://fedscoop.com/district-court-temporarily-blocks-anthropic-ban-supply-chain-risk-designation/); [Kilpatrick alert](https://ktslaw.com/en/insights/alert/2026/3/anthropic%20granted%20preliminary%20injunction); [Bloomberg Government](https://news.bloomberglaw.com/bloomberg-government-news/pentagon-notifies-lawmakers-anthropic-is-a-supply-chain-risk); [Fortune](https://dc.fortune.com/2026/03/06/pentagon-officially-defines-anthropic-as-supply-chain-risk/).
- **EU AI Office**: oversees general-purpose AI (GPAI) obligations from 2 Aug 2025 and the GPAI Code of Practice (July 2025). Most US labs signed; Meta declined; xAI signed only the safety chapter. **Known [TK]**.
- **Third-party evaluators**: METR and Apollo Research run pre-deployment evaluations under lab contracts or access agreements, and their findings appear in lab system cards. Access, scope and timing are set by the labs. **Strongly supported [TK]** (e.g., OpenAI and Anthropic system cards, 2024–25).
- **Benchmark ownership**: major benchmarks are owned by labs or lab-funded organizations. Examples: SWE-bench Verified (curated with OpenAI); FrontierMath (Epoch AI, funded by OpenAI, which had access — a disclosure controversy in Jan 2025); Humanity's Last Exam (Scale AI + CAIS); LMArena (spun out of academia, raised VC; the "Leaderboard Illusion" paper by Singh et al. 2025 documented selective private testing by large labs). **Strongly supported [TK]** — arXiv:2504.20879.

### Inferences
- "Safe" is defined in practice by the developer: labs pick the threat models, the evaluations, and what gets disclosed. Government institutes have moved toward *national-security* framing (CAISI, UK AISI), which narrows "safety" to cyber, chem/bio and foreign-adversary risk, and away from labor, bias, or consumer harms. **Plausible** (L3).
- The Pentagon episode shows a second contest: the **state versus the lab** over whose definition of acceptable use governs. At least one court treated the state's punishment of a lab's usage policy as unconstitutional retaliation. **Known** for the ruling; implications **Plausible**.
- Firms that sell evaluation and human-data services (Scale AI, which Meta took 49% of in June 2025 [TK]) sit at the junction of human labor and benchmark ownership. This creates a conflict-of-interest risk. **L3 plausible inference**.

### Gaps
- I did not determine whether the Anthropic injunction was appealed, or its October 2026 status.
- I found no public data on how many pre-deployment evaluations led to model changes.

---

## 6. Geopolitics: national strategies and sovereign AI

### Takeaway
The race is mainly US versus China, and the other actors are positioning around it. The Gulf states trade capital and energy for US chip access. The EU regulates but delayed its high-risk rules. India and France build "sovereign" capacity at modest scale. Japan and South Korea leverage the semiconductor supply chain (Samsung, SK Hynix, Rapidus).

### Cited Findings
- **US AI Action Plan** (23 July 2025), *Winning the Race*: three pillars (innovation, infrastructure, international diplomacy and security). It came with EOs on "Preventing Woke AI in the Federal Government", data center permitting, and promoting exports of the "American AI technology stack". **Known [TK]** — https://www.whitehouse.gov/wp-content/uploads/2025/07/Americas-AI-Action-Plan.pdf.
- **China**:
  - "AI+" action opinion (State Council, Aug 2025) targets more than 70% penetration of intelligent agents and terminals by 2027 and more than 90% by 2030.
  - The **Global AI Governance Action Plan** (WAIC, 26 July 2025) proposed a World AI Cooperation Organization headquartered in Shanghai.
  - **Known [TK]** — http://www.gov.cn (Guofa 2025 No. 11); https://www.fmprc.gov.cn.
- **EU AI Act**:
  - In force 1 Aug 2024. Prohibitions applied from 2 Feb 2025, GPAI obligations from 2 Aug 2025.
  - The **Digital Omnibus** provisional agreement (7 May 2026) delays stand-alone Annex III high-risk obligations to **2 Dec 2027**, and Annex I product-embedded systems to **2 Aug 2028**.
  - It adds a ban on AI-generated non-consensual sexual imagery and excludes machinery.
  - Formal adoption was expected before 2 Aug 2026. I did not confirm it.
  - BEUC criticized the dilution; CCIA wanted more.
  - **Strongly supported** — [Gibson Dunn](https://www.gibsondunn.com/eu-ai-act-omnibus-agreement-postponed-high-risk-deadlines-and-other-key-changes/); [Hogan Lovells](https://www.hoganlovells.com/en/publications/eu-legislators-agree-to-delay-for-highrisk-ai-rules); [BHRRC](https://www.bhrrc.org/de/neuste-meldungen/eu-council-parliament-agree-to-water-down-ai-act-as-part-of-digital-omnibus/).
- **Gulf**:
  - In Nov 2025, the US Commerce Department approved the equivalent of up to **35,000 GB300 chips each** for G42 (UAE) and Humain (Saudi), with conditions against diversion to China. **Strongly supported** — [Bloomberg Government](https://news.bgov.com/artificial-intelligence/nvidia-chip-sales-to-g42-humain-approved-by-commerce-department); [Gulf News](https://gulfnews.com/business/economy/g42-gets-us-approval-for-advanced-ai-chip-exports-1.500353606).
  - Stargate UAE (announced May 2025): a 1 GW campus within a 5 GW UAE–US AI campus, with 200 MW targeted for 2026. **Strongly supported [TK]** plus tracker data.
  - Humain (PIF-owned, launched May 2025) announced plans for about 600,000 Nvidia chips, including with xAI. **Plausible**.
- **India**: the IndiaAI Mission was approved March 2024 with ₹10,371.92 crore. Its common compute pool crossed about **38,000 GPUs** by late 2025, at subsidized rates around ₹65/hour. Three "sovereign" models were unveiled at the AI Impact Summit (Feb 2026, New Delhi). **Strongly supported** (government figures via secondary sources) — [Vision IAS](https://visionias.in/current-affairs/news-today/2026-02-19/science-and-technology/india-unveiled-three-sovereign-ai-models-at-the-ai-impact-summit); PIB primary releases at https://pib.gov.in **[TK]**.
- **France / Mistral**:
  - Macron announced €109B of AI investment pledges at the Feb 2025 Paris AI Action Summit.
  - Mistral raised €1.7B in Sept 2025 with ASML as lead investor (about 11%), at about €11.7B valuation.
  - **Known [TK]**.
- **Japan / South Korea**:
  - Japan subsidizes Rapidus (2nm, pilot line 2025) and passed an AI Promotion Act (May 2025).
  - South Korea's AI Basic Act takes effect Jan 2026.
  - Korean HBM makers are critical chokepoints (see Section 1).
  - **Known [TK]**.
- **Talent**: Chinese-origin researchers are a large share of top US AI researchers (MacroPolo Global AI Talent Tracker; Paulson Institute, 2020/2023). US visa policy (the $100k H-1B fee, Sept 2025) may affect flows. **Strongly supported [TK]**; 2026 effects **Uncertain**.

### Inferences
- "Sovereign AI" usually means sovereign *hosting* of US or Chinese stacks (US chips in UAE/Saudi under US license conditions). It rarely means sovereignty over the full stack. Only the US and China approach full-stack capability. Even they depend on others: the US on Taiwan (TSMC), the Netherlands (ASML) and Korea (HBM); China on stockpiled foreign tools and HBM. **Strongly supported**.
- Gulf states convert sovereign wealth and cheap energy into seats in the stack (MGX in Stargate and OpenAI rounds). Chip-access diplomacy gives the US leverage over Gulf alignment away from China. **Plausible**.

### Gaps
- I did not verify formal adoption of the EU Omnibus, or China's 2026 policy updates (15th Five-Year Plan AI provisions).
- I found no 2026 data on Gulf chip shipments actually delivered.

---

## 7. Antitrust

### Takeaway
Regulators have studied the AI partnerships, but no regulator has unwound one. The most consequential ruling (Google Search remedies, 2 Sept 2025) declined structural break-up, partly *because* generative AI was seen as emerging competition. The ruling then extended its conduct remedies to GenAI products.

### Cited Findings
- **FTC 6(b) staff report** (17 Jan 2025) on the Microsoft–OpenAI, Amazon–Anthropic and Google–Anthropic partnerships. It found the deals give hyperscalers access to sensitive information, create switching costs, and involve circular spending of investments on cloud services. It made no enforcement finding. **Known [TK]** — https://www.ftc.gov/news-events/news/press-releases/2025/01/ftc-issues-staff-report-ai-partnerships-investments-study.
- **UK CMA**: cleared Microsoft–Inflection (Sept 2024, as a merger with no SLC) and Amazon–Anthropic and Google–Anthropic (2024). It cleared Microsoft–OpenAI in March 2025, finding no "material influence" change to control. **Known [TK]** — https://www.gov.uk/cma-cases.
- **US v. Google (search) remedies**, Judge Amit Mehta, **2 Sept 2025**:
  - No Chrome divestiture.
  - Exclusive distribution deals are barred for Search, Chrome, Assistant **and the Gemini app**, but payments for preinstallation are still allowed.
  - Google must share certain search index and user-interaction data with "qualified competitors".
  - Mehta wrote that "the emergence of generative AI has changed the course of this case".
  - Google said it would appeal.
  - **Known** — [FGS Global](https://fgsglobal.com/insights/antitrust-alert-judge-s-remedies-decision-in-google-search); [The Current](https://www.thecurrent.com/marketing/data-privacy-biggest-takeaways-google-search-remedies-chrome). Case no. 1:20-cv-03010 (D.D.C.) **[TK]**.
- **EU**: the Commission investigated Microsoft–OpenAI and Microsoft–Inflection (it closed the Article 22 referral route after Illumina/Grail). In 2025 it opened DMA-related inquiries into cloud services. **Strongly supported [TK]**; 2026 status not researched.

### Inferences
- The "GenAI is disruptive competition" argument helped Google avoid structural remedies. Yet Google is itself a top-three frontier lab. Who benefits: incumbents whose AI arms count as "new competition" to their own legacy monopolies. **Plausible** (L3).
- The user-interaction data-sharing remedy is a direct regulatory acknowledgement that **behavioral feedback data from humans is a competitive moat**. This bears on the umbrella question. **Strongly supported** by the remedy design.

### Gaps
- I did not determine the appeal status of the Google remedies, or the ad-tech remedies ruling (Judge Brinkema, 2025–26).
- I found no 2026 FTC or DOJ action specifically on AI partnerships.

---

## Cross-cutting: power-stack concentration map (summary)

| Layer | Dominant controllers | Concentration | Label |
|---|---|---|---|
| Raw materials (gallium, germanium, rare earths) | China (export controls on Ga/Ge since Aug 2023 [TK]) | High | Known [TK] |
| Energy | Utilities and grids; US accounts for most data-center demand growth | Regional bottleneck | Known (IEA) |
| Lithography | ASML (EUV monopoly) | Monopoly | Known |
| Foundry / packaging | TSMC (leading edge, CoWoS) | Near-monopoly | Strongly supported |
| HBM | SK Hynix 50 / Samsung 33 / Micron 18 (Q2 2026) | Oligopoly | Strongly supported |
| Accelerators | Nvidia about 85–92%; TPU/Trainium rising; Huawei in China | Near-monopoly | Plausible/Strongly supported |
| Data centers / cloud | AWS, Azure, GCP, Oracle, plus neoclouds; about $700B capex in 2026 | Oligopoly | Strongly supported |
| Capital | Hyperscalers, Nvidia, SoftBank, Gulf SWFs; AI about 80%+ of US VC | Extreme | Strongly supported |
| Human labor / data | See strands 04/05 (Scale/Meta, Surge, etc.) | High | — |
| Evaluation | Labs, plus voluntary CAISI/UK AISI; lab-funded benchmarks | High, self-regulated | Strongly supported |
| Models | OpenAI, Anthropic, Google, xAI, Meta; Chinese open-weight challengers | Oligopoly at frontier; contested below it | Strongly supported |
| Users / behavioral feedback | Google, Meta, OpenAI (ChatGPT), Microsoft, Apple | High | Plausible (user numbers not verified here) |

**What would prove the concentration thesis wrong?** Sustained frontier-quality open models trained on modest compute (the DeepSeek-style efficiency shock repeating), a falling Nvidia share (custom ASICs, Huawei), or an AI capex bust that shifts power back to buyers. As of Oct 2026 the evidence leans toward concentration persisting at the physical and capital layers, while the model layer erodes. **Plausible**.
