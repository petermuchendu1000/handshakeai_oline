# Completeness red-team: critical evidence gaps (as of 2026-10-07)

Scope checked: notes 01-16 in this folder, compared against the required report outline. Most outline items have direct evidence. The five gaps below are places where the notes have little or no sourced material, so writers would have to invent rather than synthesize.

## Gap 1: Philosophy of intelligence and the human vs AI capability comparison (Table 6)

Why critical: The outline needs a philosophical core ("what is intelligence", "what remains uniquely human") and Table 6, which compares humans and AI on learning, reasoning, memory, embodiment, social understanding, creativity, speed, scale, judgment, values and adaptability. Keyword checks across all 16 notes returned zero hits for sample efficiency, continual learning or catastrophic forgetting, ARC-AGI or Chollet, Moravec's paradox, theory of mind, definitions of intelligence (Legg-Hutter, Chollet) and "uniquely human". Embodiment appears only in passing. Without this research, Table 6 and the philosophical section would have no evidence behind them.

Research prompt:
Topic: How human and current frontier AI capabilities compare, and competing definitions of intelligence, as of October 2026.
Objective: Produce evidence for an 11-row comparison table (learning, reasoning, memory, embodiment, social understanding, creativity, speed, scale, judgment, values, adaptability) and for a section on "what is intelligence / what remains uniquely human". For each row, give a quantified human baseline, a quantified AI figure, the source, and a confidence level.
Key questions:
1. Definitions of intelligence: Legg and Hutter (2007) universal intelligence; Chollet, "On the Measure of Intelligence" (2019), which defines intelligence as skill-acquisition efficiency; psychometric g; embodied and enactive views; Gardner. Where do current researchers disagree?
2. Learning efficiency: how much data a child is exposed to (about 10^7 to 10^8 words by adolescence) compared with LLM pretraining tokens (more than 10^13). Use BabyLM challenge results. Cover few-shot learning and in-context learning.
3. Continual learning and memory: catastrophic forgetting, the absence of weight updates after deployment, how memory features in deployed products work, and human episodic and working memory.
4. Abstraction and novel reasoning: ARC-AGI-1, ARC-AGI-2 and ARC-AGI-3 scores in 2025-2026 compared with human baselines; FrontierMath; Humanity's Last Exam; the "jagged frontier".
5. Embodiment: Moravec's paradox; robotics foundation models (RT-2, pi0, Gemini Robotics, Figure, Tesla Optimus) and their real success rates on household tasks.
6. Social understanding: results on theory-of-mind tests (Kosinski 2023 and the rebuttals by Ullman and others) and on emotional-intelligence tests (the 2025 Communications Psychology study).
7. Creativity: AUT and Torrance results; the trade-off between individual creativity and collective diversity (Doshi and Hauser 2024).
8. Speed and scale: tokens per second, number of parallel instances, cost per task, and the METR time-horizon figures.
9. Judgment, values and adaptability: performance under distribution shift, calibration and metacognition (whether models know what they don't know), and the debate over whether models "have" values.
10. Which capabilities do serious researchers argue remain uniquely human, and on what grounds? Cover Chollet, LeCun, Mitchell, Gopnik, Bender, Hinton, Sutskever and Hassabis.
Suggested sources: arXiv; the ARC Prize 2025 technical report; the Epoch AI benchmarking hub; Stanford AI Index 2025 and 2026; the BabyLM proceedings; Nature Human Behaviour and PNAS theory-of-mind papers; Mitchell's "AI: A Guide for Thinking Humans" and her Substack; LeCun's JEPA position paper (2022); Gopnik's work on children as learners; METR reports.

## Gap 2: Comparative AI governance models (democratic, authoritarian, corporate, decentralized)

Why critical: The outline requires politics and governance models compared across four types. The notes mention the EU AI Act only in passing (Art. 14, Art. 50, some copyright points), and the US AI Action Plan appears in a single paragraph in 10. Several things are missing entirely: an analysis of China's regulatory regime for generative AI, US state laws and the federal preemption fight (SB 53, Colorado, the proposed moratorium), the status of international bodies, and decentralized or democratic governance experiments. Without them the governance comparison cannot be written.

Research prompt:
Topic: How AI is governed worldwide as of October 2026, compared across democratic, authoritarian, corporate and decentralized models.
Objective: Produce a comparative table and narrative. For each model, show who sets the rules, what human oversight is required, how rules are enforced, its track record, and its documented failure modes. Cite concrete laws, dates and current implementation status.
Key questions:
1. EU: the AI Act timeline (prohibitions from February 2025, GPAI obligations from August 2025, high-risk obligations from August 2026 and whether the Digital Omnibus delayed them); the GPAI Code of Practice and which labs signed it; the AI Office's enforcement actions so far.
2. China: the 2023 Interim Measures for Generative AI Services; algorithm and model filing (registration) with the CAC; the 2025 rules on labeling AI content; "core socialist values" alignment requirements; how state control shapes training data and RLHF.
3. US: the 2025 revocation of the Biden executive order; the AI Action Plan and the "Woke AI" executive order; the fight over federal preemption of state AI laws (the moratorium proposal, any 2025-2026 executive order or legislation); California SB 53, the Colorado AI Act and its delay, and New York's RAISE Act.
4. Corporate self-governance: responsible scaling policies (Anthropic RSP, OpenAI Preparedness Framework, Google Frontier Safety Framework); the Frontier Model Forum; documented cases where these policies were weakened or missed.
5. International: the Bletchley, Seoul, Paris and India summits; the network of AI Safety and Security Institutes (including the renamed US CAISI and UK AISI); the UN Independent International Scientific Panel and Global Dialogue on AI Governance; the Council of Europe AI Convention; the OECD and G7 Hiroshima process.
6. Decentralized and democratic experiments: vTaiwan and Pol.is; Alignment Assemblies run by the Collective Intelligence Project; Anthropic's Collective Constitutional AI; OpenAI's Democratic Inputs grants; citizen assemblies on AI; open-source community governance.
7. How does each model handle "who decides what the AI values", and what evidence shows that any of them works?
Suggested sources: artificialintelligenceact.eu; EUR-Lex; the European Commission AI Office; China Law Translate and DigiChina (Stanford); Federal Register and whitehouse.gov; the California Legislature; IAPP's global AI law tracker; the International AI Safety Report (2025, 2026); cip.org; the Carnegie Endowment and Brookings AI governance trackers.

## Gap 3: Human-in/on/out-of-the-loop in civilian autonomous systems and AI agents

Why critical: The outline needs human-in, on and out-of-the-loop scenarios and a map of how the human role is changing. The notes cover the military (11) and psychological rubber-stamping (07). Note 01 itself says that "human-in/on-the-loop for autonomous systems (robotics, vehicle teleoperation, agent approval prompts) was not researched in depth", and the phrase "on the loop" never appears. Civilian deployments are where most human-oversight change is happening, so the report would miss its main evidence base.

Research prompt:
Topic: Evidence for human-in-the-loop, human-on-the-loop and human-out-of-the-loop oversight in civilian AI deployments, 2023-2026.
Objective: For each domain, document how much oversight humans actually exercise, any ratios of humans to automated actions, failures, and where oversight is being removed. Feed the in/on/out scenarios and the human role transition map.
Key questions:
1. Autonomous vehicles: Waymo, Zoox, Tesla robotaxi and Baidu Apollo remote-assistance and teleoperation practices. Include disclosed ratios of remote operators to vehicles (for example, Waymo's 2025-2026 statements to Congress, and Cruise's reported 1.5 staff per vehicle) and NHTSA investigations.
2. Coding and computer-use agents: approval and permission models (Claude Code, Codex, Devin, Cursor agents); measured auto-approve rates and "approval fatigue"; documented incidents where agents took destructive actions (for example, the 2025 Replit database deletion).
3. Robotics: teleoperation behind humanoid demos (1X NEO, Tesla Optimus) and the data-collection teleoperators who train robot policies.
4. Finance and trading: algorithmic trading oversight, flash-crash lessons, and the use of AI in credit decisions with human review.
5. Healthcare and content moderation: how much human review is actually done at scale (for example, the share of moderation that is automated; Meta's 2025 changes).
6. Customer service and enterprise workflows: escalation-to-human rates and companies that reversed full automation (Klarna).
7. Frameworks: Sheridan's levels of automation; the NIST AI RMF; EU AI Act Art. 14; "human-on-the-loop" definitions; research on how oversight quality degrades with volume and speed.
Suggested sources: CPUC and NHTSA filings; Waymo safety reports; Congressional testimony; Anthropic and OpenAI agent documentation and research on autonomy (for example, Anthropic's 2025-2026 reports on how people use Claude Code); METR; the AI Incident Database; Parasuraman, Sheridan and Wickens (2000); Green (2022), "The flaws of policies requiring human oversight of government algorithms".

## Gap 4: Researcher disagreement maps and current expert surveys

Why critical: The outline needs researcher disagreement tables and "10 unknowns". Note 12 says that "no updated 2025-26 AI Impacts survey" was found and that quotations from Mitchell and LeCun were not verified. "Recursive self-improvement" or "intelligence explosion" appears only once. The disagreement tables need sourced positions with dates, from named researchers, on the central questions of this report.

Research prompt:
Topic: Where AI researchers disagree on the key questions about human involvement in AI, and how far, as of 2026.
Objective: Build sourced disagreement tables. For each question, give named positions (person, affiliation, date, exact quote or claim, link) and any survey distributions.
Key questions:
1. Is human feedback fundamentally necessary or a temporary scaffold? Compare Sutton's "Era of Experience" (Silver and Sutton 2025) and RLVR advocates with Christiano, Leike, Russell and others.
2. Will recursive self-improvement or an intelligence explosion happen, and when? Cover lab statements (OpenAI's goal of an automated AI research intern by 2026, Anthropic and Amodei, Google DeepMind), AI 2027 (Kokotajlo) and critics (Narayanan and Kapoor, "AI as Normal Technology").
3. Will scaling of LLMs reach AGI? Compare LeCun, Marcus and Mitchell with Hassabis, Amodei and Altman. Include Sutskever's 2025 "age of research" remarks.
4. How likely is catastrophic loss of control? Survey distributions from AI Impacts 2023 and any 2025-2026 successor, Forecasting Research Institute studies, and the International AI Safety Report.
5. AI consciousness and moral status: Chalmers, Seth, Suleyman, Long and Sebo.
6. Labor impact: Acemoglu compared with Brynjolfsson and Goldman Sachs.
7. Which of these disagreements are empirical (and could be settled by data) and which are about values?
Suggested sources: AI Impacts surveys (2023 and later); arXiv 2401.02843 (Grace et al.); Forecasting Research Institute (the Existential Risk Persuasion Tournament and LEAP panels); the International AI Safety Report 2025 and 2026; Dwarkesh Patel podcast transcripts; ai-2027.com; knightcolumbia.org ("AI as Normal Technology"); primary blogs and papers by the named researchers.

## Gap 5: Alternative data ownership and compensation mechanisms

Why critical: Ownership positions A-E are covered in 05, but keyword checks for data trusts, data cooperatives and data dividends return zero hits. Any credible "what should change" section, and the ownership positions themselves, need evidence on whether alternatives to extraction work. That includes collective licensing, cooperatives, revenue sharing, opt-in markets and compensation for annotators and data creators.

Research prompt:
Topic: Mechanisms beyond litigation for consent, compensation and collective ownership of AI training data, as of 2026.
Objective: List each mechanism with its real deployments, money flows, uptake and limitations. Judge whether any of them meaningfully addresses the "industrial-scale extraction" critique.
Key questions:
1. Content licensing deals: the major 2023-2026 deals (Reddit with Google and OpenAI; News Corp, AP, Axel Springer and FT with OpenAI; Shutterstock), their disclosed values, and whether any money reaches individual creators.
2. Collective licensing: the UK CLA generative-AI licence; the Copyright Clearance Center AI licence; STIM's AI licence in Sweden; GEMA's position; proposals for statutory or extended collective licensing.
3. Opt-in data markets and compensation: Created by Humans, ProRata.ai, Human Native AI, Cloudflare's pay-per-crawl, the RSL standard, and Spawning or Do Not Train registries.
4. Data cooperatives and trusts: MIDATA, Driver's Seat, the Mozilla Data Futures Lab and Data Collaboration Alliance, data unions; the Ada Lovelace Institute's analysis of whether data trusts work.
5. Data dividends and public-commons models: proposals (California's data dividend idea, Lanier and Weyl's "data dignity") and any pilots.
6. Settlements as compensation: the Bartz v. Anthropic $1.5B settlement (about $3,000 per work) as a precedent; the per-creator payout mechanics.
7. Indigenous and community data licensing: Te Hiku Media's Kaitiakitanga licence, and the CARE principles in practice.
Suggested sources: press releases and SEC filings for deals; the Copyright Clearance Center and CLA websites; Cloudflare's blog; rslstandard.org; Ada Lovelace Institute and Open Data Institute reports; Mozilla Foundation; RadicalxChange; court settlement filings; Te Hiku Media.
