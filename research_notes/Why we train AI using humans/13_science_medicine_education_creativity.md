# AI in Science, Medicine, Education and Creative Work, and the Black-Box Science Problem

Scope note: researched 2026-10-07. Search budget was limited to about 15 web calls, so 2025-26 items were verified by search. Older well-established papers (2019-2024) are cited from their primary DOIs, mostly from the researcher's prior knowledge. Their headline figures are recorded as published, and the report writer should spot-check them against the DOI. Each item is tagged with an evidence label: Known / Strongly supported / Plausible / Uncertain / Speculative. "OLDER" marks facts from before 2025.

Cross-cutting framing for the "why train AI with humans" investigation: in every domain below, the AI result became credible only after humans checked it. Examples are IMO graders, Lean kernels, wet-lab bench scientists, radiologists in MASAI, chart review in AMIE, and the Copyright Office and courts. Most failures happened where that human or external check was missing. Examples are the Epic sepsis model, the Toner-Rodgers paper, GNoME's "novelty" claims, and LLM-generated peer reviews.

## 1. Science: what AI has actually achieved, and where claims outran evidence

### Takeaway
There are real, independently verified wins: AlphaFold, the weather models, and FunSearch/AlphaEvolve results that can be checked mechanically. They share one feature: the output can be checked against ground truth or verified by machine. Claims of "discovery at scale" (GNoME, AI co-scientists, AI-productivity economics) are much weaker. Some have been seriously contested (GNoME), and one was disowned for untrustworthy data (Toner-Rodgers).

### Cited Findings
**Protein structure (OLDER)**
- Known: The 2024 Nobel Prize in Chemistry was split. Half went to David Baker for computational protein design, and half jointly to Demis Hassabis and John Jumper for AlphaFold protein structure prediction (announced 9 Oct 2024). — [NobelPrize.org press release](https://www.nobelprize.org/prizes/chemistry/2024/press-release/)
- Strongly supported: AlphaFold was validated against the blind CASP14 benchmark (2020) and experimental structures. This external, pre-registered verification explains why it is the least contested AI science claim. — [Jumper et al., Nature 596, 583–589 (2021)](https://doi.org/10.1038/s41586-021-03819-2)

**Materials: GNoME and its critique (OLDER, 2023–24)**
- Known: DeepMind's GNoME paper claimed 2.2 million new crystal structures, about 380,000 of them "stable". — [Merchant et al., Nature 624, 80–85 (2023)](https://doi.org/10.1038/s41586-023-06735-9)
- Known: Cheetham & Seshadri, "Artificial Intelligence Driving Materials Discovery? Perspective on the Article: Scaling Deep Learning for Materials Discovery", Chem. Mater. 2024, 36(8):3490–3495, published 8 Apr 2024. They found "scant evidence for compounds that fulfill the trifecta of novelty, credibility, and utility". Within the 384,870 compositions they examined, they had "yet to find any strikingly novel compounds". Many entries were trivial derivatives of known compounds, and many assumed cation ordering unlikely to occur in reality. They argued the outputs should be called "crystalline inorganic compounds", not "materials". — [Cheetham & Seshadri, Chem. Mater. (PMC full text)](https://pmc.ncbi.nlm.nih.gov/articles/PMC11044265); [The Register coverage](https://www.theregister.com/2024/04/11/google_deepmind_material_study/)
- Strongly supported: DeepMind responded that some criticised features were "by design". The authors themselves called the methods promising and asked for more solid-state chemistry expertise. — [The Register](https://www.theregister.com/2024/04/11/google_deepmind_material_study/)
- Strongly supported: A companion autonomous-lab paper (A-Lab, which claimed 41 of 58 target compounds synthesised) drew a separate critique. The critics argued that its phase identification by automated XRD analysis was unreliable and that it had made essentially no truly new materials. — [The Register, Jan 2024](https://www.theregister.com/2024/01/31/ai_chemistry_research_disputed/)

**Mathematics**
- Known (OLDER): AlphaProof plus AlphaGeometry 2 scored 28/42 at IMO 2024, silver level and one point below gold. AlphaProof works in the formal language Lean, so its proofs are machine-checkable. Problems were hand-translated into Lean, and some took days of compute. — [DeepMind blog, 25 Jul 2024](https://deepmind.google/blog/ai-solves-imo-problems-at-silver-medal-level/)
- Strongly supported: The full AlphaProof paper, "Olympiad-level formal mathematical reasoning with reinforcement learning", was published in Nature, reportedly on 12 Nov 2025. — [Google Research pub page](https://research.google/pubs/olympiad-level-formal-mathematical-reasoning-with-reinforcement-learning/); [Nature Asia press release](https://www.natureasia.com/en/info/press-releases/detail/9147)
- Known: At IMO 2025 (July), Gemini Deep Think and an unnamed experimental OpenAI model each scored 35/42, solving problems 1–5 and failing problem 6. Both wrote end-to-end natural-language proofs without Lean. IMO coordinators officially graded Google's result. OpenAI's was graded by three former IMO medallists outside the official process with its confidential marking scheme, and OpenAI announced before Google. DeepMind's Thang Luong noted that losing one point would have meant silver. — [Simon Willison, 21 Jul 2025](https://simonwillison.net/2025/Jul/21/gemini-imo/); [Digit](https://www.digit.in/news/general/googles-gemini-openais-chatgpt-score-gold-level-marks-at-math-olympiad-heres-what-we-know.html)
- Known (OLDER): FunSearch (an LLM plus an automated evaluator) found larger cap sets in dimension 8 and better bin-packing heuristics. The outputs are programs that humans can read and check. — [Romera-Paredes et al., Nature 625, 468–475 (2024)](https://doi.org/10.1038/s41586-023-06924-6)
- Strongly supported: AlphaEvolve (May 2025) found an algorithm that multiplies 4×4 complex-valued matrices with 48 scalar multiplications, beating Strassen's 1969 recursive 49. DeepMind also reported improvements on some open maths problems and on Google datacentre scheduling. These claims are verifiable because the evaluator is automatic. — [DeepMind AlphaEvolve blog](https://deepmind.google/discover/blog/alphaevolve-a-gemini-powered-coding-agent-for-designing-advanced-algorithms/). Uncertain: I could not confirm by search the reports that human mathematicians later matched or improved some results with conventional methods.

**"AI scientists"**
- Strongly supported (company claim plus collaborator claim): Google's AI co-scientist (Feb 2025) reportedly re-derived, in days, an unpublished hypothesis on cf-PICI gene transfer from the Penadés lab at Imperial. It also proposed drug-repurposing candidates for AML that were tested in vitro. — [Google Research blog](https://research.google/blog/accelerating-scientific-breakthroughs-with-an-ai-co-scientist/). Plausible: critics noted that related prior work by the same group was already public, which weakens the "independent discovery" framing. No independent replication was found.
- Strongly supported: FutureHouse's Robin, a multi-agent system (preprint arXiv 2505.13400, May 2025), proposed ripasudil, a ROCK inhibitor approved for glaucoma, as a candidate for dry AMD via RPE phagocytosis. It reported a 1.89× increase in vitro, and human re-analysis gave 1.75×. Humans ran all wet-lab work. There is no animal or patient efficacy data, and validation is by the developers themselves. — [Robin preprint](https://www.alphaxiv.org/abs/2505.13400.md); [The Batch](https://www.deeplearning.ai/the-batch/put-the-lab-in-the-loop); [The Scientist](https://www.the-scientist.com/an-ai-powered-scientist-proposes-a-treatment-for-blindness-73079). Uncertain: one blog says the AI module first reported 7.5× before humans corrected it to 1.75×. If true, this is a striking example of AI analysis needing human correction, but it is unverified in the primary source. Unconfirmed: one blog claim that Robin was published in Nature in 2026.

**Weather (OLDER, with 2025 deployment)**
- Known: GraphCast outperformed ECMWF's deterministic HRES on 90% of 1,380 verification targets for 10-day forecasts. — [Lam et al., Science 382, 1416–1421 (2023)](https://doi.org/10.1126/science.adi2336)
- Known: The GenCast ensemble beat ECMWF's ENS on 97.2% of 1,320 targets. — [Price et al., Nature 637, 84–90 (2025)](https://doi.org/10.1038/s41586-024-08252-9)
- Strongly supported: The models were trained on ERA5 reanalysis, a physics-model product built on decades of human-designed observation and assimilation. They depend on that physics data and are not substitutes for it. Weather is also a domain where the truth arrives every day, so the claims can be falsified. (Inference from the papers' training data sections.)

**Faulty or withdrawn AI science**
- Known: On 16 May 2025 MIT said it had "no confidence in the provenance, reliability or validity of the data and has no confidence in the veracity of the research" in Aidan Toner-Rodgers' preprint "Artificial Intelligence, Scientific Discovery, and Product Innovation". The preprint had claimed that AI-assisted materials scientists found 44% more materials and filed 39% more patents, while 82% reported lower job satisfaction. MIT asked arXiv and the Quarterly Journal of Economics to withdraw it. The paper was never peer reviewed, yet it was widely cited, including by Nobel economist Daron Acemoglu, who had endorsed it. — [MIT Economics statement](https://economics.mit.edu/news/assuring-accurate-research-record); [TechCrunch, 17 May 2025](https://techcrunch.com/2025/05/17/mit-disavows-doctoral-students-paper-on-ai-productivity-benefits); [The Decoder](https://the-decoder.com/mit-says-a-high-profile-ai-productivity-study-used-data-that-cannot-be-trusted/). Evidence level for "the data were fabricated": L3/L4. WSJ reporting (Nov 2025, via secondary summaries) raised this possibility, but MIT did not disclose its findings, citing privacy.

**AI-generated papers and reviews flooding venues**
- Strongly supported: On about 31 Oct 2025, arXiv's CS section stopped accepting review and position papers unless they had already passed peer review. It cited a flood of hundreds per month of generative-AI-assisted submissions. — [Decrypt](https://decrypt.co/347196/arxiv-blocks-ai-generated-survey-papers-flood-trashy-submissions?amp=1)
- Plausible: Pangram Labs, a commercial AI-text detector, estimated that about 21% of roughly 75,800 ICLR 2026 peer reviews were fully LLM-generated, and that more than half showed AI involvement. The vendor has an interest in this finding and detectors have known error rates (see §4). — [Decrypt / hyper.ai coverage](https://hyper.ai/en/stories/267bbf4513e22ff5912134b478153928)
- Known: The NeurIPS 2026 Position Paper Track requires papers to be "substantially human-written" and allows AI only for copy-editing. Violations risk desk rejection. The stated reason is that AI text shifts the cost of verification onto reviewers. — [NeurIPS blog, 2 Jun 2026](https://blog.neurips.cc/2026/06/02/ai-generated-papers-in-the-neurips-2026-position-paper-track/)

### Inferences
- Plausible: AI science claims hold up roughly in proportion to how cheap and objective external verification is. Lean proofs, programs scored by automatic evaluators, and next-day weather are easy to check. Materials "stability", drug hypotheses and productivity economics are not. Human expertise has therefore not been removed. It has moved to building verifiers and auditing outputs.
- Plausible: Labs benefit from counting outputs (2.2M crystals, "gold medal"). Independent domain experts (Cheetham & Seshadri, IMO graders) supplied the qualitative judgement of what counts as novel or valid, and that judgement is exactly the human input the training-with-humans question is about.

### Gaps
- No independent 2026 replication of AI co-scientist or Robin results was found.
- The final status of the Toner-Rodgers arXiv withdrawal could not be confirmed, because sources conflict.
- No reliable aggregate count of retracted AI-generated papers for 2025–26 was found.

## 2. Black-box science: is understanding necessary for knowledge?

### Takeaway
Philosophers distinguish predictive success from understanding. Machine-checkable formal proofs offer a partial way out, because correctness can be verified without anyone grasping the proof. Empirical AI predictions do not have that option. Messeri & Crockett warn that AI tools can create "illusions of understanding", where scientists believe they understand more than they do.

### Cited Findings
- Known (OLDER): Paul Humphreys defined a process as "epistemically opaque" relative to an agent when that agent cannot know all the epistemically relevant elements of the process. He argued computational science is essentially opaque in this sense. — [Humphreys, "The philosophical novelty of computer simulation methods", Synthese 169, 615–626 (2009)](https://doi.org/10.1007/s11229-008-9435-2)
- Known (OLDER): Krenn et al. proposed three ways AI can contribute to scientific understanding: as a computational microscope, as a resource of inspiration, and as an agent of understanding. They surveyed scientists' anecdotes and argued that, so far, no AI has acted as an autonomous agent of understanding. — [Krenn et al., "On scientific understanding with artificial intelligence", Nat. Rev. Phys. 4, 761–769 (2022)](https://doi.org/10.1038/s42254-022-00518-3)
- Known (OLDER): Messeri & Crockett set out four visions of AI in science: Oracle, Surrogate, Quant and Arbiter. They warned of "illusions of explanatory depth", where people think they understand more than they do, along with "illusions of exploratory breadth" and "illusions of objectivity". They also warned of "scientific monocultures" in which AI-tractable questions crowd out others. — [Messeri & Crockett, Nature 627, 49–58 (2024)](https://doi.org/10.1038/s41586-024-07146-0)
- Strongly supported: Lean-formalised proofs, as in AlphaProof, are checked by a small trusted kernel. Correctness can then be established without human understanding of the proof, but the formal statement still has to be faithful to the informal problem, and humans did that translation in 2024. The 2025 natural-language IMO proofs still needed expert human graders. — [DeepMind 2024 blog](https://deepmind.google/blog/ai-solves-imo-problems-at-silver-medal-level/); [Willison](https://simonwillison.net/2025/Jul/21/gemini-imo/)

| Question | Position A | Position B | Evidence | Uncertainty |
|---|---|---|---|---|
| Is understanding necessary for scientific knowledge? | No. Reliable prediction plus independent verification is enough (reliabilist view, cf. use of AlphaFold structures) | Yes. Science aims at explanation, and opaque predictors give "knowledge-that" without "knowledge-why" (Humphreys's concern; Krenn et al.) | AlphaFold is used productively without mechanistic folding insight; GNoME shows opaque outputs can be over-claimed | High, because this is a philosophical dispute and no empirical test settles it |
| Does AI help scientists understand? | It is a "microscope" and source of inspiration (Krenn) | It induces illusions of understanding and monocultures (Messeri & Crockett) | Mostly anecdotal on both sides | High |
| Can verification replace understanding? | Yes for formal maths (Lean kernel) | Not for empirical science, where no kernel exists, and statement fidelity still needs humans | AlphaProof versus Robin's 7.5× to 1.75× correction (unverified) | Medium |

### Inferences
- Plausible: The black-box problem is one reason humans stay in the loop. Humans are the only available verifiers for non-formal claims, so "training with humans" partly means making outputs legible to human checkers.

### Gaps
- No 2025–26 empirical study was found that measures loss of understanding among scientists who use AI tools.

## 3. Medicine

### Takeaway
Regulators have cleared many AI devices (more than 1,600 by September 2026), mostly in radiology, but few have RCT evidence. The best-evidenced success is the MASAI mammography RCT. Repeated failures come from deployment: external validation (Epic sepsis), proxy-label bias (Optum), human–AI teaming (Goh: physicians with an LLM did no better than physicians alone), and deskilling (colonoscopy). Headline "superhuman diagnosis" claims (MAI-DxO, AMIE) rest on curated vignettes or small feasibility studies run by the developers.

### Cited Findings
**Regulatory volume**
- Strongly supported: The FDA's AI-Enabled Medical Device List holds more than 1,600 devices as of about Sept 2026, per FDA as relayed by search. Third-party counts: 1,451 through end of 2025 (a record 295 in 2025), and 1,524 through 30 Mar 2026. Radiology is about 76%. The FDA says the list is not exhaustive. — [FDA AI-Enabled Medical Devices page](https://www.fda.gov/medical-devices/digital-health-center-excellence/artificial-intelligence-enabled-medical-devices); [IntuitionLabs](https://intuitionlabs.ai/articles/fda-approved-ai-medical-devices-list); [AI2Work](https://ai2.work/blog/fda-ai-device-list-hits-1-524-as-radiology-dominates-but-evidence-lags). Uncertain: the exact September 2026 figure, which should be checked on the FDA page. Plausible: most clearances went through the 510(k) "substantial equivalence" pathway, and few were backed by prospective trials (secondary source).

**Diagnostic LLMs**
- Known (OLDER): In an RCT with 50 physicians, access to GPT-4 did not significantly improve diagnostic reasoning scores (76% versus 74% with conventional resources). GPT-4 alone scored about 16 percentage points higher than the conventional-resources group. — [Goh et al., JAMA Netw Open 2024;7(10):e2440969](https://doi.org/10.1001/jamanetworkopen.2024.40969)
- Known (OLDER/2025): Med-PaLM 2 reached 86.5% on MedQA. — [Singhal et al., Nat Med 2025](https://doi.org/10.1038/s41591-024-03423-7). AMIE beat primary care physicians on most axes in text-chat OSCEs with patient actors, which is a simulated setting. — [Tu et al., Nature 2025](https://doi.org/10.1038/s41586-025-08866-7)
- Strongly supported: AMIE's first prospective real-patient study was at BIDMC from April to November 2025 (NCT06911398), single-arm, with 100 patients, excluding pregnancy and mental health complaints. AMIE's differential included the final diagnosis in 90% of cases (75% top-3). Real-time safety supervisors never needed to stop a consultation. PCPs did better on management practicality (p=0.003) and cost-effectiveness (p=0.004). — [arXiv 2603.08448](https://arxiv.org/html/2603.08448v2); [Google Research blog, Mar 2026](https://research.google/blog/exploring-the-feasibility-of-conversational-diagnostic-ai-in-a-real-world-clinical-study/)
- Strongly supported (company claim): Microsoft's MAI-DxO was tested on 304 NEJM case records with sequential diagnosis. Its best configuration reached 85.5% accuracy, against a 20% mean for 21 physicians who were barred from colleagues, books and AI. Microsoft claims 20% lower costs than physicians. It was a preprint, not peer reviewed at the time. — [Microsoft AI blog](https://microsoft.ai/new/the-path-to-medical-superintelligence/); [MobiHealthNews](https://www.mobihealthnews.com/news/microsoft-ai-diagnoses-complex-medical-cases-85-accuracy-study-finds); [Medical Economics](https://medicaleconomics.com/view/microsoft-says-its-ai-tool-outperforms-physicians-on-complex-diagnostic-challenges). Plausible critique: the physician baseline was artificially handicapped, NEJM cases are rare "puzzle" cases, and the cases may have leaked into training data. No peer-reviewed independent critique was found.

**Deployment failures**
- Known (OLDER): The Epic Sepsis Model was externally validated at Michigan Medicine (27,697 patients, 38,455 hospitalisations). AUC was 0.63, versus the developer's reported 0.76–0.83. It missed 67% of sepsis cases and alerted on 18% of all hospitalised patients. — [Wong et al., JAMA Intern Med 2021;181(8):1065–1070](https://doi.org/10.1001/jamainternmed.2021.2626)
- Known (OLDER): A widely used commercial risk algorithm, Optum's, used health costs as a proxy for health need, which encoded racial bias. Correcting it would raise the share of Black patients flagged for extra help from 17.7% to 46.5%. — [Obermeyer et al., Science 366, 447–453 (2019)](https://doi.org/10.1126/science.aax2342)
- Strongly supported: The colonoscopy deskilling study (Budzyń et al., Lancet Gastroenterol Hepatol 2025;10(10):896–903) was an observational before/after study at 4 Polish centres in the ACCEPT trial, with 1,443 non-AI colonoscopies by 19 experienced endoscopists. The adenoma detection rate without AI fell from 28.4% to 22.4% after AI was introduced (OR 0.69, 95% CI 0.53–0.89). It is not randomised, so causation is unproven. — [Warwick WRAP record](https://wrap.warwick.ac.uk/id/eprint/191005); [ACG EBGI commentary](https://gi.org/journals-publications/ebgi/zhou_sep2025/)

**Strongest positive evidence**
- Known: MASAI was an RCT in Sweden with more than 100,000 women, comparing Transpara AI triage with standard double reading. Interim results showed 44% less reading workload (Lancet Oncol 2023) and 29% more cancers detected without more false positives (Lancet Digital Health 2025). The final interval-cancer analysis found 12% fewer interval cancers and 27% fewer aggressive-subtype cancers. — [Gommers et al., Lancet 2026;407(10527):505–514, doi 10.1016/S0140-6736(25)02464-X](https://www.textbookofdigitalhealth.com/news/2026-01-29-masai-ai-mammography.html); [Lång et al., Lancet Oncol 2023](https://doi.org/10.1016/S1470-2045(23)00298-X); [ScreenPoint summary (manufacturer, conflicted)](https://screenpoint-medical.com/insights/final-results-masai-trial). Note that humans still read every exam. The AI triages; it does not replace readers.

**Liability**
- Strongly supported (OLDER): Under current tort law, physicians face the most liability when they deviate from the standard of care. Following AI that turns out to be wrong is safest when the AI agrees with the standard of care, which creates incentives to use AI as confirmation rather than as a source of new insight. — [Price, Gerke & Cohen, JAMA 2019;322(18):1765–1766](https://doi.org/10.1001/jama.2019.15064). Gap: no 2025–26 US case law on AI diagnostic malpractice was found.

| Question | Position A | Position B | Evidence | Uncertainty |
|---|---|---|---|---|
| Should LLMs diagnose autonomously? | LLM alone beats physicians (Goh 2024; MAI-DxO) | These are vignettes; real care needs history-taking, management and accountability, and PCPs beat AMIE on management | Goh RCT; AMIE BIDMC; MAI-DxO preprint | High, because there is no outcome-level RCT |
| Does AI deskill clinicians? | Yes: ADR 28.4% to 22.4% (Budzyń) | Observational, with confounders such as case mix and time | One study | High |

### Inferences
- Plausible: The Goh result, where the LLM alone beat physicians using the LLM, suggests the bottleneck is human–AI interaction (trust, prompting, anchoring) rather than model knowledge. This is a reason firms invest in human-feedback training for clinical dialogue.
- Plausible: The strongest benefits appear where AI is embedded in a human workflow with RCT evaluation (MASAI), not where it replaces humans.

### Gaps
- No 2026 outcome RCT (mortality or morbidity) of LLM diagnosis was found.
- The exact current FDA count and the proportion of devices with prospective evidence were not confirmed from primary sources.

## 4. Education

### Takeaway
Structured AI tutors with guardrails show large short-term gains in RCTs (Harvard physics, Nigeria). Unrestricted chatbots can harm learning once the AI is removed (Bastani). Hype around products such as Khanmigo outpaces independent evidence. AI-text detectors are biased against non-native English writers. Governments (China, US) are mandating AI education before outcome evidence exists.

### Cited Findings
- Known: Bastani et al. ran an RCT with about 1,000 Turkish high-school maths students. "GPT Base" improved practice performance by 48% but reduced later unassisted exam scores by 17%. "GPT Tutor", with teacher-designed hints and guardrails, improved practice by 127% and largely removed the harm. — [Bastani et al., "Generative AI without guardrails can harm learning", PNAS 122(26) e2422633122 (2025)](https://doi.org/10.1073/pnas.2422633122)
- Strongly supported: Kestin et al. ran an RCT (crossover) with 194 Harvard physics students. A carefully prompted AI tutor produced learning gains more than double those of an active-learning class, in less time. — [Kestin et al., Sci. Rep. 15, 17458 (2025)](https://doi.org/10.1038/s41598-025-97652-6). The tutor was engineered by instructors with pedagogy-specific prompts and scaffolding.
- Strongly supported: The World Bank Nigeria (Edo State) RCT was a 6-week after-school programme using Microsoft Copilot (GPT-4) with teacher facilitation for first-year senior secondary students. It produced a 0.31 SD gain overall and 0.23 SD in English, which the authors equate to 1.5–2 years of "business-as-usual" schooling. Gains were largest for girls and for higher prior achievers. — [World Bank Policy Research WP 11125 (May 2025)](https://openknowledge.worldbank.org/entities/publication/15e1ff08-15ae-4f7a-b2a8-d146e6c113ee/full); [World Bank blog](https://blogs.worldbank.org/en/education/From-chalkboards-to-chatbots-Transforming-learning-in-Nigeria). Caveat: the study was short and teacher-mediated, and it is a working paper, not peer reviewed.
- Known (OLDER): Seven GPT detectors misclassified 61.3% of 91 TOEFL essays by non-native writers as AI-generated, on average. At least one detector flagged 97.8% of them. US eighth-grade essays were classified near-perfectly. — [Liang et al., Patterns 4(7):100779 (2023)](https://doi.org/10.1016/j.patter.2023.100779)
- Known: US Executive Order 14277, "Advancing Artificial Intelligence Education for American Youth", was signed 23 Apr 2025 and published at 90 FR, 28 Apr 2025. It created a White House Task Force on AI Education and a Presidential AI Challenge, and directed grant guidance for AI tutoring. It sets no required instruction hours. — [Federal Register / GovInfo](https://www.govinfo.gov/content/pkg/FR-2025-04-28/html/2025-07368.htm); [White House](https://www.whitehouse.gov/presidential-actions/2025/04/Advancing-Artificial-Intelligence-Education-For-American-youth/)
- Strongly supported: China's Ministry of Education issued its Guidance on Strengthening AI Education in Primary and Secondary Schools in Nov 2024. It also issued generative-AI guidelines in 2025 that bar primary pupils from using generative AI independently and bar teachers from substituting it for core teaching. A minimum of 8 class hours a year started from Sept 2025, which an Australian government review attributes to Beijing's plan. Some media report the 8 hours as national, so sources conflict. — [Australian Dept of Education review](https://www.education.gov.au/download/19495/chinas-approach-ai-education-primary-and-secondary-schools/41945/document/pdf); [ChinaTech Substack](https://hightechir.substack.com/p/chinas-guidelines-for-generative)
- Khanmigo: I found no independent RCT of learning outcomes for Khanmigo in this search window. Claims rest on Khan Academy's own usage reports, so this is a Gap.

| Question | Position A | Position B | Evidence | Uncertainty |
|---|---|---|---|---|
| Do AI tutors improve learning? | Yes: large effects (Kestin; World Bank) | Only with pedagogical guardrails, and unguarded use harms retention (Bastani) | 3 RCTs, short-term | Medium-high, because long-term retention and transfer are unknown |
| Should schools rely on AI detectors? | Deterrence | False positives against ESL writers (Liang) | Liang 2023 | Low uncertainty about the bias |

### Inferences
- Plausible: Every positive education result depended on human pedagogical design, such as teacher-written hints, instructor prompts and facilitators. This shows that human expertise still shapes and constrains the model at deployment, not only during training.
- Plausible: National mandates are justified by competitiveness and workforce goals rather than learning-outcome evidence. Who benefits: vendors and a state interest in AI talent pipelines.

### Gaps
- There is no independent Khanmigo efficacy RCT, and no long-term follow-up for any of the RCTs.
- The primary Chinese MoE text was not retrieved.

## 5. Creative work

### Takeaway
US law currently denies copyright to purely AI-generated works, and the Supreme Court declined to revisit this on 2 Mar 2026. The music industry has shifted from suing to licensing with Suno and Udio, except Sony. Labour contracts (WGA, SAG-AFTRA) secured consent and compensation terms. Sora 2 showed opt-out likeness policies collapsing within weeks. Evidence on whether easy creation lowers value is mixed. AI help raises individual output but makes outputs more alike, and audiences devalue art labelled as AI-made.

### Cited Findings
**Copyright**
- Known (OLDER): Zarya of the Dawn. On 21 Feb 2023 the US Copyright Office registered Kristina Kashtanova's text and her selection and arrangement, but not the Midjourney-generated images. — [USCO letter](https://www.copyright.gov/docs/zarya-of-the-dawn.pdf)
- Known (OLDER): Théâtre D'opéra Spatial (Jason Allen). The Copyright Review Board refused registration on 5 Sept 2023 because the Midjourney-generated content exceeded the de minimis level and Allen would not disclaim it. — [USCO Review Board decision](https://www.copyright.gov/rulings-filings/review-board/docs/Theatre-Dopera-Spatial.pdf). Allen's follow-on suit (Allen v. Perlmutter, D. Colo.) has an unknown 2026 status, so this is a Gap.
- Known: Thaler v. Perlmutter, No. 23-5233 (D.C. Cir. 18 Mar 2025), held that the Copyright Act requires a human author for an image produced autonomously by Thaler's "Creativity Machine". The Supreme Court denied certiorari in No. 25-449 on 2 Mar 2026, which leaves the human-authorship rule intact without ruling on the merits. — [SCOTUSblog case page](https://www.scotusblog.com/cases/case-files/thaler-v-perlmutter); [Supreme Court docket](https://www.supremecourt.gov/docket/docketfiles/html/public/25A82.html)
- Known: The US Copyright Office's AI report Part 2 (Copyrightability, Jan 2025) says prompts alone generally do not make the user an author. Human selection, arrangement and modification can be protected. — [USCO AI page](https://www.copyright.gov/ai/)

**Labour**
- Known (OLDER): The WGA 2023 MBA, ratified Sept 2023, says AI cannot write or rewrite literary material, AI output is not "source material", and writers cannot be required to use AI. — [WGA contract summary](https://www.wgacontract2023.org/the-campaign/summary-of-the-2023-wga-mba). SAG-AFTRA's Nov 2023 TV/theatrical deal requires informed consent and compensation for digital replicas. — [SAG-AFTRA AI resources](https://www.sagaftra.org/contracts-industry-resources/member-resources/artificial-intelligence)
- Strongly supported: SAG-AFTRA's video-game performers' strike (July 2024 to mid-2025) was about AI consent and replica terms. It ended with a 2025 agreement that included AI consent and disclosure provisions. — [SAG-AFTRA](https://www.sagaftra.org/contracts-industry-resources/member-resources/artificial-intelligence). The exact ratification date was not re-verified.

**Music**
- Strongly supported: UMG settled with Udio in Oct 2025, with a licensed platform planned for 2026. WMG settled with Udio in Nov 2025, and with Suno on 26 Nov 2025: Suno will launch licensed models in 2026, retire its old models and limit downloads. As of May 2026 Sony had not settled and was pursuing both cases. UMG v. Suno is unresolved in the sources found. — [Decrypt (WMG–Udio)](https://decrypt.co/349360/warner-music-moves-from-litigation-to-licensing-with-udio?amp=1); [Gigazine (WMG–Suno)](https://gigazine.net/gsc_news/en/20251126-warner-music-group-and-suno-partnership/); [Dubspot 2026 summary (lower-quality source)](https://blog.dubspot.com/suno-udio-ai-music-lawsuits-2026)

**Video and likeness**
- Known: Sora 2 launched on 30 Sept 2025, not October as the brief states. Its initial opt-out approach for copyrighted characters gave way to opt-in after a backlash. OpenAI apologised to the King estate and paused MLK depictions. After Bryan Cranston's likeness was generated without consent, OpenAI issued a joint statement with SAG-AFTRA, CAA, UTA and ATA (Oct 2025) committing to strengthen opt-in guardrails, and backed the NO FAKES Act. — [OpenAI Sora 2](https://openai.com/index/sora-2/); [TheWrap](https://www.thewrap.com/bryan-cranston-open-ai-sora-2-guardrails/); [The Decoder](https://the-decoder.com/openai-tightens-sora-2-safeguards-after-bryan-cranstons-likeness-appears-without-consent/); [Tom's Guide](https://www.tomsguide.com/ai/openai-tightens-guardrails-around-celebrity-deepfakes-after-pressure-from-bryan-cranston-and-sag-aftra-heres-everything-you-need-to-know)

**Does effortless creation raise or lower value?**
- Known (OLDER): In an experiment, AI story ideas raised individual creativity ratings, especially for less creative writers, but made stories more similar to one another. The authors call this a social dilemma. — [Doshi & Hauser, Science Advances 10, eadn5290 (2024)](https://doi.org/10.1126/sciadv.adn5290)
- Strongly supported (OLDER): People rate the same artworks lower when they are labelled AI-made, which shows a preference for human authorship. — [Bellaiche et al., Cogn. Res. 8, 42 (2023)](https://doi.org/10.1186/s41235-023-00499-6)

| Question | Position A | Position B | Evidence | Uncertainty |
|---|---|---|---|---|
| Should AI outputs be copyrightable? | Yes, incentive arguments (Thaler) | Human authorship required (D.C. Cir.; USCO) | Thaler cert denied 2026 | Low in the US for now; other jurisdictions such as China's Beijing Internet Court (2023) have differed |
| Does easy creation lower value? | Abundance makes content cheaper, and audiences pay a premium for human work | It democratises creation and raises the floor | Doshi & Hauser; Bellaiche | Medium |

### Inferences
- Plausible: Labels' "licensing" settlements turn the lawsuits into a revenue share, so the incumbents who own the training data benefit, more than individual artists do. Whether artists are paid depends on undisclosed deal terms.
- Plausible: Human authorship is now both a legal requirement and a market signal. It is a commercial reason to keep humans visibly in creative pipelines regardless of technical capability.

### Gaps
- The terms of the Suno/Udio deals and artist payouts are undisclosed. No reliable 2026 data on artist income effects was found.
- Game-industry AI adoption data for 2026 (e.g., GDC survey) was not retrieved within the budget.
- The status of Allen v. Perlmutter and of the UMG–Suno and Sony litigation in late 2026 is unconfirmed.
