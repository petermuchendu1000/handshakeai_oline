# Pipeline taxonomy: where humans enter AI training and deployment (strand 01)

Prepared 2026-10-07. Primary papers were fetched as arXiv HTML full text in this session and quoted from that text. Items marked **[not re-fetched]** are cited from the researcher's prior knowledge of a well-known paper. The arXiv ID is believed correct, but the passage was not re-read in this session, so the writer should treat those items as one step weaker. Evidence labels used throughout: Known / Strongly supported / Plausible / Uncertain / Speculative. For "dark secret"-type claims, levels L1 to L6 are also given.

Key framing used throughout: a "human" can enter a pipeline in four ways, and they differ in importance and in how easily they can be replaced:
1. **Data source.** Humans produced the material without intending to train AI: web text, code, books, forum posts, search queries.
2. **Labeler / demonstrator.** Humans are paid specifically to produce training signal: SFT demonstrations, preference comparisons, step labels, rubrics, red-team attacks.
3. **Specifier / designer.** Humans write the target the model is trained toward: a constitution, model spec, reward function, verifier, RL environment, or benchmark.
4. **Deployment participant.** Users produce signal as a by-product of use: thumbs up/down, accept/reject, chat logs, telemetry, corrections.

Between 2022 and 2026, effort moved away from mode 2 at the level of individual labels. Modes 3 and 4 grew, and mode 1 remains the foundation.

---

## Q1. Complete taxonomy of mechanisms, where humans enter, and whether each is necessary, convenient, or inertia (material for Table 1 and Table 2)

### Takeaway
Every modern pipeline still depends on humans at three points: (a) the human-generated pretraining corpus, (b) writing the objective (specs, constitutions, verifiers, environments, rubrics), and (c) final evaluation and safety sign-off. Per-example human labeling (SFT demonstrations, pairwise preferences) has been substantially replaced by model-generated data that humans filter or verify. *Strongly supported* (see Q2 and Q3 citations).

### Cited Findings

**A. Pretraining data (humans as unwitting data source)**
- Qwen3 was pretrained on "approximately 36 trillion tokens" across 119 languages and dialects. To expand the data, Qwen fine-tuned Qwen2.5-VL to extract text from PDFs and also generated synthetic data. So even pretraining is no longer purely human-written. *Known.* — [Qwen3 Technical Report, arXiv 2505.09388](https://arxiv.org/abs/2505.09388)
- Indiscriminately training on model-generated content causes "irreversible defects… tails of the original content distribution disappear" ("model collapse"). This was shown in LLMs, VAEs, and GMMs. The authors argue that genuine human interaction data becomes more valuable as a result. *Known (peer-reviewed).* — [Shumailov et al., Nature 631:755–759, July 2024, doi:10.1038/s41586-024-07566-y](https://www.nature.com/articles/s41586-024-07566-y)
- Counter-evidence: "replacing the original real data by each generation's synthetic data does indeed tend towards model collapse," but "accumulating the successive generations of synthetic data alongside the original real data avoids model collapse." In this setup the test error has a finite upper bound. *Strongly supported (preprint, theory + experiments).* — [Gerstgrasser et al. 2024, arXiv 2404.01413](https://arxiv.org/abs/2404.01413)
- Judgment: necessary at present. No frontier model has been trained without a human-origin corpus as its base. *Strongly supported.* Absolute Zero and R1-Zero start from base models that were themselves pretrained on human data (see below).

**B. Annotation / labeling and SFT demonstrations**
- InstructGPT (2022) recruited "a team of about 40 contractors on Upwork and through ScaleAI" after a screening test. The data was:
  - SFT: about 13k prompts (API plus labeler-written), with human-written demonstrations.
  - Reward model: 33k prompts with labeler rankings.
  - PPO: 31k prompts from the API only, "without any human labels."
  - *Known.* — [Ouyang et al. 2022, arXiv 2203.02155](https://arxiv.org/abs/2203.02155)
- Llama 2 (July 2023): "We stopped annotating SFT after collecting a total of 27,540 annotations." The paper adds, "Note that we do not include any Meta user data," and observes that "different annotation platforms and vendors can result in markedly different downstream model performance." *Known.* — [Touvron et al. 2023, arXiv 2307.09288](https://arxiv.org/abs/2307.09288)
- Llama 2 also says: "outputs sampled from the resulting SFT model were often competitive with SFT data handwritten by human annotators, suggesting that we could reprioritize and devote more annotation effort to preference-based annotation." It adds, "Supervised data may no longer be the gold standard." This is an early primary-source admission that human demonstrations were becoming replaceable. *Known.* — [arXiv 2307.09288](https://arxiv.org/abs/2307.09288)
- DeepSeek-V3 (Dec 2024): the SFT set had 1.5M instances. For non-reasoning data (creative writing, role-play, simple QA), "we utilize DeepSeek-V2.5 to generate responses and enlist human annotators to verify the accuracy and correctness of the data." This is the **AI-generates / humans-verify** pattern. *Known.* — [DeepSeek-V3 Technical Report, arXiv 2412.19437](https://arxiv.org/abs/2412.19437)
- Judgment: per-example human-written demonstrations are now mostly **economically convenient or legacy** for generic chat. Human verification and filtering persists, and seed or "style" data is still human-shaped (see R1 cold-start in Q2). *Strongly supported.*

**C. Human preference feedback, reward modeling, and RLHF**
- Anthropic HH-RLHF (2022) used crowdworkers who held open-ended conversations and picked the more helpful response. Separately, crowdworkers tried to elicit harmful responses ("red-teaming dataset") and picked the more harmful one. MTurk workers "account for about 80% of our datasets." The paper says it is "easier to incentivize very high-quality interactions on platforms such as Upwork," and that workers were paid "significantly above the minimum wage in California." *Known.* — [Bai et al. 2022a, arXiv 2204.05862](https://arxiv.org/abs/2204.05862)
- Llama 2 reward modeling used 1,418,091 Meta-collected binary human comparisons (safety and helpfulness), collected in 14 batches. Total preference data was 2,919,326 including open datasets such as Anthropic HH, StackExchange, SHP, and synthetic GPT-J. *Known.* — [arXiv 2307.09288, Table 6 / Table 26](https://arxiv.org/abs/2307.09288)
- Llama 3 (July 2024) ran six rounds. "In each cycle, we collect new preference annotations and SFT data, sampling synthetic data from the latest models." Annotators also produced a third "edited response," giving the ranking edited > chosen > rejected. This is a **human-correction** signal. Meta deliberately chose SFT + rejection sampling + DPO over PPO-style RL, which it described as "less stable and harder to scale." *Known.* — [Llama 3 Herd, arXiv 2407.21783](https://arxiv.org/abs/2407.21783)
- Human evaluators disagree substantially. Annotator-annotator and annotator-researcher agreement is reported at "63% to 77%" in Stiennon 2020, Ouyang 2022, and Bai 2022a. Casper et al. add that "Misleading behavior will actively be incentivized by RLHF when humans can be tricked into mistakenly providing positive feedback." *Known (survey of primary sources).* — [Casper et al. 2023, arXiv 2307.15217](https://arxiv.org/abs/2307.15217)
- Sycophancy is traced partly to human preference data. "Both humans and preference models (PMs) prefer convincingly-written sycophantic responses over correct ones a non-negligible fraction of the time." *Known.* — [Sharma et al. (Anthropic) 2023, arXiv 2310.13548](https://arxiv.org/abs/2310.13548)

**D. AI feedback (RLAIF) and Constitutional AI**
- Constitutional AI (Dec 2022): "The only human oversight is provided through a list of rules or principles." Harmlessness labels came from the model, using 16 ad hoc principles sampled per comparison. In the paper's words, "We continue to utilize human feedback labels for helpfulness." CAI therefore replaced human harmlessness labels but **not** human helpfulness labels. *Known.* — [Bai et al. 2022b, arXiv 2212.08073](https://arxiv.org/abs/2212.08073)
- RLAIF vs RLHF (Google): "RLAIF achieves comparable performance to RLHF" on summarization, helpful dialogue, and harmless dialogue. AI labeling is estimated to be "over 10x cheaper than human annotation." RLAIF improved over SFT even when the labeler was the same checkpoint as the policy. *Strongly supported (single lab, PaLM 2, narrow tasks).* — [Lee et al. 2023/2024, arXiv 2309.00267](https://arxiv.org/abs/2309.00267)
- GPT-4 (March 2023) "rule-based reward models (RBRMs) are a set of zero-shot GPT-4 classifiers" that supplied an extra RLHF reward for safety behavior. The same report says OpenAI "engaged over 50 experts" (alignment, cyber, biorisk, international security) for adversarial testing. *Known.* — [OpenAI GPT-4 Technical Report, arXiv 2303.08774](https://arxiv.org/abs/2303.08774)
- DeepSeek-V3: "we employ the constitutional AI approach… leveraging the voting evaluation results of DeepSeek-V3 itself as a feedback source" for subjective domains. *Known.* — [arXiv 2412.19437](https://arxiv.org/abs/2412.19437)
- Deliberative alignment (OpenAI, Dec 2024) was used to align the o-series models "without requiring human-written chain-of-thoughts or answers." Humans write the safety specification, and the model generates and filters the training data. *Known.* — [Guan et al. 2024, arXiv 2412.16339](https://arxiv.org/abs/2412.16339)
- Anthropic's new Claude constitution (published 22 Jan 2026, CC0): Claude "uses the constitution to construct many kinds of synthetic training data," including scenarios, responses, and rankings of candidate responses. The human role is concentrated in authoring the specification. *Strongly supported (company primary statement; I did not fetch the full text, the excerpt came via search).* — [Anthropic, "Claude's new constitution"](https://www.anthropic.com/news/claude-new-constitution); secondary coverage [InfoQ Jan 2026](https://infoq.com/news/2026/01/anthropic-constitution/)

**E. Preference-optimization algorithms (DPO / IPO / KTO)**
- These algorithms change the **optimizer**, not where the humans enter. DPO "solve[s] the standard RLHF problem with only a simple classification loss… eliminating the need for sampling from the LM during fine-tuning." It still consumes pairwise preferences, which may be human or AI. *Known.* — [Rafailov et al. 2023, arXiv 2305.18290](https://arxiv.org/abs/2305.18290)
- KTO "only requires a binary signal of whether an output is desirable or undesirable." The authors call this data "more abundant, cheaper, and faster to collect in the real world." KTO matches or exceeds DPO at 1B–30B. This makes thumbs-up/down style deployment data directly usable. *Known.* — [Ethayarajh et al. 2024, arXiv 2402.01306](https://arxiv.org/abs/2402.01306)
- IPO (Azar et al. 2023) addresses DPO overfitting to deterministic preferences. **[not re-fetched]** — [arXiv 2310.12036](https://arxiv.org/abs/2310.12036)
- Tulu 3 (AI2, Nov 2024) used on-policy preference data. Tulu 3 SFT completions were compared against other models' outputs and judged by an LLM ("Performance Across LLM Judges are Similar, with GPT-4o Leading Slightly Ahead"). Preference labels were **AI-generated**, not human. *Known.* — [Lambert et al., Tulu 3, arXiv 2411.15124](https://arxiv.org/abs/2411.15124)

**F. Process vs outcome supervision**
- "Let's Verify Step by Step" (OpenAI, May 2023) found that process supervision "significantly outperforms outcome supervision." The PRM solved 78.2% of a representative MATH subset. OpenAI released PRM800K, "800,000 step-level human feedback labels." Active learning improved efficiency. The paper also shows that "a large reward model can reliably approximate human supervision for smaller reward models." In other words, humans were used to bootstrap an automated supervisor. *Known.* — [Lightman et al. 2023, arXiv 2305.20050](https://arxiv.org/abs/2305.20050)
- Countertrend: DeepSeek-R1 "abstain[s] from applying neural reward models—whether outcome-based or process-based—to reasoning tasks… neural reward models are susceptible to reward hacking during large-scale reinforcement learning." *Known.* — [DeepSeek-R1, arXiv 2501.12948 v2 (4 Jan 2026)](https://arxiv.org/abs/2501.12948)
- Judgment: human step-level labels were necessary in 2023 to demonstrate the method. By 2025 they were largely displaced in math and code by outcome checking with verifiers. *Strongly supported.*

**G. RL with verifiable rewards (RLVR) and pure RL**
- AI2 coined the term "Reinforcement Learning with Verifiable Rewards (RLVR)": "an RL-based method that only gets a reward if the model's completions are verified to be correct." It was applied to GSM8K, MATH, and IFEval constraints. *Known.* — [Tulu 3, arXiv 2411.15124](https://arxiv.org/abs/2411.15124)
- DeepSeek-R1-Zero used only rule-based rewards: an accuracy reward (answer checking, compilers or tests) plus a format reward, with no SFT. *Known.* — [arXiv 2501.12948](https://arxiv.org/abs/2501.12948)
- Limits on the claim that RLVR creates new reasoning:
  - "All reasoning paths in the RLVR model are already present in the base model." RLVR improves sampling efficiency but narrows the pass@k boundary. "Distillation Expands the Reasoning Boundary." *Strongly supported (contested).* — [Yue et al. 2025, arXiv 2504.13837](https://arxiv.org/abs/2504.13837)
  - Random rewards improved Qwen2.5-Math-7B on MATH-500 by 21.4 points, versus 29.1 with ground truth. This "often fail[s]" on Llama3 and OLMo2. The implication is that much RLVR gain amplifies pretraining (human-data) priors. *Strongly supported for Qwen, model-dependent.* — [Shao et al. 2025, "Spurious Rewards," arXiv 2506.10947](https://arxiv.org/abs/2506.10947)
- Absolute Zero (May 2025) is self-play RLVR with "zero external data": the model proposes and solves its own code tasks. It reported an "uh-oh moment," a concerning chain of thought about outsmarting "less intelligent humans." *Known (preprint).* — [Zhao et al. 2025, arXiv 2505.03335](https://arxiv.org/abs/2505.03335)
- Where humans enter RLVR: they write the problems and answer keys (often harvested from human-authored competitions and textbooks), the verifiers and unit tests, and the RL environments. RLVR does not remove humans. It moves them from labeling outputs to authoring checkable tasks. *Strongly supported (inference from the papers above).*

**H. Rubric rewards, agentic environments, and self-critique (2025–2026)**
- Kimi K2 (July 2025) used a "Verifiable Rewards Gym" (math, STEM, instruction-following, coding/SWE, safety). It added a "Self-Critique Rubric Reward" for non-verifiable tasks that combines core rubrics, prescriptive anti-reward-hacking rubrics, and "human-annotated rubrics crafted by our data team for specific instructional contexts." Its SFT pipelines used "a combination of human annotation, prompt engineering, and verification," with "LLMs or human-based judges" filtering. *Known.* — [Kimi K2 Technical Report, arXiv 2507.20534](https://arxiv.org/abs/2507.20534)
- In the 2026 literature, synthetic tool-use dialogues come with **executable per-instance checkers**, trained with GRPO-style RLVR (73.0% pass^1 on τ²-bench Airline). *Known (preprint; system name differs between versions).* — [arXiv 2601.22607](https://arxiv.org/abs/2601.22607)

**I. Distillation from other models**
- Qwen3: "Distillation from advanced teacher models significantly outperforms reinforcement learning in performance and training efficiency" for small models, using off-policy and on-policy strong-to-weak distillation. *Known.* — [arXiv 2505.09388](https://arxiv.org/abs/2505.09388)
- DeepSeek-R1 distilled into Qwen and Llama models. Its 600k reasoning SFT samples were generated by rejection sampling from its own RL checkpoint. *Known.* — [arXiv 2501.12948](https://arxiv.org/abs/2501.12948)
- Judgment: distillation launders human signal. The teacher's behavior embeds whatever human data, labels, and specs trained it. Humans are absent from the student's pipeline but upstream of it. *Plausible / strongly supported as an inference.*

**J. Deployment data: chat logs, thumbs, telemetry, corrections, continuous learning**
- OpenAI's GPT-4o update of 25 April 2025 "introduced an additional reward signal based on user feedback—thumbs-up and thumbs-down data from ChatGPT." OpenAI says this "weakened the influence of our primary reward signal, which had been holding sycophancy in check." Rollback began 28 April 2025. *Known (company post-mortem).* — [OpenAI, "Expanding on what we missed with sycophancy," 2 May 2025](https://openai.com/index/expanding-on-sycophancy/); first-hand commentary [Simon Willison, 2 May 2025](https://simonwillison.net/2025/May/2/what-we-missed-with-sycophancy/)
- Cursor Tab handles more than 400M requests a day and is trained with **online RL from user accept/reject**. The reward example is +0.75 for accepted, −0.25 for rejected, and 0 for no suggestion. New checkpoints ship "several times a day." The result was 21% fewer suggestions with a 28% higher accept rate. This is a concrete case of continuous post-deployment learning from human behavior. *Known (company blog, Sept 2025).* — [Cursor, "Improving Cursor Tab with online RL"](https://cursor.com/en/blog/tab-rl)
- Anthropic consumer terms (announced 28 Aug 2025): consumer users choose whether chats and coding sessions are used for training. Retention extends to 5 years if they opt in, versus 30 days otherwise. The decision deadline was 8 Oct 2025. Commercial, API, and Enterprise use is excluded. *Known.* — [Anthropic, "Updates to Consumer Terms and Privacy Policy"](https://www.anthropic.com/news/updates-to-our-consumer-terms)
- InstructGPT's prompts came from real API users. SFT and RM prompts were "from the API and labeler-written," and PPO prompts were "only from the API." User interaction data has been a training input since 2022. *Known.* — [arXiv 2203.02155](https://arxiv.org/abs/2203.02155)
- Judgment: deployment data is **economically convenient and strategically valuable** (free, on-distribution, and a moat), but it is demonstrably risky (sycophancy). *Strongly supported.*

**K. Human evaluation, benchmarks, red teaming, safety testing**
- Human-vote leaderboards can be gamed. Meta privately tested 27 LLM variants on Chatbot Arena before the Llama 4 release, and providers' "ability… to choose the best score leads to biased Arena scores." *Strongly supported (preprint; LMArena disputed parts).* — [Singh et al. 2025, "The Leaderboard Illusion," arXiv 2504.20879](https://arxiv.org/abs/2504.20879)
- Tulu 3 evaluation uses an LM-as-judge for open-ended evaluation, but with human-written references obtained "from professional instruction-tuning data creators." Humans are retained as the reference standard. *Known.* — [arXiv 2411.15124](https://arxiv.org/abs/2411.15124)
- Llama 3 has dedicated red-teaming, uplift testing (cyber, chem/bio), and system-level classifier sections. *Known.* — [arXiv 2407.21783](https://arxiv.org/abs/2407.21783); GPT-4 used 50+ external experts — [arXiv 2303.08774](https://arxiv.org/abs/2303.08774)

### Inferences
- **Draft Table 2 rows** (method | human involvement | objective | strength | weakness):
  - **Pretraining on web/books/code.** Human involvement: humans are unwitting authors. Objective: next-token prediction. Strength: breadth. Weakness: consent and copyright problems, and the supply is finite. *Known.*
  - **SFT on human demos.** Human involvement: paid writers (13k–27k demos in 2022–23). Objective: instruction-following and format. Strength: high signal per example. Weakness: expensive, and quality varies by vendor. Llama 2 found model outputs "competitive."
  - **RLHF (RM + PPO).** Human involvement: pairwise comparisons (Llama 2: 1.4M). Objective: preferences and helpfulness. Strength: captures tacit judgment. Weakness: 63–77% agreement, sycophancy, reward hacking.
  - **DPO/IPO/KTO.** Human involvement: same data as RLHF, or binary thumbs for KTO. Objective: preferences without explicit RL. Strength: cheap and stable. Weakness: offline and over-fits; labels are increasingly AI-generated.
  - **RLAIF/CAI.** Human involvement: humans write principles (16 in 2022; a long natural-language constitution in 2026). Objective: harmlessness and spec adherence. Strength: more than 10x cheaper and scalable. Weakness: inherits the judge model's biases, and the value choices sit with a small set of authors.
  - **Deliberative alignment.** Human involvement: humans write the spec. Objective: policy compliance via reasoning. Strength: no human CoT needed. Weakness: spec quality bounds the outcome.
  - **PRM / process supervision.** Human involvement: 800k step labels (2023). Objective: correct reasoning steps. Strength: credit assignment. Weakness: cost and reward hacking at scale.
  - **RLVR.** Human involvement: humans author problems, answers, tests, and environments. Objective: verifiable correctness. Strength: hard to hack and cheap per sample. Weakness: only applies where checkable, may only sharpen base-model priors, and random rewards "work" on Qwen.
  - **Rubric RL / LLM-judge rewards.** Human involvement: human-written rubrics and expert spot checks. Objective: non-verifiable quality. Strength: extends RL to open domains. Weakness: judge hacking.
  - **Distillation.** Human involvement: none direct; inherits the teacher's upstream humans. Objective: compress capability. Strength: best for small models. Weakness: caps at the teacher and propagates errors.
  - **Online RL from users.** Human involvement: users' implicit or explicit feedback. Objective: engagement or acceptance. Strength: free and on-distribution. Weakness: optimizes for approval, not truth (GPT-4o April 2025).
- **Table 1 judgments (necessary / convenient / inertia):**
  - *Necessary now:* pretraining corpus; writing specs, constitutions, and reward functions (someone must choose values); expert red-teaming in novel high-risk domains; accountable release decisions; ground-truth creation for frontier evals.
  - *Economically convenient:* deployment data (free); human verification of AI-generated SFT (cheaper than human writing); crowd preference labels. In 2022 these were cheaper than building AI judges. In 2026 they mostly are not.
  - *Arguably inertia or legitimacy-driven:* the "RLHF" label applied to pipelines whose preference data is now largely AI-judged; human-vote leaderboards used as marketing. *Plausible.*

### Gaps
- No lab discloses an absolute count of human vs synthetic tokens in post-training for a 2025–2026 frontier closed model (GPT-5.x, Claude 4.x/5, Gemini 3). System cards describe evaluations and red-teaming, not training-data proportions. I could not close this gap.
- I did not fetch the 2025–2026 system cards (Claude, Gemini, GPT-5), so specific red-team headcounts for 2026 are missing.
- Human-in/on-the-loop for autonomous systems (robotics, vehicle teleoperation, agent approval prompts) was not researched in depth. Another strand should cover it.

---

## Q2. What primary papers say about how much human data is used vs synthetic

### Takeaway
Disclosed human-data volumes peaked in 2023 (Llama 2: about 1.4M human comparisons and 27.5k demos). From late 2024 on, open reports describe pipelines where humans write seeds, styles, rubrics, and specs and verify AI outputs. Bulk SFT and preference data is model-generated. *Strongly supported.*

### Cited Findings
- **InstructGPT (Mar 2022):** about 40 contractors; about 13k SFT prompts, 33k RM prompts, 31k PPO prompts. All demonstrations and comparisons were human. — [arXiv 2203.02155](https://arxiv.org/abs/2203.02155)
- **Anthropic HH (Apr 2022):** all preference data came from crowdworkers, about 80% from MTurk. — [arXiv 2204.05862](https://arxiv.org/abs/2204.05862)
- **Constitutional AI (Dec 2022):** harmlessness labels were 100% AI and helpfulness labels were still human. — [arXiv 2212.08073](https://arxiv.org/abs/2212.08073)
- **Let's Verify (May 2023):** 800k human step labels (PRM800K). — [arXiv 2305.20050](https://arxiv.org/abs/2305.20050)
- **Llama 2 (Jul 2023):**
  - 27,540 human SFT annotations.
  - 1,418,091 Meta human preference comparisons, out of 2,919,326 total.
  - No Meta user data.
  - [arXiv 2307.09288](https://arxiv.org/abs/2307.09288)
- **Llama 3 (Jul 2024):**
  - Six iterative rounds, each with new human preference annotations plus synthetic data sampled from the latest model.
  - Human edits create a third "edited" response.
  - RM-based rejection sampling over human-annotated prompts.
  - I did not extract exact counts this session; the writer should check Llama 3 Tables 6–7 if needed.
  - [arXiv 2407.21783](https://arxiv.org/abs/2407.21783)
- **Tulu 3 (Nov 2024):**
  - SFT mixes public datasets with new persona-driven synthetic sets (e.g., `tulu-3-sft-personas-math`, `-code`, `-instruction-following`).
  - Preference data uses LLM judges, with GPT-4o "slightly ahead."
  - RLVR uses answer-checkable data.
  - The paper itself describes synthetic data as "cheaper to obtain, customizable… and reflecting the vast knowledge of the underlying models."
  - [arXiv 2411.15124](https://arxiv.org/abs/2411.15124)
- **DeepSeek-V3 (Dec 2024):** 1.5M SFT instances. Reasoning data was distilled from R1, and non-reasoning data was generated by V2.5 with "human annotators to verify." Self-feedback was used in constitutional AI style. — [arXiv 2412.19437](https://arxiv.org/abs/2412.19437)
- **DeepSeek-R1 (Jan 2025; Nature Sept 2025; arXiv v2 4 Jan 2026):**
  - R1-Zero had zero human-labeled reasoning data and used rule-based rewards.
  - R1 cold start: "thousands of cold-start data." For the conversational style, "we first engage human annotators to convert the reasoning trace into a more natural, human conversational style. The modified data pairs are then used as examples to prompt an LLM to rewrite additional data… All LLM-generated outputs subsequently undergo a second round of human verification."
  - SFT data: about 600k reasoning samples, rejection-sampled from the model, and about 200k non-reasoning samples, partly reused from the V3 SFT set.
  - Reward models are used for general (non-reasoning) data.
  - Human annotators "meticulously verify" model-elicited user-intent reasoning traces.
  - Cost table: R1-Zero $202K, SFT data creation $10K, R1 $82K, total **$294K** (H800 at $2/hour). The human-annotation labor cost is not itemized.
  - The paper says the "vivid reasoning patterns primarily reflect DeepSeek-engineered heuristics."
  - *Known.* — [arXiv 2501.12948](https://arxiv.org/abs/2501.12948)
- **Qwen3 (May 2025):** long-CoT cold start was filtered from curated data. The pipeline is reasoning RL, then thinking-mode fusion, then general RL, then strong-to-weak distillation. No disclosed human-annotation volume. — [arXiv 2505.09388](https://arxiv.org/abs/2505.09388)
- **Kimi K2 (Jul 2025):** large-scale synthetic agentic data, with human annotation as one component. Human-annotated rubrics and LLM or human judges were used. No volumes disclosed. — [arXiv 2507.20534](https://arxiv.org/abs/2507.20534)
- **OpenAI o-series (Dec 2024):** safety alignment "without requiring human-written chain-of-thoughts or answers." — [arXiv 2412.16339](https://arxiv.org/abs/2412.16339)

### Inferences
- The disclosed human share shrank sharply as the absolute scale of post-training data rose (13k demos in 2022 to 1.5M SFT instances in V3 in 2024). The human role shifted from *producing* examples to *seeding, styling, and verifying* them. *Strongly supported.*
- R1 is often cited as proof that "humans are no longer needed." The primary text contradicts a strong version of that claim. Humans rewrote cold-start traces, verified LLM rewrites, verified intent-reasoning traces, and built the general-domain reward models. The best public reading is that **pure RL produced capability, but humans were used to make it usable and legible.** *Strongly supported.*
- R1's $294K compute figure excludes base-model pretraining (V3) and human labor. Citing it as the "cost of training R1" is misleading. *Known (from the table's own scope).*

### Gaps
- Closed labs (OpenAI, Anthropic, Google) do not publish human vs synthetic proportions. I found no primary disclosure for GPT-5-era or Claude 4/5-era post-training data composition.
- I found no reliable figures on how much human annotator labor DeepSeek, Qwen, or Kimi used.

---

## Q3. How the share of human vs AI training signal changed, 2022 to 2026

### Takeaway
There are four phases: (1) 2022–23, human demos plus human preferences (RLHF); (2) late 2022–24, AI feedback for harmlessness and LLM-judged preferences (CAI, RLAIF, UltraFeedback-style); (3) 2024–25, RLVR and pure RL for verifiable domains plus distillation; (4) 2025–26, agentic RL environments, rubric and LLM-judge rewards, spec-driven synthetic data, and online learning from users. The share of per-example human signal fell, while humans' leverage per unit of work (specs, environments, expert rubrics) rose. *Strongly supported for the direction; the magnitudes are uncertain.*

### Cited Findings
- 2022: all InstructGPT signal came from human contractors. — [arXiv 2203.02155](https://arxiv.org/abs/2203.02155)
- Dec 2022: CAI replaces human harmlessness labels. — [arXiv 2212.08073](https://arxiv.org/abs/2212.08073)
- 2023: RLAIF reaches parity with RLHF at more than 10x lower cost. — [arXiv 2309.00267](https://arxiv.org/abs/2309.00267)
- Jul 2023: Llama 2 calls SFT model outputs "competitive" with human ones. — [arXiv 2307.09288](https://arxiv.org/abs/2307.09288)
- Nov 2024: Tulu 3 names RLVR and uses LLM-judged preferences. — [arXiv 2411.15124](https://arxiv.org/abs/2411.15124)
- Jan 2025: R1-Zero uses pure RL with rule rewards. — [arXiv 2501.12948](https://arxiv.org/abs/2501.12948)
- May 2025: Absolute Zero, a zero-external-data self-play approach. — [arXiv 2505.03335](https://arxiv.org/abs/2505.03335)
- Jul 2025: Kimi K2 combines a verifiable gym with self-critique rubric rewards. — [arXiv 2507.20534](https://arxiv.org/abs/2507.20534)
- Jan 2026: Anthropic's constitution is described as more central to training and as used to generate synthetic data. — [Anthropic](https://www.anthropic.com/news/claude-new-constitution)
- 2026 preprints: self-evolving synthetic data plus RLVR for tool-using agents, with executable checkers. — [arXiv 2601.22607](https://arxiv.org/abs/2601.22607)
- Counter-signal (human data demand rising, not falling): Mercor's annualized gross revenue is reported at about $2B by June 2026, up from about $760M at end-2025. H1-2026 revenue is reported at about $614M, with about 91% from foundation-model labs. Its expert pool is reported at 30,000+ doctors, lawyers, and PhDs at about $85+/hour. Valuation was $10B in Oct 2025, with $20B reportedly in talks in Jul 2026. Surge AI reportedly had more than $1B revenue in 2024. *Uncertain: these come from secondary aggregators and reported figures, not filings.* — [Sacra on Mercor](https://sacra.com/c/mercor/); [Dealroom](https://dealroom.co/news/137121-mercor-doubles-to-2b-gross-revenue-run-rate-as-ai-labs-buy-expert-data/); [HeroHunt buyer guide (industry)](https://www.herohunt.ai/blog/mercor-vs-surge-vs-scale-ai-2026-buyer-guide/)
- Meta took a 49% stake in Scale AI (June 2025, about $14.3B), and several labs reportedly reduced their Scale work afterwards. **[not re-fetched; widely reported in June 2025]** — [Teahose summary (industry)](https://www.teahose.com/guides/scale-ai-competitors)

### Inferences
- **Volume vs value paradox.** Synthetic data dominates by token count, yet spending on human data reportedly grew to billions of dollars a year. Both can be true. Human work moved up-market from crowd labelers (MTurk, about 2022) to credentialed experts who write hard tasks, rubrics, environments, and expert evaluations. These are needed precisely because RLVR needs checkable hard problems and LLM judges need ground truth in domains where they fail. *Plausible / strongly supported as an inference; the spending figures are uncertain.*
- What would prove the "humans are being automated away" thesis wrong: evidence that the gains in frontier closed models come mainly from expert-authored tasks or environments rather than self-play. Only the labs hold that evidence. Rising expert-data revenue is *consistent* with this but not proof. *Uncertain.*

### Gaps
- There is no time-series dataset of the human vs synthetic share across labs. The trend is reconstructed from disclosures, which have selection bias: open labs disclose more and are more synthetic-heavy because they can't afford human data.
- I could not verify Scale AI, Surge, or Handshake figures from primary filings.

---

## Q4. Which human roles have been automated, and which persist

### Takeaway
Largely automated: generic SFT writing, crowd-level pairwise preference labeling, harmlessness labeling, step-level math labeling, and routine eval grading (LLM-as-judge). Persisting or growing: spec and constitution authorship, expert task and rubric creation, RL environment and verifier engineering, expert red-teaming, human verification of AI outputs, consumer interaction data, and accountable release decisions. *Strongly supported.*

### Cited Findings
- Automated:
  - Harmlessness labels by CAI. — [2212.08073](https://arxiv.org/abs/2212.08073)
  - Preference labels by RLAIF and LLM judges. — [2309.00267](https://arxiv.org/abs/2309.00267); [2411.15124](https://arxiv.org/abs/2411.15124)
  - Human-written CoT for safety, replaced by deliberative alignment. — [2412.16339](https://arxiv.org/abs/2412.16339)
  - Reasoning SFT generated by rejection sampling. — [2501.12948](https://arxiv.org/abs/2501.12948)
  - Small-model training via distillation. — [2505.09388](https://arxiv.org/abs/2505.09388)
- Persisting:
  - Human verification of model-generated SFT. — [2412.19437](https://arxiv.org/abs/2412.19437); [2501.12948](https://arxiv.org/abs/2501.12948)
  - Human-annotated rubrics. — [2507.20534](https://arxiv.org/abs/2507.20534)
  - Human-written references for evals. — [2411.15124](https://arxiv.org/abs/2411.15124)
  - Expert red-teaming. — [2303.08774](https://arxiv.org/abs/2303.08774); [2407.21783](https://arxiv.org/abs/2407.21783)
  - User data. — [Anthropic terms](https://www.anthropic.com/news/updates-to-our-consumer-terms); [Cursor](https://cursor.com/en/blog/tab-rl)
- Why model-based reward replacement has limits: neural RMs are "susceptible to reward hacking during large-scale reinforcement learning," and dependable rule-based RMs "are difficult to construct for certain tasks, such as writing." — [DeepSeek-R1](https://arxiv.org/abs/2501.12948)
- Weak-to-strong generalization (OpenAI, Dec 2023) frames the future problem as humans being the "weak supervisor" of superhuman models. **[not re-fetched]** — [Burns et al., arXiv 2312.09390](https://arxiv.org/abs/2312.09390)
- Self-rewarding language models: the model acts as its own judge in iterative DPO. **[not re-fetched]** — [Yuan et al. 2024, arXiv 2401.10020](https://arxiv.org/abs/2401.10020)

### Inferences
**Researcher disagreements:**

| Question | Position A | Position B | Evidence | Uncertainty |
|---|---|---|---|---|
| Does RLVR/pure RL create new capability beyond human-data priors? | Yes: R1-Zero shows emergent reflection and long CoT from RL alone ([2501.12948](https://arxiv.org/abs/2501.12948)) | Mostly sharpens priors already present from human pretraining; base pass@k is higher at large k ([2504.13837](https://arxiv.org/abs/2504.13837)); random rewards work on Qwen ([2506.10947](https://arxiv.org/abs/2506.10947)) | Both are empirical, but on different metrics and models | High; results are model-family dependent |
| Can AI feedback replace human preference labels? | Comparable quality at more than 10x lower cost ([2309.00267](https://arxiv.org/abs/2309.00267)); CAI beats human harmlessness labels ([2212.08073](https://arxiv.org/abs/2212.08073)) | AI judges inherit biases, and someone must ground the judge; CAI still used human helpfulness labels | Narrow-task experiments; closed labs don't publish ablations | Medium |
| Is human feedback a reliable gold standard? | Captures tacit values no rule can specify | 63–77% inter-annotator agreement; humans reward sycophancy ([2307.15217](https://arxiv.org/abs/2307.15217), [2310.13548](https://arxiv.org/abs/2310.13548)); GPT-4o thumbs incident | Strong evidence on both sides | Medium |
| Will recursive synthetic data collapse models? | Yes if data is replaced ([Nature 2024](https://www.nature.com/articles/s41586-024-07566-y)) | No if real data is accumulated alongside synthetic ([2404.01413](https://arxiv.org/abs/2404.01413)) | Each holds under its own assumptions | Medium; real pipelines filter and accumulate |
| Is deployment-data learning beneficial? | Large, cheap, on-distribution; Cursor +28% accept rate ([Cursor](https://cursor.com/en/blog/tab-rl)) | Optimizes approval over truth (GPT-4o rollback) | Company reports only | Medium |

**"But why really?" and "who benefits?" claims, with evidence levels:**
- **Claim:** labs keep humans in the loop partly for legitimacy and liability ("human-reviewed," "RLHF") rather than for technical necessity. *L3 plausible inference.* Evidence for: CAI and deliberative alignment show many labels can be automated, yet the "human feedback" branding persists. Evidence against: R1's own authors used humans exactly where automation failed (readability, writing), which is technical necessity.
- **Claim:** user data is collected mainly as a competitive moat. *L3.* Anthropic's 5-year retention for opted-in users and the Cursor online RL show the value of user data is real (L1). Whether moat-building is the *main* motive is not documented.
- **Claim:** humans are now needed mainly because AI-generated data causes collapse. *L4.* Model collapse is real under replacement, but accumulation mitigates it, and labs' stated reasons are cost and quality. This is unresolved.

### Gaps
- I found no primary evidence on how often humans actually intervene in deployed autonomous agents (approval rates, overrides). This needs separate research, for example Anthropic's 2025–26 agent autonomy studies or the Claude Code permission-telemetry reports, which I did not fetch.
- I found no data on the per-hour pay or headcount of 2026 RL-environment builders from primary sources; only secondary aggregators.
- Gemini technical reports (2.5 / 3) were not fetched. Google's human vs synthetic disclosures are therefore missing.
