# Best AI Models for General Practitioners | Mercor

URL: https://www.mercor.com/resources/apex/best-ai-models-for-general-practitioners/
Description: Compare the best AI models for general practitioners with Mercor's APEX AI productivity benchmark. See rankings, scores, and primary care performance.

Best AI Models for General Practitioners | Mercor
Research
Enterprise
Experts
Company
Log in
Home
APEX Resources
Models
Best AI models for general practitioners
Research
Enterprise
Experts
Company
Best AI models for general practitioners
Updated On: Sep 23, 2026
Share:
Agents
What is an AI agent & how does it work?
What are autonomous AI agents? How they work & perform
Benchmarks
LMSYS Chatbot Arena vs. Mercor’s APEX benchmarks
Evaluation Concepts
How to collect training data for AI models
AI agent monitoring & observability guide
AI performance metrics & KPIs: Enterprise guide
AI observability: A complete guide
LLM evaluation metrics: A complete guide
LLM evaluation frameworks: A complete guide 
LLM evaluation guide: Methods & best practices
What are LLM benchmarks? A complete guide
How to test AI models for performance, trust, & fit
How to evaluate AI models for your company: A step-by-step guide
What is LLM-as-a-judge & how does it work?
How to evaluate AI agents: A complete guide
Future of work
Will AI replace software engineers?
Will AI replace financial analysts?
Will AI replace doctors? What do the benchmarks say?
AI impact on jobs: What the benchmark data shows
Will AI replace lawyers?
Industry
AI in medicine: Use cases, benchmarks, & reality
AI in banking: Use cases, benchmarks, & benefits
AI in accounting: Applications, benchmarks, & impact
AI in finance: Use cases, benchmarks, & benefits
Models
Best AI models for corporate lawyer agents
Best AI models for coding & software engineering work
Best AI models for general practitioners
Best AI models for consulting associates
Best AI models for investment banking analysts
Best AI models for Big Law associates
Best AI models for management consulting agents
Best AI models right now
Best AI models for investment banking analyst agents
APEX Benchmarks
Find out how well frontier AI models perform economically viable work
Learn more
Key Takeaways
Table of Contents
On the AI productivity APEX: General Practitioner (MD) benchmark, Muse Spark 1.3 leads at 74.5% Mean Score, ahead of Fable 5.1 (73.7%) and Opus 4.6 Max (71.6%).
APEX AI productivity leaderboard measures model performance on healthcare clinical reasoning prompts, not agentic task completion. Scores reflect how well a model satisfies rubric criteria across 100 held-out primary care tasks.
Scores span a wide range, from 74.5% at the top down to the low 40s for the weakest models evaluated.
The underlying model sets the ceiling on clinical reasoning quality; the tool determines how well that capability integrates into a clinical workflow.
The gap between AI-generated clinical reasoning and safe patient care continues to be bridged by judgement from licensed physicians, which is where Mercor can help.
Who should use APEX: General Practitioner (MD)?
How are AI model productivity rankings evaluated for general practitioners?
What are the hardest general practitioner tasks for AI models?
Do AI models or AI tools for clinical work matter more?
Get the full APEX: General Practitioner (MD) dataset
APEX: General Practitioner (MD) measures how well frontier AI models perform on real primary care physician tasks. Across sample tasks graded by expert physicians, Muse Spark 1.3 leads at 74.5% Mean Score, ahead of Fable 5.1 (73.7%) and Opus 4.6 Max (71.6%).
The table below shows the top 10 AI models across 100 General Practitioner (MD) tasks.
Rank
Model
Mean Score
1
Muse Spark 1.3 (xHigh)
74.5%
2
Fable 5.1 (Max)
73.7%
3
Opus 4.6 (Max)
71.6%
4
Opus 5 (xHigh)
69.8%
5
Gemini 3.8 Flash (High)
68.4%
6
Kimi K3 (Max)
64.3%
7
GLM-5.3 (Max)
64.2%
8
GPT 5.4 (High)
64.0%
9
Opus 4.8 (Max)
64.0%
10
Sonnet 5 (Max)
63.9%
View full APEX: General Practitioner (MD) leaderboard →
Who should use APEX: General Practitioner (MD)?
AI productivity index (APEX) leaderboard
 for General Practitioner (MD) tasks serves 3 types of users:
Individual physicians and clinicians 
evaluating which AI model handles clinical reasoning, diagnosis support, and medication management tasks most reliably.
Health system technology and clinical informatics teams 
standardizing AI model deployments across clinical services. The benchmark gives them expert-graded performance data on the reasoning tasks physicians actually do.
Healthcare AI companies 
building products for clinical decision support that need expert-graded performance data on real primary care tasks.
How are AI model productivity rankings evaluated for general practitioners?
These rankings come from APEX: General Practitioner (MD), Mercor's benchmark for how frontier AI models perform on real primary care work. Unlike general medical knowledge benchmarks that test isolated multiple-choice questions, APEX: General Practitioner (MD) evaluates models on the multi-step clinical reasoning that defines primary care, including medication dosing, drug-drug interactions, and integrating patient history into a management plan.
What does the APEX: General Practitioner (MD) benchmark measure?
APEX: General Practitioner (MD) measures how well frontier AI models perform on primary care tasks across 100 prompts. Each task is passed to models with relevant patient documents, mirroring how physicians actually work. Tasks are graded by human-authored rubrics and scored as Mean Score, which awards partial credit for each criterion a model satisfies.
The benchmark was built by practitioners from University of Pennsylvania, Northwestern, Cornell, Brigham & Women's, and Mount Sinai, and is advised by Eric Topol, cardiologist, geneticist, and founder of the Scripps Research Translational Institute, and a leading voice in digital and precision medicine.
How does APEX: General Practitioner (MD) scoring work?
Every rubric is written by an experienced physician who defines what a correct or complete clinical output looks like for that task. Unlike a binary pass/fail, Mean Score awards credit for each individual rubric criterion a model satisfies. A model that correctly identifies the weight-based dosing rule but misses a relevant drug interaction earns partial credit reflecting the value of what it got right.
This scoring method reflects how clinical reasoning is assessed: identifying the right data points and rules is valuable, but in patient care a missed interaction can change the safe answer entirely, which is why partial credit does not mean partial safety.
What type of task is evaluated by the APEX: General Practitioner (MD) benchmark?
Here's one of the sample tasks that was evaluated within this domain:
Sample task: 
medication dose adjustment for a patient with a drug interaction
A patient presents with stable liver tests, and the model must determine what changes, if any, should be made to the patient's resmetirom dose, with reasoning, using the attached patient record. Correct handling requires recognizing that the patient's weight drives the base dose, that the patient is also taking loratadine, that loratadine is a moderate CYP2C8 inhibitor, that resmetirom is metabolized by CYP2C8, and that the combination therefore requires a reduced dose.
The rubric has 14 criteria. On this sample task, the top model satisfied 6 of the 14: it correctly identified the signs of possible weight gain, that actual body weight should be measured, and the weight-based dosing threshold. It missed the full drug-drug interaction chain: that loratadine is a CYP2C8 inhibitor, that resmetirom is metabolized by CYP2C8, that the interaction raises resmetirom levels, and the resulting reduced doses and the recommendation to discuss continuing loratadine with the patient.
What are the hardest general practitioner tasks for AI models?
Multi-step clinical reasoning that integrates medication rules with drug-drug interactions remains the hardest category of task on APEX: General Practitioner (MD). Muse Spark 1.3 leads at 74.5% Mean Score. The bottom of the ranked models, MiniMax-M2.7 at 45.7% and Gemma 4 31B at 42.8%, shows that a wide spread exists between the strongest and weakest models currently evaluated.
3 types of reasoning consistently separate stronger models from weaker ones, based on the sample task:
Drug-drug interaction recognition. Identifying that a concurrent medication is an enzyme inhibitor and that the primary drug is metabolized by that same enzyme requires connecting 2 facts that models often handle in isolation but fail to link.
Interaction-adjusted dosing. Once an interaction is recognized, adjusting the dose correctly depends on it, so a model that misses the interaction produces a confident but unsafe dose recommendation.
Shared decision-making. Recommending that the clinician discuss the risks and benefits of continuing the interacting medication with the patient reflects the judgment layer of primary care that models frequently omit.
Licensed physicians still outperform AI models on integrated clinical management.
 The judgment required to catch a hidden interaction, weigh it against the patient's full picture, and decide with the patient remains the preserve of human expertise. AI outputs in clinical settings require physician review before they inform care.
Do AI models or AI tools for clinical work matter more?
The underlying model like Muse Spark 1.3, Fable 5.1, or Opus 4.6 determines the quality of clinical reasoning. An AI tool for medical professionals, like an electronic health record assistant, a clinical decision support system, or a documentation tool wraps that capability in context, gives the model access to the patient record and drug databases, and delivers output into the clinical workflow.
A well-integrated AI tool cannot compensate for a weak underlying model on tasks requiring interaction-aware clinical reasoning. Better EHR access does not fix a model's failure to recognize a CYP2C8 interaction. However, a good tool amplifies what the underlying model offers, particularly by surfacing the medication list, lab values, and interaction databases that models need to reason safely.
For patient education content and documentation drafting, the difference between the top models narrows and your tool and workflow often decide the result.
For the interaction-aware clinical reasoning APEX measures, integrating medication rules with drug-drug interactions, the underlying model's capability is the deciding factor. Pick the AI model for the ceiling you need on your most complex primary healthcare cases; pick the tool for how effectively it integrates into your clinical workflow. In all cases, physician oversight remains essential.
Get the full APEX: General Practitioner (MD) dataset
The public leaderboard shows the scores. The full dataset is what health system informatics teams and healthcare AI companies use to make real deployment decisions, including task-level breakdowns and rubric details across all 100 tasks.
For teams that need more
Evaluate AI model performance on your own clinical workflows with custom evaluations graded by Mercor's network of physicians.
Get in touch
Frequently Asked Questions
What is the best AI model for general practitioners right now?
+
−
Muse Spark 1.3 leads APEX: General Practitioner (MD) at 74.5% Mean Score, ahead of Fable 5.1 (73.7%) and Opus 4.6 Max (71.6%). Rankings shift with each new model release.
Will AI replace general practitioners?
+
−
The top model on a benchmark of real primary care tasks satisfies 74.5% of rubric criteria on average across 100 tasks. On the sample dosing task, even strong models miss the drug interaction chain that changes the safe answer. AI supports clinical reasoning, documentation, and patient education. It does not replace the licensed physician judgment that safe patient care requires, and clinical AI outputs require physician review.
Is APEX: General Practitioner (MD) a substitute for clinical validation or regulatory clearance?
+
−
No. APEX: General Practitioner (MD) is a research benchmark measuring how well models reason on primary care tasks. It is not a medical device, not a substitute for clinical validation, and not regulatory clearance. Any deployment of AI in patient care requires appropriate clinical validation, regulatory review, and physician oversight.
How often is the APEX model productivity leaderboard for General Practitioner (MD) updated?
+
−
The leaderboard is updated as new frontier models are evaluated. Rankings shift with each major release. Verify scores at the time of your decision on 
the live leaderboard
.
How can my organization evaluate AI models on our own clinical work?
+
−
Mercor offers custom evaluations graded by vetted physicians on specialty-specific clinical tasks, giving health system informatics teams a benchmark built on their own care settings. 
Get in touch.
What AI tools do general practitioners use?
+
−
Ambient documentation tools that draft clinical notes from patient visits are the most widely adopted, built on frontier models and integrated with major EHR systems. Clinical decision support tools and drug-interaction checkers are increasingly incorporating frontier model reasoning. Many clinicians also use Claude or ChatGPT for literature synthesis and patient education drafting, subject to health system data-handling and privacy policies.
Can I use ChatGPT or Claude on protected health information?
+
−
Before using any AI model on protected health information, confirm the specific data-handling terms for your tier, verify a Business Associate Agreement is in place where HIPAA applies, check your organization's information security and privacy policies, and confirm the deployment meets applicable regulatory requirements for clinical use.
Related articles
Models
7
 mins read
Best AI models for coding & software engineering work
Discover the best AI models for coding and software engineering tasks as of June 2026 based on Mercor's APEX-SWE benchmark. Compare top-performing models, learn which excel at code generation, debugging, and integration work, and see how llm benchmarks translate to real-world engineering performance.
Models
6
 mins read
Best AI models for Big Law associates
Compare the best AI models for Big Law associates using Mercor's APEX benchmark. Explore the latest rankings, benchmark methodology, and model productivity performance on real legal drafting and analysis tasks.

Models
6
 mins read
Best AI models for corporate lawyer agents
Discover the best AI models for corporate lawyers based on the APEX-Agents benchmark. Compare leading AI agents, evaluate performance on real legal tasks, and see what the results mean for law firms adopting AI.
Experts
Find work
Explore listings
Help center
Resources
Stories
Research
APEX Benchmarks
APEX-Agents
APEX-Accounting
APEX-SWE
Off-the-shelf data
Enterprise
Enterprise AI
Human data
Data monetization
Robotics
Contact sales
Company
Mission
Careers
Security
Newsroom
Blog
© 2026 Mercor
Terms of Service
Privacy Notice
Your Privacy Choices
San Francisco, CA
