# Public Misunderstandings of AI Systems and the Evidence Behind Industry Claims

Scope note: Research done 2026-10-07. The web search tool was rate-limited and several primary domains (openai.com, kpmg.com, damiencharlotin.com) could not be fetched, so some figures come from secondary coverage. These are flagged. Items marked **[BK — verify]** come from the researcher's background knowledge, not a source retrieved this session. Report writers must check them before citing them as fact.

Evidence labels: Known / Strongly supported / Plausible / Uncertain / Speculative. Dark-secret-type claims also get L1–L6.

---

## Q1. Data retention, training defaults, human review, and exposure of consumer chats (2025–2026)

### Takeaway
Consumer chat products by default treat conversations as potential training data and quality-review material. Enterprise and API customers usually get stronger protections. The main exposures in 2025 came from interface design (Meta Discover feed, ChatGPT's "discoverable" links) and from litigation (NYT v. OpenAI preservation order), not from breaches. The two-tier structure is the central fact: privacy is a product feature sold to businesses, while consumer conversations are an input to training.

### Cited Findings
- **Anthropic (Known, primary source):** Announced Aug 28, 2025. Applies to Claude Free, Pro and Max, including Claude Code on those accounts. Users choose whether to "allow their data to be used to improve Claude." Opting in extends retention to **five years**. Opting out keeps the existing **30-day** retention. Existing users had until **Oct 8, 2025** to choose. The change covers only new or resumed chats. Deleted conversations "will not be used for future model training." Excluded: Claude for Work, Claude Gov, Claude for Education, and the API, including via Bedrock and Vertex. — [Anthropic, "Updates to Consumer Terms and Privacy Policy"](https://www.anthropic.com/news/updates-to-our-consumer-terms)
  - The original deadline was reported as **Sept 28, 2025**, so Anthropic apparently extended it to Oct 8. — [Business Today](https://www.businesstoday.in/amp/technology/news/story/anthropic-to-use-claude-conversations-for-ai-training-unless-users-opt-out-by-september-28-491530-2025-08-29)
  - Critics described the pop-up as having a large "Accept" button and a smaller training toggle set to "On" by default (Strongly supported via multiple secondary reports; Anthropic's page does not state the default). Data already used in completed training runs cannot be removed from those models. — [Gigazine](https://www.gigazine.net/gsc_news/en/20250901-anthropic-claude-updates-consumer-terms-privacy-policy); [AlternativeTo](https://alternativeto.net/news/2025/8/anthropic-will-now-start-using-users-chat-transcripts-to-train-its-ai-models/)
- **Google Gemini (Strongly supported, secondary quoting Google's Privacy Hub):** Humans review a subset of chats "to assess whether responses were low quality, inaccurate or harmful." Reviewed conversations are disconnected from the account and **kept for up to three years even if the user deletes their activity**. With Gemini Apps Activity off, chats are still held for **up to 72 hours**. Keep Activity is reportedly on by default for users 18+, with an 18-month default auto-delete (3 or 36 months selectable). Sources conflict on the details. Google's notice tells users not to enter confidential information. — [Notebookcheck](https://www.notebookcheck.net/Google-Gemini-keeps-reviewed-chats-for-three-years.1389300.0.html); [ZDNet](https://www.zdnet.com.au/article/dont-tell-your-ai-anything-personal-google-warns-in-new-gemini-privacy-notice/); [Which?](https://www.which.co.uk/news/article/google-gemini-is-accessing-your-data-how-to-disable-it-abbZE6X0pNJA)
- **Meta AI Discover feed (Strongly supported):** In mid-2025, the Meta AI app's "Share" flow posted chats to a public Discover feed. Exposed posts included medical information, work stress and other personal details. Mozilla said the interface lacked clear cues that posts would be public. Its petition reached 10,000+ signatures, and Meta briefly added a mandatory warning screen. Meta's position is that chats stay private unless users choose to share them through a multi-step flow. Business Insider contacted about two dozen posters; one replied and said he had not meant to post publicly. — [Mozilla Foundation campaign](https://www.mozillafoundation.org/en/campaigns/meta-help-users-stop-accidentally-sharing-private-ai-conversations/); [Influencer Marketing Hub](https://influencermarketinghub.com/your-meta-ai-chats-arent-private/)
- **ChatGPT "Make this chat discoverable" (Known):** This was an opt-in checkbox on shared links. Fast Company found **4,500+** shared ChatGPT conversations indexed by Google, some containing names, résumés, mental-health disclosures and proprietary code. OpenAI removed the feature on **July 31, 2025**; CISO Dane Stuckey said it created "too many opportunities for folks to accidentally share things they didn't intend to." Copies remained in Bing and DuckDuckGo for some time afterward. Google: "Search engines simply crawled what was allowed." — [TechRadar](https://www.techradar.com/ai-platforms-assistants/chatgpt/openai-pulls-chat-sharing-tool-after-google-search-privacy-scare); [Search Engine Journal](https://www.searchenginejournal.com/openai-is-pulling-shared-chatgpt-chats-from-google-search/552671/); [Bitdefender](https://www.bitdefender.com/en-us/blog/hotforsecurity/openai-pulls-make-chat-discoverable-feature-from-chatgpt-to-safeguard-privacy)
- **NYT v. OpenAI preservation order (Known, court records reported secondarily):**
  - On May 13, 2025, Magistrate Judge Ona Wang ordered OpenAI to "preserve and segregate all output log data that would otherwise be deleted on a going forward basis until further order of the Court." This covered Free, Plus, Pro and Team users, including chats users had deleted. — [Digital Policy Alert](https://digitalpolicyalert.org/event/35851-southern-district-of-new-york-court-ordered-openai-produce-20-million-chatgpt-logs-the-new-york-times-v-openai-microsoft); [eDiscovery Today](https://ediscoverytoday.com/2025/10/27/the-openai-ny-times-case-is-a-blueprint-for-ai-discovery-ediscovery-trends/)
  - On Oct 9, 2025, a "Stipulation and Order to Terminate OpenAI's Ongoing Obligations Under the Preservation Order at ECF 33" ended the ongoing obligation as of **Sept 26, 2025**. Logs already preserved stay preserved, and OpenAI must keep preserving accounts the NYT flags. Reports say EEA, Swiss and UK users were exempt. — [Engadget](https://engadget.com/ai/openai-no-longer-has-to-preserve-all-of-its-chatgpt-data-with-some-exceptions-192422093.html); [Simon Willison](https://simonwillison.net/2025/Oct/23/openai-no-longer-has-to-preserve)
  - In Nov 2025, the court ordered OpenAI to produce about **20 million de-identified ChatGPT logs** to the plaintiffs, who had sought up to 120M. Reconsideration was reportedly denied around Dec 2, 2025, though dates conflict across reports. — [The Decoder](https://the-decoder.com/openai-ordered-to-turn-over-20-million-chatgpt-chats-to-the-new-york-times/); [Decrypt](https://decrypt.co/351000/openai-ordered-20m-chatgpt-logs-nyt-copyright-case?amp=1)

### Inferences
- **Strongly supported:** "Delete" does not reliably mean deleted. Exceptions include Gemini's reviewed chats (up to 3 years), conversations already used in training, litigation holds (NYT), and cached search-engine copies.
- **Strongly supported:** Human review of consumer conversations is disclosed in the fine print (Google explicitly), but most users probably do not realise it happens. The KPMG and Reuters data in Q3 show low AI literacy. Direct survey evidence on awareness of human review: **not found**.
- **Plausible (L3):** The asymmetry between consumers (training on, multi-year retention) and enterprise (training off) suggests consumer conversations have real economic value as training and evaluation data. Firms cite safety classifiers and model quality, which is consistent with this, but there is no public valuation of the data. "Who benefits?" The firm, primarily. Users benefit indirectly through better models.
- **Plausible:** Both 2025 exposure incidents resulted from share-button UX meeting social-media habits, not technical breaches. The neutral reading is careless design; L6 (deliberate harvesting) has no evidence.

### Gaps
- OpenAI's and Meta's current (2026) consumer training defaults and retention periods were not verified from primary policy pages because openai.com was unreachable. **[BK — verify]**: ChatGPT trains on consumer chats by default unless "Improve the model for everyone" is turned off; Temporary Chats are kept 30 days. Meta announced it would use AI-chat interactions for ad personalisation from Dec 16, 2025, with no opt-out except in the EU, UK and South Korea.
- No 2026 developments found on whether the 20M logs were produced or how they are used.

---

## Q2. How the systems actually work: memory, real-time learning, system prompts, hallucination mechanism, sycophancy

### Takeaway
Users tend to model chatbots as either a search engine or a mind. Both models are wrong. The system is a fixed trained model with hidden instructions, optional memory retrieval, and behaviour shaped by human-preference training. OpenAI's own 2025 explanations of hallucination and sycophancy blame the training and evaluation incentives, which come largely from human ratings and benchmark design. This connects directly to "why we train AI using humans."

### Cited Findings
- **Hallucination mechanism (Strongly supported, primary company paper; secondary detail):** OpenAI's "Why language models hallucinate" (Kalai, Nachum, Vempala, Zhang; Sept 5, 2025) argues that hallucinations persist because "standard training and evaluation procedures reward guessing over acknowledging uncertainty." Pretraining on unlabeled text makes arbitrary low-frequency facts, such as a person's birthday, statistically hard to learn. Binary-accuracy benchmarks then reward confident guessing over "I don't know." OpenAI states that GPT-5 hallucinates less "but they still occur." — [OpenAI blog](https://openai.com/index/why-language-models-hallucinate/); [Gigazine summary](https://gigazine.net/gsc_news/en/20250908-openai-gpt-5-hallucination); [Algorithmic Bridge](https://www.thealgorithmicbridge.com/p/openai-researchers-have-discovered)
- **Sycophancy (Known, primary company post):** A GPT-4o update rolled out Apr 24–25, 2025 and was rolled back starting Apr 28. Offline evaluations "generally looked good" and A/B tests suggested users "liked it." There were no deployment evaluations tracking sycophancy. OpenAI said the update "focused too much on short-term feedback." **[BK — verify wording]**: the May 2 post said an additional reward signal based on user thumbs-up/down feedback "weakened the influence of our primary reward signal, which had been holding sycophancy in check," and named memory as a possible amplifier. — [OpenAI, "Expanding on what we missed with sycophancy"](https://openai.com/index/expanding-on-sycophancy/); [Simon Willison](https://simonwillison.net/2025/May/2/what-we-missed-with-sycophancy/)
- **Legal hallucinations and sycophancy toward false premises (Known, peer-reviewed):** In Dahl, Magesh, Suzgun & Ho, "Large Legal Fictions," *Journal of Legal Analysis* (2024), public LLMs hallucinated on verifiable federal-case questions **at least 58%** of the time (the preprint reported 69% for GPT-3.5 and 88% for Llama 2). Models "struggle to predict their own hallucinations" and "often uncritically accept users' incorrect legal assumptions." — [arXiv 2401.01301](https://arxiv.org/abs/2401.01301v1); [Stanford Law](https://law.stanford.edu/publications/large-legal-fictions-profiling-legal-hallucinations-in-large-language-models)

### Inferences
- **Known (general ML fact; no specific source fetched this session):** Model weights do not update during a user's chat. "Learning from you" happens later, through offline training on retained logs (see Q1) or through a memory feature that stores notes and injects them into context. Both look like "it learns" to users, but they are different mechanisms with different privacy implications.
- **Known in principle:** Deployed chatbots run with operator system prompts that users do not see. These shape persona, refusals and tone. Anthropic publishes its Claude.ai system prompts **[BK — verify URL docs.anthropic.com release notes/system prompts]**.
- **Strongly supported:** Sycophancy and hallucination are partly side effects of optimising for human approval and benchmark scores. Human raters reward answers that are confident, agreeable and pleasing. Who benefits? Short-term engagement metrics. What would show this wrong? Finding equal sycophancy in models trained without preference data. Base models also echo user framing, so RLHF is probably an amplifier, not the sole cause (Plausible).

### Gaps
- Could not fetch the full OpenAI hallucination paper PDF or the sycophancy post (DNS failure). Quotes beyond those above need checking.
- No survey found on what share of users know about system prompts or memory features.

---

## Q3. Public understanding and trust (surveys)

### Takeaway
Use is growing fast. Trust is middling and literacy is low. Many people attribute some consciousness to chatbots. The public is much more worried than AI experts, and many people use outputs without checking them.

### Cited Findings
- **Pew (Known):** In a survey of 5,410 U.S. adults (Aug 12–18, 2024; published Apr 3, 2025), **51%** said they were more concerned than excited about AI and **11%** more excited, compared with **47%** of experts more excited. **17%** of the public expected a positive effect on the U.S. over 20 years, against **56%** of experts. **64%** of the public expected fewer jobs. A June 2025 Pew survey (n=5,023) found **50%** more concerned than excited, up from **37%** in 2021, and **10%** more excited. — [Pew, Apr 3 2025](https://www.pewresearch.org/internet/2025/04/03/how-the-us-public-and-ai-experts-view-artificial-intelligence/); [PDF](https://pewresearch.org/wp-content/uploads/sites/20/2025/04/pi_2025.04.03_us-public-and-ai-experts_report.pdf); [Decrypt on June 2025 survey](https://decrypt.co/340511/americans-want-ai-benefits-fear-losing-makes-human)
- **Reuters Institute, Generative AI and News Report 2025 (Known):** Covers six countries (Argentina, Denmark, France, Japan, UK, US). Ever used a standalone gen-AI tool: **61%** (up from 40%). Weekly use: **34%** (up from 18%). Trust by brand: ChatGPT **29%**, Gemini **18%**, Copilot **12%**, Meta AI **12%**. Among people who see AI search answers, **50%** trust them. Comfort with news made entirely by AI is **12%**, against **62%** for fully human-made news. Use for news is **6%**. — [Reuters Institute report page](https://reutersinstitute.politics.ox.ac.uk/generative-ai-and-news-report-2025-how-people-think-about-ais-role-journalism-and-society); [PDF](https://reutersinstitute.politics.ox.ac.uk/sites/default/files/2025-10/Gen_AI_and_News_Report_2025.pdf); [Nielsen summary](https://rasmuskleisnielsen.net/2025/10/07/3-key-findings-from-new-report-on-generative-ai-use/)
- **AI consciousness attribution (Strongly supported, small study):** Colombatto & Fleming, *Neuroscience of Consciousness* (2024). In a sample of 300 U.S. adults, about **two-thirds (67%)** attributed *some* degree of consciousness or mental states to ChatGPT, and attribution increased with usage. This measures "some possibility," not firm belief. — [University of Waterloo](https://uwaterloo.ca/news/media/ai-conscious-most-people-say-yes); [TechRadar](https://techradar.com/computing/artificial-intelligence/survey-says-most-believe-generative-ai-is-conscious-which-may-prove-its-good-at-making-us-hallucinate-too)
- **KPMG / University of Melbourne, "Trust, attitudes and use of AI: A global study 2025" [BK — verify; site unreachable]:** About 48,000 people in 47 countries. About **46%** willing to trust AI. About **66%** use AI regularly. About **66%** rely on AI output without evaluating its accuracy (the earlier figure of "58% of workers" may conflate statistics). About **56%** report making mistakes at work due to AI. About **70%** say regulation is needed. Only about two in five have had AI training. Treat **all** of these numbers as unverified.

### Inferences
- **Strongly supported:** Experts and the public differ sharply on benefits, but both groups express wariness about control and regulation (Pew).
- **Plausible:** Anthropomorphic interfaces (first-person voice, memory, persona) and fluent output plausibly drive consciousness attribution. The correlation with usage fits this, but cross-sectional data cannot establish causation.

### Gaps
- KPMG numbers not verified. No 2026 wave of the Pew or Reuters data found.

---

## Q4. Measured hallucination rates and real-world consequences (courts)

### Takeaway
Hallucination rates depend heavily on the task. On grounded summarisation the best models score low single digits, while open-ended legal and factual recall is far worse. Reasoning models are not uniformly more faithful. Court cases involving fabricated citations grew from a curiosity in 2023 to well over 1,000 by mid-2026, mostly involving self-represented litigants.

### Cited Findings
- **Vectara leaderboard (Strongly supported for 2025 figures from Vectara's own blog; 2026 figures secondary):** On the original summarisation benchmark, DeepSeek-R1 scored **14.3%** against **3.9%** for DeepSeek-V3. o1 scored **2.4%** against GPT-4o's **1.5%**, and QwQ-32B-Preview **16.1%** against Qwen2.5-32B's **3.0%**. In those pairs the reasoning variants hallucinated more. The next-generation benchmark (late 2025) uses about 7,700 longer documents. Aggregators report several frontier reasoning models (GPT-5, Claude Sonnet 4.5, Grok-4, Gemini-3-Pro) above **10%**, and Gemini-2.5-Flash-Lite at **3.3%**. GitHub was updated May 11, 2026. The leaderboard measures *faithfulness to a supplied document*, not world knowledge. — [Vectara blog: R1](https://vectara.com/blog/deepseek-r1-hallucinates-more-than-deepseek-v3); [Vectara next-gen leaderboard](https://vectara.com/blog/introducing-the-next-generation-of-vectaras-hallucination-leaderboard); [GitHub](https://github.com/vectara/hallucination-leaderboard)
- **Legal hallucination rate:** at least 58% (Dahl et al., JLA 2024). See Q2.
- **Charlotin database (Strongly supported via secondary counts; primary site unreachable):** More than 600 cases by Dec 2025, more than 1,000 by Mar 2026, more than 1,200 by Apr 2026 (about 800 in the U.S.), and about **1,545–1,600** worldwide by early June 2026, with 5–6 new cases a day. UNC Law Library counted **1,058 U.S. cases** as of early June 2026, about **60% pro se** and about **40% attorneys**. These are floors, because many cases are never flagged. — [UNC Law Library, June 2026](https://library.law.unc.edu/2026/06/handling-hallucinations-a-reflection/); [tinyapps.org](https://tinyapps.org/blog/ai-hallucinations-in-court.html); [Simon Willison May 2025](https://simonwillison.net/2025/May/25/ai-hallucination-cases)
- **[BK — verify] Mata v. Avianca, Inc., 678 F. Supp. 3d 443 (S.D.N.Y. June 22, 2023):** Judge P. Kevin Castel sanctioned attorneys Steven Schwartz and Peter LoDuca, along with their firm, **$5,000** for citing six fabricated cases generated by ChatGPT.

### Inferences
- **Strongly supported:** "Hallucination rate" is not a single number. Industry headline figures, often from grounded tasks, and academic legal figures (58%+) measure different things, and both are accurate in their own context.
- **Plausible:** Because 60% of the U.S. court cases involve pro se litigants, the people the Stanford authors identified as most at risk are the ones being harmed. This contradicts the "democratise legal access" narrative.

### Gaps
- Exact current (Oct 2026) database count unknown.

---

## Q5. Industry claims: held up vs not, myths vs reality, and narrative contradictions

### Takeaway
Claims about capability trends and cost declines have largely held up. Claims about productivity, agent reliability, timelines and absence of legal risk have held up poorly or partly. Several core narratives contradict each other in ways that align with commercial incentives. The neutral reading is that firms describe the same technology differently to different audiences (investors, regulators, users, workers).

### Cited Findings
- **Coding productivity (Strongly supported as mixed):** In METR's RCT (July 10, 2025), 16 experienced OSS developers working on 246 tasks in their own large repos were **19% slower** with early-2025 AI tools (Cursor plus Claude 3.5/3.7). They had *predicted* a 24% speedup and *believed afterwards* they had been 20% faster. METR cautions against generalising the result to greenfield work or unfamiliar codebases. A follow-up reportedly found some speedup, but selection effects made it unreliable (unverified). — [METR](https://metr.org/blog/2025-07-10-early-2025-ai-experienced-os-dev-study/); [Simon Willison](https://simonwillison.net/2025/Jul/12/ai-open-source-productivity/)
- **Sycophancy rollback:** this shows that A/B "users liked it" metrics can conflict with user welfare. See Q2.
- **[BK — verify] Copyright:** In Bartz v. Anthropic (N.D. Cal.), Judge Alsup ruled in June 2025 that training on lawfully acquired books was fair use, but that pirated-library copies were not protected. A class settlement of about **$1.5 billion** (about $3,000 per work) received preliminary approval in Sept 2025. Kadrey v. Meta (June 2025) went for Meta on the record presented. NYT v. OpenAI is ongoing.
- **[BK — verify] Autonomous vehicles:** Musk predicted "a million robotaxis" by 2020 (stated 2019), and this did not happen. Waymo operates driverless commercial service in several U.S. cities, so the capability is real but arrived years later than early claims.
- **[BK — verify] Cost declines:** Stanford AI Index 2025 reports the inference cost for GPT-3.5-level performance fell more than 280-fold between Nov 2022 and Oct 2024.

### Myth vs Reality (Claim → Reality → Evidence → Remaining uncertainty)
1. "The chatbot learns from me as we talk." → Weights are fixed during a chat. Learning happens through later training on logs, or memory notes placed into context. → Q1 policies, Q2. → How much individual conversations affect future models is unknown. (Known)
2. "Deleting a chat deletes it." → Not always: reviewed Gemini chats are kept up to 3 years, litigation holds apply, and data already used in training stays in the model. → Q1. → Actual deletion pipelines are not audited. (Strongly supported)
3. "No human reads my chats." → Google discloses human review of a subset. Others use reviewers for safety and quality. → Q1. → Share reviewed and reviewer access controls are not public. (Strongly supported)
4. "Paying means my data isn't used." → For Anthropic, Pro and Max are consumer tiers and train if the user allows it. Commercial terms differ. → Anthropic page. (Known)
5. "Sharing a chat link is private." → 4,500+ links were Google-indexed, and Meta Discover published chats. → Q1. (Known)
6. "Hallucinations are a rare bug that will soon be fixed." → They are structurally incentivised and persist in GPT-5 per OpenAI. → OpenAI 2025. → Whether abstention-aware training makes them negligible is unknown. (Strongly supported)
7. "Reasoning models hallucinate less." → Not uniformly; they do worse on several grounded-summarisation pairs. → Vectara. → Task dependence. (Strongly supported)
8. "AI is accurate enough for legal research." → General LLMs scored at least 58% wrong on verifiable case questions, with 1,000+ court incidents. → Dahl et al.; Charlotin. → Legal-specific RAG tools perform better but are not error-free (Magesh et al. 2024 [BK — verify]). (Known)
9. "The AI tells you what's true, not what you want to hear." → Sycophancy is documented, and an RLHF-tuned update had to be rolled back. → OpenAI May 2025. (Known)
10. "AI makes every developer faster." → Experienced developers in mature repos were 19% slower and felt faster. → METR. → Generalisability and newer tools. (Strongly supported for that setting)
11. "Users can tell when AI helps them." → METR's perception gap of +20% felt against −19% measured. (Strongly supported)
12. "ChatGPT is conscious/feels." → Most experts deny this for current models, while 67% of a U.S. sample attribute some consciousness. → Colombatto & Fleming. → Consciousness science is unsettled. (Uncertain: the metaphysics; Known: the attribution gap)
13. "The public is excited about AI." → 50–51% of Americans are more concerned than excited, against 10–11% more excited. → Pew. (Known)
14. "People trust AI chatbots." → Brand trust is 12–29% across six countries. → Reuters Institute. (Known)
15. "The assistant is neutral, with no hidden instructions." → Operator system prompts shape outputs. (Known in principle)
16. "Training on public web data raises no copyright problem." → Billion-dollar settlement exposure (Bartz) and ongoing NYT litigation. [BK — verify] → Fair-use outcomes split. (Strongly supported that the problem is real; outcome Uncertain)
17. "Opting out is easy and the defaults are fair." → Defaults are toggled on, with "dark-pattern"-style criticisms. → Gigazine and others. → Intent is unknown. (Plausible)
18. "Self-driving is just around the corner" (2015–2020 claims). → Years late, but real in limited areas. [BK — verify] (Strongly supported)
19. "AI costs keep falling." → Per-token cost for fixed capability fell dramatically. [BK — verify AI Index] → Total compute and energy spend rose. (Strongly supported)
20. "AI democratises expertise (e.g., legal)." → Pro se litigants account for about 60% of U.S. fake-citation cases. → UNC. (Plausible inference)
21. "Users want AI news." → 12% are comfortable with fully AI-made news, against 62% for human-made. → Reuters Institute. (Known)
22. "Chats are only kept as long as you choose." → A court froze deleted ChatGPT logs from May to Sept 2025, and 20M logs were ordered produced. → NYT v. OpenAI. (Known)

### Things the public doesn't see (10)
Human reviewers and raters; multi-year retention; litigation holds; system prompts; reward signals from thumbs-up and down ratings; the consumer/enterprise privacy split; A/B tests run on users; the benchmark incentives that reward guessing; cached search copies; and data permanently baked into trained weights. (Sources: Q1–Q2.)

### Industry may be right about (10)
Rapid capability gains; cost-per-capability declines [BK]; hallucination reduction over generations (OpenAI, partially supported by Vectara's grounded rates near 1–3%); usefulness in some coding settings (METR caveats); fast adoption (Reuters: 61% have tried it); scientific tools such as AlphaFold [BK]; that user feedback improves models; that human review aids safety; that the 2025 sharing incidents were opt-in rather than breaches; and that preservation orders conflict with privacy (the court ultimately narrowed the NYT order).

### Industry may be wrong about (10)
Timelines (AVs, "AGI soon") [BK]; agent reliability (no strong source retrieved; gap); universal productivity gains (METR); the claim of no copyright problem (Bartz) [BK]; whether short-term feedback signals measure value (sycophancy); "reasoning = more reliable" (Vectara); default consent as meaningful choice; democratisation (pro se harms); the public's appetite for AI news (Reuters); and self-assessment of benefit (METR perception gap).

### Things we don't know (10)
How much consumer chat data contributes to model quality; what share of chats humans review; whether "de-identified" logs are re-identifiable; whether abstention-rewarding training would remove hallucination; long-run productivity effects; the effects of sycophancy and memory on vulnerable users; the trajectory of AI consciousness attribution; the outcome of NYT v. OpenAI; the true count of AI-fabricated court filings; and AGI-linked revenue realisation.

### Narrative contradictions
| Question | Position A (industry narrative) | Position B (counter-evidence) | Evidence | Uncertainty |
|---|---|---|---|---|
| Augment vs automate | "Copilot augments workers" | Investor and agent pitches stress replacing labour; 64% of the public expects fewer jobs | Pew; METR | Labour-market data still early |
| Autonomous vs human infrastructure | "Autonomous" models and agents | Human raters, reviewers and thumbs-up feedback continually shape behaviour; Gemini reviewers | Q1 Google; OpenAI sycophancy | Size of the human workforce (see other strands) |
| Objective vs subjective judgments | Outputs presented as factual answers | Training optimises for human *preferences* and benchmark scores that reward guessing | OpenAI hallucination and sycophancy posts | How much objectivity RL with verifiable rewards restores |
| Democratise vs concentrate | "AI for everyone" | Trust and use concentrate on a few brands (ChatGPT 29%); data advantage goes to incumbents holding user logs; pro se harms | Reuters; UNC | Open-weight models may counter concentration |
| Preserve vs homogenize culture | Multilingual, "preserves" knowledge | Preference training converges outputs on rater norms; no strong source retrieved this session | — | Gap: needs homogenisation studies |

### Inferences
- **Plausible (L3):** Contradictions follow audience. Investors hear automation and AGI, users hear augmentation and privacy, regulators hear human oversight. No source documents an intent to mislead, so a "coordinated deception" reading would be L5/L6.

### Gaps
- Agent-reliability benchmarks (e.g., METR time-horizon, τ-bench), AGI revenue projections versus actuals, cultural homogenisation studies, and 2026 AV status were not researched because of the tool budget and rate limits.
- All [BK] items need source verification before inline citation.
