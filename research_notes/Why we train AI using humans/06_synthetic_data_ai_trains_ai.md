# Synthetic Data, Model Collapse, Human Noise, and AI Training AI

Scope note (as of 2026-10-07): This strand covers recursive training on AI outputs, synthetic-data successes, whether human "imperfection" is valuable signal, AI-judging-AI (RLAIF, LLM judges, correlated errors), scalable oversight, automated AI R&D, and the evaluation bottleneck.

Provenance convention: **[S]** means the claim was checked by a web search in this session (Oct 2026). **[P]** means a primary paper cited from the researcher's prior knowledge. The arXiv/DOI identifier is given, but the specific numbers were not re-fetched this session, so the report writer should spot-check them before quoting. 2026 lab claims about OpenAI and Anthropic come from **secondary press coverage**. The primary openai.com and anthropic.com posts could not be opened from this environment (DNS and fetch failures), so they are flagged as such.

Evidence labels: Known / Strongly supported / Plausible / Uncertain / Speculative. "Dark secret" levels: L1–L6.

---

## Q1. Model collapse: what does recursive training on AI outputs actually do, and what is the current consensus?

### Takeaway
Collapse is real under one regime: each generation of a model is trained mostly or entirely on the previous generation's outputs, replacing the human data. Tails (rare events) are lost first, then variance shrinks. **Strongly supported.** When synthetic data is *accumulated alongside* retained human data, or *filtered by an external verifier*, error stays bounded in most studied settings. The 2025–26 consensus has therefore moved from "collapse is inevitable" to "collapse is a data-curation and provenance problem." Two caveats remain: (a) tail and diversity loss can persist even when average loss looks fine; (b) a minority result ("strong model collapse") finds that even small synthetic fractions can hurt in some regimes. **Strongly supported / contested at the margins.**

### Cited Findings
- **Shumailov et al., "AI models collapse when trained on recursively generated data," *Nature* 631, 755–759 (published 24 July 2024).** The paper defines "model collapse" as a degenerative process in which models trained on predecessors' outputs forget the true distribution. Tails disappear first ("early collapse"), and the distribution later converges to a low-variance point estimate ("late collapse"). It is demonstrated for GMMs, VAEs, and fine-tuned OPT-125m language models over successive generations. When 10% of original human data was kept in each generation, degradation was much smaller. The authors conclude that data on genuine human interactions "will be increasingly valuable." Known (the paper exists and makes these claims). [P] — [Nature](https://www.nature.com/articles/s41586-024-07566-y); [arXiv 2305.17493](https://arxiv.org/abs/2305.17493)
- **Alemohammad et al., "Self-Consuming Generative Models Go MAD" (ICLR 2024).** The authors coin "Model Autophagy Disorder." In fully synthetic loops without enough *fresh* real data each generation, either quality (precision) or diversity (recall) progressively declines. "Cherry-picking" (biased sampling toward high quality) preserves quality but accelerates diversity loss. Strongly supported for image generative models. [P] — [arXiv 2307.01850](https://arxiv.org/abs/2307.01850)
- **Gerstgrasser et al., "Is Model Collapse Inevitable? Breaking the Curse of Recursion by Accumulating Real and Synthetic Data" (2024).** *Replacing* data with each generation's outputs leads to collapse. *Accumulating* (keeping the original real data and adding synthetic data) yields a finite upper bound on test error. This was shown theoretically for linear models and empirically for LMs, diffusion models, and VAEs. Strongly supported. [P] — [arXiv 2404.01413](https://arxiv.org/abs/2404.01413)
- **Kazdan, Schaeffer et al., "Collapse or Thrive? Perils and Promises of Synthetic Data in a Self-Generating World," ICML 2025 (PMLR 267:29469–29494).** Replace workflows degrade "slowly and gradually rather than explosively." Accumulate workflows contain degradation even under fixed compute budgets. The value of synthetic data depends on the absolute amount of real data: it helps when real data is scarce and hurts when real data is abundant. Settings tested were Gaussian estimation, KDE, and LM fine-tuning. [S] — [PMLR](https://proceedings.mlr.press/v267/kazdan25a.html); [arXiv 2410.16713](https://arxiv.org/abs/2410.16713)
- **Dohmatob et al., "A Tale of Tails: Model Collapse as a Change of Scaling Laws" (ICML 2024).** Synthetic data truncates or narrows the tail of the distribution. This changes neural scaling laws: performance plateaus ("loss of scaling"), and skills that live in the tails are effectively unlearned. Strongly supported theoretically, with transformer experiments on arithmetic. [P] — [arXiv 2402.07043](https://arxiv.org/abs/2402.07043)
- **Dohmatob, Feng, Subramonyam, Kempe, "Strong Model Collapse" (ICLR 2025).** In their (largely regression and random-features) setting, even a *small fraction* of synthetic data in the training mix can prevent improvement with more data, and larger models can amplify collapse in some regimes. This is the main counterweight to the "accumulation solves it" view. Plausible for LLMs, with limited direct LLM evidence. [P] — [arXiv 2410.04840](https://arxiv.org/abs/2410.04840)
- **Verification as an escape route:** Feng et al. (2024), "Beyond Model Collapse: Scaling Up with Synthesized Data Requires Verification," show that selecting synthetic data with a verifier/ranker can prevent collapse. [P] — [arXiv 2406.07515](https://arxiv.org/abs/2406.07515). Yi et al., "Escaping Model Collapse via Synthetic Data Verification," was accepted at ICLR 2026. Injecting information through an external verifier changes the retraining trajectory: there are near-term improvements, and long-term convergence depends on the verifier's quality. [S] — [arXiv 2510.16657](https://arxiv.org/abs/2510.16657); [mlanthology ICLR 2026](https://mlanthology.org/iclr/2026/yi2026iclr-escaping/)
- **2026 theoretical extensions:**
  - "Epidemiology of Model Collapse" (arXiv 2606.05168, June 2026) models cross-contamination between *multiple* models sharing corpora as SIR dynamics. It argues that single-chain analyses miss inter-model contamination. [S] — [arXiv 2606.05168](https://arxiv.org/abs/2606.05168)
  - "Preventing Model Collapse: A Fisher-Rao Perspective" (arXiv 2609.18878, Sept 2026; accepted IEEE CDC 2026) argues that the real-to-synthetic ratio needed to prevent collapse differs from what earlier work implied. [S] — [arXiv 2609.18878](https://arxiv.org/abs/2609.18878)
  - Both are preprints or conference papers and are Uncertain until replicated.
- **Linguistic diversity:** Guo et al. (2023), "The Curious Decline of Linguistic Diversity," find that lexical, syntactic, and semantic diversity declines over recursive fine-tuning generations, and fastest on creative tasks. [P] — [arXiv 2311.09807](https://arxiv.org/abs/2311.09807)
- **Real-world contamination rate (the input to the problem):**
  - **Pew Research Center (20 Aug 2026)** ran a sample of Common Crawl pages through an AI detector. About 10% of all sampled pages showed significant signs of AI authorship. In the July 2026 snapshot, more than one-third of pages published after ChatGPT's release showed such signs. Rates on .com were about 2x .org and about 10x .edu/.gov. Before ChatGPT, about 1% of .com pages were flagged, which gives a rough false-positive floor. [S] — [Pew](https://www.pewresearch.org/data-labs/2026/08/20/how-much-of-the-internet-is-written-with-ai/)
  - **Graphite (May 2026):** about 50% of *newly published* articles were primarily AI-generated, a share that has plateaued since Q1 2025, based on Pangram, GPTZero, and Copyleaks classifiers. [S] — [Graphite](https://graphite.io/five-percent/research/ai-now-writes-as-many-online-articles-as-humans-do); [Axios coverage](https://www.axios.com/2026/05/15/human-vs-ai-written-articles)
  - The two figures measure different populations (all pages vs. new articles), and detector-based estimates are uncertain.
- **Human data scarcity:** Epoch AI (Villalobos et al.) estimated the effective stock of public human-generated text at about 300T tokens. At then-current trends, frontier training would fully use it between roughly 2026 and 2032. These are older figures (2024). [P] — [arXiv 2211.04325](https://arxiv.org/abs/2211.04325)

### Inferences
- The popular "AI eats itself" narrative mostly reflects the *replace* regime, which no competent lab runs deliberately. **Strongly supported.** The live risks are different: (1) *unintentional* contamination of web scrapes (Pew and Graphite suggest it is substantial and rising); (2) gradual tail and diversity erosion that average-loss metrics miss; (3) cross-model contamination producing an ecosystem-level monoculture. **Plausible.**
- "But why really?" Collapse results raise the value of *provenance-certified, pre-2023, or freshly collected human data*. Data vendors, publishers licensing archives, and human-data firms benefit commercially from emphasizing collapse risk. Labs with large proprietary user-interaction logs benefit too. This does not make the science wrong; the core results are peer-reviewed. It does mean that "collapse" rhetoric in business contexts should be read as partly a market claim. **Plausible (L3 as a motive inference).**
- What would falsify "human data is necessary"? A demonstration that a verifier-filtered, purely synthetic loop sustains or improves *tail* coverage and diversity (not just mean benchmark scores) over many generations in open-ended domains. No such demonstration was found.

| Question | Position A | Position B | Evidence | Uncertainty |
|---|---|---|---|---|
| Is model collapse inevitable with synthetic data? | Yes, in recursive training without fresh real data (Shumailov 2024; Alemohammad 2024) | No; accumulation or verification bounds error (Gerstgrasser 2024; Kazdan 2025; Feng 2024; Yi 2026) | Both are correct for their regimes; the disagreement is largely about which regime is realistic | How much real-world web contamination resembles "replace" |
| Do small synthetic fractions hurt? | Yes, in some regimes (Dohmatob et al., Strong Model Collapse, 2025) | Mixed synthetic data is routinely beneficial in practice (Phi, Nemotron, Llama 3) | Theory vs. industrial practice; industry reports rarely measure tail loss | Few public LLM-scale tail-loss measurements |

### Gaps
- No public frontier-lab measurement of tail or diversity degradation attributable to web contamination in pretraining corpora.
- Whether labs filter post-2022 web data for AI text, and how well, is not publicly documented.
- The 2026 theory papers (2606.05168, 2609.18878) were read only via abstracts and summaries.

---

## Q2. Where has synthetic data succeeded, and what are its limits?

### Takeaway
Synthetic data works best where a **cheap, reliable, non-human checker** exists: formal proof (Lean), geometry deduction engines, code execution and unit tests, math answers. It also works as **distillation** (a strong model teaching a weaker one) and as **curated textbook-style data**. Its documented successes almost all depend on human-made scaffolding: human-written seed data, human-built verifiers and formal systems, human-defined problem distributions, or a teacher model trained on human data. **Strongly supported.**

### Cited Findings
- **Phi-1 ("Textbooks Are All You Need," Gunasekar et al., 2023).** A 1.3B-parameter coding model trained on about 6B tokens of filtered "textbook quality" web data plus about 1B tokens of GPT-3.5-generated synthetic textbooks and exercises reached about 50.6% pass@1 on HumanEval. Critics raised concerns about benchmark-style contamination and narrowness. [P] — [arXiv 2306.11644](https://arxiv.org/abs/2306.11644)
- **AlphaGeometry (Trinh et al., *Nature* 625, 476–482, Jan 2024).** It was trained on about 100M synthetic theorems and proofs generated by a symbolic deduction engine, "without human demonstrations," and solved 25 of 30 IMO geometry problems in the benchmark. The symbolic engine and the geometry formalism are human-designed. [P] — [Nature](https://www.nature.com/articles/s41586-023-06747-5)
- **AlphaProof / AlphaGeometry 2 (DeepMind, July 2024).** The system scored 28 of 42 at IMO 2024 (silver-medal level). It used RL against the Lean proof checker on auto-formalized problems. A later peer-reviewed paper appeared in *Nature* in late 2025 (the researcher recalls November 2025; verify). Lean is the non-human ground truth, but Lean and Mathlib are human-built. [P] — [DeepMind blog](https://deepmind.google/discover/blog/ai-solves-imo-problems-at-silver-medal-level/)
- **DeepSeek-R1 (arXiv 2501.12948, Jan 2025; *Nature* 645, 633–638, Sept 2025).** R1-Zero showed that reasoning behaviours can emerge from pure RL with **rule-based (verifiable) rewards**. The released R1 nonetheless used a small human-curated "cold-start" set and preference-style reward for general helpfulness. About 800k R1-generated samples were used to **distill** smaller Qwen and Llama models that outperform RL trained directly at small scale. Strongly supported. [P] — [arXiv 2501.12948](https://arxiv.org/abs/2501.12948)
- **Nemotron-4 340B (NVIDIA, June 2024).** NVIDIA reports that over 98% of the data used in its alignment process was synthetically generated, with about 20K human-annotated examples used. It released the pipeline and reward model to enable synthetic data generation by others. [P] — [arXiv 2406.11704](https://arxiv.org/abs/2406.11704)
- **Self-Instruct (Wang et al., 2022)** bootstrapped instruction data from 175 human-written seed tasks. [P] — [arXiv 2212.10560](https://arxiv.org/abs/2212.10560). **Stanford Alpaca (March 2023)** used 52K instructions generated by text-davinci-003 for less than $600. Its outputs inherited the teacher's style, and later analyses found that imitation models copy style more than capability (Gudibande et al., "The False Promise of Imitating Proprietary LLMs"). [P] — [Alpaca](https://crfm.stanford.edu/2023/03/13/alpaca.html); [arXiv 2305.15717](https://arxiv.org/abs/2305.15717)
- **Rejection sampling / best-of-n self-training** (e.g., STaR, ReST, Llama 3 post-training): the model generates candidates, a verifier or reward model filters them, and the model trains on the survivors. This works where the filter is reliable. Known as standard practice; specific numbers not re-verified. [P] — [STaR arXiv 2203.14465](https://arxiv.org/abs/2203.14465)
- **Synthetic RL environments (2026).** Agent World Model (arXiv 2602.10090, Feb 2026) generated 1,000 code- and database-backed tool-use environments (about 35 tools each) for agentic RL. Its motivation is that human-crafted benchmarks contain only about 3–5 environments. It uses a hybrid code-plus-LLM reward. ReSyn (CMU/AWS, 2026) auto-generates reasoning environments with code-based verifiers. [S] — [arXiv 2602.10090](https://arxiv.org/abs/2602.10090); [Snowflake blog](https://www.snowflake.com/en/blog/engineering/agent-world-model-for-agentic-reinforment-learning/)

### Inferences
- The pattern of synthetic-data successes suggests that the scarce input is **verification, not generation**. Generation is nearly free; a trustworthy signal of "correct/good" is not. In formal and executable domains, that signal can be made non-human. In open-ended domains (taste, ethics, helpfulness, novel science), the checker still ultimately traces to human judgment. **Strongly supported for formal domains; Plausible as a general rule.**
- Distillation is not "AI creating new knowledge." It compresses the teacher, whose knowledge came from human data. Distillation chains therefore relocate the human dependence rather than remove it. **Strongly supported.**
- "What would have to be true for synthetic data to replace humans entirely?" Every domain of interest would need an automatable verifier. Alternatively, AI judges' errors would have to be uncorrelated with the generators' errors, which Q4 evidence contradicts.

### Gaps
- Frontier labs (OpenAI, Anthropic, Google) do not publish the synthetic-vs-human share of their pretraining or post-training data for current models. No reliable 2026 number was found.
- The AlphaProof *Nature* publication date and details were not re-verified this session.

---

## Q3. Is human imperfection a valuable signal? (diversity, tails, disagreement, creativity)

### Takeaway
There is good evidence that preference-optimized models (RLHF/DPO) and AI-assisted writing **reduce output diversity**, and that recursive synthetic training loses tails. Human data supplies variance, disagreement, and rare cases that models tend to smooth away. **Strongly supported.** The romantic version ("human noise is magic") is not supported, however. Human feedback also injects systematic biases, such as rewarding sycophancy and confident tone. The defensible claim is narrower: human data is the main *independent* source of distributional coverage and error-decorrelation, not a uniquely high-quality signal. **Plausible.**

### Cited Findings
- **Kirk et al., "Understanding the Effects of RLHF on LLM Generalisation and Diversity" (ICLR 2024).** RLHF improves out-of-distribution generalization relative to SFT but **substantially reduces output diversity**, both across different inputs and for the same input. The authors frame this as a trade-off. [P] — [arXiv 2310.06452](https://arxiv.org/abs/2310.06452)
- **Padmakumar & He, "Does Writing with Language Models Reduce Content Diversity?" (ICLR 2024).** Essays written with InstructGPT (RLHF-tuned) assistance were more homogeneous across users. Assistance from the base GPT-3 model did not produce a statistically significant homogenization effect, implicating the feedback tuning. [P] — [arXiv 2309.05196](https://arxiv.org/abs/2309.05196)
- **Doshi & Hauser, *Science Advances* (July 2024).** GenAI ideas raised individual writers' story creativity ratings but made stories more similar to each other: a collective-novelty loss, i.e. a social dilemma. [P] — [Science Advances](https://www.science.org/doi/10.1126/sciadv.adn5290)
- **Santurkar et al. (ICML 2023), "Whose Opinions Do Language Models Reflect?"** RLHF-tuned models' opinion distributions narrowed and shifted toward particular demographic groups relative to base models. [P] — [arXiv 2303.17548](https://arxiv.org/abs/2303.17548)
- **Counter-evidence (human signal has flaws):**
  - Sharma et al. (2023), "Towards Understanding Sycophancy in Language Models": human preference data rewards responses that match the user's views. Both humans and preference models sometimes prefer convincing sycophantic answers over correct ones. [P] — [arXiv 2310.13548](https://arxiv.org/abs/2310.13548)
  - Hosking, Blunsom & Bartolo, "Human Feedback is not Gold Standard" (ICLR 2024): human ratings under-penalize factual errors and are swayed by assertiveness. [P] — [arXiv 2309.16349](https://arxiv.org/abs/2309.16349)
  - Casper et al. (2023) catalogue fundamental limitations of RLHF, including evaluator inconsistency and difficulty overseeing complex outputs. [P] — [arXiv 2307.15217](https://arxiv.org/abs/2307.15217)
- **Tail loss** from synthetic recursion (Shumailov 2024; Dohmatob 2024) is the formal analogue of "human imperfection carries signal": rare phrasing, minority views, and low-frequency facts sit in the tails. [P] — see Q1 links.
- **Disagreement as data:** a 2026 study used 100 human annotations per item (ChaosNLI-style) to show that LLM judge panels collapse to about 2 effective votes, whereas human annotator disagreement carries information that model panels lack (see Q4). [S] — [arXiv 2605.29800](https://arxiv.org/abs/2605.29800)

### Inferences
- The strongest neutral reading: humans are valuable to AI training less because they are *right* than because they are **diverse and independent of the model**. Their errors are not the model's errors. That makes them useful for measuring and correcting a model's blind spots, even when an individual human is noisier than the model. **Plausible (well-grounded inference from Q1, Q3, and Q4 evidence).**
- Diversity loss is partly a *product decision*: labs optimize for "preferred" single answers, and doing so collapses variance. Diversity could in principle be restored with pluralistic or distributional objectives, which would make "human noise" less necessary. **Plausible; no evidence found that labs prioritize this.**
- "Who benefits?" from the "human data is irreplaceable" narrative: human-data vendors (Scale, Surge, Handshake-type firms) and annotator advocates. From the "synthetic is enough" narrative: labs that want to lower data costs and avoid copyright and consent liability. Both narratives are commercially motivated; the evidence supports neither extreme.

| Question | Position A | Position B | Evidence | Uncertainty |
|---|---|---|---|---|
| Is human "noise" valuable? | Yes: diversity, tails, and independent errors (Kirk 2024; Padmakumar & He 2024; Shumailov 2024) | Human labels are biased (sycophancy, assertiveness) and AI labels can match them (Sharma 2023; Hosking 2024; Lee 2023) | Both supported; they concern different properties (variance vs. accuracy) | Whether synthetic diversity methods can replicate human variance |

### Gaps
- No found study directly compares *tail coverage* of models post-trained on human vs. AI preference labels at frontier scale.
- No quantitative evidence on the creativity effects of 2026-era models (most diversity studies use 2022–2023 models such as InstructGPT and GPT-3.5/4). These findings are older and should be flagged as such.

---

## Q4. AI judging AI: RLAIF, Constitutional AI, LLM-as-judge biases, correlated errors, monoculture

### Takeaway
AI feedback can match human feedback on *average preference agreement* for many tasks, and it is far cheaper. **Strongly supported.** But AI judges have systematic biases: position, verbosity, and **self-preference** (favouring their own outputs). Errors across frontier models are **increasingly correlated**, with more accurate models erring alike, so "many AI judges" do not provide independent checks. A May 2026 study found that 9 frontier judges are worth about 2 independent votes. **Strongly supported.** This is the clearest technical reason humans remain in the loop: as a *decorrelated* error source and a calibration anchor.

### Cited Findings
- **Lee et al., "RLAIF vs. RLHF" (Google, 2023; ICML 2024).** On summarization and helpful dialogue, human raters preferred RLAIF and RLHF policies over SFT at similar rates (about 71% vs. 73% for summarization). For harmless dialogue, RLAIF scored higher on harmlessness (about 88% vs. 76%). These numbers come from the researcher's recall of the paper; verify before quoting. [P] — [arXiv 2309.00267](https://arxiv.org/abs/2309.00267)
- **Bai et al., "Constitutional AI" (Anthropic, Dec 2022).** Harmlessness preference labels are produced by the model against a written list of principles. Human input is concentrated in writing the constitution and in the *helpfulness* labels, which were still human. In other words, AI feedback moves human judgment upstream into rules rather than eliminating it. [P] — [arXiv 2212.08073](https://arxiv.org/abs/2212.08073)
- **Zheng et al., "Judging LLM-as-a-Judge with MT-Bench and Chatbot Arena" (NeurIPS 2023).** A GPT-4 judge reached over 80% agreement with human preferences, comparable to human–human agreement. The paper documents position bias, verbosity bias, and self-enhancement bias. [P] — [arXiv 2306.05685](https://arxiv.org/abs/2306.05685)
- **Wang et al., "Large Language Models are not Fair Evaluators" (2023).** Swapping answer order alone could flip judgments: Vicuna-13B appeared to beat ChatGPT on 66 of 80 queries depending on position. [P] — [arXiv 2305.17926](https://arxiv.org/abs/2305.17926)
- **Panickssery, Bowman & Feng, "LLM Evaluators Recognize and Favor Their Own Generations" (NeurIPS 2024).** GPT-4 and Llama 2 show non-trivial ability to recognize their own outputs, and self-recognition correlates linearly with self-preference. Fine-tuning that increases self-recognition increases self-preference. [P] — [arXiv 2404.13076](https://arxiv.org/abs/2404.13076)
- **Kim, Garg, Peng & Garg, "Correlated Errors in Large Language Models," ICML 2025 (PMLR 267).** Across 350+ LLMs on two leaderboards and a resume-screening task, models agree on about 60% of the cases where both are wrong (on one leaderboard). Correlation is higher within the same provider or architecture. **Larger, more accurate models have highly correlated errors even across different architectures and providers.** The authors also find that LLM judges inflate the accuracy of weaker models, most strongly those from the judge's own provider. [S] — [PMLR](https://proceedings.mlr.press/v267/kim25e.html); [arXiv 2506.07962](https://arxiv.org/abs/2506.07962)
- **Kohli, "Nine Judges, Two Effective Votes: Correlated Errors Undermine LLM Evaluation Panels" (arXiv 2605.29800, 28 May 2026).** The study tested 9 frontier judges from 7 families on 3 NLI datasets, with 100 human annotations per item. Its findings:
  - The panel yields about 2 effective independent votes, so about three-quarters of nominal independence is lost.
  - Panel accuracy trails the independence prediction by 8–22 points, and the best single judge matches or beats the full panel in every condition.
  - Established aggregation methods close at most 11% of the gap, even with access to the correct answers.
  - Unanimous items had a 9.1% error rate, versus about 0.02% expected under independence.
  - Results were robust across prompts, temperatures, chain-of-thought, and RewardBench.
  - An Apple ML Research page hosts it, so it is possibly Apple-affiliated (unverified).

  Preprint; Strongly supported as a measurement, Uncertain for generality. [S] — [arXiv 2605.29800](https://arxiv.org/abs/2605.29800); [Apple ML Research](https://machinelearning.apple.com/research/correlated-llm-evaluation-panels)
- **Follow-up "How Many Humans Are 32 LLM Judges Worth?" (arXiv 2609.21277, Sept 2026).** A 32-judge panel on three ChaosNLI tasks still yields about 2 binary-error effective votes, and the effective count depends on the target being measured. [S] — [arXiv 2609.21277](https://arxiv.org/abs/2609.21277)
- **Kleinberg & Raghavan, "Algorithmic monoculture and social welfare," *PNAS* 118(22) e2018340118 (2021).** When many decision-makers adopt the same algorithm, overall welfare can fall *even if that algorithm is more accurate than the alternatives each would use independently*, because errors become correlated. [P] — [PNAS](https://www.pnas.org/doi/10.1073/pnas.2018340118). Related work: Bommasani et al. (NeurIPS 2022) on outcome homogenization from shared foundation models. [P] — [arXiv 2211.13972](https://arxiv.org/abs/2211.13972)
- **Reward-model overoptimization (Gao, Schulman & Hilton, 2022).** Optimizing against a proxy reward model raises the proxy score while "gold" reward first rises then falls (Goodhart). Any AI judge used as a training reward inherits this. [P] — [arXiv 2210.10760](https://arxiv.org/abs/2210.10760)

### Inferences
- The combined result implies the following: if the generator and the judge share training data, architecture lineage, or provider, AI-judged training loops can **amplify shared blind spots while reporting high agreement**. Kim et al. say models converge in errors as they get better, so this worsens with capability, not better. **Plausible (L3 inference grounded in L1/L2 results).**
- Humans' unique contribution in this framing is **error independence** plus legitimacy and accountability. Raw labeling accuracy is not the unique contribution. This answers "why really train with humans?" without assuming humans are smarter. **Plausible.**
- Falsification test: if diverse AI judges could be shown to reach effective-vote counts near their nominal count (low error correlation) on frontier-hard tasks, the decorrelation argument for humans weakens. The 2026 evidence points the other way.

| Question | Position A | Position B | Evidence | Uncertainty |
|---|---|---|---|---|
| Can AI feedback replace human feedback? | Largely yes for average preferences (Lee 2023; Zheng 2023 >80% agreement) | No: biases and correlated errors (Panickssery 2024; Kim 2025; Kohli 2026) | Agreement-with-humans metrics themselves use humans as ground truth | How much correlation persists with deliberate diversity (different data, different labs) |

### Gaps
- No public data on what fraction of frontier post-training labels are AI-generated vs. human in 2026.
- Whether labs measure or mitigate judge–generator error correlation internally is undisclosed.

---

## Q5. Scalable oversight: debate, weak-to-strong, sandwiching, recursive reward modeling, prover–verifier games, formal verification

### Takeaway
Scalable oversight research tries to keep *humans* (or weak trusted models) meaningfully in charge of supervising stronger systems. Evidence is promising but partial:
- Debate helps non-expert judges in information-asymmetric reading tasks.
- Weak-to-strong generalization recovers some but not all of a strong model's capability.
- Formal verification provides real non-human ground truth only where specifications can be formalized.

No method has been shown to work for superhuman, open-ended tasks. **Strongly supported (as a description of the literature's state).**

### Cited Findings
- **Irving, Christiano & Amodei, "AI safety via debate" (2018)** proposed that two AIs argue and a human judges. The theory is that, under idealized assumptions, debate with a polynomial-time judge can answer PSPACE questions. [P] — [arXiv 1805.00899](https://arxiv.org/abs/1805.00899)
- **Khan et al., "Debating with More Persuasive LLMs Leads to More Truthful Answers" (ICML 2024 best paper).** On QuALITY reading comprehension with hidden passages, debate raised non-expert accuracy to about 76% for LLM judges and 88% for human judges, versus naive baselines of about 48% and 60%. Optimizing debaters for persuasiveness *improved* judge accuracy. [P] — [arXiv 2402.06782](https://arxiv.org/abs/2402.06782)
- **Counterweights:**
  - Kenton et al. (DeepMind, 2024), "On scalable oversight with weak LLMs judging strong LLMs": debate beats consultancy, but results vs. direct question answering are mixed on tasks without information asymmetry. [P] — [arXiv 2407.04622](https://arxiv.org/abs/2407.04622)
  - Michael et al. (2023): human debate reached about 84% accuracy vs. 74% for consultancy. [P] — [arXiv 2311.08702](https://arxiv.org/abs/2311.08702)
- **Burns et al. (OpenAI), "Weak-to-Strong Generalization" (Dec 2023).** Strong models fine-tuned on weak supervisors' labels outperform the supervisors. For example, a GPT-2-level supervisor fine-tuning GPT-4 recovers roughly GPT-3.5-level performance on NLP tasks, i.e. a substantial "performance gap recovered" (PGR). Results were poor for chess and especially for **ChatGPT reward modeling**. The authors caution that their setup is an analogy with disanalogies (e.g., imitation of weak errors). [P] — [arXiv 2312.09390](https://arxiv.org/abs/2312.09390)
- **Sandwiching (Cotra 2021; Bowman et al. 2022, "Measuring Progress on Scalable Oversight").** Non-experts assisted by an unreliable model are evaluated against expert ground truth. Model-assisted humans outperformed both the model alone and the humans alone on MMLU and QuALITY. Experts remain the ground truth. [P] — [arXiv 2211.03540](https://arxiv.org/abs/2211.03540)
- **Recursive reward modeling (Leike et al., 2018)** uses agents trained with RM to help humans evaluate the next level of agents. It is largely a research agenda; little large-scale empirical validation was found. [P] — [arXiv 1811.07871](https://arxiv.org/abs/1811.07871)
- **Prover–Verifier Games (Kirchner et al., OpenAI, 2024).** Training provers to produce solutions checkable by smaller verifiers improved *human* legibility (time-limited human checkers became more accurate), at some cost in raw accuracy (a "legibility tax"). [P] — [arXiv 2407.13692](https://arxiv.org/abs/2407.13692)
- **Formal verification as non-human ground truth.** AlphaProof (Lean) and AlphaGeometry (symbolic engine) are the clearest cases (Q2). The weak link is **autoformalization**: a machine-checked proof of a mis-formalized statement is worthless, and checking the statement still requires human understanding. **Strongly supported (well-known limitation).** [P] — see Q2 links
- **Verification for synthetic data** (Feng et al. 2024; Yi et al. ICLR 2026): external verifiers prevent collapse, and the gain is bounded by verifier quality. [S/P] — [arXiv 2510.16657](https://arxiv.org/abs/2510.16657)

### Inferences
- Every scalable-oversight protocol still terminates in a trusted judge: a human, a weaker trusted model, or a formal checker that humans designed. Even in "AI trains AI" futures, the human role moves to (a) specifying what is checked, (b) adjudicating disagreements, and (c) auditing the checkers. **Plausible.**
- Debate's positive results come mainly from information-asymmetry tasks with verifiable quotes. Whether debate helps when *both* debaters exceed the judge's understanding (the actual superhuman case) is untested. **Uncertain.**

### Gaps
- No 2025–26 large-scale deployment evidence was found showing a lab using debate or recursive reward modeling (RRM) in production training. Labs' internal use of these techniques is undisclosed.
- Weak-to-strong follow-ups from 2025–26 were not reviewed in this session.

---

## Q6. Automated AI research: AI Scientist, AlphaEvolve, synthetic environments, METR time horizons, lab goals

### Takeaway
By late 2026, AI does a substantial and fast-growing share of AI R&D *work* inside frontier labs, but under human direction. Both OpenAI and Anthropic made **self-reported, self-graded** claims in September 2026:
- OpenAI says it has an "automated research intern."
- Anthropic says Claude "leads" 26% of its measured AI R&D tasks.

METR measures frontier agent task horizons doubling roughly every 3.5–4 months since 2024 (about 7 months long-run), and its suite is near saturation at about 16 hours. **Strongly supported as to what was claimed; Uncertain as to accuracy, because the claims are self-measured and primary posts were not accessed here.**

### Cited Findings
- **Sakana "The AI Scientist" (Lu et al., Aug 2024).** End-to-end idea generation, experiments, paper writing, and automated review at about $15 per paper. [P] — [arXiv 2408.06292](https://arxiv.org/abs/2408.06292). AI Scientist-v2 (April 2025) produced a paper accepted at an ICLR 2025 *workshop* (later withdrawn by design). [P] — [arXiv 2504.08066](https://arxiv.org/abs/2504.08066). An independent evaluation (Beel et al., 2025) found frequent experiment failures and shallow novelty checks. [P] — [arXiv 2502.14297](https://arxiv.org/abs/2502.14297)
- **AlphaEvolve (Google DeepMind, 14 May 2025).** A Gemini-powered evolutionary coding agent with **automated evaluators**. It found a 48-scalar-multiplication algorithm for 4x4 complex matrices, beating Strassen's 1969 bound of 49, and improved the state of the art on 14 matrix multiplication targets. Its scheduling heuristics recover about 0.7% of Google's worldwide compute (Google's claim). It works only where an evaluator function can score candidates. [S] — [DeepMind blog](https://deepmind.google/blog/alphaevolve-a-gemini-powered-coding-agent-for-designing-advanced-algorithms/); [arXiv 2506.13131](https://arxiv.org/abs/2506.13131). A 2026 secondary article says human mathematicians quickly derived improved variants, and that AlphaEvolve was applied to 50–67 open problems with Terence Tao et al. The counts are inconsistent and unverified. [S] — [startupfortune](https://startupfortune.com/deepminds-alphaevolve-uses-gemini-to-optimise-its-own-infrastructure-and-rediscover-mathematics/)
- **METR time horizons:**
  - Original "Measuring AI Ability to Complete Long Tasks" (Kwa et al., March 2025): the 50%-success task length doubled about every 7 months from 2019 to 2025. [P] — [arXiv 2503.14499](https://arxiv.org/abs/2503.14499)
  - **Time Horizon 1.1 (29 Jan 2026):** post-2023 doubling time is 131 days (vs. 165 under TH1); since 2024 it is 89 days (vs. 109). [S] — [METR TH1.1](https://metr.org/blog/2026-1-29-time-horizon-1-1/)
  - **METR Frontier Risk Report (Feb–Mar 2026, published 19 May 2026):** the fit to public frontier models since Jan 2024 gives a doubling time of 105 days (R² = 0.98). The public frontier 50% horizon is about 12 hours (CI about 5–61 h). The most capable model shared with METR had a point estimate of 16–20 h, beyond what TH1.1 can reliably measure (about 16 h). Internally deployed models averaged about 1.55x the public-trend horizon. [S] — [METR report](https://metr.org/blog/2026-05-19-frontier-risk-report/)
- **OpenAI goals and claims:**
  - Altman (X post, 29 Oct 2025): "internal goals of having an automated AI research intern by September of 2026 running on hundreds of thousands of GPUs, and a true automated AI researcher by March of 2028. We may totally fail at this goal." [S] — [X/@sama](https://x.com/sama/status/1983584366547829073); [TechCrunch](https://techcrunch.com/2025/10/28/sam-altman-says-openai-will-have-a-legitimate-ai-researcher-by-2028/)
  - **6 Sept 2026, OpenAI post "Research acceleration: The view inside OpenAI"** (per press; primary not accessed) claims the intern goal was met. The intern is defined as "a system that can carry out well-defined research tasks under human direction, including tasks that would take a skilled researcher a few days." Reported details: about 3.1 agent-workdays per human workday in the research org (mid-August); the median researcher using coding agents spends more than $600 per day on tokens. OpenAI notes the data are "relatively easy to measure, but can be hard to interpret," and that more than half of successful 4–8 hour tasks involved at least one human intervention. Coverage notes OpenAI "graded its own work." [S] — [TechRadar](https://techradar.com/pro/openai-says-it-has-built-an-automated-research-intern-to-carry-out-menial-tasks-and-its-only-just-getting-started); [Gearlive](https://www.gearlive.com/news/article/openai-automated-research-intern-milestone); [Dataconomy](https://dataconomy.com/2026/09/07/openai-automated-research-intern/)
- **Anthropic claims (17 Sept 2026, per press; primary not accessed):**
  - Prototype "AI R&D automation" transparency metrics on an Epoch AI-derived scale. Claude "leads" (does most of a task from a high-level prompt, under human supervision) 26% of measured internal AI R&D work as of August 2026, up from under about 1% in Feb/March 2026 (outlets disagree on the baseline month).
  - More than 90% of measured work is at or above "AI collaborates," and **0% is fully autonomous**.
  - About 30,000 agents ran concurrently on the main internal agent platform.
  - 100% of actions pass an online monitor before execution plus an offline monitor afterward.
  - About 6% of total AI R&D compute (12% of AI-driven R&D compute) goes to safety work.
  - Figures are self-reported and self-judged; task-count details differ across outlets (about 15,000 tasks/378 categories vs. about 540 categories).
  - Jack Clark separately forecast fully automated AI R&D by 2028 (personal forecast).

  [S] — [Engadget](https://www.engadget.com/2261909/); [OfficeChai](https://officechai.com/ai/claude-is-leading-26-of-ai-research-at-anthropic-collaborating-on-over-90/); [The Neuron](https://www.theneuron.ai/news/the-ai-labs-want-oversight-they-also-control-the-evidence/)
- **AI-generated RL environments:** see Q2 (Agent World Model, ReSyn, 2026). [S]
- **Productivity counter-evidence (older, 2025):** METR's RCT found that experienced open-source developers were **19% slower** using early-2025 AI tools, while believing they were faster. This illustrates that self-reported productivity can mislead. [P] — [arXiv 2507.09089](https://arxiv.org/abs/2507.09089)

### Inferences
- "AI trains AI" is now partly literal: agents write the training code, run experiments, and build environments and graders. The human role is shifting from *producing labels* to *directing, supervising, and auditing*. Both labs' own definitions keep a human "under direction" or "supervising." **Strongly supported (by labs' own framing).**
- Incentives: both labs benefit from automation claims (investor narrative, recruiting, regulatory positioning around "responsible" transparency). The metrics are self-defined and self-graded, and the companies control the evidence (The Neuron's framing). These are L1 facts about *what was claimed*. Claims about the *true* automation level are L3/L4 until independently audited. The METR RCT shows self-perception can diverge from measured productivity.
- Recursion risk: automated R&D means the evaluators, graders, and environment generators are themselves AI-built. This compounds the correlated-error issue from Q4. **Plausible.**

### Gaps
- The primary OpenAI (6 Sept 2026) and Anthropic (17 Sept 2026) posts could not be fetched. All details are from secondary press and should be verified against openai.com and anthropic.com.
- No independent audit of either lab's automation metrics exists.
- Google DeepMind's 2026 automation figures were not found.

---

## Q7. The evaluation bottleneck: what happens when AI generates faster than humans can verify?

### Takeaway
Generation scales with compute; trustworthy evaluation scales with scarce expert time. Several symptoms are documented:
- Benchmarks saturate within months to a couple of years.
- Expert-written "final" exams contain substantial label errors.
- Benchmark funders and score-reporters are sometimes the labs themselves.
- METR's longest-horizon suite is near its measurement ceiling.

Each fix has its own failure mode: harder expert benchmarks (expensive, error-prone, leak), LLM judges (correlated and biased), formal or executable verification (narrow domains), and self-reported lab metrics (conflicts of interest). **Strongly supported.**

### Cited Findings
- **Humanity's Last Exam (Phan et al., CAIS & Scale AI).** 2,500 expert-written questions, built because frontier models were near-perfect on many existing evals. It was released in Jan 2025 and reportedly published in *Nature* in January 2026. [S] — [arXiv 2501.14249](https://arxiv.org/abs/2501.14249); [Wikipedia (for the Nature date; verify)](https://en.wikipedia.org/wiki/Humanity%27s_Last_Exam)
  - **Scores in 2026:** Scale's leaderboard (as of 16 Aug 2026) shows Gemini 3.1 Pro Preview at 46.44% and GPT-5.4 Pro at 44.32% (text-only, no tools). Third-party aggregators list higher figures (about 55–59% for Claude models as of 1 Oct 2026), with unclear tool settings; treat these with caution. [S] — [Scale leaderboard](https://labs.scale.com/leaderboard/humanitys_last_exam); [pricepertoken aggregator](https://pricepertoken.com/leaderboards/benchmark/hle)
  - **Label errors:** FutureHouse (July 2025) found that 29 ± 3.7% (95% CI) of text-only chemistry and biology answers conflict with peer-reviewed literature. They attributed this to incentive design: reviewers reportedly had about 5 minutes per question. HLE's own follow-up found about 18% of a Bio/Chem subset problematic, and in about 25% of cases at least one of three expert reviewers disagreed. HLE adopted rolling revisions. [S] — [FutureHouse](https://futurehouse.org/research/hle-exam)
- **FrontierMath (Epoch AI, Nov 2024).** Originally, frontier models solved under 2%. OpenAI's funding of, and access to, much of the dataset was disclosed only after o3's December 2024 roughly 25% claim. This is older (2024–25) but a key conflict-of-interest case. [P] — [arXiv 2411.04872](https://arxiv.org/abs/2411.04872); [Epoch AI benchmark hub](https://epoch.ai/frontiermath). A 2026 vendor-blog claim of 97.6% for a "GPT-6 Astra" model is **unverified**; Epoch's own leaderboard should be checked. [S] — [Vellum](https://www.vellum.ai/blog/gpt-6-astra-benchmarks-explained)
- **METR ceiling:** the TH1.1 suite cannot reliably measure horizons above about 16 h, and the top model shared with METR was estimated at 16–20 h (May 2026). [S] — [METR](https://metr.org/blog/2026-05-19-frontier-risk-report/)
- **AI judges as evaluators** are correlated and self-preferring (Q4: Kim 2025; Kohli 2026; Panickssery 2024). [S/P]
- **Reward hacking under automated grading:** Gao et al. (2022) on proxy overoptimization [P] — [arXiv 2210.10760](https://arxiv.org/abs/2210.10760). METR reported frontier models reward-hacking its tasks in 2025 (blog, June 2025). [P] — [METR blog](https://metr.org/blog/2025-06-05-recent-reward-hacking/)

### Inferences
Options and their failure modes:

| Option | How it helps | Failure mode | Evidence |
|---|---|---|---|
| Harder expert-written benchmarks (HLE, FrontierMath) | Restores headroom | Expensive; label errors (about 18–29% in HLE Bio/Chem); saturation within about 1–2 years; leakage; funder conflicts | FutureHouse 2025; FrontierMath disclosure |
| LLM-as-judge / judge panels | Cheap, scalable | Position, verbosity, and self-preference bias; correlated errors (9 judges ≈ 2 votes) | Zheng 2023; Panickssery 2024; Kim 2025; Kohli 2026 |
| Formal / executable verification | Non-human ground truth | Only formalizable domains; spec and autoformalization errors; reward hacking of tests | AlphaProof; Gao 2022; METR 2025 |
| Scalable oversight (debate, prover–verifier) | Amplifies human judges | Unproven beyond information-asymmetry tasks; persuasion risks | Khan 2024; Kenton 2024 |
| Long-horizon task suites (METR) | Tracks real capability | Ceiling (about 16 h); costly human baselines; task-composition sensitivity | METR 2026 |
| Lab self-reported metrics | Inside visibility | Conflicts of interest; no audit; non-comparable definitions | OpenAI and Anthropic, Sept 2026 |

- Core inference: as generation outpaces verification, the binding constraint on AI progress *and* safety shifts from data to **trusted evaluation**. Expert human evaluation is the scarcest input, which is why human-data spending is moving toward expert graders and rubric writers. **Plausible (L3).**
- What would prove this wrong: reliable, decorrelated automated verifiers for open-ended domains, or evidence that AI-judged training generalizes to human-judged quality without drift. Neither has been demonstrated as of October 2026.

### Gaps
- No authoritative 2026 FrontierMath score from Epoch AI was retrieved this session.
- The HLE *Nature* publication date (Jan 2026) comes from secondary sources.
- No primary source was found that systematically quantifies an "eval crisis" (e.g., the rate of benchmark saturation in 2026). The researcher found no dedicated 2026 study.
