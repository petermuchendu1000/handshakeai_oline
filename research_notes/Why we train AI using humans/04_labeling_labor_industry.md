# The Global Human Data / Annotation Labor Industry Behind AI

Notes prepared 2026-10-07. Evidence labels: Known / Strongly supported / Plausible / Uncertain / Speculative. "Dark secret" claims also carry L1 to L6. Items marked "[prior knowledge, URL not re-fetched]" are well-known primary sources I cite from memory. Verify the exact wording before quoting. Several revenue figures come from estimators (Sacra, The Information via secondary outlets) and are not audited. Treat them as estimates.

## 1. Market players, scale and the shift to expert data (2024-2026)

### Takeaway
The industry has split in two. One tier is low-cost generalist labeling run through BPOs and crowd platforms (Sama, CloudFactory, iMerit, Appen, TELUS, Remotasks, Toloka). The other is a fast-growing expert-data tier (Surge, Mercor, Handshake AI, Turing, Invisible, Outlier) that pays PhDs and professionals $40-140/hr and has gross run-rates in the billions. Revenue is heavily concentrated in a few frontier labs, which gives those clients strong control over the vendors. (Strongly supported)

### Cited Findings
- **Scale AI / Meta.** Meta took a 49% non-voting stake for about $14.3B, implying a valuation of about $29B. The deal closed around June 13, 2025, and CEO Alexandr Wang moved to Meta. Reuters and The Information first reported $14.8B. (Known) — [Yahoo/The Information](https://finance.yahoo.com/news/meta-pay-nearly-15-billion-171801208.html); [UPI](https://www.upi.com/Top_News/US/2025/07/16/Scale-AI-lays-off-14-staffs-after-Meta-took-stake/4661752702358/)
- **Scale layoffs, July 2025.** Scale cut 14% of staff (about 200 employees) and ended work with 500 contractors. Interim CEO Jason Droege said Scale "ramped up our GenAI capacity too quickly." OpenAI and Google reportedly wound down their Scale work after the Meta deal. (Known) — [UPI](https://www.upi.com/Top_News/US/2025/07/16/Scale-AI-lays-off-14-staffs-after-Meta-took-stake/4661752702358/); [Tom's Hardware](https://www.tomshardware.com/tech-industry/artificial-intelligence/scale-ai-lays-off-200-employees-one-month-after-metas-usd14-billion-investment-says-it-scaled-up-too-quickly)
- **Scale revenue.** Estimated at about $870M in 2024. A VC blog reports 2026 guidance of about $1B. Neither figure is audited or company-disclosed. (Uncertain) — [ValueAddVC](https://valueaddvc.com/blog/how-does-scale-ai-make-money-data-labeling-rlhf-and-the-meta-14-3b-stake)
- **Mercor.** Mercor started as an AI hiring platform and pivoted to expert data after the Meta-Scale deal.
  - Annualized gross revenue was about $2B in June 2026, up from about $760M at the end of 2025 (Sacra estimate).
  - H1 2026 gross revenue was reportedly $614M (The Information, via secondary outlets).
  - Contractors receive 60-70% of top-line revenue.
  - 91% of revenue came from foundation-model labs such as OpenAI and Anthropic.
  - Series C closed in October 2025: $350M at a $10B valuation. Talks in July 2026 for a raise at $20B had not been confirmed closed as of about October 1, 2026.
  - (Strongly supported for the direction; Uncertain for the exact numbers.) — [Sacra](https://sacra.com/c/mercor/); [ValueAddVC](https://valueaddvc.com/blog/how-does-mercor-make-money-2b-arr-20b-valuation-and-the-expert-data-marketplace-explained); [BigGo summary of The Information](https://finance.biggo.com/news/865c23cb-3e0d-4c21-aa0d-6bf2a7fc8d1a)
- **Surge AI.** About $1.2B revenue in 2024 with about 110 employees and, reportedly, no outside capital. Late-2025 run-rate is estimated at about $1.4B. Valuation reports conflict: some cite a reported Forbes estimate of about $24B, others say there was no priced round. (Uncertain) — [Contrary Research](https://research.contrary.com/company/surge-ai); [HeroHunt (industry blog)](https://www.herohunt.ai/blog/mercor-vs-surge-vs-scale-ai-2026-buyer-guide/)
- **Handshake AI.** About $1.1B annualized gross revenue in April 2026, up 349% from about $245M in April 2025. Net revenue is about $450M after contractor payouts (Sacra estimate). (Uncertain) — [Sacra](https://sacra.com/research/handshake-revenue-growth-valuation)
- **Turing.** About $300M revenue in 2024 and a $2.2B valuation. I found no 2025-26 figures. (Uncertain) — [Sacra](https://sacra.com/research/handshake-vs-mercor/)
- **Invisible Technologies.** About $134M revenue in 2024, up from $60M in 2023. It raised $100M in September 2025 at a valuation above $2B. (Strongly supported for the raise) — [Sacra](https://sacra.com/research/invisible-revenue-growth-valuation)
- **Posted expert pay on Handshake AI** (job-board rates, not realized earnings; Known as postings):
  - Finance tutor: $40-70/hr
  - USC grad-student program: $50-100/hr
  - Chemistry PhD (February 2026): $75-100/hr
  - Math PhD: $85-110/hr for 5-20 hrs/week
  - Medicine experts (2025): $110-140/hr
  - Sources — [Built In](https://builtin.com/job/handshake-phd-freelance-remote/3671811); [Reach Capital job board](https://jobs.reachcapital.com/companies/joinhandshake-com/jobs/56438292-medicine-domain-expert-ai-research-contract); [USC Viterbi](https://viterbicareers.usc.edu/?p=25171)

### Inferences
- The take rates matter. Contractors get 60-70% of gross at Mercor, and net revenue is about 40% of gross at Handshake. This shows these firms are labor-brokerage businesses valued like AI companies. Calling them "data" or "AI infrastructure" firms rather than staffing agencies may help support their valuations. (Plausible)
- The move to expert data is consistent with RLHF and evaluation needing judgments that generalist crowdworkers cannot provide. It is also consistent with labs wanting proprietary, hard-to-copy data. These explanations do not exclude each other. (Plausible)
- Customer concentration (91% from frontier labs) makes vendors fragile. The Scale contract loss after the Meta deal, and the Sama layoffs in section 2, show that one client decision can wipe out thousands of jobs. (Strongly supported)

### Gaps
- I found no current audited figures for Appen, TELUS Digital (formerly TELUS International), Sama, CloudFactory, iMerit, Toloka or Prolific in this pass. Appen and TELUS are listed companies, and their annual reports should be pulled.
- The total global headcount of data workers is unknown. Estimates range widely, and I did not verify a credible global figure this session.

## 2. Wages and conditions by country

### Takeaway
Pay ranges from about $1-2/hr for Kenyan text-labeling (2022) to $18-32/hr for US Google raters and $75-140/hr for US PhD and medical experts. The documented harms recur across vendors and countries: payment delays or withholding, rejected work going unpaid, abrupt market exits, and pay gaps between direct and third-party contractors doing the same work. (Strongly supported)

### Cited Findings
- **Kenya, OpenAI and Sama (2021-22 work, reported January 18, 2023 by TIME's Billy Perrigo).**
  - Labelers took home about $1.32-2/hr labeling text describing child sexual abuse, bestiality, murder, suicide, torture and incest, to build ChatGPT's toxicity filter.
  - The contracts were reportedly three contracts worth about $200,000.
  - Sama ended the work early.
  - Sama said workers earned $1.46-3.74/hr after tax. OpenAI said Sama was responsible for pay and mental-health provision.
  - (Known; the work is older, 2021-22.) — [TIME](https://time.com/6247678/openai-chatgpt-kenya-workers/) [prior knowledge, URL not re-fetched]; [BHRRC summary](https://www.business-humanrights.org/en/latest-news/openai-and-sama-hired-underpaid-workers-in-kenia-to-filter-toxic-content-for-chatgpt)
  - Unverified detail: a widely repeated claim that OpenAI paid Sama $12.50/hr per worker could not be confirmed this session. Treat it as unverified.
- **Philippines (Washington Post, Rebecca Tan and Regine Cabato, August 28, 2023).**
  - About 2M Filipinos do crowdwork, per informal government estimates.
  - At least 10,000 worked on Scale's Remotasks.
  - Scale paid "extremely low rates, routinely delayed or withheld payments," with few channels for recourse. This was based on worker interviews, internal messages and payment records.
  - Dominic Ligot called these workplaces "digital sweatshops."
  - (Strongly supported; older, 2023.) — [Stars and Stripes syndication](https://www.stripes.com/theaters/asia_pacific/2023-08-29/ai-boom-overseas-workers-11208813.html); [ACM News](https://cacmb4.acm.org/news/275841-behind-the-ai-boom-an-army-of-overseas-workers-in-digital-sweatshops)
- **Kenya, Remotasks exit (March 2024).**
  - Remotasks shut its Kenyan operations with very short notice.
  - Workers reported unpaid hours and no way to seek redress. Remotasks said all work "in line with our community guidelines was paid out."
  - One worker said his pay fell from about $10/hr to about $2 for three hours as the platform grew crowded.
  - (Strongly supported) — [CBS 60 Minutes](https://www.cbsnews.com/news/ai-work-kenya-exploitation-60-minutes/); [Martijn Arets interview with the DLA](https://www.martijnarets.com/en/blog-en/data-labelers-association-speaks-up-for-invisible-workers-ultimately-its-about-respect-and-human-decency/); [Privacy International](https://privacyinternational.org/explainer/5357/humans-ai-loop-data-labelers-behind-some-most-powerful-llms-training-datasets)
- **Kenya, Sama 2026.** In April 2026, Sama announced 1,108 Nairobi layoffs after Meta ended a major contract. Techish calls it the largest round at the hub to date. (Strongly supported, though only Kenyan tech press was checked.) — [Techish](https://tech-ish.com/2026/04/16/sama-nairobi-1108-layoffs-meta-contract/); [WeeTracker](https://weetracker.com/2026/04/16/sama-layoffs-meta-contract-termination-kenya/)
- **Colombia, Ghana and Kenya (Equidem 2025 survey of 76 workers).**
  - 60 independent incidents of psychological harm, including PTSD, panic attacks and substance dependence.
  - Forced unpaid overtime, no fixed salary, and withheld payments.
  - The sample is small and drawn from an NGO survey.
  - (Strongly supported as testimony) — [Privacy International / Equidem summary](https://privacyinternational.org/explainer/5357/humans-ai-loop-data-labelers-behind-some-most-powerful-llms-training-datasets)
- **United States, GlobalLogic and Google raters (Wired, September 2025).**
  - More than 200 raters working on Gemini and AI Overviews were cut in August 2025, some of them amid unionization efforts.
  - Raters hired directly by GlobalLogic reportedly got $28-32/hr. Third-party subcontractors got $18-22/hr for the same work.
  - At least two NLRB retaliation complaints were filed.
  - Internal documents reportedly showed raters' work was being used to train an automated rater.
  - Google said the workers are employed by GlobalLogic, not Alphabet.
  - (Strongly supported) — [Android Police](https://www.androidpolice.com/hundreds-human-gemini-training-contractors-laid-off/); [HR Grapevine](https://www.hrgrapevine.com/us/content/article/2025-09-17-ai-workers-claim-sudden-google-linked-cuts); [Business Standard](https://www.business-standard.com/technology/tech-news/google-ai-raters-laid-off-globallogic-hitachi-jobs-125091600593_1.html)

### Inferences
- Pay roughly follows how hard the expertise is to replace and the local labor market, not the value the work adds to the model. The same RLHF task can pay 50x more depending on the worker's credential and location. (Plausible)
- The Google rater case suggests the "human-in-the-loop" is partly a transitional input used to train its own automation. That makes the jobs structurally temporary. (Plausible, L3; it rests on reported internal documents.)

### Gaps
- I found no verified 2024-26 pay data for Venezuela, India (annotation BPOs), Uganda or Colombia beyond the Equidem survey. Older academic work, such as Posada on Venezuelan workers on Appen/Hive, exists but was not re-fetched.
- I could not verify Remotasks exits from Nigeria and Pakistan in this pass. They were reported in 2024 but not confirmed here.
- I could not obtain the original Wired article, so the pay figures come from secondary outlets.

## 3. Content moderation trauma (Kenya, Meta/Sama)

### Takeaway
Psychiatric harm to Kenyan Facebook moderators is clinically documented in court filings. Kenyan courts have held that Meta can be sued in Kenya. A merits judgment reported in 2026 is not yet verified. (Known for the diagnoses and jurisdiction rulings; Uncertain for the merits outcome.)

### Cited Findings
- **Motaung v Meta & Sama** was filed in 2022 by Daniel Motaung, a South African ex-moderator dismissed after attempting to organize.
- **The 2023 interim rulings.** The Employment and Labour Relations Court (ELRC) found Meta to be the "primary and principal employer" and Sama "merely an agent." It also granted an interim injunction against the redundancies.
- **September 2024.** The Court of Appeal dismissed Meta's jurisdiction appeals as "devoid of merit," so both cases could go to trial in Kenya: Motaung's, and that of about 185 moderators made redundant and allegedly blacklisted when Sama's contract ended in 2023, with Majorel also named. (Known) — [Foxglove](https://www.foxglove.org.uk/2024/09/23/facebook-content-moderators-kenya-meta-appeal/); [BHRRC](https://www.business-humanrights.org/en/latest-news/court-of-appeal-rules-meta-can-be-sued-in-kenyan-courts-over-layoffs-of-content-moderators/); [conflictoflaws.net 2026](https://conflictoflaws.net/2026/jurisdiction-over-meta-inc-in-kenyan-courts-three-ongoing-lawsuits/)
- **December 2024 diagnoses.**
  - Dr. Ian Kanyanya, head of mental health services at Kenyatta National Hospital, filed assessments on December 4, 2024.
  - Of 144 moderators assessed, more than 140 were diagnosed with PTSD, with generalized anxiety disorder (GAD) and major depressive disorder (MDD) also found. One outlet reports 81% had severe PTSD.
  - They had worked 8-10 hour days viewing murder, self-harm and child sexual abuse material.
  - Meta declined to comment, citing the litigation, and pointed to blurring and greyscale tools. Sama did not respond.
  - (Known as filed evidence. The sample self-selected from the litigants.) — [CNN via ABC17](https://abc17news.com/money/cnn-business-consumer/2024/12/22/facebook-inflicted-lifelong-trauma-on-kenyan-content-moderators-campaigners-say-as-more-than-140-are-diagnosed-with-ptsd/); [Kenyans.co.ke](https://www.kenyans.co.ke/news/107572-over-140-kenyan-facebook-moderators-diagnosed-severe-ptsd)
- **The 2026 merits outcome.**
  - Justice Nduma Nderi was due to rule on February 12, 2026. The ruling was adjourned "on notice." (Known) — [BHRRC](https://www.business-humanrights.org/en/latest-news/kenya-court-postpones-ruling-in-two-cases-against-meta-brought-by-former-content-moderators-delaying-trial-2/)
  - One outlet reports a later judgment finding the redundancy of 187 moderators unlawful and discriminatory, with compensation ordered. This is uncorroborated and in promotional language. (Uncertain) — [Streamlinefeed](https://streamlinefeed.co.ke/news/kenya-court-rules-for-facebook-moderators-in-landmark-meta-suit)
  - Techish, in April 2026, described the case as still active. — [Techish](https://tech-ish.com/2026/04/16/sama-nairobi-1108-layoffs-meta-contract/)
- **The OpenAI-Sama text work** (CSAM and violence descriptions): see section 2 (TIME, 2023).

### Inferences
- Meta's main defence was jurisdiction, arguing it was a foreign company with no Kenyan base. This shows how the outsourcing structure works to keep liability away from the client. That function is documented in the pleadings (L1), whatever the motive.

### Gaps
- I could not access the text of any 2026 merits judgment, and Kenya Law was not checked. The outcome needs verification.

## 4. Worker organizing and legal or regulatory action

### Takeaway
Organizing is growing: African unions and associations, US rater union drives, and a wave of US misclassification suits. Federal enforcement has retreated (the DOL closed its Scale probe in May 2025), so private litigation is now the main accountability channel in the US. (Strongly supported)

### Cited Findings
- **US DOL probe of Scale AI.** The Wage and Hour Division investigated Scale under the Fair Labor Standards Act for misclassification and overtime, along with its HR partners Upwork and HireArt. It issued a subpoena that was never enforced. The probe was closed by May 9, 2025, with a letter from enforcement director Michael Eastwood saying no further action would be taken. No reason was given. Scale implied that Biden-era regulators misunderstood its model. (Known) — [TechCrunch](https://techcrunch.com/2025/05/09/the-department-of-labor-just-dropped-its-investigation-into-scale-ai); [Inc.](https://www.inc.com/sam-blum/labor-department-scraps-investigation-into-scale-ai-its-subpoena-wont-be-enforced/91166962)
- **Private suits against Scale and Outlier.** A December 10, 2024 suit alleges wage theft and misclassification. A separate PAGA suit was filed in California. (Known) — [TechCrunch](https://techcrunch.com/2025/05/09/the-department-of-labor-just-dropped-its-investigation-into-scale-ai)
- **Surge AI (Surge Labs).** A May 20, 2025 class action by Clarkson Law Firm in San Francisco Superior Court alleges misclassification of Data Annotators, unpaid training, and pay docked under near-impossible task timers. (Known as allegations) — [Complaint PDF](https://clarksonlawfirm.com/wp-content/uploads/2025/05/2025.05.20-Surge-Labs.pdf); [Inc.](https://www.inc.com/sam-blum/surge-ai-sued-over-unpaid-wages-the-latest-legal-blow-to-ai-data-labeling-startups/91191340)
- **Mercor.**
  - An April 21, 2026 putative class action in Austin, Texas alleges AI-interview screening, automated monitoring and misclassification. It is tied to a March 2026 data-exposure incident described as complete HR files.
  - Bloomberg Law reports at least five misclassification suits by AI trainers pending in California and one in Texas, naming Handshake AI Solutions, Mercor.io and others.
  - Plaintiffs argue that the companies' own algorithmic monitoring proves the workers lack the autonomy contractor status requires.
  - (Known as filings; no merits rulings found.) — [Hall Attorneys](https://www.hallattorneys.com/news/mercor-class-action); [Bloomberg Law](https://news.bloomberglaw.com/daily-labor-report/ai-data-trainers-suits-open-new-misclassification-fight-frontier)
- **Kenya.** The Data Labelers Association campaigns for fair pay, mental-health support and training. (Known) — [Martijn Arets](https://www.martijnarets.com/en/blog-en/data-labelers-association-speaks-up-for-invisible-workers-ultimately-its-about-respect-and-human-decency/)
- **The African Content Moderators Union** was formed in Nairobi on May 1, 2023. (Known) [prior knowledge, URL not re-fetched; TIME reported it May 2023]
- **GlobalLogic raters.** The Alphabet Workers Union-CWA was involved in organizing GlobalLogic raters, and NLRB retaliation complaints followed the 2025 cuts. (Strongly supported) — [Outlook Business](https://www.outlookbusiness.com/corporate/googles-ai-moderators-fired-for-demanding-better-pay-trying-to-unionise)

### Inferences
- Plaintiffs' central argument is that the algorithmic management these firms use for quality control is itself evidence of employment. This sets up a structural tension: firms want tight control over quality but weak legal ties to workers. (Plausible)

### Gaps
- I found no merits rulings in any US misclassification case as of October 2026.
- I could not verify a reported San Francisco Office of Labor Standards Enforcement (OLSE) probe of Scale opened in September 2025. It was reported only in a blog — [breakingeven.online](https://breakingeven.online/blog/scale-ai-outlier-meta-what-happened).

## 5. Academic work

### Takeaway
The academic literature agrees that AI depends on a large, deliberately backgrounded workforce. Researchers disagree on whether this is transitional ("the last mile") or structural. (Strongly supported)

### Cited Findings
- Mary L. Gray and Siddharth Suri, *Ghost Work* (Houghton Mifflin Harcourt, 2019). They describe the "paradox of automation's last mile": each automation advance creates new human tasks. (Known) [prior knowledge, URL not re-fetched]
- Kate Crawford, *Atlas of AI* (Yale University Press, 2021). Labor chapter on the hidden workforce and "Potemkin AI." (Known) [prior knowledge]
- Adrienne Williams, Milagros Miceli and Timnit Gebru, "The Exploited Labor Behind Artificial Intelligence," *Noema*, October 13, 2022 — https://www.noemamag.com/the-exploited-labor-behind-artificial-intelligence/ (Known) [prior knowledge, URL not re-fetched]
- Josh Dzieza, "AI Is a Lot of Work," The Verge / New York Magazine, June 20, 2023 — https://www.theverge.com/features/23764584/ai-artificial-intelligence-data-notation-labor-scale-surge-remotasks-openai-chatbots. He describes Remotasks workers in Kenya not knowing their client, and the secrecy and instructions around the work. (Known) [prior knowledge, URL not re-fetched]
- **Fairwork Cloudwork Report 2025** (Oxford Internet Institute / WZB):
  - 16 platforms were rated on fair pay, conditions, contracts, management and representation, out of 10.
  - Three scored 8, two scored 7, one each scored 5, 4 and 3.
  - Nine scored 2 or below. For three, no evidence was found that they met any point.
  - Remotasks reportedly scored 2/10, per a secondary summary.
  - (Known for the distribution; Uncertain for the Remotasks score.) — [Fairwork 2025 PDF](https://fair.work/wp-content/uploads/sites/17/2025/05/Fairwork-Cloudwork-Report-2025-FINAL.pdf); [Fairwork Scale/Remotasks page](https://fair.work/en/ratings/platforms/cloudwork-scale-remotasks)
- **Brookings** on reimagining data and AI labor in the Global South. (Known exists) — [Brookings](https://www.brookings.edu/articles/reimagining-the-future-of-data-and-ai-labor-in-the-global-south/)

| Question | Position A | Position B | Evidence | Uncertainty |
|---|---|---|---|---|
| Is human data work transitional? | Gray & Suri: the "last mile" keeps moving, so human work persists structurally | Industry: synthetic data and AI raters will replace humans (GlobalLogic raters training an auto-rater) | Expert-data revenues grew 3-10x in 2025-26 while generalist work was cut | High; the composition of the work shifts rather than disappearing |
| Is the pay exploitative? | TIME, WaPo, Fairwork: below living-wage standards, unpaid rejections | Sama and commentators: above local averages (Gigazine claimed 53% above the Kenyan living wage) | Fairwork scores of 2 or below for 9 of 16 platforms | Local-comparison baselines are contested |

### Gaps
- Partnership on AI's "Responsible Sourcing of Data Enrichment Services" guidance (2021) was not re-fetched.
- DAIR's Data Workers' Inquiry (Miceli et al., 2024) outputs were not re-fetched.

## 6. Surveillance, algorithmic management, opacity and NDAs

### Takeaway
Documented practices include timers, pay docked for slowness, automated scoring and AI-interview screening, rejection without pay, client anonymity and location secrecy. Most of the evidence comes from litigation and investigative journalism rather than systematic studies. (Strongly supported)

### Cited Findings
- **Surge.** The complaint alleges "near-impossible" task time limits, with pay docked when they are exceeded. (Known as allegation) — [Clarkson complaint](https://clarksonlawfirm.com/wp-content/uploads/2025/05/2025.05.20-Surge-Labs.pdf)
- **Mercor.** The complaint alleges AI interviews, automated scoring and continuous monitoring. (Known as allegation) — [Hall Attorneys](https://www.hallattorneys.com/news/mercor-class-action)
- **Remotasks.** Work could be rejected for one mis-annotated image or for taking too long, and then nothing was paid for hours worked. (Strongly supported as worker testimony) — [Martijn Arets](https://www.martijnarets.com/en/blog-en/data-labelers-association-speaks-up-for-invisible-workers-ultimately-its-about-respect-and-human-decency/)
- **Opacity about clients.** Workers often do not know the end client; Remotasks is a Scale brand that hid the link. (Strongly supported) — Dzieza, The Verge 2023 [prior knowledge]; WaPo 2023 above
- **Builder.ai.** A former Bangalore engineer reportedly said staff were told to "never mention our location." (Uncertain; secondary sourcing) — [TechSpot](https://www.techspot.com/news/108173-builderai-collapses-after-revelation-ai-hundreds-engineers.html)

### Gaps
- I found no systematic study of keystroke or screen monitoring on annotation platforms this session. The claim is plausible but not documented here.
- No NDA texts were obtained.

## 7. "Fauxtomation" and hidden humans: documented vs disputed

### Takeaway
At least one case is criminally charged (Nate, L1). Builder.ai is documented as an insolvency with alleged misrepresentation, though the "it was all humans" framing is overstated (L2/L3). Amazon Just Walk Out is disputed, with heavy human review reported and denied (L3/L4). Firms selling "AI" products clearly gain when human labor is invisible, through valuations and investor narratives. Incentive alone does not prove deception in each case.

### Cited Findings
- **Nate (L1, Known).** SDNY/DOJ charged ex-CEO Albert Saniger in April 2025 with securities fraud and wire fraud.
  - Prosecutors say the app's automation rate was "effectively zero percent," with purchases completed by hundreds of contractors at a Philippine call center. Fortune also mentions Romania.
  - He raised over $40-50M (sources differ). Assets were sold in January 2023.
  - The Information had reported the human use in 2022.
  - These are charges, not a conviction; no outcome was found. — [TechCrunch](https://techcrunch.com/2025/04/10/fintech-founder-charged-with-fraud-after-ai-shopping-app-found-to-be-powered-by-humans-in-the-philippines/); [Fortune](https://fortune.com/2025/04/11/albert-saniger-nate-shopping-app-fraud-ai-justice-department/)
- **Builder.ai (L2 for financial misstatement; L3 for "the AI was humans").**
  - It entered insolvency in May 2025 after creditor Viola Credit seized about $37M.
  - Audits reportedly showed 2024 revenue of about $55M against $220M projected.
  - Bloomberg reported alleged round-tripping with VerSe (2021-24), which VerSe denies.
  - SDNY subpoena and SEC inquiry were reported.
  - Claims that "Natasha" was a front end for about 700 Indian engineers are widespread in secondary outlets. The neutral reading is that the company's AI was a coordination layer over human developers, and that it overstated automation. It was never a pure "human-only" operation. — [TechSpot](https://www.techspot.com/news/108173-builderai-collapses-after-revelation-ai-hundreds-engineers.html); [DevOps.com](https://devops.com/this-bankrupt-ai-startup-was-more-artificial-than-intelligent/)
- **Amazon Just Walk Out (L3/L4, disputed).**
  - The Information (April 2024) reported about 1,000 workers in India reviewing transactions.
  - Reporter Theo Wayt was cited for about 700 manual reviews per 1,000 sales in 2022, against an internal target of 50. This is single-source.
  - Amazon called the claims "misleading and inaccurate." It said the India team mainly trains the model and validates "a small minority" of visits.
  - Amazon was simultaneously removing Just Walk Out from Fresh stores.
  - (Disputed) — [Business Insider NL](https://businessinsider.nl/amazons-just-walk-out-technology-relies-on-hundreds-of-workers-in-india-watching-you-shop/); [HR Grapevine](https://www.hrgrapevine.com/us/content/article/2024-04-03-amazons-ai-powered-cashier-less-stores-relied-on-1000-remote-contractors)
- **Presto drive-thru and Kiwibot.** Not re-verified this session. Prior reporting: Presto disclosed in a 2023 SEC filing that over 70% of orders needed human agent intervention; Kiwibot robots were remotely piloted from Colombia (2019 reporting). (Strongly supported) [prior knowledge, URLs not re-fetched; verify against the SEC 10-K and the original reporting]

### Inferences
- **The incentive to stay invisible is structural (L2).** Revenue multiples for "AI" firms far exceed those for BPO or staffing firms. Mercor and Handshake pass 60-70% of gross to contractors, yet trade on AI-style valuations. Clients such as Meta and Google route work through intermediaries (Sama, GlobalLogic), which shifts employer liability: Meta litigated jurisdiction, and Google said the workers are "employed by GlobalLogic." (L1 for the structure; L3 for the motive being concealment rather than ordinary cost and flexibility.)
- **The opposite reading.** Human review used for training and edge cases (Amazon's account) is normal ML practice, and outsourcing is standard globally. To tell the readings apart you would need human-intervention rates over time. Investors and regulators can obtain these (as with Presto's SEC disclosure), but the public cannot.

### Gaps
- I could not confirm whether Builder.ai executives have been charged as of October 2026.
- I could not confirm whether Saniger has been tried or convicted.
- I found no 2025-26 follow-up on Just Walk Out intervention rates.
