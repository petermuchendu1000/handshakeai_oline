# RB-FT3 · Ending notice (Founding Beta)

*One of the five runbooks `91` §4 names for the Founding Beta ("A-10 with `CalculateWindDown`").
Structure per `33` §13, adapted for a procedure. Commands verified against `14` and `17` on
16 October 2026.*

| | |
|---|---|
| When it runs | A placement or a panel must end during the beta — before E-40 to E-43 exist, this is the path (`91` §4 FR4: "a rights-affecting step runs by runbook") |
| Commitments relied on | **C2** (notice and wind-down pay), C5 (pay effect stated; nothing forfeited), C1 (every minute paid) |
| Who | Delivery lead prepares; a **second approver** (`finance_approver`; `qa_lead` when the reason is quality) approves |
| Pages | A-10 wind-down planner → E-40 for the practitioner |

**The numbers are computed, never typed.** `pay.CalculateWindDown(mode='notice')` is the only input to
an ending notice (`35` R-103), and the whole path **fails closed**: if 17 cannot compute, that notice is
`blocked` and nothing is sent (X8, AP11).

## 1. Preconditions

- The placements in scope are `onboarding` or `active`, and the reason code is valid.
- Trailing hours exist for the expected-hours basis (the default rule is `higher_of`: offer hours vs the
  trailing 4-week average, D-27). Missing trailing hours blocks the notice.
- An open account review for a practitioner in scope: A-10 warns. The ending may wait, or proceed with
  only the disputed items held by 17 — it never proceeds by ignoring the review.
- `C2` parameters must be approved, not `proposed`: `getParameter` fails closed on a `proposed`
  commitment parameter (`25` §—). See Missing values.

## 2. The procedure (A-10)

1. **Prepare the batch**: `staffing.PrepareEndingNotices` (project, scope, criterion, placement IDs,
   reason code, reasoning, `endOn`, contact staff, template version). It produces calculator rows
   (`ending_notices.status = pending`) with the wind-down from `pay.CalculateWindDown`.
2. **Read the calculator**: `staffing.GetWindDownPlan` shows, per placement, the start, notice days,
   proposed end, notice given, shortfall, expected-hours basis, rate, wind-down amount, outstanding
   accepted pay and holds (from `pay.GetPayOwed`) and the final pay date, plus the **earliest
   full-notice date**.
   - The default end date is today + notice days in the placement's time zone, never earlier.
   - Choosing an earlier date makes wind-down grow live and **requires the second approver**.
   - A shortfall > 0 with a wind-down amount of 0 is refused by a check constraint.
3. **Issue**: `staffing.IssueEndingNotices` (batch). The preview checklist must pass; a quality reason
   needs evidence and `qa_lead`.
4. **Approve**: `staffing.ApproveEndingNotices` by someone who is **not** the preparer and is not
   excluded (`STAFFING.SECOND_APPROVER_CONFLICT`), which writes DR `ENG-END/approve_batch` with the
   second approver. `RejectEndingNotices` sends it back to `draft`.
5. **Blocked rows**: a per-notice recompute error blocks that notice and makes the batch
   `partially_blocked`. Fix the cause (usually `STAFFING.WIND_DOWN_UNAVAILABLE` or missing trailing
   hours) and `staffing.RetryBlockedNotices`. Never send a notice with a missing or wrong number.
6. **If the notice must change afterwards**:
   - `staffing.AmendEndingNotice` may only push `end_on` **later** or raise the amount
     (`STAFFING.AMENDMENT_WORSENS_TERMS`).
   - Anything that reduces the notice goes only through `staffing.WithdrawEndingNotice` **with the
     practitioner's recorded agreement** (`practitionerAgreementDrId`, `35` R-060).
   - An unpaid wind-down line is superseded to zero only when that agreement DR is carried on the
     event; a paid one is never reversed.
7. **Hours reduction instead of an ending**: `staffing.ReducePlacementHours` (delivery lead +
   `finance_approver`) routes through this same notice path on the lost hours (D-03).

## 3. Verification

- Every notice in the batch is `sent` (none `blocked`), and the practitioner's E-40 view shows the end
  date, the reason, the wind-down amount and the pay effect.
- The wind-down pay line exists in 17 (`pay.pay_line.accepted` for `wind_down` lines) and is scheduled
  for the final pay date.
- If the recomputation at pay time differs: the notice is a **floor** — a higher figure adds a top-up
  line and alerts delivery lead and finance; a lower one changes nothing (`35` R-102).
- `staffing.GetWindDownPlan` for the batch shows no outstanding item; A-10 shows the batch `approved`.
- Standing history carries the ending; the practitioner keeps Pay and Standing access throughout
  (C5, D-04).

## 4. Communication

- The practitioner gets written notice **in-app and by email** through 22's template version named in
  the batch (`91` §4 FR4). The notice states the pay effect (C5) — never a notice without it.
- The reason is the reason code's sentence, written for the person, not an internal label. Banned words
  and "final/no appeal" phrasing are rejected by the lint.
- **C2 and C4 are not claimed during the beta** (`91` §4): the notice is honoured as a control, and
  nothing we publish says the commitment is live.

## 5. Record

- DR `ENG-END/approve_batch` (second approver), plus `ENG-END/amend`, `ENG-END/withdraw` or
  `ENG-END/hours_reduced` as applicable; the placement's rate-lock DR stays untouched.
- The practitioner-visible snapshot of the notice is stored with the decision — what was shown is part
  of the record.
- If the ending follows a quality finding, 14's `IssueEndingNotices` for `ENG-END/quality` also opens an
  account review in 18 (the review route; RB-FT4 covers it from there).

## Missing tooling and values

- ~~`staffing.issue_ending_notices` cannot run~~ — **wired.** The flow is
  `modules/staffing/src/flows/ending-notices.ts`, bound in `apps/web/src/server/job-dispatch.ts` with
  `staffing-runtime.ts`, and it runs every ten minutes. It issues ONE NOTICE PER TRANSACTION, so what
  to expect when a pass does not go cleanly:
  - a notice that refuses is recorded `blocked` with its code and the batch settles to
    `partially_blocked`; **the other practitioners in the batch still get their notices.** The run is
    reported `succeeded`, because a blocked notice is the designed fail-closed outcome (`14` §4.10
    item 3) and a human clears it with `RetryBlockedNotices` on A-10, which the next pass then picks up.
  - the run is reported `failed` only when a step itself refused (the work listing, the batch's status
    moves, or a notice that could not even be recorded as blocked — `unrecorded` in `output_summary`).
    An `unrecorded` notice is still `pending`, so the next pass retries it.
- **No alert fires on a blocked notice.** The batch sits `partially_blocked` and A-10 lists it, as `14`
  §7 asks, but nothing pages anyone: H3 watches schedules, not batch outcomes, and the pass deliberately
  does not fail the run on a blocked notice. Until an alert exists, a blocked ending notice is found only
  by someone looking at A-10 — check it daily during the beta.
- **Notice days and the C2 minimum are not published.** `practitioner_notice_days` and
  `lab_ending_notice_days` are per-engagement SOW terms (`13` §—) — so they come from the signed SOW —
  but the C2 **minimum** they must meet is a commitment parameter with no decided value, and
  `getParameter` fails closed on a `proposed` parameter. Not published; see
  `docs/founder_decisions_needed.md`.
- D-27 (expected-hours basis) and D-03 (notice or wind-down on lost hours) are cited as decided in `14`;
  if the beta's engagement terms disagree with them, stop and ask rather than choosing a basis.
