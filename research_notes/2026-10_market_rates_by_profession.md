# What the AI training market pays, by profession (October 2026)

Why this note exists: M-01 section 4 puts a rate band on every panel card. Every figure on that
page has to be traceable to something somebody else published, not to a guess. This is the record.

**Measured on 17 October 2026.** Scraped with Playwright, scrolling each listing to the bottom and
clicking every load-more control, then parsing each visible string that reads as an hourly rate.
Scripts and raw output are kept beside this note in `research_notes/rates_2026-10/`:
`joblist.mjs` (the listings), `rates.mjs` (the distributions), `classify.mjs` (the grouping), and
their output in `joblist.json`, `mercor-ticker.json` and `families.json`. Run any of them with
`node research_notes/rates_2026-10/joblist.mjs` from the repo root.

## What each site publishes

| Site | Rated roles found | What the list is |
|---|---|---|
| Alignerr (`alignerr.com/en/jobs`) | 1,237 | The only site with a complete public board. Heavily geo-cloned: one role is reposted per city, so 1,237 listings collapse to 92 distinct pay bands. |
| Handshake AI (`joinhandshake.com/ai/opportunities`) | 16 | Named professions, every rate written as a ceiling ("Up to $85/hr"), no floor. |
| Mercor (`work.mercor.com/jobs`) | 2 on the board, 7 in the ticker | The board needs an account. The public ticker rotates real specialist bands, and the site claims $112/hr as its average contracted rate. |
| Outlier (`outlier.ai`) | 0 | Publishes no rate anywhere public. |

Across all 92 distinct bands: median floor $49, median ceiling $80, median midpoint $71.

## Mercor's public ticker (verbatim)

| Role | Published rate |
|---|---|
| Experts (site-wide average contracted rate) | $112/hr |
| Clinicians | $120 to $150/hr |
| Political Expert, Elections Forecasting and Political Risk | $150 to $200/hr |
| Local Political Expert, Elections Forecasting and Political Risk | $100 to $200/hr |
| Condensed Matter Physicist (PhD) | $80 to $110/hr |
| Securities, Commodities and Financial Services Sales Agents | $70 to $110/hr |
| Compliance Officers | $70 to $110/hr |
| Spanish Tutors | $60 to $65/hr |

## Handshake AI's full board (verbatim, all 16)

| Role | Published ceiling | Bar shown |
|---|---|---|
| STEM Professor | Up to $150/hr | PhD, postdoc |
| Quantitative Finance Researcher | Up to $150/hr | Bachelor's, Master's |
| Electrical Engineering Expert | Up to $120/hr | Master's, PhD, postdoc |
| GRE/GMAT Quantitative Instructor | Up to $100/hr | Bachelor's, Master's |
| Pre-construction Manager | Up to $85/hr | Bachelor's, Master's |
| Solar Design Engineer | Up to $85/hr | Bachelor's, Master's |
| Maintenance Planner | Up to $85/hr | Bachelor's, Master's |
| Distribution Ops Analyst | Up to $85/hr | Bachelor's, Master's |
| Energy Professional | Up to $80/hr | Bachelor's, Master's |
| Renewable Energy Engineer | Up to $80/hr | Bachelor's, Master's |
| Power Systems Engineer | Up to $80/hr | Bachelor's, Master's |
| AI and Machine Learning Researcher | Up to $75/hr | Bachelor's, Master's |
| Statistical Modeling Researcher | Up to $75/hr | Bachelor's, Master's |
| Quantitative Finance Researcher (Master's) | Up to $50/hr | Bachelor's, Master's |
| STEM PhD (EU) | Up to $48/hr | PhD, postdoc |
| STEM PhD (LATAM) | Up to $30/hr | PhD, postdoc |

The same job pays $48 in the EU and $30 in Latin America, and the Master's grade of the quant
finance role pays a third of the senior grade. Handshake prices the passport and the credential.

## Alignerr, by profession, geo-clones collapsed

Distinct bands only, so one role reposted in 40 cities counts once.

| Profession | Distinct bands | Median floor | Median ceiling | Full spread |
|---|---|---|---|---|
| Software and engineering | 27 | $60 | $100 | $15 to $400 |
| Science and academia | 10 | $67.50 | $92.50 | $30 to $200 |
| Finance and accounting | 8 | $55 | $85 | $10 to $150 |
| Language, voice and transcription | 8 | $20 | $40 | $10 to $120 |
| Business, ops and marketing | 7 | $35 | $75 | $15 to $120 |
| Teaching and tutoring | 4 | $47.50 | $67.50 | $30 to $100 |
| Creative and design | 3 | $40 | $110 | $20 to $120 |
| Law | 3 | $70 | $110 | $20 to $400 |
| Trades, energy and construction | 2 | $82.50 | $82.50 | $80 to $85 |

Two things are worth knowing about this board. Most of it is language work: transcription,
transcript correction and voice evaluation, at $10 to $40 an hour, cloned across every city with a
diaspora. And the second largest group is not engineers evaluating models, it is developers paid
$20 to $100 an hour to build their own side project with an AI assistant while the session is
recorded.

## The twelve bands on M-01

| Panel | Band we publish | Taken from |
|---|---|---|
| Medicine | $120 to $150 | Mercor, Clinicians, verbatim |
| Public policy and politics | $100 to $200 | Mercor, Local Political Expert, verbatim; the senior grade is $150 to $200 |
| Physical sciences | $80 to $110 | Mercor, Condensed Matter Physicist (PhD), verbatim |
| Power and electrical engineering | $80 to $120 | Handshake, Power Systems Engineer $80 as the floor, Electrical Engineering Expert $120 as the ceiling |
| Law and compliance | $70 to $110 | Mercor, Compliance Officers, verbatim; Alignerr's legal bands median $70 to $110 |
| Finance and accounting | $60 to $110 | Mercor Securities $70 to $110, Handshake quant finance $50 and $150, Alignerr median $55 to $85 |
| Software engineering | $60 to $100 | Alignerr, median of 27 distinct bands, exactly |
| Mathematics and statistics | $60 to $100 | Handshake, Statistical Modeling Researcher $75 and GRE/GMAT Quantitative Instructor $100; Alignerr's quant bands run $60 to $120 |
| Energy and infrastructure | $60 to $85 | Handshake's six energy roles, all ceilings $80 to $85, floor set below their ceiling because they publish none |
| Academic research | $50 to $150 | Handshake, STEM PhD $48 to STEM Professor $150 |
| Teaching and assessment | $50 to $70 | Mercor Spanish Tutors $60 to $65; Alignerr's teaching bands median $47.50 to $67.50 |
| Languages and translation | $20 to $40 | Alignerr, median of 8 distinct bands, exactly |

Our median band is $62.50 to $110, against the market's $49 to $80. We sit above the middle of the
market and below its outliers, and we publish both ends of every band where Handshake publishes
only a ceiling and Outlier publishes nothing.

Two rules that follow from the scrape, and that we should hold to:

1. One rate per profession, not one rate per passport. Handshake's $48 and $30 for the same STEM
   PhD work is the practice we are competing against.
2. Both ends of the band, always. A ceiling with no floor ("Up to $85/hr") tells a specialist
   nothing about what they will actually be paid.

## What to redo later

- Mercor's full board needs an account to read. The 7 ticker bands are a sample of a much longer
  list, and they rotate, so a second scrape on a different day will find different professions.
- Every figure here is USD, because all three sites quote USD. If we post in GBP or EUR we need a
  currency decision and a policy on who carries the conversion.
- These are posted bands, which is what a marketplace advertises, not what it pays. Our own
  realised medians replace every figure on this page the moment the Open Ledger has them (C6).
