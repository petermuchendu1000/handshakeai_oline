# Editor changelog: consistency pass over p1–p7

Date: 2026-10-08. Targeted in-place edits only. p0.md and p8.md were not touched.

## 1. p6 updated against 90_verify_E
- Butlin, Long et al.: replaced "quote not re-verified" with "quote verified verbatim against the abstract" (E confirms).
- Robin (Future 4): added the verified primary-source detail that the AI agent reported a 7.5-fold effect where human analysis found 1.75-fold, and switched the link to arXiv 2505.13400.
- Anti-scheming: added "26 out-of-distribution evaluations in 180+ environments" (E precision note).
- Eval awareness (worst-case Link 1): added E's 2.0% to 20.5% rise after capability-focused RL.
- Eval-awareness ablation: "pre-training o3" (ambiguous) changed to o3 before anti-scheming training, scoped to one environment (verify_A).
- Colombatto & Fleming: added the 67% figure from the full text.
- Robodebt: the June 2026 Knox approval is now "reported approved" and not independently confirmed, in line with D and with p3, p4 and p5.
- Kept as flagged: Turner et al. and Shanahan et al. (E lists them as unverifiable or did not check them) and Goldman Sachs 7% (C did not check it).

## 2. Missed corrections fixed in other parts
- p5 (Part XVIII concept ledger): the Skalse claim "unhackable proxies essentially do not exist" was narrowed to stochastic policies only (A). The METR o3 "1–2%" citation now points to the o3 report, not the June 2025 blog (A).
- p1: removed "per worker" from the $12.50/hr figure. It is the vendor rate paid to Sama, not a wage (B).
- p4: "Meta had just bought 49% of" Scale is now "a reported 49% stake" (A).
- p2: "Maven became a directed program of record" is now "was directed in March 2026 to become" one (D).
- p1: the Robodebt Knox approval is now "reported approved" (D).
- p2 and p4: the UN panel's "Global South largely shut out" finding is flagged as not separately verified (F).
- p2: the Getty neutral citation [2025] EWHC 2863 is flagged as not independently confirmed (B).
- p3: the HLE label "error-prone" is now "contested answers" (B/F: these are disputed answers, not an error rate).

## 3. Cross-part consistency
- Waymo fleet: parts said both about 3,000 and about 3,800 vehicles without dates. Each figure is now dated: about 3,000 in February 2026 (Markey) and about 3,800 by May 2026 (NHTSA recall filing). Changed in p1, p2, p3, p5, p6 and p7.
- KPMG/Melbourne study: p4 said "48-country", p3 said 47. Changed p4 to 47 countries (F).
- Bartz per-work payout: p5 said "roughly $3,000 per work" while p2, p4 and p6 gave $2,200–3,100. p5 now says "$3,000 before fees; about $2,200–3,100 per claimed work".
- METR TH1.1: p3 said both figures were secondary-only. Aligned with p6 and verify_B: 131 days is confirmed via a METR data summary, 89 days only secondary.
- Checked and already consistent across parts: Canaries (19%, Aug 2026, with 13%/16% noted), Anthropic revenue ($30B April; above $47B May; above $65B end-July; $20B dated as stale), Robodebt amounts (A$112M plus A$1.76bn; A$475M / A$548.5M), EU AI Omnibus (Reg. 2026/1744; 2 Dec 2027 / 2 Aug 2028), Pentagon rulings (Lin 27 Aug; D.C. Cir. 2–1, Katsas, 25 Sept, stayed), Minab (at least 168; L4), METR 7-month long-run vs TH1.1 fits, Surge ($15B–$24B), Mercor (30,000 weekly active), Kenyan cohort (about 185, range 181–187), Anthropic consumer-default wording, GSM1k (8%), Garante annulment, Clearview remittal, Chicago Fed (2019–2024), Salvi (81%), Acemoglu (0.66%), Bick (45%), Doshi & Hauser (293/600), IMO 2025 grading.

## 4. Part numbering and headings
- Verified: p1 = I–III, p2 = IV–VII, p3 = VIII–XI, p4 = XII–XIV, p5 = XV–XVIII, p6 = XIX–XXI. All use "## Part <roman> — <title>". No heading-level problems were found. Internal "Part X" cross-references point to the correct parts. p7 was left as is.

## 5. Tooling artifacts
- No [PK]/[BK]/[TK]/[V]/[TRAINING-RECALL]/[verify] flags remained in p1–p7, so none needed converting. No TODO markers, placeholders or note-file references were found.
