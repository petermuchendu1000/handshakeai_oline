# Training Data: Sources, Copyright, Consent, Privacy, Provenance and Ownership (status as of 2026-10-07)

Method note: about 16 searches and fetches. Facts verified in this session (2026 developments) are marked [verified-2026]. Older facts come from the researcher's background knowledge (cutoff June 2026). They are cited to the primary source URL the researcher believes is correct, and they are marked [background]. The report writer should spot-check the [background] URLs before quoting exact figures. Evidence labels used throughout: Known / Strongly supported / Plausible / Uncertain / Speculative. "Dark secret" levels (L1 to L6) are given where relevant.

---

## Q1. Where does training data come from? (the ecosystem by source type)

### Takeaway
Frontier models are built on a stack of sources. At the bottom is the open-web crawl (Common Crawl and its derivatives). Above it are high-value "dense" corpora, including books (often taken from pirate shadow libraries), code, transcripts and forums. These are increasingly topped up with licensed data (news, Reddit, Stack Overflow, stock images), user interaction data (chats) and synthetic data. Court discovery between 2023 and 2026 established that several major developers obtained books from pirate libraries (Known, L1).

### Cited Findings
**Web crawl**
- Common Crawl is a nonprofit archive of web crawls going back to 2007. Mozilla Foundation's Feb 2024 report "Training Data for the Price of a Sandwich" (Stefan Baack) found that at least 64% of 47 LLMs published 2019-2023 used at least one filtered version of Common Crawl. Known [background] — [Mozilla Foundation](https://foundation.mozilla.org/en/research/library/generative-ai-training-data/common-crawl/)
- GPT-3 (Brown et al. 2020) assigned about 60% of its training-mix weight to filtered Common Crawl. The rest went to WebText2, Books1, Books2 and Wikipedia. "Books1/Books2" were never fully described. Known [background] — [arXiv 2005.14165](https://arxiv.org/abs/2005.14165)

**Books and shadow libraries**
- Books3 contained about 196,640 pirated books, mostly drawn from the Bibliotik tracker, and was distributed in The Pile (EleutherAI). Alex Reisner of The Atlantic identified the titles in Aug-Sept 2023. Known [background] — [The Atlantic](https://www.theatlantic.com/technology/archive/2023/08/books3-ai-meta-llama-pirated-books/675063/)
- Bartz v. Anthropic (N.D. Cal. No. 3:24-cv-05417-WHA): Judge Alsup's June 23, 2025 order found that Anthropic downloaded Books3 (about 196K books), at least 5 million books from LibGen and at least 2 million from the Pirate Library Mirror (PiLiMi). Separately, it bought millions of print books, stripped their bindings and scanned them. Known, L1 [background] — [Order on fair use, CourtListener](https://www.courtlistener.com/docket/69058235/bartz-v-anthropic-pbc/)
- Kadrey v. Meta (N.D. Cal. No. 3:23-cv-03417-VC): discovery showed that Meta torrented LibGen and Anna's Archive / Z-Library material. Internal messages show staff raising legal and ethical concerns, and escalation reportedly reached Mark Zuckerberg ("MZ"). Known, L1 for the torrenting and the internal messages [background]. The exact terabyte figures that circulate in the press (e.g. "81.7 TB") are Plausible but not verified here — [CourtListener docket](https://www.courtlistener.com/docket/67569326/kadrey-v-meta-platforms-inc/)
- Nvidia (Nazemian v. Nvidia, N.D. Cal.): a Jan 2026 amended complaint alleges that an Nvidia data-strategy team member contacted Anna's Archive about high-speed access to about 500 TB. It alleges Anna's Archive warned that the material was illegally obtained, and that management gave "the green light" within a week. Anna's Archive says it "never dealt with Nvidia directly". Nvidia argues that contact is not infringement and that training is fair use. These are allegations only (L2-L3), not findings. [verified-2026] — [MediaNama](https://www.medianama.com/2026/01/223-nvidia-high-speed-access-pirated-books-annas-archive); [Gigazine](https://www.gigazine.net/gsc_news/en/20260120-nvidia-annas-archive)

**Code**
- BigCode's The Stack (2022, about 3 TB; v2 2024, built on Software Heritage) was limited to permissively licensed code and offered an "Am I in The Stack?" opt-out. It is a counter-model to GitHub Copilot, which trained on public GitHub repositories regardless of license. Known [background] — [arXiv 2211.15533](https://arxiv.org/abs/2211.15533)
- Doe v. GitHub (N.D. Cal. 4:22-cv-06823): most claims were dismissed in 2023-2024, including the DMCA 1202(b) claim because of the "identicality" requirement. An interlocutory appeal to the 9th Circuit was pending. Current 2026 status was not verified. Strongly supported [background] — [CourtListener](https://www.courtlistener.com/docket/65669506/doe-1-v-github-inc/)

**YouTube transcripts**
- In July 2024, Proof News (with Wired) reported that "YouTube Subtitles" (part of EleutherAI's The Pile) contained transcripts from 173,536 videos across more than 48,000 channels. It reported use by Apple, Nvidia, Anthropic and Salesforce, which would breach YouTube's terms as described by creators. Strongly supported [background] — [Proof News](https://www.proofnews.org/apple-nvidia-anthropic-used-thousands-of-swiped-youtube-videos-to-train-ai/)
- NYT (April 2024) reported that OpenAI transcribed more than 1 million hours of YouTube with Whisper for GPT-4, and that Google also used YouTube transcripts. This is investigative journalism and Plausible-to-Strongly supported [background] — [NYT](https://www.nytimes.com/2024/04/06/technology/tech-giants-harvest-data-artificial-intelligence.html)

**Licensing deals (forums and news)** [background; deal values are mostly press reports, not filings]
- Reddit-Google, Feb 2024: about $60M per year (Reuters; Reddit's S-1 disclosed about $203M in total data-licensing contracts). Reddit-OpenAI, May 2024. Reddit sued Anthropic (June 2025, California state court) for scraping without a licence. Strongly supported — [Reuters](https://www.reuters.com/technology/reddit-ai-content-licensing-deal-with-google-sources-say-2024-02-22/)
- Stack Overflow-OpenAI partnership, May 2024. Some users protested by deleting or defacing posts and were suspended. Known — [Stack Overflow press](https://stackoverflow.co/company/press/archive/openai-partnership)
- AP-OpenAI (July 2023, archive back to 1985). Axel Springer-OpenAI (Dec 2023; reported "tens of millions of euros" per year). FT-OpenAI (April 2024). News Corp-OpenAI (May 2024; reported more than $250M over 5 years, per WSJ). The values are Plausible (press-reported) — [AP](https://www.ap.org/media-center/press-releases/2023/ap-open-ai-agree-to-share-select-news-content-and-technology-in-new-collaboration/); [WSJ News Corp](https://www.wsj.com/business/media/openai-news-corp-strike-deal-23f186ba)

**Images**
- LAION-5B (2022) contains 5.85B image-text links scraped from Common Crawl. The Stanford Internet Observatory (David Thiel, Dec 20, 2023) identified 3,226 suspected CSAM entries, of which 1,008 were externally validated. LAION took the dataset down and released "Re-LAION-5B" in Aug 2024 with 2,236 links removed. Known [background] — [Stanford SIO report](https://purl.stanford.edu/kh752sm9123); [LAION Re-LAION](https://laion.ai/blog/relaion-5b/)

**User chats**
- Anthropic changed its consumer terms (announced Aug 28, 2025) so that Claude Free/Pro/Max chats are used for training unless users opt out, with 5-year retention for those who allow it. Known [background] — [Anthropic](https://www.anthropic.com/news/updates-to-our-consumer-terms)
- OpenAI trains on consumer ChatGPT chats by default, with an opt-out. Business, Enterprise and API data are excluded by default. Known [background] — [OpenAI help](https://help.openai.com/en/articles/5722486-how-your-data-is-used-to-improve-model-performance)
- Suno says its V6 model was trained partly on its own users' creations (Sept 2026, in response to a new label suit). [verified-2026] — [aivortex tracker](https://www.aivortex.io/legal/ai-case-law/suno-udio-music-ai/) (secondary)

### Inferences
- The shift from "scrape everything" (2018-2022) to "license some, scrape the rest, and harvest your own users" (2023-2026) follows legal risk and the closing of the web (see Q5). It does not follow a change in principle. Plausible.
- Licensing deals cluster around plaintiffs and potential plaintiffs, such as News Corp and the FT, and around platforms that can block crawlers. Unorganised individual creators get nothing. This suggests the deals buy litigation peace and access more than they pay for "value". Plausible (L3).

### Gaps
- No frontier lab publishes a full, auditable training-data manifest. The EU template summaries (Q3) are coarse. Exact source proportions for GPT-4/5, Claude or Gemini are unknown.
- No verified figure was found for Meta's total torrented volume beyond press reports.

---

## Q2. Key rulings and litigation status (US, UK, EU), as of Oct 2026

### Takeaway
US law is split. Two N.D. Cal. trial judges (Alsup, Chhabria, June 2025) held that LLM training on books is fair use or likely fair use. Alsup carved out the acquisition of pirate libraries. The first appellate ruling (3rd Cir., Thomson Reuters v. Ross, Sept 29-30, 2026) rejected fair use for a non-generative competitor. In Europe, a Munich court held that memorisation is reproduction (GEMA v OpenAI, Nov 2025; GEMA v Suno, July 2026). The UK High Court held that Stable Diffusion's weights are not an "infringing copy" (Getty, Nov 2025; on appeal). The decisive US generative-AI question (NYT v. OpenAI) is briefed but undecided.

### Cited Findings
**Bartz v. Anthropic (N.D. Cal.)**
- June 23, 2025 (Alsup J.): training LLMs on books was "exceedingly transformative" and fair use. Buying and scanning print books was fair use. Downloading and keeping pirated copies for a "central library" was not, and that issue was sent to trial. Known [background] — [CourtListener docket](https://www.courtlistener.com/docket/69058235/bartz-v-anthropic-pbc/)
- The settlement is $1.5B for about 500,000 works, roughly $3,000 per work. Anthropic agreed to destroy the pirated files, and the settlement releases past conduct only, not output claims. Preliminary approval came on Sept 25, 2025. Known [background]
- Final approval was granted July 20, 2026, by Judge Araceli Martínez-Olguín (the case was apparently reassigned after Alsup; the writer should verify). All 53 objections were overruled. Fees were cut from the requested $187.5M (12.5%) to about $101.56M, and service awards from $50K to $15K each. Claims deadline: March 30, 2026. The two appeals concern only the fee award. The escrow balance was about $1.075B (Sept 2, 2026 status report). The final $450M installment is due by Sept 25, 2027 or 30 days after an Anthropic "qualifying funding event". Payments are expected no earlier than end of 2026. Known [verified-2026] — [Authors Alliance](https://www.authorsalliance.org/2026/07/21/bartz-v-anthropic-settlement-receives-final-approval/); [Authors Guild](https://authorsguild.org/news/court-grants-final-approval-anthropic-copyright-settlement/); [Status report Dkt 688 PDF](https://blog.taaonline.net/wp-content/uploads/2026/09/2026-09-02-BartzAnthropicStatus-Report-dckt-688_0.pdf)

**Kadrey v. Meta (N.D. Cal.)**
- June 25, 2025 (Chhabria J.): summary judgment for Meta, but only because these 13 authors "made the wrong arguments" and offered no evidence of market harm. The opinion says that in "most cases" training on copyrighted works without permission would be unlawful because of "market dilution", meaning floods of competing AI-generated works. Known [background] — [CourtListener](https://www.courtlistener.com/docket/67569326/kadrey-v-meta-platforms-inc/)
- 2026: Chhabria allowed a Fourth Amended Complaint adding contributory infringement over torrenting (seeding or distribution) in March 2026, while rebuking plaintiffs' counsel (Boies Schiller) for delay. Meta now asserts fair use against the distribution claim. Schedule: expert discovery closes Nov 20, 2026; plaintiffs' opening summary-judgment brief is due Dec 11, 2026; hearing on Feb 25, 2027. Related cases include Entrepreneur Media v. Meta (25-cv-9579). [verified-2026, single legal-blog source] — [ChatGPT Is Eating the World](https://chatgptiseatingtheworld.com/2026/03/27/kadrey-v-meta-gets-scheduling-order-summary-judgment-motion-hearing-for-distribution-claim-wont-be-heard-until-feb-25-2027/); [amendment ruling](https://chatgptiseatingtheworld.com/2026/03/25/judge-chhabria-grants-kadreys-request-to-file-4th-amended-complaint-to-add-contributory-infringement-claim-related-to-torrenting-but-judge-strongly-rebukes-kadreys-lawyers-for-pattern-of-blam/)

**Thomson Reuters v. Ross Intelligence**
- D. Del., Feb 11, 2025 (Bibas J., sitting by designation): Westlaw headnotes are copyrightable, and Ross's use to train a non-generative legal search tool was not fair use. Factors 1 and 4 favoured TR. Known [background] — [CourtListener](https://www.courtlistener.com/docket/16950535/thomson-reuters-enterprise-centre-gmbh-v-ross-intelligence-inc/)
- 3rd Cir. affirmed on Sept 29, 2026 (opinion released Sept 30, initially under seal). This is the **first federal appellate ruling on fair use in AI training**. Panel: Restrepo, Montgomery-Reeves (author) and Bove. The use was "highly commercial and only minimally transformative". There was harm to Westlaw's market and to a "developing market for licensing headnotes as AI-training data". The court rejected Ross's intermediate-copying argument under Google v. Oracle and Sega because those cases turn on *necessity* ("ease is not necessity"). Critics (Authors Alliance) say it guts the merger doctrine and non-expressive-use fair use. Commentators stress the ruling is narrow because Ross was not generative. Known [verified-2026] — [Ballard Spahr](https://www.ballardspahr.com/insights/alerts-and-articles/2026/10/third-circuit-addresses-fair-use-in-ai-training-but-leaves-generative-ai-questions-unresolved); [Patently-O](https://patentlyo.com/patent/2026/10/ease-is-not-necessity-third-circuit-affirms-no-fair-use-in-thomson-reuters-v-ross.html); [Authors Alliance critique](https://www.authorsalliance.org/2026/10/02/third-circuit-affirms-in-thomson-reuters-v-ross-the-court-gets-merger-wrong-and-does-a-disservice-to-fair-use/); [AAP](https://publishers.org/news/association-of-american-publishers-welcomes-the-third-circuit-decision-in-favor-of-plaintiff-in-thomson-reuters-v-ross-intelligence/)

**NYT v. OpenAI and Microsoft (S.D.N.Y. 1:23-cv-11195; MDL 25-md-03143, Stein J.)**
- Filed Dec 27, 2023. The motion to dismiss was largely denied (April 2025), and the case was consolidated into an MDL with the Authors Guild and Daily News suits. Known [background]
- Preservation: on May 13, 2025, Magistrate Judge Ona Wang ordered OpenAI to preserve and segregate output logs, including deleted ChatGPT chats. OpenAI publicly called this a privacy overreach. The ongoing preservation obligation was later narrowed or ended in autumn 2025 (Plausible; exact date not verified here). In January 2026, Stein affirmed Wang's order compelling production of **20 million de-identified ChatGPT logs**. [2026 point verified via secondary tracker] — [Axios](https://www.axios.com/2026/09/08/nyt-openai-microsoft-copyright-lawsuit); [ailawsuittracker](https://ailawsuittracker.com/cases/new-york-times-v-openai/)
- Cross-motions for summary judgment were filed Sept 4, 2026. OpenAI seeks rulings that training is fair use, plus rulings on Browse and the DMCA claims. The Times argues "copied at scale to build commercial substitutes". The publishers' redacted brief (Sept 17) quotes internal documents. Oppositions are due Oct 23, 2026. The DOJ filed a statement of interest supporting OpenAI's fair-use position (reported as a first in AI copyright cases; advocacy, not binding). **No ruling and no trial date** as of early Oct 2026. [verified-2026, secondary] — [Axios](https://www.axios.com/2026/09/08/nyt-openai-microsoft-copyright-lawsuit)

**Getty Images v. Stability AI (UK High Court)**
- [2025] EWHC 2863 (Ch), Joanna Smith J., Nov 4, 2025. Getty dropped its primary training and output claims during trial because the training happened outside the UK. On secondary infringement, a model can in principle be an "article", but the Stable Diffusion weights "never contained or stored" infringing copies, so they are not an "infringing copy". Trade-mark findings were "extremely limited" (watermarks in early versions). Permission to appeal was granted Dec 17, 2025; the Court of Appeal outcome was not verified. Training-stage and output infringement remain undecided in the UK. Known [verified-2026] — [Bird & Bird](https://cm.twobirds.com/en/insights/2025/uk/stability-ai-defeats-getty-images-copyright-claims-in-first-of-its-kind-dispute-before-the-high-cour); [AIPPI](https://www.aippi.org/news/getty-images-v-stability-ai-uk-high-court-finds-no-secondary-copyright-infringement-in-landmark-genai-ruling/)

**GEMA v. OpenAI (LG München I, 42 O 14139/24, Nov 11, 2025)**
- Memorisation of lyrics in model weights counts as reproduction (§16 UrhG), and outputs are making available to the public (§19a). The TDM exception (§44b, implementing EU DSM Art. 4) covered building the corpus but not memorisation in the model. OpenAI, not the user, is responsible. The court ordered an injunction (including against storage on German infrastructure), disclosure and damages. Personality-right claims were dismissed. The ruling is not final; an appeal to OLG München or a CJEU referral is possible. Strongly supported (secondary commentary; full text not read) — [Osborne Clarke](https://www.osborneclarke.com/insights/gema-vs-openai-ai-memorisation-reproduction-relevant-copyright-law-and-tdm-exception-does); [Norton Rose Fulbright](https://www.nortonrosefulbright.com/en-fr/knowledge/publications/656613b2/germany-delivers-landmark-copyright-ruling-against-openai-what-it-means-for-ai-and-ip)
- Note that this conflicts with Getty (UK): Munich treats memorised weights as containing copies, while London found no stored copies on the facts. The two cases involved different technology (lyrics in an LLM vs. images in a diffusion model) and different evidence.
- The same court (Munich I) ruled on July 31, 2026 that Suno infringed GEMA-repertoire songs. Suno is weighing an appeal. [verified-2026, secondary] — [aivortex](https://www.aivortex.io/legal/ai-case-law/suno-udio-music-ai/)
- The CJEU has a pending referral on AI and copyright (Like Company v. Google, C-250/25, from Hungary). The UK government cited "continuing EU court consideration". Plausible [background] — [Linklaters](https://www.linklaters.com/en/insights/blogs/digilinks/2026/march/hurry-up-and-wait-uk-government-still-non-committal-on-ai-copyright-reforms)

**Disney/Universal (and WBD) v. Midjourney (C.D. Cal.)**
- Filed June 11, 2025; Warner Bros. Discovery filed separately in Sept 2025. Court-ordered mediation ended **without settlement on Aug 31, 2026**. Per a tracker: non-expert discovery closed Sept 21, expert discovery closes Nov 9, and the motion cutoff is Nov 23, 2026. [verified-2026, secondary trackers] — [rinzara tracker](https://rinzara.com/articles/ai-copyright-lawsuit-tracker-2026)
- Andersen v. Stability AI (N.D. Cal.; artists v. Stability, Midjourney, DeviantArt, Runway) was reportedly set for trial in Sept 2026. No outcome verified (Gap).

**Music labels v. Suno and Udio**
- UMG-Udio settled with a licensing deal on Oct 29-30, 2025. WMG-Udio and WMG-Suno followed in Nov 2025; Suno's deal included the Songkick acquisition, with terms undisclosed. Sony has not settled with Udio. The court denied expansion, keeping the case at 333 works, so Sony filed a second suit on July 20, 2026 over 30,117 recordings. UMG and Sony are still suing Suno and filed a second suit over V6 in Sept 2026. Round Hill Music sued Suno in Aug 2026 (claims of more than $1B, "not interested in settling"). A right-of-publicity class action (incl. Jason Isbell) was filed in Massachusetts in Sept 2026. Suno raised another $400M (June 2026). [verified-2026, mostly secondary trackers] — [TechCrunch](https://techcrunch.com/2026/06/03/still-facing-copyright-lawsuits-ai-music-generator-suno-raises-another-400m/); [aivortex](https://www.aivortex.io/legal/ai-case-law/suno-udio-music-ai/)

**US Copyright Office, Part 3 report (Generative AI Training), pre-publication May 9, 2025**
- Fair use is fact-specific. Some training, such as research or non-substitutive uses, is likely fair. Making commercial use of vast troves of expressive works to generate content that competes with them in existing markets, especially where the works were obtained illegally, "goes beyond established fair use boundaries". The report endorsed "market dilution" as a cognizable harm, and it favoured voluntary and collective licensing over compulsory licensing for now. The Register, Shira Perlmutter, was dismissed on May 10, 2025, the next day, and litigation over her removal followed. Known [background] — [USCO Part 3 PDF](https://www.copyright.gov/ai/Copyright-and-Artificial-Intelligence-Part-3-Generative-AI-Training-Report-Pre-Publication-Version.pdf)

**EU AI Act**
- Art. 53(1)(c) requires a copyright-compliance policy, including respecting Art. 4(3) DSM-Directive opt-outs. Art. 53(1)(d) requires a "sufficiently detailed summary" of training content using the AI Office template (published July 24, 2025). GPAI obligations have applied since Aug 2, 2025. The Commission's enforcement powers start Aug 2, 2026 for new models; models on the market before Aug 2, 2025 have until Aug 2, 2027. Strongly supported [partly verified] — [medialaws.eu](https://www.medialaws.eu/eu-ai-obligations-for-gpai-providers-compliance-enforcement-deadlines-2025-2027/); [EC Signatory Taskforce](https://digital-strategy.ec.europa.eu/en/pages/signatory-taskforce-gpai-code-practice)
- The GPAI Code of Practice (published July 10, 2025) has Transparency, Copyright, and Safety & Security chapters. Signing gives a presumption of conformity (Art. 53(4)). Signatories include OpenAI, Anthropic, Google, Microsoft, Mistral and Amazon. xAI signed only the Safety chapter. **Meta publicly refused.** Strongly supported [background; current signatory list not verified] — [K&L/King & Spalding](https://www.kslaw.com/news-and-insights/no-stop-the-clock-for-the-eu-ai-act-and-a-belated-general-purpose-ai-code-of-practice-what-does-this-mean-to-you)

**Japan, Copyright Act Art. 30-4 (2018 amendment)**
- This permits exploitation of works "not for enjoying the thoughts or sentiments expressed", including data analysis or training, for any purpose including commercial, unless it "unreasonably prejudices the interests of the copyright owner". The Agency for Cultural Affairs' "General Understanding on AI and Copyright" (March 2024) says the exception does not cover training aimed at outputting a specific creator's expression, and it does not cover deliberately ignoring technical access restrictions. Known [background] — [Agency for Cultural Affairs PDF](https://www.bunka.go.jp/english/policy/copyright/pdf/94055801_01.pdf)

**UK TDM consultation**
- The Dec 2024 consultation preferred a commercial TDM exception with a rightsholder opt-out. It drew more than 11,500 responses and fierce creative-sector opposition (e.g. the "Make It Fair" campaign and Lords amendments to the Data (Use and Access) Bill). The **March 18, 2026 report** under ss.135-136 of the Data (Use and Access) Act 2025 says the opt-out is "no longer the government's preferred way forward". It sets no replacement option and no legislative timetable. Further evidence-gathering is planned, along with a summer 2026 consultation on digital replicas and personality rights. Copyright for computer-generated works is likely to be removed, but that decision is deferred. Known [verified-2026] — [Osborne Clarke](https://www.osborneclarke.com/insights/opted-out-uk-government-moves-away-preferred-position-ai-and-copyright-following-report); [Reed Smith](https://www.reedsmith.com/articles/uk-copyright-and-ai-report-the-opt-out-is-dead-but-what-comes-next/); [Linklaters](https://www.linklaters.com/en/insights/blogs/digilinks/2026/march/hurry-up-and-wait-uk-government-still-non-committal-on-ai-copyright-reforms)

| Question | Position A | Position B | Evidence | Uncertainty |
|---|---|---|---|---|
| Is training on copyrighted text fair use (US)? | Yes, highly transformative (Alsup in Bartz; OpenAI; DOJ statement of interest) | Not when it produces market substitutes or dilution (Chhabria dicta; USCO Part 3; 3rd Cir. Ross for non-generative competitors) | Bartz June 2025; Kadrey June 2025; Ross 3rd Cir. Sept 2026 | High: no appellate ruling on *generative* LLMs; NYT SJ pending |
| Do model weights "contain" works? | No, they are statistical parameters (Getty UK: no stored copies; Nvidia's "statistical correlations") | Yes, when memorised (GEMA Munich; Carlini extraction research) | Getty [2025] EWHC 2863; GEMA 42 O 14139/24 | Fact-specific: depends on the degree of memorisation per work |
| Does acquisition method matter if the use is fair? | No, fair use looks at use (some scholars, Meta) | Yes, piracy is separately actionable (Alsup) | Bartz $1.5B settlement driven by piracy exposure | Kadrey distribution claim pending (Feb 2027) |

### Inferences
- The $1.5B Bartz settlement priced legal risk for *acquisition* (statutory damages up to $150K per work times about 500K works makes exposure in the tens of billions). It did not price the value of training. The financial lesson for the industry was "buy and scan, don't pirate", not "license". Strongly supported inference.
- Ross gives rightsholders an appellate foothold, especially the "developing licensing market" theory. That theory is circular: the more deals are signed, the stronger factor 4 becomes for plaintiffs. This gives incumbents with licensing budgets a regulatory moat. Plausible (L3).

### Gaps
- The Getty Court of Appeal outcome; the Andersen trial outcome; any ruling on Suno's US summary-judgment motion (reportedly filed March 2026); the status of OpenAI's appeal of GEMA; the Doe v. GitHub 9th Cir. outcome; the current Code of Practice signatory list; any AI Office enforcement after Aug 2026. None were verified.

---

## Q3. Privacy: personal data in training sets

### Takeaway
European data-protection regulators have fined and constrained AI developers, but they have mostly allowed training on public data under "legitimate interest" with an opt-out. US enforcement has relied on FTC "algorithmic disgorgement" in narrow cases. Technical research shows that models can memorise and regurgitate personal data, so "the model only learns patterns" is not fully true (Known).

### Cited Findings
- **Italian Garante v. OpenAI**: €15M fine (Dec 20, 2024) for processing without an adequate legal basis, transparency failures, lack of age verification and failure to notify a March 2023 breach. It also ordered a 6-month public information campaign. OpenAI said it would appeal. The Garante had earlier imposed a temporary ChatGPT ban (March-April 2023). Known [background] — [Garante press release](https://www.garanteprivacy.it/home/docweb/-/docweb-display/docweb/10085432). The appeal outcome was not verified (Gap).
- **Clearview AI** (scraped billions of face images): fines of €20M each from Italy, France (CNIL) and Greece (2022), and €30.5M from the Dutch AP (Sept 2024). The UK ICO's £7.55M fine was overturned by the First-tier Tribunal in 2023 on jurisdiction, and the Upper Tribunal later reversed that in the ICO's favour (2025; Plausible). In the US, the BIPA settlement (2024-25) gave the class an equity-style stake. Strongly supported [background] — [Dutch AP](https://www.autoriteitpersoonsgegevens.nl/en/current/dutch-supervisory-authority-imposes-a-fine-on-clearview-because-of-illegal-data-collection-for-facial-recognition)
- **Meta EU training (2025)**: Meta resumed training on public posts of adult EU Facebook and Instagram users from May 27, 2025, with an opt-out. The Irish DPC reviewed its safeguards. On May 23, 2025, OLG Köln refused Verbraucherzentrale NRW's interim injunction, finding a legitimate aim, no less-intrusive alternative and, provisionally, no GDPR or DMA breach. noyb sent a cease-and-desist and threatened an EU-wide class action. The Hamburg DPA started an Art. 66 urgency procedure. Known [verified] — [The Local](https://www.thelocal.de/20250524/german-court-says-meta-can-use-user-data-to-train-ai); [GovInfoSecurity](https://www.govinfosecurity.com/meta-begins-ai-training-using-eu-personal-data-a-28493)
- **LinkedIn**: in Sept 2024 it began using member data for gen-AI training by default, before updating its privacy policy, and excluded the EU/EEA/UK/Switzerland. It extended training to EU/UK data with an opt-out from Nov 3, 2025. Strongly supported [background] — [LinkedIn blog](https://www.linkedin.com/blog/member/trust-and-safety/updates-to-our-terms-of-service-2025)
- **X/Grok**: a default-on setting to use posts for Grok training appeared in July 2024. The Irish DPC took High Court proceedings (Aug 2024), and X agreed to suspend processing of EU data collected May 7 to Aug 1, 2024. The DPC opened a formal inquiry in April 2025. Known [background] — [Irish DPC](https://www.dataprotection.ie/en/news-media/press-releases/data-protection-commission-announces-conclusion-proceedings-relating-x)
- **Children (FTC)**: in WW/Kurbo (2022) the FTC required deletion of algorithms built on children's data. In Amazon Alexa (2023) Amazon paid $25M under COPPA for retaining children's voice recordings, partly to improve algorithms. Everalbum (2021) is the first "algorithmic disgorgement" order, for face-recognition models trained on users' photos without consent. Known [background] — [FTC Alexa](https://www.ftc.gov/news-events/news/press-releases/2023/05/ftc-doj-charge-amazon-violating-childrens-privacy-law-keeping-kids-alexa-voice-recordings-forever); [FTC Everalbum](https://www.ftc.gov/legal-library/browse/cases-proceedings/192-3172-everalbum-inc-matter)
- **Medical data**: the UK ICO found in July 2017 that the Royal Free NHS Trust failed to comply with the Data Protection Act when it gave DeepMind about 1.6M patient records for the Streams app. Google/Ascension "Project Nightingale" (WSJ, Nov 2019) involved data on up to about 50M patients under a HIPAA business-associate arrangement. That was legal under HIPAA but done without patient knowledge. Known [background] — [ICO Royal Free](https://ico.org.uk/about-the-ico/media-centre/news-and-blogs/2017/07/royal-free-google-deepmind-trial-failed-to-comply-with-data-protection-law/); [WSJ](https://www.wsj.com/articles/google-s-secret-project-nightingale-gathers-personal-health-data-on-millions-of-americans-11573496790)
- **Biometric datasets**: Microsoft quietly removed MS-Celeb-1M (about 10M images of about 100K people) in June 2019 after FT and Megapixels (Adam Harvey) reporting. Duke MTMC and Stanford Brainwash were also pulled. UW's MegaFace (about 4.7M Flickr photos) was decommissioned in 2020. Copies continued circulating (Peng et al. 2021, "Mitigating dataset harms requires stewardship"). Known [background] — [Peng et al. arXiv 2108.02922](https://arxiv.org/abs/2108.02922)
- **Memorisation and extraction**: Carlini et al. 2021 (USENIX Security) extracted verbatim training data, including names, phone numbers and emails, from GPT-2. Carlini et al. 2023 extracted near-copies of training images from Stable Diffusion. Nasr, Carlini et al. 2023 ("Scalable Extraction") used a divergence attack ("repeat 'poem' forever") on ChatGPT and extracted several MB of training data for about $200 in queries. Memorisation scales with model size and duplication (Carlini et al. 2023, "Quantifying Memorization"). Known [background] — [arXiv 2012.07805](https://arxiv.org/abs/2012.07805); [arXiv 2301.13188](https://arxiv.org/abs/2301.13188); [arXiv 2311.17035](https://arxiv.org/abs/2311.17035)
- **Litigation creates privacy risk**: the NYT preservation and production orders (20M de-identified ChatGPT logs, affirmed Jan 2026) show copyright discovery overriding user deletion expectations. [verified-2026] — [Axios](https://www.axios.com/2026/09/08/nyt-openai-microsoft-copyright-lawsuit)

### Inferences
- European regulators have mostly accepted the mass reuse of "public" personal data with opt-outs. They penalise process failures (transparency, legal basis, minors) but not the practice itself. The effective norm is "opt-out, not consent". Strongly supported.
- Opt-out defaults rely on inertia. Very few users exercise them; no reliable published opt-out rates were found.

### Gaps
- Opt-out uptake figures for Meta, LinkedIn and Anthropic. The Garante appeal status. Final merits outcomes of the noyb and VZ NRW cases against Meta.

---

## Q4. Is data "running out"? (Epoch AI)

### Takeaway
Epoch AI (Villalobos et al., ICML 2024) estimates the effective stock of quality public human text at about 300T tokens (90% CI 100T to 1,000T). At trend, it would be fully used between 2026 and 2032, or as early as 2025 with heavy overtraining. We are now inside that window. This scarcity is a key reason labs pivot to licensing, user data, paid human data (RLHF and expert annotation) and synthetic data. Strongly supported.

### Cited Findings
- Stock about 300T tokens; exhaustion 2026-2032; synthetic data excluded from the estimate because it was then "only shown to reliably improve capabilities in narrow domains like math and coding". An earlier 2022 version had forecast high-quality text running out around 2026. Known — [Epoch AI](https://epoch.ai/blog/will-we-run-out-of-data-limits-of-llm-scaling-based-on-human-generated-data)
- Recursive training on model outputs degrades the tails of the distribution ("model collapse") when real data is replaced rather than accumulated (Shumailov et al., Nature, July 2024). Counter-evidence: Gerstgrasser et al. 2024 show collapse is avoided if synthetic data *accumulates* alongside real data. Strongly supported, but the mechanism is contested [background] — [Nature](https://www.nature.com/articles/s41586-024-07566-y); [arXiv 2404.01413](https://arxiv.org/abs/2404.01413)

| Question | Position A | Position B | Evidence | Uncertainty |
|---|---|---|---|---|
| Is data a binding constraint? | Yes, the public text stock is near exhaustion (Epoch) | No, synthetic data, RL on verifiable tasks, multimodal and private data extend runway | Epoch 2024; Gerstgrasser 2024 | Private data stock and synthetic-data limits are unknown |

### Inferences
- "Running out" increases the commercial value of (a) human-generated data still behind paywalls and (b) paid human expert labour. This links directly to the parent question "why train AI using humans": scarce *new* human signal becomes a purchased input. Plausible (L3).

### Gaps
- No 2026 Epoch update on the stock was verified.

---

## Q5. Consent and provenance: the closing web (Data Provenance Initiative)

### Takeaway
Creators and publishers have been withdrawing consent at scale. In one year (April 2023 to April 2024), robots.txt restrictions made about 5% or more of all C4 tokens, and 28% or more of its most actively maintained "critical" sources, fully off-limits. Terms of service restrict about 45% of C4. Robots.txt is voluntary, and some crawlers ignore it. Known.

### Cited Findings
- Longpre, Mahari, Lee, Lund et al., "Consent in Crisis: The Rapid Decline of the AI Data Commons" (July 2024; NeurIPS 2024 Datasets & Benchmarks) audited 14,000 domains underlying C4, RefinedWeb and Dolma. The figures above come from this paper. The authors warn that restrictions are "rapidly biasing the diversity, freshness, and scaling laws". Known — [NeurIPS PDF](https://proceedings.neurips.cc/paper_files/paper/2024/file/c3738949a80306cc48a8ea8ba0560f9d-Paper-Datasets_and_Benchmarks_Track.pdf)
- The earlier Data Provenance Initiative audit (Longpre et al. 2023) found that more than 70% of licences on popular fine-tuning datasets on GitHub and Hugging Face were "unspecified", and that platforms often mislabelled licences. Strongly supported [background] — [arXiv 2310.16787](https://arxiv.org/abs/2310.16787)
- New consent protocols are proposed but not standard. An example is "terms.txt" (arXiv, Sept 2026), a consent-and-compensation protocol for agentic web access. Speculative as to adoption [verified-2026 existence only] — [arXiv 2609.11152](https://arxiv.org/pdf/2609.11152)

### Inferences
- The closing web favours incumbents who already scraped before the closure, or who own data platforms such as Google/YouTube, Meta and X. It disadvantages new and open-source entrants. "Consent" regimes may therefore entrench concentration. Plausible (L3); this is a genuine tension between Positions A and B.

### Gaps
- Robots.txt compliance rates by specific AI crawlers. Cloudflare (2024-25) published crawler data and introduced default blocking and pay-per-crawl, but those figures were not verified this session.

---

## Q6. Data poisoning, adversarial "consent tools" and benchmark contamination

### Takeaway
Web-scale training data is cheaply poisonable. Carlini et al. 2023 showed poisoning 0.01% of LAION-400M or COYO-700M for about $60 by buying expired domains. The Anthropic/UK AISI/Turing 2025 study found that about 250 documents could backdoor models from 600M to 13B parameters regardless of size, but only for a narrow "gibberish" backdoor. Artists use poisoning (Nightshade) and cloaking (Glaze) as self-help consent tools. Known; generalisation is Uncertain.

### Cited Findings
- Carlini et al., "Poisoning Web-Scale Training Datasets is Practical" (IEEE S&P 2024; arXiv Feb 2023): split-view poisoning via expired domains, and front-running Wikipedia snapshots. Known [background] — [arXiv 2302.10149](https://arxiv.org/abs/2302.10149)
- Anthropic, UK AISI and the Alan Turing Institute (Oct 2025): 72 models trained. 100 poisoned documents failed; 250 documents reliably backdoored every model size (a "SUDO" trigger producing gibberish). 500 did not materially raise success. Anthropic itself says the backdoor is narrow and "unlikely to pose significant risks in frontier models". Whether harmful backdoors behave the same way is unknown. Known (result) / Uncertain (generalisation) — [Anthropic](https://www.anthropic.com/research/small-samples-poison); [The Decoder](https://the-decoder.com/anthropic-finds-250-poisoned-documents-are-enough-to-backdoor-large-language-models/)
- Glaze (Shan et al., USENIX Security 2023) cloaks style. Nightshade (Shan et al., IEEE S&P 2024) is prompt-specific poisoning; about 100 poisoned samples could corrupt a concept in SDXL in the authors' tests. Effectiveness against adaptive removal is contested; for example, Hönig et al. 2024 showed robust mimicry defeating protections. Strongly supported / contested [background] — [arXiv 2310.13828](https://arxiv.org/abs/2310.13828); [arXiv 2406.12027](https://arxiv.org/abs/2406.12027)
- Benchmark contamination: GSM1k (Zhang et al., Scale AI, 2024) found accuracy drops of up to about 13% for some model families on fresh, matched grade-school math problems, which suggests overfitting to GSM8K. Frontier models showed little drop. Strongly supported [background] — [arXiv 2405.00332](https://arxiv.org/abs/2405.00332)

### Inferences
- Poisoning research reframes provenance as a *security* problem as well as an ethics problem. This gives labs an independent self-interested reason to curate, license and use paid human data. Strongly supported inference.

### Gaps
- No public evidence was found of a successful real-world poisoning of a deployed frontier model (absence of evidence, not evidence of absence).

---

## Q7. Indigenous data sovereignty and creative labour

### Takeaway
Indigenous data-sovereignty frameworks (CARE) reject the premise that "publicly accessible" means "free to use". Te Hiku Media's Māori-language work is the leading counter-model: community-controlled data under a guardianship (kaitiakitanga) licence. Evidence on creative-labour harm is emerging but mostly survey-based or early-stage.

### Cited Findings
- The CARE Principles for Indigenous Data Governance (GIDA, 2019; Carroll et al., Data Science Journal 2020) are Collective benefit, Authority to control, Responsibility and Ethics. They are designed to complement the FAIR principles. Known [background] — [Data Science Journal](https://datascience.codata.org/articles/10.5334/dsj-2020-043)
- Te Hiku Media (Aotearoa New Zealand) built te reo Māori speech recognition from community-contributed recordings. It published the Kaitiakitanga Licence, which allows use only for the benefit of Māori. It declined to sell data to large tech firms and criticised Whisper's training on te reo without consent. Strongly supported [background] — [Te Hiku Kaitiakitanga Licence](https://github.com/TeHikuMedia/Kaitiakitanga-License); [Wired 2023 / NPR](https://www.npr.org/sections/goatsandsoda/2023/12/22/1219935883/maori-ai-language)
- Creative-labour impact: the USCO Part 3 report recognised "market dilution" harm, and Chhabria's Kadrey dicta made it a central theory. Empirical work: Hui, Reshef & Zhou (2024) found declines in freelance writing jobs and earnings on an online platform after ChatGPT's release, and short-term declines in image-related jobs after image generators. Strongly supported (one platform; generalisability Uncertain) [background] — [SSRN/Organization Science](https://papers.ssrn.com/sol3/papers.cfm?abstract_id=4527336)

### Gaps
- No verified 2025-26 data on revenue displacement for illustrators, translators or voice actors at population scale. No verified case law applying Indigenous cultural rights to AI training.

---

## Q8. Ownership positions (A to E): strongest argument for each, and "industrial-scale extraction?"

### Takeaway
Each position has a strong core argument, and the legal record (2025-26) partially vindicates each: training as transformative (C), piracy and memorisation liability (B), dilution and market substitution (D), and Japan and the US non-expressive line (A). The most defensible synthesis is E: the *learning* is often lawful, but the *acquisition*, *memorisation* and *substitution* are not. Value capture is highly concentrated.

### Cited Findings and arguments
- **A. Commons / right to read**: learning from public knowledge is how all culture works. Copyright protects expression, not ideas or facts (17 USC 102(b)), and non-expressive computational use is not "enjoyment" of works (Japan Art. 30-4 rationale; Google Books, Authors Guild v. Google, 2d Cir. 2015). Strongest evidence: Getty UK found no stored copies, and Alsup's "like any reader aspiring to be a writer" analogy. Weakness: memorisation and extraction research (Carlini; GEMA) shows that models sometimes do store expression, and the "commons" was built by people who never consented to this use. — [Authors Guild v. Google](https://law.justia.com/cases/federal/appellate-courts/ca2/13-4829/13-4829-2015-10-16.html)
- **B. Creator rights / consent**: works were taken, often from pirate libraries, to build products that compete with their authors. Consent and compensation are owed. Strongest evidence: the Bartz piracy finding and the $1.5B settlement; the Kadrey and Nvidia shadow-library evidence; GEMA; Ross (3rd Cir.). Weakness: individual per-work licensing at web scale is transaction-cost-infeasible, payouts per creator are small (about $3K per work in Bartz, split author/publisher), and the beneficiaries are mostly large rightsholders.
- **C. Transformative use / fair learning**: Lemley & Casey, "Fair Learning" (Texas Law Review 99, 2021) argue that copying to learn unprotectable patterns should be fair, while outputs that copy expression should not. Courts (Alsup; partly Chhabria) and the DOJ statement of interest lean this way. Weakness: "transformative purpose" cannot answer factor 4 when outputs substitute (Warhol v. Goldsmith 2023 narrowed transformativeness; USCO Part 3). — [Lemley & Casey](https://texaslawreview.org/fair-learning/); [Warhol, 598 U.S. 508](https://www.supremecourt.gov/opinions/22pdf/21-869_87ad.pdf)
- **D. Commercial extraction of collective culture**: the issue is not individual infringement but private capture of a collectively produced commons, with network effects concentrating rents in a few firms, while the providers (writers, forum posters, Indigenous communities, annotators) bear the dilution. Strongest evidence: licensing deals flow to platforms (Reddit, about $60M per year) rather than to the users who wrote the posts. The pirated-books evidence shows a willingness to take what could not be bought cheaply. The closing of the web shows that consent was never sought. CARE and Te Hiku offer an alternative governance model. Weakness: the benefits are also widely distributed (cheap or free tools, open-weight models), and "extraction" assumes a zero-sum relationship that is not proven. Plausible (L3) as a structural description; L4 as a claim of intentional design.
- **E. Combination**: learning from works is lawful (C), but acquisition must be lawful (B, Bartz). Memorised or regurgitated expression is infringing (B, GEMA). Substitutive markets require licensing (B and D, Ross and Kadrey dicta). Collective and cultural data requires collective governance or levies (D, CARE). This is the current de facto legal trajectory.

| Question | For "industrial-scale extraction" | Against | Evidence | Uncertainty |
|---|---|---|---|---|
| Is AI an industrial-scale extraction of human knowledge? | Scale (trillions of tokens, millions of pirated books); no consent; value concentrated; opt-outs added only after the fact; data scarcity now monetised | Learning is not taking (the original remains); outputs are rarely copies; diffuse public benefits; the same logic as search engines and Google Books, which courts accepted | Bartz; Kadrey; Consent in Crisis; Epoch; Getty UK; Ross | Value-distribution data absent; no measured net welfare effect |

### Inferences
- "But why, really?": labs train on scraped human output because it is the cheapest available large stock of human-quality signal. Its marginal cost was near zero until 2023. Legal and consent costs are now being internalised, which pushes labs toward (i) settlements and licences with organised rightsholders, (ii) their own users' data via default opt-outs, and (iii) paid human data work. Strongly supported.
- What would prove Position C wrong? Evidence that models routinely regurgitate substantial expression (partly shown for lyrics and memorised images), or measurable market substitution (Hui et al.; dilution evidence in NYT and Kadrey). What would prove D wrong? Evidence of broad value distribution to data contributors, or that the market for human creative work is growing rather than shrinking.

### Gaps
- No rigorous estimate was found of the total economic value transferred from data contributors to AI developers. Pamela Samuelson's specific 2024-26 articles were not retrieved this session.
