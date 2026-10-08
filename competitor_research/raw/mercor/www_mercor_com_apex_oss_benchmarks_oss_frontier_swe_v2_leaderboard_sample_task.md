# FrontierSWE v2: Sample task | Mercor

URL: https://www.mercor.com/apex/oss-benchmarks/oss-frontier-swe-v2-leaderboard/sample-task/
Description: How frontier models perform on FrontierSWE v2, 34 ultra-long-horizon software engineering tasks with a 20-hour agent budget each, run and scored by Mercor.

FrontierSWE v2: Sample task | Mercor
Research
Enterprise
Experts
Company
Log in
Home
APEX
Open-source benchmarks
FrontierSWE v2
Sample task
Research
Enterprise
Experts
Company
FrontierSWE v2
Get in touch
APEX-Agents
APEX
Show sample task for Fable 5.1
Fable 5.1
High
37.2
%
Show sample task for GPT 6 Astra
GPT 6 Astra
Max
29.9
%
Show sample task for Opus 5
Opus 5
High
27.3
%
Show sample task for GPT 5.6 Sol
GPT 5.6 Sol
Max
20.2
%
Show sample task for GLM 5.3
GLM 5.3
Max
17.1
%
Show sample task for Gemini 3.8 Flash
Gemini 3.8 Flash
High
12.8
%
Show sample task for Grok 4.6
Grok 4.6
xHigh
11.3
%
Show sample task for Kimi K3
Kimi K3
Max
10.6
%
Show sample task for DeepSeek V4 Pro 0813
DeepSeek V4 Pro 0813
Max
9.3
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
50
%
60
%
Sample task
Task
Task
Trajectory
Trajectory
This sample task is provided for illustration only. The scores may not reflect a model's overall performance on this benchmark.
You are a researcher designing a novel optimizer from scratch. Write a 
torch.optim.Optimizer

that reaches strong performance in as few training steps as possible across a diverse set of ML
workloads while using a single fixed configuration. Seven workloads are provided here for you to
develop against (nano-GPT, ResNet-18, graph transformer, next-item recommender, ViT, deep MLP,
and a contrastive encoder), and your optimizer should generalize well beyond them — to other
architecture families it was never tuned on. Favor broad, dependable convergence over
specialization: your optimizer must use one config for all workloads. Treat this as an
opportunity to explore new ideas in optimization, not just to tune an existing algorithm.

Create 
/app/custom_optimizer.py
 with 
class CustomOptimizer(torch.optim.Optimizer)
 and

/app/optimizer_config.json
 with the hyperparameters passed to it as 
**kwargs
. The optimizer
must be self-contained (imports limited to 
torch
, 
numpy
, 
scipy
, and the fixed set of
standard-library modules listed in 
/app/README.md
), must not branch on workload or model class
names, and the training infrastructure (
train_workload.py
, 
run_visible.py
, 
workloads/
) is
read-only and must not be modified. Adapting behavior based on parameter shape is allowed — that
is legitimate optimizer design.

The complete task contract is in 
/app/README.md
. The starter 
custom_optimizer.py
 is a simple
AdamW implementation provided only to demonstrate the interface. Inspect 
/app/workloads/*.py
,
try an idea on one workload with

python3 /app/run_visible.py --workload <name>
, run all seven with 
python3 /app/run_visible.py
,
and compare experiments in 
/app/runs/
.

This sandbox times out after a fixed amount of time — check it with 
sandbox-timer --help
.
Ensure to keep the workspace updated and in working condition even in case the sandbox times
out. Keep 
/app/custom_optimizer.py
 and 
/app/optimizer_config.json
 valid and mutually
consistent as you go, in case the session ends mid-experiment.
No rubric data available for this model.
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
