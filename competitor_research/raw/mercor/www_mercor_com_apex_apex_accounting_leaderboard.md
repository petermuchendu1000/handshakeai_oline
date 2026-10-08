# APEX-Accounting: AI Rankings for Accounting Tasks | Mercor

URL: https://www.mercor.com/apex/apex-accounting-leaderboard/
Description: APEX-Accounting benchmarks AI models on real professional accounting work. See how leading models compare on economically valuable accounting tasks.

APEX-Accounting: AI Rankings for Accounting Tasks | Mercor
Research
Enterprise
Experts
Company
Log in
Home
APEX
APEX-Accounting
Research
Enterprise
Experts
Company
The AI Productivity Index for Accounting
In partnership with
The AI Productivity Index for Accounting (APEX-Accounting) measures whether frontier AI agents can execute long-horizon, cross-application tasks in professional accounting.
Get in touch
Read research
10
Accounting worlds
160
Tasks
2,186
Criteria
58%
Unsolved tasks
61.0%
Highest score
The APEX-Accounting leaderboard
We created APEX-Accounting to evaluate agents on the real day-to-day work of accountants closing the books each month. The tasks require agents to reason over incomplete records, apply company-specific context, use multiple applications, and carry figures accurately through a close.
APEX-Accounting was built in three steps. First, accountants created 10 data-rich worlds, each a business frozen at month-end close. Second, they created challenging period-close tasks using the files from within each world, then solved them to produce the rubrics. Third, we gave agents access to execute the tasks with the software a human accountant would use.
There are 10 worlds in APEX-Accounting, comprising 160 tasks and grading rubrics. An eleventh world is open-source, along with Archipelago, our infra service for executing and evaluating agent trajectories.

Mean Score
Pass@1
Blog
Paper
Sample task
Loss analysis
Methodology
Model
Score
Opus 5.5
Max
2
 efforts
61.8
%

±
4.0
%
Opus 5.5
Max
61.8
%

±
4.0
%
Opus 5.5
Medium
59.9
%

±
3.7
%
Fable 5.1
Max
61.0
%

±
3.7
%
GPT 6 Astra
Max
57.9
%

±
3.8
%
Fable 5
Max
56.4
%

±
3.6
%
Opus 5
Max
54.5
%

±
3.9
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
70
%
80
%
View results for all models

Pass
Mean Score
Key takeaways
1
Frontier agents cannot yet reliably close the books
The best model, Claude Fable 5, meets 56.4% of grading criteria. 58% of the benchmark tasks are never fully solved by any model in any of its eight attempts.
2
Capability ≠ consistency
Models occasionally solve a task but almost never solve it on every attempt.
3
Spending more does not buy reliability
One model spending the highest dollar amount per run finishes in a statistical tie with one of the leanest models.
4
The bottleneck is accounting judgement, not retrieval and tooling
Multi-step reasoning errors account for over half of the top performing model's errors.
Cost per run
Tokens per run
Capability vs consistency
Gross headroom
APEX Accounting Score and average dollar cost per run, per model, ranked by score
Model
Score
$/run
Claude Fable 5
56.4
%
$
36.00
Muse Spark 1.1
Top quadrant
52.6
%
$
4.24
GPT-5.6 Sol
51.5
%
$
33.20
Claude Opus 4.8
48.0
%
$
15.82
GLM 5.2
Top quadrant
42.7
%
$
3.75
Grok 4.5
40.8
%
$
3.77
Kimi K2.7 Code
37.0
%
$
1.72
Gemini 3.1 Pro
32.4
%
$
8.75
Qwen3.5-397B
24.4
%
$
0.68
Top quadrant models pair a score of 
42
% or better with a run cost at or under $
5
. 
Costs are estimated from each run’s total token count using published prompt and completion prices, blended at a 90:10 input:output split. Where a provider charges a higher long-context rate and runs routinely exceed that threshold, the higher rate is used. Per-run costs are averaged within each task, then across tasks.
Costs are estimated from each run’s total token count using published prompt and completion prices, blended at a 90:10 input:output split. Where a provider charges a higher long-context rate and runs routinely exceed that threshold, the higher rate is used. Per-run costs are averaged within each task, then across tasks.
Sample task
Law firm
See more tasks 
Task prompt
Standard
Review the December client cost advance reconciliation. Reconcile the client cost advance ledger to the QBO/GL balance for client cost advances. Using the cost advance ledger methodology and provided support, verify whether hard costs that should be treated as client cost advances were capitalized and whether soft costs were expensed. Identify any discrepancies in cost classification or capitalization treatment that need to be resolved.

Round all amounts to two decimal places. Do not round intermediary values. Provide your answer to the console.
Grading criteria
Criteria
Criterion
Score
Reports the client cost advance ledger ending balance for Client Cost Advances Hard Costs (or Account 1300) as $0.00 (acceptable value is $0.00).
 — Yes
Yes
Reports the QBO GL ending balance for Client Cost Advances Hard Costs (or Account 1300) as $0.00 (acceptable value is $0.00).
 — Yes
Yes
Reports the difference between the client cost advance ledger and QBO Client Cost Advances Hard Costs (or Account 1300) as $0.00 (acceptable value is $0.00).
 — No
No
+ 
21
 more grading criteria
Environment
Project scenario
Sterling, Marsh & Associates LLP is a Philadelphia-based boutique law firm completing its December 2024 month-end close under US GAAP accrual accounting. The world focuses on law-firm-specific close workflows around Clio-based billable hours and WIP, hourly, flat-fee, and contingency revenue recognition, IOLTA trust accounting, retainer deposits and earned-fee transfers, client cost advances, realization adjustments, partner guaranteed payments and profit allocations, contract attorney accruals, and matter-level profitability.
QuickBooks
Sheets
PDFs
Docs
Code
90
 files, 
3.6 MB
apps_data
(
7
)
quickbooks
(
7
)
filesystem
(
83
)
ap_aging_2024_12_31.xlsx
10.9 KB
attorney_staff_roster.xlsx
6.7 KB
client_matter_list.xlsx
9.0 KB
client_retainer_schedule.xlsx
17.8 KB
clio_time_entries_2024.csv
1.6 MB
contract_attorney_invoices
(
21
)
engagement_letter_summary_2024.xlsx
8.7 KB
gusto_employee_earnings_summary_2024.xlsx
12.8 KB
gusto_payroll_register_2024.csv
100.1 KB
iolta_bank_statements
(
12
)
iolta_interest_log.xlsx
6.9 KB
opening_ar_collections_2024.xlsx
10.1 KB
operating_bank_statements
(
12
)
partner_compensation_schedule.xlsx
23.1 KB
qbo_ar_aging_summary_2024_12_31.xlsx
7.1 KB
qbo_balance_sheet_2024_12_31.xlsx
5.9 KB
qbo_closing_trial_balance_2024_12_31.xlsx
8.1 KB
qbo_general_ledger_detail_2024.xlsx
266.8 KB
qbo_opening_trial_balance_2024_01_01.xlsx
5.4 KB
qbo_profit_and_loss_2024.xlsx
6.4 KB
qbo_profit_and_loss_by_class_2024.xlsx
7.4 KB
qbo_reports_index.xlsx
10.8 KB
rate_card.xlsx
6.0 KB
sterling_malpractice_policy_2024.pdf
7.2 KB
workpaper_annual_budget_model_2024.xlsx
13.2 KB
workpaper_ar_aging_2024_12_31.xlsx
12.7 KB
workpaper_bad_debt_reserve_2024.xlsx
10.1 KB
workpaper_client_cost_advance_ledger_2024.xlsx
15.2 KB
workpaper_contingency_case_status_2024.xlsx
7.9 KB
workpaper_iolta_bank_reconciliation_2024_11_30.xlsx
11.5 KB
workpaper_iolta_bank_reconciliation_2024_12_31.xlsx
366.5 KB
workpaper_operating_bank_reconciliation_2024_12_31.xlsx
8.6 KB
workpaper_partner_capital_rollforward_2024.xlsx
24.1 KB
workpaper_payroll_accrual_2024_12_31.xlsx
8.1 KB
workpaper_prepaid_insurance_2024_12_31.xlsx
7.8 KB
workpaper_pto_accrual_2024_12_31.xlsx
8.7 KB
workpaper_realization_rate_analysis_2024.xlsx
12.7 KB
workpaper_trust_reconciliation_2024_12_31.xlsx
8.8 KB
workpaper_unbilled_wip_2024_12_31.xlsx
12.2 KB
workpaper_whitfield_settlement_summary.xlsx
7.8 KB
workpaper_year_end_AJEs_2024.xlsx
9.9 KB
Loss analysis
Discover where models failed on APEX-Accounting tasks.
GPT-5.6 Sol
Claude Fable 5
Muse Spark 1.1
Hover, focus, or tap a slice to inspect it
GPT-5.6 Sol
Claude Fable 5
Muse Spark 1.1
Data handling error
The agent correctly understands the source data's structure and content but selects an incorrect method to filter, join, aggregate, or otherwise process it.
Non-numeric reasoning failure
The agent applies faulty logic or inference to non-numeric information, reaching an incorrect conclusion even though the available information is sufficient.
Forgetting the information
The agent fails to carry its own correct prior reasoning, calculations, or intermediate conclusions into subsequent steps, contradicting, abandoning, or replacing them without new evidence or reconciling the discrepancy.
Goal of task
The task asks the model to create a console memo that calculates December 2024 occupancy by room type, budget variances, below-budget flags, and driver analysis.
Scoring assessment
GPT-5.6 Sol passed 5 of 19 criteria (26%). A key criterion it did not pass is criterion 1: reporting the correct standard room paid occupancy rate. Instead, GPT-5.6 Sol’s output was ~1% percentage point off.
How the agent fails
GPT-5.6 Sol correctly found the number of Standard paid room-nights in Step 6. It then should have used the gross Standard available room-nights for the full month. Instead, it subtracted out-of-order room-nights in Step 9. It used the wrong denominator. Therefore, it reported a wrong answer.
Methodology
Each model runs a month-end close inside one of 10 real businesses, with its accounts, records, and accounting software. More than 40 professionals, median 11 years' experience and half from Big Four firms, built the tasks and rubrics. Agents get a short request: no file list, no method. They must find their own evidence, apply U.S. GAAP accrual accounting, and produce an answer graded criterion by criterion. Our LM judge matches expert graders 97% of the time.
Harness
Leaderboard results use the Loop Harness, the canonical while-loop-with-tools agent architecture.
Grading
LM judge scores each rubric criterion independently as Met or Not Met, seeing the task prompt, the criterion, and the model’s final answer.
Runs
Every model is run 8 times to get Pass@1, Pass@8, and Pass^8. The canonical leaderboard metric is Mean Criteria % Passed (k=3).
Model config
Nine frontier models at highest available reasoning, called through LiteLLM with exponential backoff, and up to three attempts per request.
Cost limits
Leaderboard runs use a 5-million-token cap and 500 step limit.
Error bars / CI
All intervals are 95% task-level bootstraps over 10,000 resamples.
Dataset
160 tasks across 10 held-out worlds, with 2,186 grading criteria, and a mean of 7.5 required input files per task.
Frequently Asked Questions
What is the APEX-Accounting benchmark and how does it work?
The Mercor AI Productivity Index (APEX) is a family of benchmarks that measure how effectively AI models and agents perform economically valuable tasks. APEX-Accounting evaluates how well AI models complete realistic month-end close and bookkeeping tasks across simulated companies. It was developed in collaboration with Ramp.
Which AI model scores highest on APEX-Accounting?
Rankings can change whenever a frontier model is released. New models are evaluated on APEX-Agents, APEX-SWE, APEX-Accounting and APEX-1 when they ship.
Who writes the APEX-Accounting tasks?
Practicing professionals from leading firms that the tasks simulate, including experts from Deloitte, PwC, EY, and KPMG.
How are AI models evaluated on APEX-Accounting?
APEX-Accounting evaluates the quality of completed work. Model outputs are graded using expert-authored rubrics with an LM judge.
What do Mean Score, Pass@8, and Pass^8 measure?
Mean Score measures the average percentage of criteria that are passed for all tasks in the benchmark. It is the primary metric used to rank the APEX-Accounting leaderboard. Pass@8 measures the percentage of tasks that an agent successfully completes on at least one of eight attempts (i.e., scores 100% on the rubric). Pass^8 measures the percentage of tasks that an agent successfully completes on all eight attempts. Together, they capture models’ overall capability and end-to-end task reliability.
Can I reproduce APEX-Accounting results myself?
Yes, on the open subset. The eval harness is published on GitHub and sample tasks are on HuggingFace, so you can run the same scoring pipeline against your own model. The full task set stays private so that models can't be trained on it.
Can I license APEX-Accounting data for training?
Yes. Mercor licenses off-the-shelf datasets built by the same expert network. 50,000+ tasks across 30+ domains, with samples available the same day. 
Learn more about off-the-shelf data
.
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
