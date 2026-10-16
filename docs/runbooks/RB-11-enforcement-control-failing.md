# RB-11 · Enforcement control failing in production

*Structure per `33` §13. Commands verified against the repository on 16 October 2026.*

| | |
|---|---|
| Trigger | AL-11: `ops.enforcement_test.failed` from the production probes (`ops.run_control_probes`) |
| Severity | P1 |
| Commitments at risk | Whichever commitment the control enforces — the alert names the control and its commitment. The platform's answer to "trust is the product" is that a commitment stops being claimable the moment its control stops passing |
| Who | The commitment's owner (A-27), plus the founder |

**The system has already protected itself.** A production probe `fail` auto-revokes claimability
(`RevokeClaimability`, auto case citing the rule ID) and 23 swaps the gated copy to its
`fallback_copy_key` variants (`25` §3.10, `35` R-116). Nothing you do here should re-claim it manually.

## 1. First five minutes

1. A-27 (Commitment Register): the control, its `testName`, the failing result, and the commitment's
   state. Confirm it shows `revoked` rather than `claimed` — if it still shows `claimed`, that is a
   second, worse incident.
2. Check the public surface: the gated copy must be on its pre-live variant. If a page still states the
   commitment as live, that is a C-level copy problem — fix it first.
3. A-29 → `job_runs` for `ops.run_control_probes`; read the probe result and the CI result for the same
   test name.
4. Open an incident (`platform.DeclareIncident`) if the failure means a protection was actually not
   enforced for real users, not only that a test broke.

## 2. Diagnosis

| Finding | Meaning |
|---|---|
| CI `pass`, production probe `fail` | Environment or data difference — the control exists but is not effective in production. Treat as real |
| CI `fail` too | The control is broken in code; the PR that broke it is the lead |
| Probe result stale, not failed | Results older than `ops.enforcement_result_max_age_days` (rec. 7, pending Ops sign-off) do not satisfy the gate; this is RB-02, not a control failure |
| Control missing a two-person rule's eligible people | Not a failure of code: the gate needs `ops.two_person_min_eligible_humans` (rec. 2) eligible humans; with one founder, C4 and C5 cannot pass (`25` §—, K4, D-73) |

## 3. Fix

1. Fix the control or the code it guards, through the normal pipeline. A control is a test with a name,
   so the fix is "make the named test pass", not "change the test to pass".
2. Deploy. `main.yml` posts control test results for the SHA
   (`ops.record_enforcement_tests`, CI-token endpoint), and the production probes follow on
   `ops.run_control_probes`.
3. Once a `pass` exists in **both** `ci` and `production`, newer than any `fail`, the owner re-signs on
   A-27: `ops.RecomputeClaimability` runs after `SignOffCommitment`,
   `ApproveCommitmentParameter` or `RecordEnforcementTestResult` and decides claimability itself —
   there is no manual override.
4. `claimable` is only "ready to announce": copy goes live again only when `ops.AnnounceCommitment`
   moves it to `claimed` (`35` R-116, D-73).

## 4. Verification

- A-27 shows the control `pass` in CI and in production, with a result newer than the max age, and the
  commitment back to `claimable`/`claimed` by the gate, not by hand.
- The gated copy matches the commitment's state on the public pages.
- `ops.run_control_probes` has a `succeeded` run and AL-11 is clear.

## 5. Communication

- If a protection was genuinely not enforced, people affected are told, and any decision taken while it
  was unenforced is reviewed. Never quietly re-claim.
- Lab-visible commitments: L-20 and the lab's security contact if their contract cites the commitment.
- Copy: no commitment is stated as live until it is (`competitor_research/Positioning and messaging
  playbook.md`).

## 6. Record

- The auto-revocation already wrote DR `COMMIT/revoke` with the rule ID; the re-claim writes
  `COMMIT/claimable` and, on announcement, its own DR.
- Post-incident review: a control that can fail silently in production needs either a better probe or a
  second control.

## Missing tooling

None for the probe path: `ops.run_control_probes` and `ops.recompute_claimability` are declared jobs
(`modules/ops/src/jobs.ts`), and `ops.list_enforcement_tests` / `ops.record_enforcement_tests` are in
the CI token allow-list (`modules/platform/src/domain/job-token.ts`).
`ops.enforcement_result_max_age_days`, `ops.two_person_min_eligible_humans` and
`ops.signoff_min_distinct_people` are recommendations pending Ops sign-off except
`ops.signoff_min_distinct_people` = 2 (set by `35` R-087); treat the others as unsettled and see
`docs/founder_decisions_needed.md`.
