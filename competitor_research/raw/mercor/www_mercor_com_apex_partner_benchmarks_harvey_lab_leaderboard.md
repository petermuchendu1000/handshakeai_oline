# Harvey LAB Leaderboard | Mercor

URL: https://www.mercor.com/apex/partner-benchmarks/harvey-lab-leaderboard/
Description: An attorney-built benchmark of 1,749 real legal tasks (Main LAB and LAB: contracts) across 24 practice areas. Unlike typical legal QA benchmarks, it requires producing real work: memos, redlines, contracts, filings through an agentic loop.

Harvey LAB Leaderboard | Mercor
Research
Enterprise
Experts
Company
Log in
Home
APEX
Partner benchmarks
Harvey LAB
Research
Enterprise
Experts
Company
Harvey LAB
Developed by
Built to evaluate and improve agent capabilities for supporting legal work
Get in touch
1,749
Public tasks
17.8%
Highest score
The Harvey LAB leaderboard
Harvey’s Legal Agent Benchmark (LAB) was created to evaluate agents on the real work of lawyers at law firms and in-house legal teams. The tasks require agents to work through a full client matter, decide which documents matter, and produce finished work products such as memos, redlines, and filings.
LAB was built in three steps. First, practicing lawyers broke real client matters into the tasks a partner would give an associate. Second, they wrote expert rubrics that reflect what a partner or client would check. Third, agents ran each task in a sandbox with the matter files, and a task passes only if every rubric criterion passes.
There are 1,749 tasks in LAB across 24 practice areas and in-house contracting, graded by more than 100,000 rubric criteria. The full LAB dataset is available open-source, along with Harvey's execution harness for running and scoring agents.
Pass@1
Code
Sample task
Model
Score
Opus 5
Max
17.8
%

±
1.5
%
Fable 5.1
Max
17.4
%

±
4.2
%
Muse Spark 1.3
Max
15.0
%

±
4.1
%
Kimi K3
Max
14.9
%

±
1.4
%
GLM 5.3
Max
14.6
%

±
3.8
%
0
%
10
%
20
%
30
%
40
%
View results for all models

Pass@1
Frequently Asked Questions
What is Harvey LAB?
Harvey's Legal Agent Benchmark (LAB) is an open-source benchmark that tests whether AI agents can complete long, multi-step legal work. Harvey built it. Each task has an instruction, a client matter with the relevant documents, and a required work product, such as a memo, redline, issues list, or filing. Expert rubrics grade that work product.
Who writes the LAB tasks?
Harvey built LAB from real client matters handled by practicing lawyers. The team split each matter into the separate tasks a partner would normally give an associate. Practicing attorneys wrote the rubrics to reflect what a supervising partner or client would check before the work goes out.
What does a LAB task look like?
In one corporate M&A task, the agent gets a virtual data room for a fictional $458M acquisition and a short request from a partner. The data room holds eight material contracts plus other files that may or may not matter, such as a 10-K and a deferred compensation plan. The agent has to find the change-of-control provisions, assess the deal risk, recommend next steps, and draft a memo for the deal team and board. The rubric for that task has 57 criteria covering nine legal issues spread across the documents.
How are models scored on LAB?
LAB uses all-pass grading. An LLM judge checks the agent's deliverables against each rubric criterion one at a time and returns pass or fail. A task scores 100% only if every criterion passes. Otherwise it scores 0. The leaderboard reports Pass@1: the share of tasks an agent fully completes on a single attempt.
Why are LAB scores lower than scores on other benchmarks?
All-pass grading gives no partial credit. In legal work, a diligence memo that misses one material issue can change the economics of a deal or mean the analysis has to be redone. LAB scores reflect how often an agent gets everything right, not how close it came.
How is LAB different from other legal AI benchmarks?
Earlier legal benchmarks, such as LegalBench, CUAD, LEXam, and Harvey's own BigLaw Bench, test short-horizon reasoning: read a contract and answer a question, or compare two cases. LAB tests long-horizon work. The agent has to search a full client matter, decide what's relevant, and produce a finished deliverable.
How does Harvey LAB relate to APEX-Agents?
They measure different things. APEX-Agents, developed in collaboration with Harvey and Box, tests agents across three professional services jobs (corporate lawyer, investment banking analyst, and management consultant) using multiple applications. Harvey LAB goes deep on legal work only, with 1,749 tasks across 24 practice areas and in-house contracting.
Which AI model scores highest on Harvey LAB?
Rankings can change whenever a new frontier model comes out. Mercor evaluates new models on Harvey LAB and the APEX benchmarks when they launch. See the leaderboard above for current results.
Can I run Harvey LAB myself?
Yes. The full task set, rubrics, and execution harness are on GitHub under the MIT license. The repo includes a step-by-step tutorial that runs one M&A data-room task from setup through scoring.
APEX NEWSLETTER
The latest on frontier AI performance, straight to your inbox.
New benchmarks, leaderboard shifts, and research from the APEX team.
Email address
Subscribe
By subscribing you agree to receive updates from Mercor.
Unsubscribe anytime.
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
