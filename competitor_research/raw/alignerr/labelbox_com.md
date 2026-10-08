# Labelbox | Where AI learns to do real work

URL: https://labelbox.com/
Description: Frontier AI labs train on Labelbox environments and expert data. Engineering and research teams hand their recurring work to agents on Recursion.

Labelbox | Where AI learns to do real work
Products
Resources
Company
Try Recursion
Where AI learns to do real work
Labelbox builds the environments frontier labs train AI on, and the agents engineering and research teams hand their backlog to.
For enterprises
Recursion
For frontier AI
Horizon
Work
→
Fleet
→
Learn
Recursion
· 
Sessions
Recursion
· 
Sessions
Agents at work on your code, infrastructure and experiments
A model regression, traced to its cause.
A coordinator and five specialists rerun the evals, diff the training data, bisect the code and ablate each change, then send the fix for review in Slack. A grader agent scores the outcome.
EVAL-482 · model v7 · ckpt-0907 · release review Friday
Regression: why did checkpoint 0907 lose 4 points on long-context code?
Confirm the drop, find the cause in the data, code or config, prove it with an ablation and send the fix for the research lead’s review.
running
7
 agents · 
4
 models
outcome 
0.93
 · 
cause reproduced · fix merged
GitHub
0
Google Cloud
0
BigQuery
0
Sandbox
0
Jira
0
Slack
0
coordinator · Jira EVAL-482: long-context code eval down 4.1 points at ckpt-0907 · release review Friday · plan: 4 checks
A model regression, traced to its cause.
A coordinator and five specialists rerun the evals, diff the training data, bisect the code and ablate each change, then send the fix for review in Slack. A grader agent scores the outcome.
That was one of 144 sessions this week.
Research, engineering, data and infrastructure agents, started by schedules, alerts, commits and API calls. Every run is graded.
Every run makes the next one better.
Graded sessions leave memories, notes and skills that the next session reads before it acts.
Explore Recursion
For enterprises
Agents for the work that keeps coming back
Recursion isn’t another assistant in your editor. Its agents start on their own, on a red build, an alert, a new checkpoint or a schedule, and work in the background until the job is done: every flaky test fixed, every dependency kept current, every eval rerun, dozens of experiments compared at once. Here are a few of the jobs teams hand it.
Software engineering
Reliability & infra
Security engineering
ML research
Evals
R&D
Product
Finance
Sales
Strategy
Procurement
More
Ticket moved to Ready
Linear
GitHub
Vercel
Slack
Delivers: 
A tested pull request with a preview link, ready for review
Software engineering
Feature Builder
Builds each ready ticket into a working feature, with tests, in its own sandbox.
New issue in Sentry
Sentry
GitHub
Linear
Delivers: 
A pull request with the fix and a test that proves it
Software engineering
Bug Fixer
Reproduces each new bug, finds the cause and writes the fix with a regression test.
New package version released
GitHub
Jenkins
Slack
Delivers: 
One ready-to-merge pull request per package, tests green
Software engineering
Dependency Upgrader
Upgrades dependencies as new versions ship, fixes what breaks and reruns every test.
CI failure on main
GitHub
Jenkins
Slack
Delivers: 
A pull request with the fix and 50 green runs in a row
Software engineering
Flaky Test Fixer
Reproduces each flaky test, finds the race and fixes it.
API marked deprecated
GitHub
Jenkins
Linear
Delivers: 
One pull request per service, CI green on each
Software engineering
Deprecation Cleanup
Moves every caller off each API you deprecate, one service at a time, with tests.
PagerDuty alert
PagerDuty
Datadog
Sentry
GitHub
Delivers: 
A root-cause draft and the suspect commit before on-call is up
Reliability & infra
Incident Investigation
Correlates alerts, logs and recent deploys the moment an alert fires.
Incident resolved in PagerDuty
PagerDuty
Slack
Datadog
Confluence
Delivers: 
A postmortem draft in Confluence, every event linked to its source
Reliability & infra
Postmortem Writer
Drafts the timeline, cause and follow-ups from the incident channel, alerts and deploys.
Preview deploy ready
Vercel
GitHub
Linear
Delivers: 
A pass on the pull request, or a screenshot and repro steps for each break
Reliability & infra
Preview QA
Checks every preview deploy in a real browser, clicking through the flows the pull request touched.
Daily 06:00
Google BigQuery
Datadog
GitHub
Delivers: 
The change behind each spike, with the fix as a pull request
Reliability & infra
Cloud Cost Watch
Traces each spend spike to the change behind it and writes the fix.
New pull request
GitHub
Jira
Delivers: 
Real vulnerabilities only, each with proof and the fix
Security engineering
Code Security Review
Reviews every pull request and reproduces what it finds.
Critical CVE published
GitHub
Jira
Slack
Delivers: 
A tested patch for every exposed service, most urgent first
Security engineering
Vulnerability Patcher
Finds every service a new critical vulnerability touches and patches it.
Nightly 02:00
Google Cloud Logging
GitHub
Jira
Delivers: 
Each real exposure, ranked, with the fix as a pull request
Security engineering
Cloud Posture Review
Checks every cloud account for misconfigurations and exposed data.
First day of each quarter
Okta
GitHub
Google Drive
Delivers: 
Every stale or risky grant, with a revoke list for approval
Security engineering
Access Review
Reviews who can reach what, and flags access no one uses or should have.
Alert webhook
Okta
Google Cloud Logging
Slack
Delivers: 
Every alert investigated, with a recommended containment step
Security engineering
Threat Investigation
Investigates every identity, mailbox and endpoint alert as it fires.
Issue labeled sweep
Linear
GitHub
Databricks
Delivers: 
A results table with the winning config, rerun to confirm
ML research
Experiment Sweep
Runs dozens of experiment configs at once and compares every run with the baseline.
New dataset version
Databricks
GitHub
Slack
Delivers: 
A checkpoint, its eval report and a model card
ML research
Model Trainer
Launches fine-tuning runs, watches the curves and stops bad runs early.
Run beats its baseline
Databricks
GitHub
Slack
Delivers: 
An ablation table naming the changes that mattered, each rerun to confirm
ML research
Ablation Runner
Ablates each change in a training run to find what actually moved the metric.
Dataset version registered
Databricks
Google BigQuery
Slack
Delivers: 
A cleaned dataset version, with what was removed and why
ML research
Data Quality Audit
Checks each new dataset version for duplicates, leakage and label drift before training.
Mondays 09:00
Notion
GitHub
Slack
Delivers: 
A digest of what reproduced, with the code and numbers
ML research
Research Digest
Reads new papers and repos on your topics and reruns the key result.
Pull request touching prompts
GitHub
Google BigQuery
Slack
Delivers: 
A per-task score diff, and a blocked merge if anything regresses
Evals
Eval Regression Watch
Reruns your eval suite on every model or prompt change.
New model released
Databricks
Google BigQuery
Slack
Delivers: 
A leaderboard on your tasks, with cost and latency for each model
Evals
Benchmark Runner
Runs every candidate model against your own benchmarks in parallel, overnight.
Eval score drops
Google BigQuery
GitHub
Databricks
Slack
Delivers: 
The cause, proven with an ablation, and the fix as a pull request
Evals
Regression Triage
Traces each eval drop to the data, code or config that caused it, and proves it.
Fridays 15:00
Google Cloud Logging
Google BigQuery
GitHub
Delivers: 
A pull request adding each case and its grader to your eval suite
Evals
Eval Set Builder
Turns the week’s production failures into new eval cases, each with its own grader.
Design change pushed
GitHub
Databricks
Slack
Delivers: 
The best designs, each rerun to confirm, with the trade-offs charted
R&D
Simulation Sweep
Runs parameter sweeps on your simulation code and compares every design with the baseline.
Nightly regression fails
Jenkins
GitHub
Jira
Delivers: 
The breaking commit for each failure, with a revert or fix ready for review
R&D
Hardware CI Triage
Traces each nightly firmware and verification failure to the commit that broke it.
Design review on the calendar
Web
Confluence
Google Calendar
Delivers: 
A prior-art brief citing each overlapping paper and patent
R&D
Prior-Art Search
Searches papers and patents before each design review and finds what overlaps.
Spec approved in Notion
Notion
GitHub
Vercel
Delivers: 
A live prototype on a preview link, with the spec beside it
Product
Prototype Builder
Turns each approved spec into a working prototype your team can click through.
Request tagged for the roadmap
Linear
G
Gong
Notion
Delivers: 
A draft spec with the problem, the customer evidence and open questions
Product
Spec Writer
Writes the first spec for each request that makes the roadmap, from the calls and tickets behind it.
Pull request merged
GitHub
Linear
Slack
Delivers: 
A docs pull request that matches what shipped
Product
Docs Updater
Updates your docs whenever a merged pull request changes how the product works.
Feature released in Linear
Linear
Salesforce
Gmail
Delivers: 
A personal note to each requester, queued for the account owner
Product
Close the Loop
When a requested feature ships, writes to every customer who asked for it.
Mondays 07:00
G
Gong
Salesforce
Notion
Delivers: 
Requests ranked by the customers and revenue behind them
Product
Feedback Digest
Reads the week’s sales calls, reviews and feature requests for what customers keep asking for.
Mondays 06:00
Salesforce
Snowflake
Google Drive
Delivers: 
An updated forecast with what moved since last week, and why
Finance
Forecast Refresh
Rebuilds the revenue forecast from pipeline, usage and bookings.
Books closed for the month
Snowflake
Looker
Google Drive
Delivers: 
Commentary for the CFO, with the numbers behind each driver
Finance
Variance Analysis
Explains every material gap between budget and actuals, driver by driver.
Discount requested in Salesforce
Salesforce
Snowflake
Slack
Delivers: 
Approve or counter, with the margin impact and precedent deals
Finance
Deal Desk Review
Checks every non-standard deal against pricing policy and margin targets.
Contract signed in DocuSign
D
DocuSign
Salesforce
Google Drive
Delivers: 
The treatment for each contract, with the clauses behind it
Finance
Revenue Recognition Review
Reads every signed contract for terms that change how its revenue is recognized.
Earnings release published
Web
Google Drive
Slack
Delivers: 
A one-page note on each company you cover within an hour of its release
Finance
Earnings Review
Reads the release, the filing and the call transcript, and compares the results with your estimates.
Meeting on the calendar
Salesforce
G
Gong
Google Calendar
Delivers: 
A one-page brief in the rep’s inbox an hour before every call
Sales
Account Research
Builds a brief from the CRM, past calls, filings and news.
Deal moves to commit
Salesforce
G
Gong
Slack
Delivers: 
The risks, missing stakeholders and next steps for the rep
Sales
Deal Review
Reads every call and email in a late-stage deal and checks it against your sales process.
Daily 06:00
Salesforce
A
Amplitude
Web
Delivers: 
The accounts ready to expand, with the evidence for each
Sales
Expansion Signals
Watches usage, hiring and news across your accounts for signs they’re ready to grow.
RFP added in Salesforce
Salesforce
Google Drive
Confluence
Slack
Delivers: 
A first draft of every answer, sourced from past wins, with gaps flagged
Sales
RFP Response
Drafts RFP and security questionnaire answers from your approved content.
90 days before renewal
Salesforce
A
Amplitude
G
Gong
Delivers: 
A renewal brief for each account: usage, open issues, sentiment and a plan
Sales
Renewal Risk Review
Reads usage, account history and call notes before every renewal.
Mondays 08:00
Web
G
Gong
Notion
Slack
Delivers: 
A weekly brief on competitor moves and what they mean for open deals
Strategy
Competitive Intelligence
Monitors competitor sites, pricing pages, job posts and mentions in your sales calls.
Data room shared
Box
Google Drive
Notion
Delivers: 
A diligence memo with every red flag sourced to the document and page
Strategy
Deal Diligence
Reads the whole data room: financials, customer contracts, IP, employment and litigation.
Daily 07:00
Web
Notion
Slack
Delivers: 
New targets worth a look, with the case for each one
Strategy
Acquisition Screening
Screens newly funded companies in your target markets against your criteria.
End of each quarter
G
Gong
Salesforce
Notion
Delivers: 
A win-loss report with the calls behind every reason
Strategy
Win-Loss Analysis
Reads the calls, notes and competitor mentions from every closed deal.
Two weeks before each board meeting
Snowflake
Salesforce
Google Drive
Delivers: 
A first draft of the deck, every number tied to its source
Strategy
Board Deck Prep
Pulls the quarter’s metrics, wins and risks into your board deck template.
API call from the procurement portal
Salesforce
D
DocuSign
Google Drive
Delivers: 
Approve, approve with conditions or reject, with evidence for every check
Procurement
Vendor Risk Review
Runs sanctions, legal, security, financial and reference checks in parallel.
Daily 07:00
Web
Google Drive
Slack
Delivers: 
An alert with the evidence when a supplier becomes a risk
Procurement
Supplier Risk Watch
Monitors key suppliers for financial distress, sanctions and outages.
Sourcing event closes
Google Drive
Box
Slack
Delivers: 
A scored comparison and a recommended supplier, with the trade-offs
Procurement
Bid Comparison
Compares supplier proposals line by line against your requirements and budget.
60 days before a contract renews
D
DocuSign
Snowflake
Web
Delivers: 
Your leverage, a target price and a walk-away point for every term
Procurement
Negotiation Prep
Builds a negotiation brief from past spend, contract terms and market benchmarks.
Month-end close
Snowflake
Looker
Slack
Delivers: 
Savings ranked by value, with the spend behind each one
Procurement
Spend Analysis
Reviews each month’s spend for duplicate vendors, price creep and missed discounts.
A schedule
An alert
An event
An API call
And many more
Any job that keeps coming back
These are a few of the jobs teams run. Describe yours, what starts it and what good looks like, and an agent takes it from there.
Give it a job. Get back finished work.
Describe the job, what starts it and what a good result looks like. From then on Recursion runs it in the background: it plans the work, brings in as many specialist agents as it needs, runs them in parallel and delivers the result where your team works: a pull request, a results table or a Slack thread, with the evidence attached. Models, sandboxes, credentials, memory and grading are handled for you, so most teams use it out of the box.
You decide
Experiment Sweep
Job
Run every config in the spec and find the best one
Apps
Linear
GitHub
Databricks
Slack
Starts
Issue labeled sweep
Rubric
Every config runs to completion
Each run compared with the same baseline
The winner is rerun to confirm
Recursion runs
Models
Any model, chosen per agent
Sandboxes
For running code and using a browser
Credentials
Kept in a vault, scoped to each tool
Multi-agent
One agent per task, and more for big jobs
Memory
Notes and skills from past runs
Grading
Every result checked against your rubric
You get
Slack
Slack
48 configs ran in parallel overnight. Config 31 beats the baseline by 2.1 points, confirmed on a rerun.
Approve
Edit
Every config runs to completion
Each run compared with the same baseline
The winner is rerun to confirm
Graded 3 of 3
Every run lands on one fleet board.
Over time
Gets better, and cheaper, the more it works.
Every graded run leaves notes and skills the next run starts from. When a job runs often enough, Recursion turns its graded runs into training environments, the kind Labelbox builds for frontier labs, trains a specialist model on them and switches over once it beats the model you use today.
5–10×
lower cost per task once a specialist takes over
Specialist takes over
Grade
Cost per task
Memory
Better every run
Specialist model
Better and cheaper
Explore Recursion
For frontier AI
The data and environments frontier models learn from
Over 90% of leading US AI labs post-train and evaluate on Labelbox.
Horizon
RL environments and evals for post-training, across reasoning, tool use and computer use. WorldSim builds the enterprise apps and business data agents work in, and expert preference labels teach models taste.
Terra
Robotics data from pre-training to evals. Egocentric and teleoperated demonstrations, captured on purpose-built rigs from seven synchronized viewpoints, with an AI diversity engine that steers collection to what the corpus is missing.
Alignerr
Expert judgment as training signal. 2.6M+ skill-tested experts across 200+ domains write the rubrics, preferences and graded assessments frontier models learn from, in law, finance, medicine and science.
Hundreds of AI teams build with Labelbox
How Meta built GIM with Labelbox data to evaluate frontier AI reasoning
Problem
Meta needed a benchmark that remained discriminative as existing LLM evaluations saturated. The team wanted tasks grounded in practical reasoning rather than obscure knowledge or synthetic puzzles, with enough rubric detail to capture partial credit and enough quality control to support a public-private contamination diagnostic.
Solution
Labelbox produced the data foundation for GIM: 820 expert-authored problems across seven cognitive categories, including 229 multimodal items and 528 rubric-graded prompts. The work included original prompt creation, structured scoring criteria, review, expert feedback, and quality assurance, enabling Meta to calibrate a 2PL IRT model over more than 200,000 prompt-response pairs.
Result
Meta released GIM-615, calibrated item parameters, and an evaluation framework that benchmarked 22 models across 47 reporting configurations. The paper found GIM remains far from saturated, with roughly 20% of items above frontier ability, giving researchers a durable way to compare model capability, thinking budgets, and future systems.
Human preference signal for evaluating LLMs inside Vertex AI
Read story
Retail and ecommerce
Higher-quality training signal for personalized shopping AI
Read story
Tracking surgical instruments in video to advance robotic surgery
Read story
Labelbox Research
Latest work from Labelbox Research
Our applied research team publishes the benchmarks and methods we use to train and evaluate frontier models.
EchoChain
An audio benchmark for reasoning under pressure in full-duplex dialogue
Implicit intelligence
Evaluating agents on what users don’t say
Intent laundering
The AI safety illusion: why current safety datasets fool us on model safety
Real access to your code. Never the keys.
Each agent works in its own sandbox with only the repos and tools its job needs. Merges and deploys can require an approval, the model never sees a credential, and every command, diff and tool call is recorded.
SOC 2 Type II
GDPR
CCPA
NIST 800-171
PCI DSS
Security at Labelbox
Get started with Labelbox
For enterprises
Stop prompting. Start delegating.
Your engineers already ask AI for answers. Recursion takes on whole jobs: it starts on its own, works across your repos and tools and hands back finished, graded work. Bring the job that eats your team’s week, a red build, a flaky suite, an eval rerun, and we’ll set it running.
Bring us a job
Get started
For frontier AI
Build what your models learn next
Frontier AI labs already train on Labelbox environments and expert data. Tell us where your models fall short, and we’ll scope the environments, data and evals.
Talk to our team
Follow us
© Labelbox, Inc 
We enable breakthroughs
Terms of Service
Privacy Notice
Copyright Dispute Policy
