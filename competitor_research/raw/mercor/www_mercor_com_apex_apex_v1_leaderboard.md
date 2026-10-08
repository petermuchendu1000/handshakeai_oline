# LLM Leaderboard & Frontier AI Model Benchmarks: APEX-1 | Mercor

URL: https://www.mercor.com/apex/apex-v1-leaderboard/
Description: Evaluate frontier LLMs on our APEX-1 AI model benchmarks & leaderboards. Explore single-turn productivity & rankings across real-world professional tasks.

LLM Leaderboard & Frontier AI Model Benchmarks: APEX-1 | Mercor
Research
Enterprise
Experts
Company
Log in
Home
APEX
APEX-1
Research
Enterprise
Experts
Company
The AI Productivity Index
The AI Productivity Index (APEX-1) assesses whether frontier models are capable of performing economically valuable tasks across four jobs: investment banking associate, management consultant, big law associate, and primary care physician (MD)..
Get in touch
Read research
The APEX-1 leaderboard
We created APEX-1 to bridge the gap between what professionals want from AI systems and what benchmarks test for. The prompts are realistic, challenging and diverse, and are provided with source documents. Each case was created by a veteran industry expert to capture their day-to-day work.
The leaderboard is based on a hidden heldout set of 400 tasks (n=100 per job). For each task we collect responses from each model 8 times. We grade them using a Judge LM and report the mean value.
To support open research, we have open-sourced n=100 cases that are in-distribution of APEX on Hugging Face, and our eval harness.
Mean Score
Blog
Paper
Data
Code
Sample task
Model
Score
Muse Spark 1.2
xHigh
75.6
%

±
2.3
%
Muse Spark 1.3
xHigh
2
 efforts
74.0
%

±
2.3
%
Muse Spark 1.3
xHigh
74.0
%

±
2.3
%
Muse Spark 1.3
Max
73.0
%

±
2.3
%
Fable 5.1
Max
73.8
%

±
2.7
%
Muse Spark 1.1
xHigh
73.8
%

±
2.2
%
GPT 5.6 Sol
Max
 • 
Pro
73.1
%

±
2.4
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
90
%
100
%
View results for all models

Mean Score
Jobs covered in APEX-1
Big Law Associate
Drafts and reviews contracts, conducts legal research, and advises clients on regulatory and transactional matters. Collaborates with partners on litigation, mergers and acquisitions, and compliance while managing heavy workloads across cases.
Advised by 
Cass Sunstein—Harvard law professor, former White House Regulatory Administrator, and top-cited legal scholar.
Experts from 
Latham & Watkins, Skadden, Cravath.
View more
Fable 5.1
Fable 5.1
78.7
%
78.7
%
GPT 5
GPT 5
76.6
%
76.6
%
Opus 4.6
Opus 4.6
76.4
%
76.4
%
Consulting Associate
Analyzes industries, evaluates markets, and builds strategic or financial models to guide client decisions. Work often includes preparing presentations, drafting reports, and synthesizing research into actionable recommendations.
Advised by 
Dominic Barton—former McKinsey Global Managing Director and Canadian Ambassador to China.
Experts from 
McKinsey, BCG, Deloitte, Accenture, EY.
View more
GPT 5.6 Sol
GPT 5.6 Sol
80.4
%
80.4
%
GPT 6 Astra
GPT 6 Astra
78.1
%
78.1
%
GPT 6.1 Sol
GPT 6.1 Sol
77.5
%
77.5
%
General Practitioner (MD)
Diagnoses and treats a wide range of patient conditions, from acute illnesses to chronic diseases. Reviews medical histories, orders and interprets tests, prescribes treatments, and provides preventative care and ongoing patient guidance.
Advised by 
Eric Topol—Cardiologist, geneticist, and founder of the Scripps Research Translational Institute, leading voice in digital and precision medicine.
Experts from 
University of Pennsylvania, Northwestern, Cornell, Brigham & Women’s, Mount Sinai.
View more
Muse Spark 1.2
Muse Spark 1.2
76.2
%
76.2
%
Muse Spark 1.3
Muse Spark 1.3
74.5
%
74.5
%
Muse Spark 1.3
Muse Spark 1.3
74.0
%
74.0
%
Investment Banking Analyst
Builds financial models, values companies, and prepares pitch materials for potential deals. Responsibilities include conducting industry research, supporting transaction execution, and producing client-ready presentations under tight deadlines.
Experts from 
Goldman Sachs, Morgan Stanley, JPMorgan, Barclays, UBS, Bank of America, Evercore.
View more
Muse Spark 1.1
Muse Spark 1.1
75.2
%
75.2
%
Muse Spark 1.2
Muse Spark 1.2
74.5
%
74.5
%
GPT 5.6 Sol
GPT 5.6 Sol
74.4
%
74.4
%
Frequently Asked Questions
What is the APEX-1 benchmark and how does it work?
The Mercor AI Productivity Index (APEX) is a family of benchmarks that measure how effectively AI models and agents perform economically valuable tasks. APEX-1 evaluates single-turn expert knowledge work across high-value sectors, like corporate law, investment banking, management consulting, and medicine.
Which AI model scores highest on APEX-1?
Rankings can change whenever a frontier model is released. New models are evaluated on APEX-Agents, APEX-SWE, APEX-Accounting and APEX-1 when they ship.
Who writes the APEX-1 tasks?
Practicing professionals from leading firms that the tasks simulate, including attorneys from Latham & Watkins, Skadden, and Cravath; consultants from McKinsey and BCG; bankers from Goldman Sachs, Morgan Stanley, and JPMorgan; and physicians from Brigham & Women's, UPenn, and Northwestern.
How are AI models evaluated on APEX-1?
APEX-1 evaluates the quality of completed work. Model outputs are graded using expert-authored rubrics with an LM judge.
What do Mean Score and Pass@1 measure?
Mean Score measures the average percentage of criteria that are passed for all tasks in the benchmark. It is the primary metric used to rank the APEX-1 leaderboard. Pass@1 measures the percentage of tasks that an agent successfully completes on a single attempt (i.e., scores 100% on the rubric). Together, they capture models’ overall capability and end-to-end task reliability.
Can I reproduce APEX results myself?
Yes, on the open subset. The eval harness is published on GitHub and sample tasks are on HuggingFace, so you can run the same scoring pipeline against your own model. The full task set stays private so that models can't be trained on it.
Can I license APEX data for training?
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
