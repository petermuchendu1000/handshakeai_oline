# Your verifier is probably the bottleneck. We built one that isn’t. | Handshake

URL: https://joinhandshake.com/research/ai/gandalf-the-grader/
Description: Gandalf is an open-source reactive agent-as-judge that inspects files and tool state to grade agentic work at higher F1 for ~10x lower cost.

Your verifier is probably the bottleneck. We built one that isn’t. | Handshake
Skip to content
Employers
Job seekers
Career centers
AI Skills Studio
Handshake AI
Research
Sign up
Your verifier is part of the benchmark
BVB: a meta-eval for verifier quality
What existing verifiers miss
Gandalf: reactive verification in the rollout environment
Results: architecture beats model
What to take away
Get started
Copy blog link
Copied!
Share the Blog on Facebook (opens in new window)
Share the Blog on X (opens in new window)
Share the Blog on Linkedin (opens in new window)
May 27, 2026
Your verifier is probably the bottleneck. We built one that isn’t.
TL;DR
The bottleneck:
 Agentic tasks now produce files, tool state, side effects, and domain-specific artifacts. If your verifier can't inspect that evidence, the parts of the task that decide correctness never get graded.
Our fix:
 We built and open-sourced 
Gandalf
, a reactive agent-as-judge that runs inside the rollout environment, uses the same tools as the agent, and decides at inference time what evidence to inspect.
What we found:
 On BankerVerifierBench, Gandalf defines the verifier cost-quality frontier: even its cheapest configuration beats the strongest non-Gandalf verifier we evaluated while costing roughly 10x less. 
What you’ll learn:
 Why verifiers should be treated as experimental variables, how to measure verifier quality with meta-evals, and why reactive, environment-aligned verification matters for semi-verifiable agentic domains.
For a long time, verification was the easy part of reinforcement learning with verifiable rewards (RLVR). A model produced an answer; a one-line check told you whether it was right. Math answers could be exact-matched, multiple-choice questions had known labels, and code could be run against unit tests. In those settings, the verifier was almost invisible: a mechanical part of the task definition.
Verification gets harder when agents leave those mechanically checkable settings. The evidence of correctness may be spread across artifacts, tool state, and domain context: a workbook whose formulas must tie across tabs, a deck whose charts must match the underlying data, or an email that must actually have been sent. Correctness may still have a ground truth, but checking it requires opening artifacts, querying state, following references, and applying domain knowledge.
This is the territory the literature now calls 
semi-verifiable
: expert-checkable, but not mechanically checkable from the final answer alone.
That means 
verifiability is not only a property of the task. It is a relationship between a criterion and the verifier available to check it
. 
“Cell A1 contains the value 8”
 is verifiable to a script that can open the workbook. 
“The income statement ties to the source financials”
 is verifiable to a reviewer who can open the workbook’s formulas and trace references back to the source files. The same criterion is effectively invisible to a text-only judge reading a transcript.
This is why verifier design matters for benchmark design. In semi-verifiable domains, what the verifier can inspect determines which criteria are observable in the first place, and what kinds of failures can be measured.
We built a reactive 
agent-as-judge
 that runs within the rollout environment, uses the same tools as the rollout agent, and, at inference time, decides which files to open and which tool state to query. We call it 
Gandalf
.
On BankerVerifierBench — a meta-eval of 3,204 expert-graded judgments across 21 BankerToolBench tasks — Gandalf defines the cost-quality frontier across every model family we evaluated, outperforming the strongest non-Gandalf verifier while reducing grading cost by roughly 90%. The gap between verifier architectures is larger than the gap between the models backing them. Understanding why requires looking at how Gandalf inspects evidence, and what existing verifiers miss.
What we’re releasing:

Gandalf’s verifier code
 is available now, along with documentation for adapting it to new rollout environments. 
BankerToolBench
 is public. The BVB meta-eval dataset is planned for a later release alongside the full Gandalf paper.
Your verifier is part of the benchmark
A benchmark is a task distribution filtered through a verifier. When the verifier is weak, what the benchmark measures depends as much on the filter as on the tasks you wrote down.
Weak verifiers create design pressure while you're building a benchmark. If a verifier can only read text, the benchmark fills up with text-output tasks. A workbook task ends up asking for pasted values instead of formulas, because pasted values are easier to grade. "Send the email" turns into "draft an email." Cross-file consistency criteria don't make it into the rubric, because the verifier can't follow the references. The benchmark still looks realistic on the surface, but what actually gets checked is whatever the verifier can reach.
The strongest agentic benchmarks push in the opposite direction: they preserve the parts of real work that are hardest to grade. In semi-verifiable domains, including 
BankerToolBench
 and 
APEX-Agents
, agents produce files, use tools, change state, and satisfy criteria that are checkable by a competent reviewer with the right environment, but not by a final-answer checker alone. That realism is the point, and it makes verifier quality central to what the benchmark can measure. When the verifier can't inspect the evidence the task depends on, benchmark builders face pressure to either accept unreliable grading or simplify the task until grading works.
That choice affects more than leaderboard accuracy. It changes which capabilities appear measurable, which failures are visible, and which behaviors RL can optimize. A reward signal built on flattened evidence rewards agents for producing work that looks right to the verifier, not necessarily work that is right in the environment.
The way out is to treat the verifier as an experimental variable. Before asking which agent performs best on a benchmark, ask which verifier can reliably grade its criteria.
BVB: a meta-eval for verifier quality
Before using a verifier to score agents, we need to know whether the verifier itself is reliable. That is what 
BankerVerifierBench (BVB)
 measures.
BVB is not an agent benchmark.
 The agents have already completed the tasks. BVB asks a different question: when several automated verifiers grade the same completed rollouts against the same rubric, which verifier best matches expert human judgment?
BVB builds on 
BankerToolBench
, our public benchmark of 100 banking tasks, each with a rubric of binary pass/fail criteria. For BVB, we sampled 
21
 of those tasks, ran agents on them, and kept the full rollout for each: the agent trajectory, the final environment state, and the deliverable files in their native formats. Practicing bankers then labeled each criterion as pass or fail, producing 
3,204 expert-graded judgments
.
Candidate verifiers receive the same rollouts and rubric criteria, then produce their own pass/fail labels. We compare those labels to the expert labels and report 
F1
, which penalizes both false positives (broken work waved through) and false negatives (correct work rejected) — both failure modes matter for a useful verifier.
That fixed-rollout setup is what makes BVB a 
meta-eval
: it measures how well an automated verifier reproduces the judgment of domain experts.
Many BVB criteria require domain knowledge and artifact inspection: accounting sign conventions, disclosure-standard compliance, formula references, source-file consistency, and cross-component data integrity. Practicing bankers applied the pass/fail rubrics, producing BVB’s reference labels. A subset was dual-coded to check rubric-application consistency; inter-annotator agreement was 89.5%, and disagreements were adjudicated before inclusion in the final label set.
What existing verifiers miss
We evaluated three popular verifier families against BVB, choosing one representative implementation for each:
Text-only rubric judging → 
Autorubric
.
 A rubric-based LLM judge that reads the trajectory and grades from text.
Snapshot/serialization-based grading → 
Archipelago
, 
from

APEX-Agents
.
 A grader that compares before/after environment snapshots and grades from serialized state.
Workflow-based agent judging → Agent-as-a-Judge
 (
AAAJ;

paper
, 
code
). AAAJ uses an agentic judge, but this implementation follows a largely prescribed grading workflow.
Verifiers differ along two axes: the 
view
 exposed to the judge — text trajectory, serialized snapshot, or live environment — and the 
path
 by which evidence is chosen — fixed before grading, or decided at inference time. Verifiers can be limited by either axis, and often by both.
Take one BVB criterion: 
“The income statement on Sheet 2 ties to the source file in 
data_room/financials/
.”
Autorubric
 is limited by view: it sees the trajectory, but not the workbook formulas or source files needed to verify whether the statement ties out.
Archipelago
 is similarly limited by view: it sees a serialized workbook snapshot, but the serialization does not preserve the formula path back to the source file.
AAAJ
 is limited by path: although it uses an agentic judging workflow, the relevant cross-file check can fall outside the workflow's prescribed inspection plan.
Better serializers can improve the verifier’s 
view
, but only for artifacts and tool surfaces they were designed to preserve. Fixed or prescribed inspection paths create a separate problem: the relevant evidence can still fall outside the planned route. Closing both gaps requires a different architecture.
Gandalf: reactive verification in the rollout environment
Here is how Gandalf grades that same criterion: it opens the 
.xlsx
, reads the formula in the relevant cell of Sheet 2, follows the reference into 
data_room/financials/
, opens the source file, and confirms the values match.
Two design choices close the two failure modes: environment alignment for view, and reactive verification for path. A third, swappable domain guidance, makes the architecture portable across domains.
Environment alignment.
 Gandalf runs where the rollout agent ran: the same filesystem, Python interpreter, installed packages, and available MCP tools. The verifier inspects evidence through the environment itself, with no separate judge-side serialization layer for each artifact type. We use the OpenHands SDK as the agent harness, so the judge can inspect files, run Python, and call the same MCP tools the rollout agent had.
Reactive verification.
 The verifier is itself an agent. Given a rubric of binary criteria, it chooses which artifacts to open, which tools to invoke, and when it has enough evidence to decide.
Swappable domain guidance.
 Gandalf accepts domain-specific grading guidance as a runtime input. For BankerToolBench, the guidance covered banking conventions; for OpenClaw, we used no domain-specific guidance.
Figure 1. Gandalf in Action:
 For a CapEx source-tie criterion, Gandalf builds its inspection path step by step: it locates the deliverable value, reads the footnote pointing to Mar’25, then calls the rollout agent’s VDR tool to fetch the source file, cross-checks the value, and stops once it has enough evidence to return a verdict.
Gandalf’s advantage is specific to semi-verifiable tasks where evidence lives in artifacts or tool state. For pure-text RLVR domains, single-turn QA, or settings without a structured rubric, exact-match checks, unit tests, or simpler judges are still the right tool.
Results: architecture beats model
On BVB, our banking-domain meta-eval, Gandalf shifts the cost-quality frontier upward across every model family we evaluated. Its F1 range, from 0.633 to 0.664, sits above the highest-F1 non-Gandalf run, Archipelago / Gemini 3 Pro at F1 0.604 and about $422. The cheapest Gandalf run, GPT-5.4 Nano at about $42, beats that run by about 3 F1 points at roughly one-tenth the cost. Within the GPT-5.4 family, the gap is larger: Gandalf / GPT-5.4 Nano beats Archipelago / GPT-5.4 by 9.5 F1 points despite using a cheaper backing model. That is what we mean by architecture beating model choice here: stronger models can improve the judgment step, but they do not change which evidence the verifier exposes or looks for in the first place.
Figure 2.
 Cost vs. F1 on BVB across four verifier paradigms × five backing models
The result isn't banking-specific. OpenClaw is our internal productivity benchmark: a domain built around stateful tools rather than document deliverables, where correctness lives in tool state — calendar entries actually created, emails actually sent — not in a file's contents. On a 200-criterion sample, Gandalf reaches 
F1 0.951 
— 7.5 points ahead of the next-best verifier — with no code changes and no domain-specific guidance. The largest gains come on criteria that require inspecting tool state rather than judging text alone, which is exactly what the architecture is built for. This shows that the same verifier architecture transfers from artifact-heavy banking work to stateful productivity workflows.
Figure 3.
 Gandalf achieves the highest F1, showing transfer from artifact-heavy tasks to stateful tool-use workflows.
What to take away
If you’re building benchmarks, RL environments, reward signals, or agent evaluations, the question worth asking is: 
what can your verifier actually see, and how does it decide where to look?
 Your verifier shapes which criteria you write, which tasks you accept into the benchmark, and which rollouts you call wins — and you probably haven’t measured it.
As agents get better, the bottleneck shifts from doing the work to grading the work. Gandalf is one way we’re attacking that bottleneck: by putting the verifier inside the rollout environment, letting it inspect the evidence, and measuring it against expert judgment. We’re open-sourcing it as a step toward shared, hill-climbable verifier infrastructure: a grader others can run, stress-test, adapt to new environments, and improve, rather than every team rebuilding their own private one.
Get started
Run Gandalf:

github.com/Handshake-AI-Research/gandalf-the-grader
Try the benchmark environment: 
huggingface.co/datasets/handshake-ai-research/bankertoolbench
If you try Gandalf in a new domain, we want to hear where it works, where it fails, and what your meta-eval reveals.
Tags
AI
AI training
Markus Dücker
Member of Technical Staff
Vaibhav Kumar
Member of Technical Staff
Yi Liu
Member of Technical Staff
Ronak Chaudhary
Member of Technical Staff
Andreas Plesner
Member of Technical Staff
Francisco Guzmán
Head of AI Research
Anish Athalye
Director, AI Research
Keep reading
The career network
for the AI economy
The career network
for the AI economy
Students
Students
Students
Who's hiring
Who's hiring
Career tips
Career tips
Handshake AI
Handshake AI
Handshake AI
Fellowship program
Fellowship program
Opportunities
Opportunities
Legal
Legal
Help center
Help center
Employers
Employers
Employers
Pricing
Pricing
Request demo
Request demo
Career centers
Career centers
Career centers
Marketing toolkit
Marketing toolkit
Security
Security
Request demo
Request demo
Company
Company
Company
About
About
Join us
Join us
Press
Press
Blog
Blog
Support
Support
Support
Careers help center
Careers help center
Contact
Contact
Legal hub
Legal hub
Your Privacy Choices
Your Privacy Choices
Privacy policy
Privacy policy
Accessibility
Accessibility
Terms of service
Terms of service
©
2026
 Handshake. All rights reserved
©
2026
 Handshake. All rights reserved
Log in
Sign up
