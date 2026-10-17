-- module: standing
-- class: reference
-- forward-fix: reference rows are insert-or-update by natural key and never deleted; a later reference migration
--              corrects a flag.
--
-- The five per-reason ending actions module 14 builds at RUN TIME, from 14 §3.9 (ending notices), §4.11 (planned
-- ends), §4.13 (quality endings) and §9.1 (the command table), following `35` R-112 and the shape of
-- `20261016170000`, which catalogued 14's other twelve and deliberately left these five.
--
-- WHY THEY WERE MISSED, AND WHAT THAT BLOCKED. `modules/staffing/src/commands/_endings.ts` composes the action
-- from the notice's own reason code:
--
--   action: `ENG-END/${notice.kind === 'hours_reduction' ? 'hours_reduced' : notice.reasonCode.split('/')[1]}`
--
-- and `_direct-ending.ts` passes `action: d.reasonCode` — a bare identifier. Neither is an `action: 'FAMILY/verb'`
-- literal, so `tooling/arch` check 12 never named them; it reports both call sites as unreadable instead. The
-- catalogue therefore held `ENG-END/hours_reduced`, `project_complete` and `project_wind_down` but not the five
-- reason codes an ending notice is actually issued under. `standing.decision_records.action` carries a foreign key
-- to this table, so EVERY ending notice for those five reasons failed `STANDING.UNKNOWN_ACTION`: a client pausing
-- or reducing scope, an engagement reaching its planned end, a practitioner asking to end, and every quality
-- ending. C2 Notice and Wind-Down Pay has no path at all without them — the notice cannot be issued, so the
-- notice period never starts and no wind-down is ever computed.
--
-- Measured on a database built from all 145 migrations: `standing.reason_codes` holds all seven `ENG-END` codes,
-- and `standing.decision_action_types` held `ENG-END/project_complete` and `/project_wind_down` but none of
-- `client_paused`, `client_scope_reduced`, `engagement_complete`, `practitioner_request`, `quality`. The reason
-- codes are already published, so this migration adds actions only.
--
-- WHERE EACH COLUMN COMES FROM (14 unless stated; 18 §2.2 defines each flag):
--
--   * `default_commitments` must be a SUBSET of what the command passes. `_endings.ts` passes
--     `quality ? ['C2','C4'] : ['C2']` and `_direct-ending.ts` passes `['C2']`, so `{C2}` for four and `{C2,C4}`
--     for `quality`.
--
--   * `allowed_actor_kinds` follows the commands that reach each action:
--       {staff,system}          `client_paused`, `client_scope_reduced`, `quality` — issued through
--                               `_endings.ts`, reached by `IssueEndingNotice` and `RunEndingNoticeBatches`
--                               (`isSystemActor`) and by `IssueEndingNotices` and `RetryBlockedNotices`
--                               (staff `delivery_lead`). The same pair `ENG-END/hours_reduced` already carries,
--                               which is the same code path.
--       {system}                `engagement_complete` — 14 §9.1: "`IssuePlannedEndNotices` | system | …
--                               Planned-end notices with system DR `ENG-END/engagement_complete`". No other
--                               command passes that reason code.
--       {practitioner,staff}    `practitioner_request` — 14 §9.1: "`RequestPlacementEnd` | practitioner (own);
--                               delivery_lead recording a practitioner's request", and the command authorises
--                               `either(isPractitioner, staff('delivery_lead'))`.
--
--   * `is_adverse` is true for the three that take work away from the practitioner and false for the two that do
--     not. `client_paused` and `client_scope_reduced` end a placement for the client's reasons, and `quality` is
--     a judgement about the practitioner; all three match `ENG-END/hours_reduced`, which is already `true` and
--     travels the same `_endings.ts` path. `engagement_complete` is the planned end date arriving, like
--     `project_complete` and `project_wind_down` which are already `false`; `practitioner_request` is the
--     practitioner's own request.
--     This is safe for the system paths: `standing.record_decision` refuses an adverse decision from a system
--     actor only when it has no human authorisation behind it (`v_auth_kind not in ('practitioner','lab_member',
--     'staff')` → `STANDING.AUTOMATED_ACTOR_NOT_ALLOWED`), and `_endings.ts` always passes
--     `authorisedByDrId: batch.approvalDrId`, the finance approver's own batch approval. `hours_reduced` has run
--     this way since `20261016170000`.
--
--   * `requires_second_approver` is false for all five. 14 names a second person on the BATCH
--     (`ENG-END/approve_batch`, already catalogued, `endings:approve` by a finance approver), not on the
--     individual notice, which is issued under that approval.
--
--   * `requires_snapshot` is false for all five: 14 names no practitioner snapshot on an ending notice.
--
--   * `min_reasoning_chars` is 10, matching the sibling rows `ENG-END/project_complete` and `/project_wind_down`
--     seeded by `20261008800100`. Every reasoning string these paths pass is composed by the module and far
--     longer: `_endings.ts` writes "Ending notice issued under the approved batch, with the wind-down amount
--     computed at issue (Notice and Wind-Down Pay)." (138 chars), `RequestPlacementEnd` "The practitioner asked to
--     end the engagement on this date." (57) and `IssuePlannedEndNotices` "The engagement reaches its planned end
--     date, stated in the offer." (64). The database therefore never refuses reasoning a command accepted.
--
-- [decided in build] `is_c4` is FALSE for `ENG-END/quality`, and 14 §1.3 asks for C4: "quality endings must
-- reference evidence and open an account review through the 18 kernel in the same transaction". The command does
-- BOTH — it refuses a quality ending with no evidence (`STAFFING.EVIDENCE_REQUIRED`), passes the evidence items,
-- and calls `openAccountReview` in the same transaction, failing closed if 18's kernel is absent. What it does
-- not do is pass `reviewRoute` to `recordDecision`, and `is_c4` demands one
-- (`if v_action.is_c4 and v_route_type is null then STANDING.REVIEW_ROUTE_REQUIRED`). So a true flag today would
-- refuse every quality ending, which is the opposite of the control's purpose.
--     ONLY HALF OF C4 IS WAITING, and it is worth being exact about which. `is_c4` makes the kernel demand two
-- things, evidence and a review route. The EVIDENCE half is already live on this action without the flag,
-- because it is carried by the REASON CODE instead: `ENG-END/quality` is the one code in `standing.reason_codes`
-- with `standalone_banned = true` and `min_evidence_count = 1`, so `standing.record_decision` refuses a quality
-- ending citing no evidence with `STANDING.STANDALONE_REASON_BANNED` whatever this row says. Measured, not
-- assumed: `supabase/tests/database/standing/profile_and_ending_reason_actions.test.sql` records a quality
-- ending WITH its review-record evidence and asserts the refusal WITHOUT it. So `is_c4 = false` here means
-- "the review route is not yet demanded", never "evidence is optional", and relaxing the command's own
-- evidence check on the strength of this flag would be a mistake.
--     The blocker is not a line of code: `reviewRoute` is `{ type, slaCode }` and both are required, and there is
-- NO SLA definition for an account review — `platform.sla_definitions` holds `SLA-APPEAL` (standing),
-- `SLA-CHALLENGE`, `SLA-HOLD-REVIEW`, `SLA-IDV-REVIEW`, `SLA-LOCK-REVIEW` and `SLA-BREAK-GLASS-REVIEW`, and none
-- of them is the clock an account review runs on. Naming one would be inventing an operational control, with a
-- target parameter, an at-risk fraction and a ledger metric behind it. So this is reported, not guessed: 18 owes
-- an account-review SLA definition, `_endings.ts` then passes `reviewRoute: { type: 'account_review', slaCode:
-- <that code> }`, and `is_c4` flips true in a later reference migration. The identical gap blocks module 11's six
-- C4 actions (`20261016180000`), which is the same missing definition seen from the other side.
--
-- [decided in build] `requires_field_qualification` is FALSE for `ENG-END/quality`, and 14 §4.13 asks for "a
-- `qa_lead` with the field qualification" (§10.1: "`endings:approve` | finance_approver; qa_lead for
-- `ENG-END/quality` (field-qualified)"). `standing.record_decision` satisfies the flag from either
-- `p_input.actorFieldId` or the actor context's own `fieldId`; `_endings.ts` passes neither explicitly, and the
-- quality path is also reachable from two `isSystemActor` commands, which have no field at all. A true flag would
-- refuse those. The field rule 14 states is about WHO MAY APPROVE the batch, which `endings:approve` enforces
-- before any notice is issued; tying it to the notice's own Decision Record needs `_endings.ts` to carry the
-- approver's field through from the batch, and is reported here for that change rather than assumed.
--
-- RLS: unchanged. The table keeps the policies its own migration set; this adds reference rows and creates no
-- object.

insert into standing.decision_action_types
  (action, owning_module, allowed_families, is_c4, is_c10, is_adverse, requires_second_approver,
   requires_field_qualification, requires_snapshot, min_reasoning_chars, default_commitments, allowed_actor_kinds) values
  ('ENG-END/client_paused',        'staffing', '{ENG-END}', false, false, true,  false, false, false, 10, '{C2}',    '{staff,system}'),
  ('ENG-END/client_scope_reduced', 'staffing', '{ENG-END}', false, false, true,  false, false, false, 10, '{C2}',    '{staff,system}'),
  ('ENG-END/engagement_complete',  'staffing', '{ENG-END}', false, false, false, false, false, false, 10, '{C2}',    '{system}'),
  ('ENG-END/practitioner_request', 'staffing', '{ENG-END}', false, false, false, false, false, false, 10, '{C2}',    '{practitioner,staff}'),
  ('ENG-END/quality',              'staffing', '{ENG-END}', false, false, true,  false, false, false, 10, '{C2,C4}', '{staff,system}')
on conflict (action) do update set
  owning_module = excluded.owning_module, allowed_families = excluded.allowed_families, is_c4 = excluded.is_c4,
  is_c10 = excluded.is_c10, is_adverse = excluded.is_adverse, requires_second_approver = excluded.requires_second_approver,
  requires_field_qualification = excluded.requires_field_qualification, requires_snapshot = excluded.requires_snapshot,
  min_reasoning_chars = excluded.min_reasoning_chars,
  default_commitments = excluded.default_commitments, allowed_actor_kinds = excluded.allowed_actor_kinds;
