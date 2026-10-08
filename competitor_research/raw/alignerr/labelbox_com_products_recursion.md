# Recursion Managed Agents | Labelbox

URL: https://labelbox.com/products/recursion//
Description: Managed agents for engineering and research teams. Recursion Managed Agents runs fleets of agents on your code, infrastructure, experiments and evals, and every run is graded and remembered.

Recursion Managed Agents | Labelbox
Products
Resources
Company
Try Recursion
Managed AI agents for every team
Recursion Managed Agents puts AI agents to work inside the apps your business already uses: Salesforce, Zendesk, NetSuite, Slack, Jira and 100+ more. They start on a schedule, a message or an API call, finish the job, and get better every run.
Contact us
Get started
Build with agents
Recursion Managed Agents
· 
Sessions
Recursion Managed Agents
· 
Sessions
incident INC-4821
Checkout errors spike after a deploy.
PagerDuty pages the on-call: checkout is failing at six times the normal rate since 14:07, two minutes after the 14:05 deploy. The coordinator reads the alert, the error graphs and the deploy, then plans five checks.
INC-4821 · SEV-2 · checkout-api · 5xx at 6× baseline since 14:07
Incident: checkout is failing for some customers after the 14:05 deploy
Find the root cause, stop the errors, ship a tested fix, count the customer impact and keep the status page current.
running
8
 agents · 
4
 models
outcome 
satisfied 5/5
 · 
mitigated in 26 min · fix in review
PagerDuty
0
Datadog
0
GitHub
0
LaunchDarkly
0
Stripe
0
Zendesk
0
Statuspage
0
Slack
0
coordinator · PagerDuty INC-4821 acknowledged · checkout-api 5xx at 6× baseline since 14:07 · plan: 5 checks
01
The job
02
The team
03
The fleet
04
Better every run
Checkout errors spike after a deploy.
PagerDuty pages the on-call: checkout is failing at six times the normal rate since 14:07, two minutes after the 14:05 deploy. The coordinator reads the alert, the error graphs and the deploy, then plans five checks.
Five specialists investigate in parallel.
Logs, the deploy diff, feature flags, a reproduction and customer impact, each on the model it is best at, across Datadog, GitHub, LaunchDarkly, Stripe and Zendesk. The coordinator waits for the on-call’s OK to turn the flag off, then a sixth specialist writes the fix.
That was one of 144 sessions this week.
Engineering and research agents on one board: done, running or waiting. Brighter means better graded.
Every finished session teaches the agent something.
Each session leaves a short report. Once five are ready, a memory run verifies what they teach and updates the agent’s memory, and the next session reads it before it acts.
One

goal

in.

A

fleet

of

specialists

out.
Recursion Managed Agents runs persistent, long-horizon agents as one fleet across your repos, CI, clouds and data. Hand them a goal, not a script: fix this regression, find the fastest config, keep every dependency current. Sandboxes, credentials, subagents, memory and grading are all handled for you.
GitHub
Linear
Datadog
Databricks
Slack
100+
Works across your stack
100+ integrations across code, CI, incidents, data and docs. Agents take real actions, limited to the tools you allow.
Fri 16:00
#incidents
POST
Runs on its own, for days or weeks
Starts on a failing build, an alert, a merged pull request, a schedule or an API call. Sessions pause on dependencies and pick up where they left off.
Multi-agent by design
A coordinator plans the work and spawns specialists in parallel. Big jobs get more agents, not longer prompts.
satisfied 5/5
Every outcome graded
A separate grader checks each session against your rubric and sends it back until every criterion passes. Every finished session feeds the agent’s memory.
Know exactly how your agents are performing
A coordinator breaks down each request and sends the right checks to specialist agents with the models and apps they need. The specialists gather the evidence, and the coordinator brings it together into a recommendation.
A separate grader evaluates the result against your rubric, criterion by criterion, using the evidence gathered along the way.
Set the standard, measure every outcome, and manage agent quality at scale.
Recursion Managed Agents
· 
Sessions
Recursion Managed Agents
· 
Sessions
coordinator · 6 specialists · 1 grader
Inference coordinator
Claude
Jira
ENG-2291
Cut the ranking model’s p95 latency by 30% without losing accuracy.
plan
reading ENG-2291 and the code
Profiler
Quantization
Batching
Distillation
Load test
Accuracy guard
recommendation
Ship int8 with a 4 ms batch window: p95 −38%, accuracy −0.1.
Profiler
GPT
Datadog
not started
Quantization
Claude
GitHub
Sandbox
not started
Batching
Open weights
GitHub
Sandbox
not started
Distillation
Gemini
Google Cloud
not started
Load test
GPT
Sandbox
Grafana
not started
Accuracy guard
Claude
Google BigQuery
Sandbox
not started
Outcome grader
Claude
your rubric
waiting for a recommendation
Bottleneck found in production
evidence: 
Datadog traces, 10k requests
Change is tested and reviewed
evidence: 
PR #5120, CI green
No new hardware
evidence: 
same GPU pool, 2.3× throughput
p95 down at least 30%
evidence: 
load test at 2× peak traffic
Accuracy within 0.2 points
evidence: 
50k held-out queries, 3 seeds
satisfied 
5
/
5
ship to a 5% canary
See your entire agent fleet at a glance
See every agent at work in one place, from flaky tests and incidents to eval reruns and experiment sweeps. Know what’s done, what’s in progress, and how well each agent is performing.
Get a live view of your operations and the quality of every run.
Recursion Managed Agents
· 
Sessions
Recursion Managed Agents
· 
Sessions
144 sessions this week · 127 completed · 10 running
Incident Investigation
Flaky Test Fixer
Eval Regression Watch
Experiment Sweep
brighter = better graded
Assistants

wait

for

an

engineer.

The

backlog

doesn’t.
Chat and coding assistants
working hours
Mon
Tue
Wed
Thu
Fri
Sat
Sun
A person starts and steers every session
Recursion Managed Agents
all 168 hours
Mon
Tue
Wed
Thu
Fri
Sat
Sun
Schedules
Events
API calls
One week of AI work. Chat and coding assistants are busy through every working day, but a person starts and steers every session, so they go quiet at night and on the weekend. With Recursion Managed Agents, agents start on schedules, events and API calls and work all 168 hours of the week, many sessions at once.
Engineering work repeats
Red builds, flaky tests, dependency bumps, an eval rerun on every checkpoint, a sweep that needs watching overnight. Most of it comes back on a schedule or lands in a queue, follows the same steps each time, and there’s more of it than your team can get to.
Assistants wait for a person
Your engineers use coding assistants all day, and they ship faster for it. But every session starts with someone at the keyboard: someone has to notice the red build, start the work, check the result and push it where it belongs. When they log off, the queue keeps growing.
Recursion Managed Agents runs it on its own
Its agents start on a failing build, an alert, a new checkpoint or a schedule, run hundreds of sessions in parallel when the queue is long, and hand back pull requests and results. Nobody has to press go.
Work

that

runs

in

the

background
Each agent has one job, the tools it may use and what starts it: a failing build, an alert, a new checkpoint or a schedule. No one has to open a chat and ask. These are a few of the jobs engineering and research teams run on it; any work that keeps coming back can be one.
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
Works

across

your

engineering

stack
Connect 100+ tools across code, CI, incidents, data and docs, then choose exactly which tools each agent may call: read only, changes data, or destructive. Credentials stay in a vault, and every tool call is recorded in the session transcript.
Recursion Managed Agents
· Integrations
100+ apps · 
9
 connected · any MCP server
Engineering
9
Incidents & monitoring
8
Data & analytics
8
Docs & knowledge
9
Work & messaging
9
Support & service
8
Sales & CRM
9
Finance & ERP
9
People & HR
9
Security & legal
4
Marketing & commerce
6
GitHub
GitHub
connected
GitLab
GitLab
connect
Bitbucket
Bitbucket
connect
Jira
Jira
connected
Linear
Linear
connected
Vercel
Vercel
connect
Jenkins
Jenkins
connected
Cloudflare
Cloudflare
connect
L
LaunchDarkly
LaunchDarkly
native
GitHub
GitHub
Native integration
 · 
vaulted credential
Tools this agent can call
4
 of 
5
 on
get_pull_request
read only
list_check_runs
read only
create_branch
changes data
create_pull_request
changes data
merge_pull_request
destructive
Credentials stay in the vault. The agent sees only the tools you turn on, and every call lands in the session transcript.
Slack
GitHub
Jira
Confluence
Loom
Native integrations
Slack, GitHub, Jira, Confluence, Google Cloud Logging, Loom and LaunchDarkly are built into Recursion Managed Agents. Start an agent from a Slack message and get the result back where your team works.
Datadog
PagerDuty
Sentry
Snowflake
Databricks
100+
100+ built-in connectors
Datadog, PagerDuty, Sentry, Snowflake, Databricks and the rest of the catalog. Connect once, then turn tools on per agent.
mcp.your-company.internal
Your own MCP servers
Point an agent at any MCP server, internal or third party, and set the same per-tool permissions.
Browser

tasks,

handled

on

a

schedule
Some work only happens in a browser: vendor portals behind a login, sites with no API, forms that have to be filled in by hand. With computer use, the agent gets its own browser to sign in, search, fill in forms and download files. Put it on a schedule and it does the rounds every week on its own. Every click is saved as a screenshot you can replay.
Recursion Managed Agents
· 
Sessions
Recursion Managed Agents
· 
Sessions
RFP Sweep · scheduled run · computer use
New tab
New tab
Search or type a URL
Agent driving
Agent
Computer · every action saved with a screenshot
0
 frames
Live
RFP Sweep
session 7318
running
every Monday 07:00
computer use
Salesforce
Salesforce
Agent narration
Monday 07:00 run. Checking 6 bid portals for new RFPs that fit our fleet software. None has an API, so I’ll sign in to each one.
Runs
every Monday 07:00
Sep 21
0 new
Sep 28
1 new
now · Oct 5
running
next · Oct 12
07:00
Starts on its own
Every Monday at 07:00 it opens six bid portals and signs in with the team’s vendor login.
Finds the RFP and logs it
It searches, opens the match, downloads the bid documents and adds it to Salesforce.
Checks every portal
The same search on every site. Bids already in Salesforce are skipped.
Ready before you log on
New RFPs in Salesforce and the next run scheduled. Every click is saved as a screenshot.
Every Monday at 07:00, with no one watching, the RFP Sweep agent signs in to six government bid portals with the team's vendor login, searches for fleet telematics RFPs, downloads the bid documents and adds each match to Salesforce with a go/no-go summary. The run finds three new RFPs, skips one already tracked, checks all six portals and schedules the next run for the following Monday.
Your

agent

fleet,

in

your

pocket
Your agents keep working after you log off. Check on them from your iPhone or iPad: see every session on one board, follow a run as it happens, and open the reports and files they made. Widgets on your Home Screen and Lock Screen show what’s running at a glance.
Fine-tune

specialist

models

and

add

them

to

the

fleet
Memory makes each run better. Fine-tuning makes the model itself better. When a job runs at volume, Recursion Managed Agents turns its graded runs into environments and evals, trains a specialist with reinforcement learning, and adds it to your fleet when it beats the model the agent runs today.
1
Graded runs
12,480
 graded runs
Every session scored against your rubric
2
Environments
Refund above policy limit
Duplicate charge dispute
Order number missing
+1,237 more
Real tickets become repeatable scenarios
3
Evals
312 held-out tickets
Right resolution
Policy followed
No invented facts
Escalates when needed
Held-out checks on every criterion
4
RL training
reward
0.61
 → 
0.88
Rewarded for passing your rubric
5
In the fleet
Support Triage
Claude Opus 4.8
Support specialist v3
84% resolved · $32 per 1k tickets
Promoted when it beats the model it replaces
Its runs are graded too, and train the next version
Its runs are graded too, and train the next version
Its runs are graded too, and train the next version
Support Triage
's 
12,480
 graded runs become environments from real tickets, then evals on

312 held-out tickets
, then a reinforcement learning run that lifts reward from 
0.61
 to

0.88
. The resulting model, 
Support specialist v3
, replaces 
Claude Opus 4.8
 in the fleet, and its own graded runs train the next version.
The

specialist

always

beats

the

generalist
On the job it was trained for, the specialist resolves more tickets than frontier models, invents less and answers faster, at a fraction of the cost.
lower cost per task with fine-tuned models
5–10×
of leading US AI labs trust Labelbox Horizon's RL environments
90%+
Explore RL environments
Support Triage after fine-tuning: more tickets resolved, fewer hallucinations, faster responses and lower inference cost than frontier models
Resolution rate
Support specialist v3
84%
GPT-5.5
76%
Claude Opus 4.8
73%
Reduction in hallucinations
Support specialist v3
72%
GPT-5.5
46%
Claude Opus 4.8
41%
Cost per 1,000 support tickets
Support specialist v3
$32
GPT-5.5
$158
Claude Opus 4.8
$176
Time to first token
Support specialist v3
0.42s
GPT-5.5
1.10s
Claude Opus 4.8
1.28s
Managed

agents,

without

the

lock-in
Agent platforms from the AI labs run only their own models. Recursion Managed Agents runs any model on any job, including your own checkpoints, works across the tools your engineers already use, and turns every graded run into a better specialist.
Recursion Managed Agents
 compared with the agent platforms from the AI labs, as of 
September 2026
Built in
Partly, or you build it
Not offered
Recursion Managed Agents
Labelbox
Other managed agents
From the AI labs
Models
Built in
: 
Any model, per agent
Frontier, open-weight or your own fine-tuned models
Not offered
: 
One lab’s models
Locked to the provider
Multi-agent
Built in
: 
A team of specialists
Each with its own model, tools and access
Partly, or you build it
: 
Subagents
All on the same lab’s models
Integrations
Built in
: 
100+ integrations, built in
Per-tool permissions, credentials in a vault
Partly, or you build it
: 
Bring your own
You connect and maintain MCP servers
Grading
Built in
: 
Every run graded
A separate grader, revising until it passes
Partly, or you build it
: 
Not always built in
Often yours to build
Memory
Built in
: 
Learns automatically
Every run makes the next one better
Partly, or you build it
: 
Varies by provider
Memory stores or session history
Training
Built in
: 
Specialist models from your runs
Graded runs become evals and RL training
Partly, or you build it
: 
Separate fine-tuning, where offered
You bring the data and graders
Contact us
Built in
Partly, or you build it
Not offered
Models
Recursion Managed Agents
Built in
: 
Any model, per agent
Frontier, open-weight or your own fine-tuned models
Other managed agents
Not offered
: 
One lab’s models
Locked to the provider
Multi-agent
Recursion Managed Agents
Built in
: 
A team of specialists
Each with its own model, tools and access
Other managed agents
Partly, or you build it
: 
Subagents
All on the same lab’s models
Integrations
Recursion Managed Agents
Built in
: 
100+ integrations, built in
Per-tool permissions, credentials in a vault
Other managed agents
Partly, or you build it
: 
Bring your own
You connect and maintain MCP servers
Grading
Recursion Managed Agents
Built in
: 
Every run graded
A separate grader, revising until it passes
Other managed agents
Partly, or you build it
: 
Not always built in
Often yours to build
Memory
Recursion Managed Agents
Built in
: 
Learns automatically
Every run makes the next one better
Other managed agents
Partly, or you build it
: 
Varies by provider
Memory stores or session history
Training
Recursion Managed Agents
Built in
: 
Specialist models from your runs
Graded runs become evals and RL training
Other managed agents
Partly, or you build it
: 
Separate fine-tuning, where offered
You bring the data and graders
Contact us
Other managed agents: the leading AI labs' agent platforms, based on their public documentation as of

September 2026
.
Real

access

to

your

systems.

Never

the

keys.
Every session runs in an isolated sandbox with only the tools and credentials you grant it. Recursion Managed Agents attaches each credential to the approved call, so the model never sees it, and keeps it to the hosts you allow. Every model turn and tool call lands in an audit-ready transcript, backed by Labelbox's enterprise security and compliance program.
SOC 2 Type II
GDPR
CCPA
NIST 800-171
PCI DSS
Read about privacy & security
Inference Optimizer · session 2291
Audited
Isolated sandbox
Agent
0 credentials
Recursion

Managed Agents
checks each call
Vault
write-only
short-lived token
Datadog
Datadog
read only
query_traces
GitHub
GitHub
changes data
create_pull_request
paste.example.com
not on allowlist
Session transcript
0 tool calls
An inference-optimization agent runs in an isolated sandbox with no credentials inside. Each tool call goes through Recursion Managed Agents, which attaches a short-lived token from the vault to approved calls to Datadog (read only) and GitHub (changes data), blocks a request to a host that is not on the allowlist, and records every call in the session transcript.
Put

your

first

agent

to

work
Start with the job your engineers repeat every week: a red build, a flaky suite, an eval rerun. Connect the repos and tools it touches, describe what done looks like and pick what starts it. From then on, it gets done before anyone thinks to ask.
Contact us
Get started
Build with agents
Follow us
© Labelbox, Inc 
We enable breakthroughs
Terms of Service
Privacy Notice
Copyright Dispute Policy
