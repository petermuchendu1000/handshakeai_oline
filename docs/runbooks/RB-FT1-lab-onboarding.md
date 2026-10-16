# RB-FT1 · Lab onboarding (Founding Beta)

*One of the five runbooks `91` §4 names for the Founding Beta ("scoping, Standard and panel spec through
A-06 to A-09"). Structure per `33` §13, adapted: this is a procedure, so "first five minutes" is the
preconditions check and "fix" is the numbered path. Commands verified against the architecture documents
on 16 October 2026.*

| | |
|---|---|
| When it runs | A lab is to be onboarded during the beta: one lab, one signed SOW, one pairwise or ranked engagement in one field, at most 25 invited practitioners (`91` §4) |
| Commitments relied on | C3 (Rate Lock and Rule Lock), C20 (labs specify requirements, never individuals), C16 (pseudonymous deliveries) |
| Who | Delivery lead (staff operate the lab side in the beta — "concierge", `91` §4: no lab pages) |
| Pages | A-06 leads and orgs · A-07 project, scope, SOW, engagement · A-08 panel and offers · A-09 Standards and training |

## 1. Preconditions

- The lab exists as a lead or is being created directly: `labs.ConvertLead` (from a `contacted` or
  `qualified` lead) or `labs.CreateProject` for an internal project (A-06).
- A published **rate method version and rate cards** exist. Nothing prices work without them and they
  cannot be invented: `docs/founder_decisions_needed.md` §1b lists them as still needed, and the
  commands to draft, submit and publish them need two people.
- The data region, security tier and time zone are decided for the project (inputs to `ConvertLead` /
  `CreateProject`).
- `pay_share_disclosure` is set for the SOW; `not_shown` is allowed until Finance decides (D-32).

## 2. Check before you start

| Check | Where |
|---|---|
| No active lab org with the same verified domain | `ConvertLead` refuses with `LABS.TENANT_DOMAIN_EXISTS` unless `confirm_new_tenant` |
| `practitioner_notice_days` in the terms is at or above the C2 minimum | `SendSow` refuses with `LABS.NOTICE_DAYS_BELOW_MINIMUM`; the minimum itself is a commitment parameter, **not published** — see Missing values |
| A wind-down estimate can be computed | `SendSow` refuses with `LABS.WIND_DOWN_ESTIMATE_REQUIRED`; the estimate comes from `pay.CalculateWindDown(mode='projection')` and fails closed (AP11) |
| The engagement's listing facts are complete | `OpenEngagement` refuses with `LABS.LISTING_FACTS_INCOMPLETE` |

## 3. The procedure

**Scoping (A-06 → A-07)**

1. `labs.RecordLeadContact`, then `labs.QualifyLead` (or `DisqualifyLead` with a reason) — A-06.
2. `labs.ConvertLead` with lab name, sector label and region, data region, default security tier and
   project name. This creates the lab org (`onboarding`) and the project (`scoping`), prefills the scope
   and seeds the default workflow.
3. The scope: `labs.SubmitScopeForReview` (lab side), then `labs.StartScopeReview` and, if incomplete,
   `labs.ReturnScopeForChanges` with the reason — which pauses `SLA-SOW-DRAFT` as
   `waiting_on_lab` with its own `CLOCK/pause` Decision Record.

**SOW (A-07)**

4. `labs.DraftSowVersion` — the body is built from the accepted scope and the SOW template, and the
   "Ending the project early" clause is filled from `pay.CalculateWindDown(mode='projection')`
   (planned panel size × expected hours × planned rate × the shortfall between `lab_ending_notice_days`
   and `practitioner_notice_days`). The number is labelled "estimate"; it is computed, never typed.
5. `labs.SendSow` — runs the banned-word and placeholder lint, checks every required clause section
   (scope, panel requirements, quality with ceiling and acceptance remedy, Standards governance citing
   the C3 grace, security and data with retention and deletion date, practitioner terms, commercials,
   ending early with the estimate, provenance and IP), and computes `content_sha256`.
6. Signature: `labs.SignSow` (lab signer with MFA and fresh re-auth; the company signatory signs **last**)
   or, for a paper signature, `labs.RecordExternalSignature` — two staff, and the executed copy's hash
   must match after normalisation. On completion the project moves to `panel_forming` and the lab org to
   `active`.

**Standard and training (A-09)**

7. `labs.PublishStandardRelease` — delivery lead **plus** `qa_lead` (two people; not required for an
   `initial` release while no placement or offer exists), with `reason_for_practitioners`,
   `effective_at`, `grace_ends_at` and the retraining fields. It starts `SLA-RULE-GRACE` and writes the
   `STD-CHANGE/<change_type>` Decision Record (C3; C1 when retraining is required).
8. `labs.PublishTrainingModule` if the Standard needs one — it needs the estimate range from 17's
   method, because training time is paid (C1).

**Panel and offers (A-08)**

9. Panel spec: `staffing.DraftPanelSpec` (the delivery lead may draft **on the lab's behalf**, audited),
   then `staffing.ConfirmPanelSpec`. Every `must` row must map to a requirement published in the
   engagement terms, or it is refused with `STAFFING.SPEC_MUST_NOT_ON_LISTING` — a hidden must-have
   would make the public listing untrue. **`ConfirmPanelSpec` is a lab-role command with no
   staff-on-behalf path** (`14` §—, permission matrix): a lab user must confirm.
10. `labs.OpenEngagement` to make the listing live.
11. `staffing.ComputeMatches`, then `staffing.ComposeOffer` and `staffing.SendOffers`. Out-of-order
    sends need skip reasons (`STAFFING.SKIP_REASON_REQUIRED`); an offer below the rate card or below the
    published notice minimum is refused.

## 4. Verification

- Project phase `panel_forming` (after signature) and the lab org `active`.
- The SOW's `content_sha256` matches what the lab signed (`displayed_content_sha256` on `SignSow`).
- The engagement listing shows every `must` requirement from the confirmed spec, and nothing that is not
  on the listing is a `must`.
- A-08: places needed vs filled, gate failure counts legible ("3 not offered: rate below their private
  minimum") — and the private-minimum **amount** is never shown to staff (G8).
- Offers carry the locked rate and the wind-down example labelled "estimate" (`mode='example'`).

## 5. Communication

- Everything practitioner-facing goes through 22's templates and the engagement listing. Do not write
  bespoke invite copy: the listing is the public fact, and C20 forbids naming individuals as
  requirements.
- The lab receives the SOW through the signing path, not by email attachment.

## 6. Record

- `SendSow`, `SignSow`/`RecordExternalSignature`, `PublishStandardRelease`, `ConfirmPanelSpec`,
  `SendOffers` and `StartPlacement` each write their own audit entry or Decision Record
  (`PLACEMENT/start` carries the rate lock, C3).
- Beta-specific: A-27 decides which commitments are `claimable` for the beta; C2, C4 and the Open Ledger
  stay pre-live (`91` §4). Do not state them as live in anything sent to the lab.

## Missing values

- **The C2 notice minimum** that `SendSow` enforces (`LABS.NOTICE_DAYS_BELOW_MINIMUM`) is a commitment
  parameter with no published value: `25`'s initial-parameter table lists C2 keys as pending their
  decisions, and `getParameter` **fails closed on a `proposed` parameter** (`25` §—), so `SendSow` will
  refuse until the value is approved through A-27. Not published; see
  `docs/founder_decisions_needed.md`.
- Rate method version and rate cards: not published (`docs/founder_decisions_needed.md` §1b). Without
  them no offer can be composed.
- Documenso API key, or acceptance of the in-app typed signature, for lab SOW signing: still needed
  (`docs/founder_decisions_needed.md` §1).
