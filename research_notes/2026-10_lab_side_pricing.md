# What AI labs pay, and what the vendors keep

Researched 18 Oct 2026. The companion to `2026-10_market_rates_by_profession.md`, which measured what
practitioners charge. This measures the other half of the spread: what labs pay vendors, and what
the vendors keep after paying practitioners. Without both halves a rate on a card is a guess.

Sources are named per figure. Basis is marked: **stated** (the company or a filing), **reported**
(press), **estimate** (a third party's modelling). No figure here is ours.

## 1. The decisive number: gross margin in this business is about 30%

| Vendor | Gross margin | Basis |
| ------ | ------------ | ----- |
| Mercor | **27% (2025)** | reported, The Information via BigGo Finance |
| Handshake AI | **about 30%** on AI data | estimate, Sacra. Separately: about $300M net on about $1B gross, The Information via Dealroom |
| micro1 | 30% to 40% retained ($150M to $200M net on $500M gross) | reported, TechCrunch, 20 Aug 2026 |
| Appen | **40.3% (FY25)**, crowd expenses 59.7% of revenue | **stated, ASX filing**, 25 Feb 2026 |
| Scale AI | 50%+ | estimate, Sacra (lower bound, and Scale is weighted to commodity work) |
| Invisible | about 11% EBITDA on $134M revenue | estimate, Sacra, 2024 |
| Prolific | 42.8% platform fee (corporate) | stated |

Mercor, Handshake and micro1 all pay **60% to 70% of top line to the experts** (TechCrunch,
22 Sep 2026; Dealroom summarising The Information, Jun 2026).

The one audited number in the table is Appen's 40.3%, and Appen is commodity work. The two closest
comparables to us, Mercor and Handshake, run at **27% and about 30%**. The expert marketplace is a
thirty-point-margin business wearing a marketplace costume, because the expert captures the value.

## 2. What a lab pays per hour and per task

| Figure | Source | Basis |
| ------ | ------ | ----- |
| OpenAI (Project Mercury) paid suppliers **$150/hr** for finance modelling | Fortune citing Bloomberg, 21 Oct 2025 | reported |
| Mercor average contracted rate **$109/hr** (what the expert gets) | Mercor, 11 Oct 2026 | stated |
| Outlier: **up to $1,350 per task, tasks typically take 6 to 7 hours** (about $190 to $225 an hour) | Outlier, 11 Oct 2026 | stated |
| RL task: **$200 to $2,000 each**; about $20,000 for a rare very hard one | Epoch AI, 12 Jan 2026, from 18 interviews | reported |
| **Exclusive deals cost 4 to 5 times the non-exclusive price** | Epoch AI, two founders independently | reported |
| Website replica ("UI gym") about $20,000; Slack-grade clone about $300,000 | SemiAnalysis, 6 Jan 2026; Epoch AI | reported |
| RL contracts six to seven figures per quarter | Epoch AI | reported |
| Domain-expert annotation $1.50 to $8.00+ per task | NextWealth, 17 Apr 2026 | estimate |
| Expert ratings $50+; Socratic dialogues up to $300 | The Verge, 20 Jun 2023 | reported |
| OpenAI paid Sama **$12.50/hr** for harmful-content labelling | TIME, 2021 | stated |

Per-task pricing at expert level is already the market norm, not an innovation: Outlier publishes a
per-task price with a stated expected duration, which is exactly the structure of a unit price with
a derived hourly figure.

## 3. What practitioners are actually being offered, measured

`aitraining.jobs/ai-training-pay-report`, refreshed 17 Oct 2026: **2,447 distinct advertised rates
across 26 platforms**, from live job feeds, duplicates removed, "up to" maximums excluded. Range is
the 25th percentile of advertised ranges to the 90th-percentile ceiling.

| Work | Median | Range |
| ---- | ------ | ----- |
| Research studies and surveys | $100 | $100 |
| **Law, medicine and finance** | **$70** | $50 to $150 |
| Coding and software evaluation | $65 | $60 to $120 |
| Maths and STEM | $65 | $40 to $150 |
| Multilingual and localisation | $65 | $35 to $100 |
| AI evaluation and rating (RLHF) | $60 | $30 to $120 |
| Writing and content | $55 | $40 to $120 |
| Red teaming and AI safety | $55 | $45 to $120 |
| Agentic tasks and RL environments | $50 | $35 to $90 |
| Data annotation and labelling | $30 | $18 to $120 |

By platform: Handshake AI median $90 ($55 to $150), Mercor $75 ($55 to $150), AfterQuery $75,
Babel Audio $105, Mindrift $100.

## 4. Our catalogue against that market

`apps/web/content/panel-rates.json` was anchored to competitor listings, which is the right market.
The defect is narrower and worse: five fields took their floor from **Mercor's public ticker**, which
rotates its top bands as marketing. One advertised band became our published floor. The measured
dataset excludes "up to" maximums for exactly this reason, and our own scrape agrees with it: across
the 92 distinct bands in `2026-10_market_rates_by_profession.md` the median floor is $49 and the
median ceiling $80, against a measured category median of $70 for law, medicine and finance.

Set the bands against what the wider market actually offers:

| Field | Was | Measured anchor | Now | Changed |
| ----- | --- | --------------- | --- | ------- |
| Medicine | $120 to $150 | law, medicine, finance: median $70, ceiling $150 | **$70 to $150** | floor |
| Public policy | $100 to $200 | nothing measured reaches $200; nearest medians $55 and $70 | **$60 to $150** | floor and ceiling |
| Physical sciences | $80 to $110 | maths and STEM: median $65 | **$65 to $110** | floor |
| Power and electrical | $80 to $120 | maths and STEM: median $65 | **$65 to $120** | floor |
| Academic research | $100 to $150 | maths and STEM: median $65 | **$65 to $150** | floor |
| Law and compliance | $70 to $110 | median $70 | unchanged | at the median already |
| Finance and accounting | $60 to $110 | median $70 | unchanged | below the median |
| Software engineering | $60 to $100 | coding: median $65 | unchanged | below the median |
| Mathematics | $60 to $100 | maths and STEM: median $65 | unchanged | below the median |
| Energy and infrastructure | $60 to $85 | agentic and RL: median $50 | unchanged | above the floor it needs |
| Teaching | $50 to $70 | writing and content: median $55 | unchanged | at the median |
| Languages | $20 to $40 | multilingual: median $65 | unchanged | below the median |

Seven fields were already at or under the measured market and are untouched. The five that moved
were the ones anchored to a single advertised band. Role bands follow the documented step (core at
0.8 of the field band, support at 0.55), so 61 role cards change with them.

The structural point stands whatever the numbers: we publish a **floor** where Handshake and
Alignerr publish a **ceiling**. A published floor is a written option on our own labour cost,
repeated 127 times, and it is only safe while it sits at or below what the market advertises.

## 5. The arithmetic that decides the model

Take the market as measured. A medicine brief, three hours of expert time.

- Expert pay at the measured median ($70/hr): **$210**. At our published floor ($120/hr): **$360**.
- At the industry's 30% gross margin, the lab is billed about **$300** in the first case and about
  **$514** in the second.
- Our cost stack on top of expert pay: peer review (C10) at roughly 25% of effort, a rejection
  allowance, paid qualification amortised (C1), and the float between paying weekly and collecting
  on net-45.

At a 30% gross margin there are about thirty points to fund all of that. C10 alone, a qualified peer
reviewing every unit and a second reading every challenge, costs on the order of 25 points of
practitioner cost. It does not fit as a cost line.

**So C10 cannot be a cost. It has to be revenue.** Labs buy agreement rates and gold-set accuracy
(this is the C16 Referee Standard pitch). Review is the product we sell them, billed as its own
line, not an overhead we absorb out of thirty points.

And the largest untouched lever in the whole dataset: **exclusivity is worth 4 to 5 times the
non-exclusive price** (Epoch AI). Nothing in our model prices it.

## 6. What this changes

1. Re-anchor `panel-rates.json` to this market, not to consultancy rates. The premium floors come
   down or the cards stop publishing a floor.
2. Plan on 30% gross, not 35% to 40%. That is what the two closest comparables actually earn.
3. Price the review to the lab. C10 is the product, not the overhead.
4. Price exclusivity. It is the only 4x in the data.
5. Per-task pricing with a stated expected duration is the market norm at expert level (Outlier),
   so moving to unit pay is standard practice rather than an experiment.

## Sources

- [What AI labs pay for human data, aitraining.jobs](https://aitraining.jobs/research/what-ai-labs-pay-for-human-data)
- [The State of AI Training Pay 2026, aitraining.jobs](https://aitraining.jobs/ai-training-pay-report)
- [An FAQ on reinforcement learning environments, Epoch AI](https://epoch.ai/gradient-updates/state-of-rl-envs)
- [Mercor business breakdown, Contrary Research](https://research.contrary.com/company/mercor)
- [Surge AI business breakdown, Contrary Research](https://research.contrary.com/company/surge-ai)
- [Mercor vs Surge vs Scale AI 2026 buyer guide, HeroHunt](https://www.herohunt.ai/blog/mercor-vs-surge-vs-scale-ai-2026-buyer-guide/)
- [Top 10 data annotators for AI labs, HeroHunt](https://www.herohunt.ai/blog/top-10-data-annotators-for-ai-labs-2026-benchmark/)
- [Data labeling market 2026, Pebblous](https://blog.pebblous.ai/report/expert-data-labor-market-2026/en/)
- [How much do complex RL tasks really cost, Analytics India Magazine](https://analyticsindiamag.com/ai-news-updates/complex-reinforcement-learning-tasks-can-cost-up-to-20000-each-epochai-report)
