# RB-FT4 · Restriction and appeal (Founding Beta)

*One of the five runbooks `91` §4 names for the Founding Beta ("two people, DR, notice, external
reviewer"). Structure per `33` §13, adapted for a procedure. Commands verified against `25` and `18` on
16 October 2026.*

| | |
|---|---|
| When it runs | A restriction is proposed during the beta, or a practitioner asks for a review — before E-40 to E-43 exist, this is the path (`91` §4 FR4) |
| Commitments relied on | **C4** (reason, evidence, review route, uninvolved human decides within the published SLA, reasoning published verbatim), **C5** (pay effect on every notice; a restriction never forfeits pay), C10, C11, C16, C18 |
| Who | A proposer and a **different** approver for the restriction; an uninvolved, eligible human for the appeal |
| Pages | A-04/A-22 case and evidence · A-25 restrictions and decisions · A-24 appeals queue · E-41/E-42/E-43 for the practitioner |

**Nothing here is done by hand in the database.** `ops.ApproveRestriction` calls 18's kernel commands in
**one transaction** — account review, restriction, Decision Record, practitioner snapshot, review route
and the `SLA-APPEAL` clock — so a restriction either exists completely or not at all.

## 1. Preconditions (the gate `ApproveRestriction` enforces)

- At least one active **finding**, each with at least one linked evidence item that is **not a rule
  output**. For `RESTRICT/undisclosed_ai_use`, at least one evidence item whose source is not an
  authenticity detector (C16).
- Reasoning at least `ops.min_reasoning_chars` (rec. 80) characters.
- The **narrowest** scope, or a least-restrictive rationale. An interim restriction's scope must be in
  `C4.permitted_interim_scopes` (build default `engagement`, `new_briefs`, `referee`); `account` scope is
  only `final` or `protective`, and sets `access_mode = limited_shell` — **never** no access (D-04).
- The practitioner's account of events has been received, or the response window has elapsed, or Legal
  waived it.
- The preview checklist passes, and **approver ≠ proposer**, neither conflict-excluded
  (`ops.signoff_min_distinct_people` = 2, `35` R-087).
- Holds exist when the proposal's `pay_effect = hold_lines`, and they are linked to the case.

## 2. Impose (A-04/A-22 → A-25)

1. Build the case and the evidence locker in 25; record the findings.
2. `ops.ApproveRestriction` — two people, conflict-checked, gates re-run at approval time. In one
   transaction it runs `standing.OpenAccountReview` (with `linked_hold_ids`),
   `standing.AttachEvidence` for anything not yet evidence, `standing.ImposeRestriction` with the
   two-person fields, and the DR `RESTRICT/impose` carrying the practitioner snapshot, the review route
   and the `SLA-APPEAL` clock.
3. What the system then does on its own: 14 excludes the practitioner from matching, 15 blocks new
   reservations, 16 pauses Referee assignment for a `referee` scope, 10 shows the limited-access shell.
   **In-flight briefs follow the reason code's `in_flight_policy` and the time is always paid**
   (`35` R-110, C1).
4. The practitioner keeps Pay and Standing access throughout (C5, D-04). Nothing is forfeited: a
   forfeiture needs a 25 fraud finding **and** an upheld appeal covering the lines (`35` R-097, R-107).

## 3. Review (E-41/E-42 → A-24)

5. The practitioner's routes: `standing.SubmitAppeal` (their own statement, responses per reason, up to
   10 files), `standing.AcceptFinding` (which opens a **default review** — accepting never forfeits
   pay), or `standing.AddAppealInformation`. A late appeal needs a late reason and is **never refused**
   ("the page never shuts the door").
6. `SubmitAppeal` starts `SLA-APPEAL` against `C4.appeal_sla_business_days` and computes the conflict
   exclusions.
7. **Assign**: `standing.AssignAppealReviewer` ("take next eligible", or the appeals lead assigns). The
   reviewer must hold `appeals:decide`, must not be in the case's exclusions, must be a human (never
   `system`), and must hold the field (or its taxonomy parent) when the original decision rests on
   reviews (C10).
8. **Nobody eligible?** This is the beta's expected case with one founder. `standing.EscalateAppeal`
   raises it to the appeals lead, who brings an **external reviewer**: a contracted `appeals_reviewer`
   staff account (`iam.staff_members.is_external = true`, scoped grants, MFA; `35` R-087). **The clock
   keeps running** and the breach is recorded and explained, never silenced (A-24, K4, D-73).
9. **Decide**: `standing.PublishAppealDecision` by the assigned reviewer — outcome, grounds, reasoning
   (lint rejects "final", "no appeal" and the §5.2 word list), one finding per reason, next steps when
   not overturned, and the E-43 preview rendered as the snapshot. Publication is **irreversible**;
   corrections only through a new DR or a further review.
10. Remedies follow the outcome automatically: `overturned` or `partly_upheld` orders `release_pay` for
    every hold linked to the overturned reasons, record restoration where a Record effect was linked
    (C11), and a narrowing or lifting of the restriction. `standing.SubmitFurtherReview` (level 2) needs
    new evidence.

## 4. Verification

- The restriction row is `active` with its scope, `review_on` date and least-restrictive note; the
  account review is `open`/`in_review`; the DR chain contains `RESTRICT/impose` with both approvers.
- The practitioner's E-41 shows the specific reasons, the evidence citations (or the recorded redaction
  reasons), the resolution hints, the response-by date, the decision-promised date **and the pay
  effect**.
- `SLA-APPEAL` is running (A-01/A-24) with the decision-promised date derived from the parameter, not
  typed.
- After the decision: the reasoning shown on E-43 hashes to the hash on the DR (published verbatim,
  byte for byte); every ordered remedy has executed (`standing.watch_remedies`, hourly, is
  commitment-critical).
- Pay: holds linked to overturned reasons are released; nothing was forfeited anywhere.

## 5. Communication

- The practitioner is told in-app and by email, from 22's template versions (S-28.1 on opening, S-28.3
  on submission, S-28.4/S-28.5 on decision). Rights messages are never behind a flag and never deferred
  (COM-2) — RB-10 if one is late.
- The notice states the reasons, the evidence, the review route, the deadline and the pay effect. Never
  a restriction notice without the pay effect (C5).
- **C4 is not claimed during the beta** (`91` §4): run the control, do not state the commitment as live.
- A Practitioner Advocate may add information on the practitioner's behalf, labelled as such.

## 6. Record

- DRs: `REVIEW/open`, `RESTRICT/impose`, then `REVIEW/decide_appeal` (with `reverses_dr_id` when
  overturned) and `RESTRICT/lift` or a narrowing `RESTRICT/impose` with `supersedes_id`.
- Standing events and the practitioner's Standing history; the published reporting views
  (`standing.rv_restrictions`, `rv_appeals`) are the only source for the Ledger's removals and appeals
  figures (C6).
- The decision's text lives in `decision_record_texts` with its hash; working copies are nulled and the
  row is frozen by a trigger.

## Missing values

- **`C4.appeal_sla_business_days` has no decided value** — `25`'s table shows a recommendation of 10
  business days pending **D-39**, and the same for `C4.account_response_window_days` (rec. 7). Because
  `getParameter` **fails closed on a `proposed` parameter** (`25` §—), `SubmitAppeal` cannot start
  `SLA-APPEAL` until these are approved through A-27, which means the appeal path is blocked, not merely
  undocumented. Not published; see `docs/founder_decisions_needed.md`.
- `C5.fraud_standard_of_proof` and `C5.fraud_approver_roles` are build defaults pending **D-05**;
  `C4.investigation_disclosure_mode` and `C4.interim_breach_action` are build defaults pending **D-04**.
  Do not decide any of them in the moment.
- **Two eligible humans** are required for C4's two-person rules; with one founder, A-27 keeps C4
  `not_claimable` until the external `appeals_reviewer` account exists (`35` R-087, K4, D-73). Create it
  before the beta opens, not when the first appeal arrives.
