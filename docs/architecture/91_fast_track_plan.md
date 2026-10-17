# 91 · Fast-track plan

*Delivery option · 8 October 2026 · Status: proposed, pending founder sign-off · Owner: founder, with Claude · Reads with: `90_roadmap.md` (the baseline this compresses), `35_integration_resolutions.md` (binding), blueprint `00_README.md` and `09_decision_register.md`*

`90` is the honest estimate for the full MVP: about 45 weeks, public launch around 23 August 2027. That is too long for a founder with no runway. This document proposes a faster path that changes **the order and depth of the build, not the architecture**: every table is still created in its final shape, every trust control still lands before the feature that needs it, and nothing is claimed that is not true.

**Result [est]:**
- A **Founding Beta** (one lab, at most 25 invited practitioners, real work and real pay) in **week 24, about 29 March 2027**.
- A **public MVP** in **week 36, about 21 June 2027**, nine weeks earlier than `90`.

Contents: 1 Why this works · 2 The rules for cutting · 3 What changes · 4 Founding Beta scope · 5 Schedule · 6 What stays deferred at public MVP · 7 The new critical path · 8 Risks · 9 Decisions for the founder

---

## 1. Why this works

`90` §6.1 A2 names the constraint: **founder review and decision bandwidth, not code generation**. The schedule therefore shrinks only when the founder has fewer pages to review, fewer decisions to make before a date, and fewer external parties to wait for. Typing faster does nothing.

Three moves do that:

1. **Concierge operations.** Where a page exists only so a lab or staff member can do something that happens a handful of times in the beta, staff do it through an admin page or a runbook. The command, the Decision Record (DR) and the audit row are the same; only the screen is missing.
2. **Run the beta while finishing the MVP.** In `90` the private beta is the last 2 weeks of M11. Here the beta starts at week 24 and runs for 12 weeks alongside the remaining build, so real use finds problems before the public launch rather than after it.
3. **Narrow the first engagement.** One brief family (pairwise or ranked), one field, one payout rail and one lab.

## 2. The rules for cutting

A cut is allowed only if all five hold. Anything that fails a rule stays in scope.

| # | Rule | Why |
|---|---|---|
| FT1 | **The trust kernel is never cut.** Outbox, RLS, Decision Records, the append-only pay ledger, copy gates and the Commitment Register (M1–M2) are built in full before the beta | CLAUDE.md principles 1 and 2; `90` SP1 |
| FT2 | **No commitment is stated before it is true.** Every C1–C22 phrase renders its pre-live variant until A-27 marks it `claimed`. Beta copy says what the beta actually does | CLAUDE.md principle 5; R-116 |
| FT3 | **A manual path replaces a missing screen, never a missing control.** The manual path calls the same module command, writes the same DR and is written down as a runbook | Pay, standing and staff decisions stay auditable (principle 2) |
| FT4 | **No throwaway schema.** Tables land in their final shape; a deferred page later reads the same tables | `90` SP3, AP14 |
| FT5 | **No worker monitoring, no lab-visible identities, ever.** Concierge operations do not loosen C9 or pseudonymity | CLAUDE.md principles 3 and 4 |

## 3. What changes

| Area | `90` baseline | Fast-track | Saves [est] | Cost |
|---|---|---|---|---|
| Lab portal (L-02, L-05, L-07, L-21) | Lab self-serves scoping, Standards authoring and panel spec in M5 | Staff run these through A-06 to A-09 with the lab on a call. The lab signs the SOW in Documenso. **Kept deferred at public MVP** | 3 weeks | The lab sees less of its own project. A blueprint priority change (Design, Exec) |
| Lab read pages (L-01, L-04, L-10, L-11, L-13, L-15, L-16, L-19, L-20) | Built in M5–M10 | Not in the beta: deliveries go out as 300-second signed links and the quality report as a staff-prepared summary. Built for public MVP | 2 weeks before the beta | The lab works by email during the beta |
| Brief families | Pairwise, ranked and rubric (W-03) | Pairwise and ranked only. W-03 moves to v1 | 1 week | The first lab must fit pairwise or ranked work (`90` §6.3) |
| Payout rails | Stripe Connect, Global Payouts and Wise | Stripe Connect countries only. M-13 says so from the rail table | 1 week | Narrower supply until v1 |
| Identity and credentials | Didit, registry lookups, AI CV import in M4 | Beta: Stripe Connect's own KYC for payees; credentials checked by staff on A-04 with method and evidence; profile typed in by hand. Didit and CV import arrive for public MVP | 2 weeks before the beta | More staff time per applicant; fine for 25 people. Removes Didit and Anthropic contracts (D-43) from the beta path |
| Matching | Match runs, allowlisted factors and parity checks in M5 | Beta: staff hand-pick the panel on A-08 (capacity rule C7 still enforced by `vetting.c7_admit_blocked_at_capacity`). Match runs arrive for public MVP | 1 week before the beta | – |
| Quality depth | Gold sets, calibration, pilot and agreement statistics in M6 | Beta: Referee review, rework and challenges (C10). Gold, calibration and agreement statistics arrive for public MVP | 2 weeks before the beta | No agreement figures shown to the lab during the beta |
| Endings, Standing and appeals (E-40 to E-43, A-21 to A-25) | Full self-serve flows in M8 | Beta: the kernel commands (`OpenAccountReview`, `ImposeRestriction`, ending notices with `CalculateWindDown`) exist and are run by staff under runbooks; notices reach the person by email and in-app; appeals come in through support and are decided by the external reviewer as a DR. Pages arrive for public MVP. C2 and C4 stay pre-live throughout | 3 weeks before the beta | More manual work if an ending or restriction happens in the beta, which is unlikely at 25 people |
| Template manager (A-30) | M9 | Templates edited in code until v1 | 1 week | Each notice copy change needs a deploy |
| Marketing (M-03 and others) | 17 pages in M10, M-03 for three fields | Beta: invite-only, with no public marketing. Public MVP: pages that carry commitments, legal pages and one field for M-03 | 1 week | Weaker acquisition at launch |
| Private beta in M11 | 2 weeks at the end | Replaced by the 12-week Founding Beta; M11 keeps 2 weeks of hardening | 2 weeks | – |

## 4. Founding Beta scope

**Who.** One lab under a signed SOW for one pairwise or ranked engagement in one field. At most 25 invited practitioners. Staff operate the lab side.

**Pages (54 of 132):**

| Group | Pages | Count |
|---|---|---|
| System and legal | S-01, S-02, S-03, S-04, S-05, S-06, S-07, S-10, S-13, S-14, S-15, S-16, S-24, S-25, S-26, S-27, S-28 | 17 |
| Marketing | M-05 (listing, reached by invite link), M-11 (monitoring policy), M-13 (eligibility) | 3 |
| Practitioner | E-01, E-05, E-11, E-12, E-14, E-15 (thin), E-17, E-18, E-20, E-21, E-29, E-30, E-32, E-33, E-39 (thin), E-50, E-53 | 17 |
| Workspace | W-01, W-02, W-05, W-06 | 4 |
| Ops | A-02, A-03, A-04, A-06, A-07, A-08, A-09, A-10, A-16, A-17, A-27, A-29, A-31 | 13 |
| Lab | None (concierge) | 0 |

**What is true in the running system during the beta (controls, not claims).**
- C1: every minute asked for is paid, including qualification.
- C3: Rate Lock and Rule Lock.
- C5: statement before money, holds only with a basis.
- C8: human admission with reasons.
- C9: Work log only, no monitoring.
- C15: email-only sign-up, encryption, no ID images.
- C16: pseudonymous deliveries.

A-27 decides which of these move to `claimed` for the beta. That needs counsel's wording (D-16) and, for C5, two eligible humans for the pay-run approval (R-087). C2, C4 and the Open Ledger stay pre-live.

**Manual runbooks the beta needs (written in F5):**
- **RB-FT1 · Lab onboarding:** scoping, Standard and panel spec through A-06 to A-09.
- **RB-FT2 · Delivery:** prepare the batch, release a signed link and record the lab's acceptance.
- **RB-FT3 · Ending notice:** A-10 with `CalculateWindDown`.
- **RB-FT4 · Restriction and appeal:** two people, DR, notice, external reviewer.
- **RB-01 · Manual pay run:** already in `33`.

## 5. Schedule

| # | Milestone | Weeks | Ends (P50) | Content |
|---|---|---|---|---|
| F0 | Setup and spike | 2 | 25 Oct 2026 | As `90` M0 |
| F1 | Platform kernel and identity | 3 | 15 Nov 2026 | As `90` M1 without `platform.search_documents` (moves to F7) |
| F2 | Decision Records, pay ledger and Commitment Register | 3 | 6 Dec 2026 | As `90` M2 in full (FT1) |
| F3 | First vertical slice | 5 (incl. holiday) | 10 Jan 2027 | As `90` M3 |
| F4 | Beta supply, demand and work | 6 | 21 Feb 2027 | Offers, signatures and onboarding (E-17 to E-21); A-04 to A-09 for staff-run lab setup; Standards with Rule Lock; Referee review, rework and challenges; delivery batches without the lab UI |
| F5 | Beta money, notices and support | 3 | 14 Mar 2027 | Stripe Connect live behind `pay.payouts_enabled`; E-29 to E-33; A-16, A-17; S-24 to S-28; support desk A-31 and E-53; the five runbooks |
| F6 | Beta hardening | 2 | 28 Mar 2027 | `90` §8 security and money items; restore drill; RB-01 rehearsal; legal pages S-13 to S-16 signed by counsel |
| – | **Founding Beta opens** | – | **29 Mar 2027** | – |
| F7 | Public-MVP supply and quality depth | 6 | 9 May 2027 | Didit, CV import, credential registries, matching runs, gold, calibration, pilot and agreement statistics; lab read pages |
| F8 | Public-MVP Standing, privacy and site | 4 | 6 Jun 2027 | E-40 to E-43, A-21 to A-25; data export and deletion; retention; marketing and trust pages |
| F9 | Launch hardening | 2 | 20 Jun 2027 | `90` §8 in full; A-27 sign-off |
| – | **Public MVP launch** | – | **about 21 Jun 2027** | – |

```mermaid
gantt
  title Fast-track plan (P50) compared with the baseline launch
  dateFormat YYYY-MM-DD
  axisFormat %b %Y
  section Build
  F0 Setup and spike                 :f0, 2026-10-12, 14d
  F1 Kernel and identity             :f1, 2026-10-26, 21d
  F2 DRs, ledger and register        :f2, 2026-11-16, 21d
  F3 First vertical slice            :crit, f3, 2026-12-07, 35d
  F4 Beta supply, demand and work    :f4, 2027-01-11, 42d
  F5 Beta money, notices and support :f5, 2027-02-22, 21d
  F6 Beta hardening                  :f6, 2027-03-15, 14d
  F7 Supply and quality depth        :f7, 2027-03-29, 42d
  F8 Standing, privacy and site      :f8, 2027-05-10, 28d
  F9 Launch hardening                :f9, 2027-06-07, 14d
  section Launches
  Founding Beta (one lab, 25 people) :crit, beta, 2027-03-29, 84d
  Public MVP                         :milestone, mvp, 2027-06-21, 0d
  Baseline launch in 90              :milestone, base, 2027-08-23, 0d
  section Business track (moved earlier)
  Entity, EIN and bank               :be, 2026-11-02, 42d
  First lab conversations            :crit, bl, 2026-11-16, 105d
  Counsel on S-13 to S-16            :bc, 2027-01-11, 56d
  Stripe live                        :bs, 2027-01-25, 35d
  External reviewer and approver     :br, 2027-02-15, 28d
  First lab SOW signed               :milestone, sow, 2027-03-01, 0d
```

## 6. What stays deferred at public MVP

These move from MVP to v1, which reduces the public MVP from 132 to 126 pages:
- **Lab self-serve authoring:** L-02, L-05, L-07, L-21.
- **Rubric briefs:** W-03.
- **Template manager:** A-30.
- **Marketing and payout scope:** M-03 for one field only, and Stripe Connect as the only rail.

Each is an Exec or Design decision on the blueprint (§9). Everything else in `90` §13 still ships at public MVP.

## 7. The new critical path

The build is no longer the critical path. **The first lab is.** In `90` the first SOW is due 23 July 2027; here it is due **1 March 2027**, so conversations must start in **mid-November 2026**, while the kernel is still being built. With no lab relationships today, the realistic first lab is a smaller AI company or research group that needs expert pairwise or ranked judgements, not a frontier lab.

The second path is **money**: a real beta pays real people. That needs:
- The contracting entity and its bank account (D-02, ADR-0015).
- Stripe live with Connect.
- The practitioner agreement drafted by counsel.

All three move from February–April 2027 to November 2026–February 2027.

## 8. Risks

| # | Risk | Effect | Mitigation |
|---|---|---|---|
| FR1 | No lab signs by 1 March 2027 | The beta slips one-for-one; the build keeps going on F7–F9 | Start conversations in November; offer a small paid pilot priced to be easy to say yes to (D-79) |
| FR2 | Entity or Stripe live is late | No real payouts in the beta | The beta can start with work and statements while payouts wait behind `pay.payouts_enabled`; C5 timing applies only once payouts are on, and the beta copy says so (FT2) |
| FR3 | Concierge work swamps the founder during F7–F9 | The public MVP slips | Cap the beta at 25 practitioners and one engagement; the runbooks are short and the commands already exist |
| FR4 | An ending or restriction happens in the beta before E-40 to E-43 exist | A rights-affecting step runs by runbook | RB-FT3 and RB-FT4 call the same commands and DRs; the person gets written notice in-app and by email; C2 and C4 are not claimed |
| FR5 | Beta findings force schema changes | Rework in F7 | Expand-then-contract migrations (AP14) already assume this |
| FR6 | Only one person exists for two-person rules | Pay runs and restrictions cannot run lawfully under our own rules | Contract the external reviewer and second approver by mid-February (R-087), not April |

## 9. Decisions for the founder

| # | Decision | Recommended |
|---|---|---|
| FD1 | Adopt the fast-track plan as the delivery baseline, with `90` kept as the full-scope reference | Yes |
| FD2 | Founding Beta with one lab and at most 25 invited practitioners, lab side run by staff | Yes |
| FD3 | Defer to v1: L-02, L-05, L-07, L-21, W-03, A-30; M-03 one field; Stripe Connect only | Yes |
| FD4 | Move the business track earlier: entity in November 2026, first lab conversations from mid-November, counsel from January | Yes; this is the critical path |
| FD5 | The first lab can be a smaller AI company or research group rather than a frontier lab | Yes |

---

## Change log

| Date | Change |
|---|---|
| 2026-10-08 | First version, proposed |
