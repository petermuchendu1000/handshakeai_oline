-- module: standing
-- class: reference
-- forward-fix: reference rows are insert-or-update by natural key and never deleted; reason codes are added by
--              publishing the NEXT taxonomy version (standing.seed_reason_codes), never by editing a published one.
--
-- Module 15's time-correction actions in 18's action catalogue (`35` R-112: "each later module seeds its own
-- actions in its own reference migration"), from 15 §3.7 (`work.time_corrections` state table) and §5.1
-- `DecideTimeCorrection`. `20261016170100` seeded 15's other two actions and missed these, because
-- `work.DecideTimeCorrection` chooses the action with a ternary --
-- `action: input.outcome === 'accept' ? 'TIME-CORR/accept' : 'TIME-CORR/reject'` -- and the module-graph check's
-- `action: '…'` literal scan needs the quote to follow `action:` directly, so it reported module 15 clean. The
-- scan now reads both branches of a choice, which is what surfaced these two.
--
-- What was blocked: `work.DecideTimeCorrection` entirely, in both directions. A delivery lead could neither accept
-- nor reject a practitioner's correction to their own Work log: `STANDING.UNKNOWN_ACTION`, and
-- `standing.decision_records.action` carries a foreign key to this table, so the write could not land even if the
-- action check had passed. A correction left `pending` is time the practitioner logged, claims they worked, and
-- cannot be paid for -- C1 Whole-Time Pay with no route out, and E-31's "Query this line" has nothing to query.
-- Measured on a 143-migration database: both actions absent.
--
-- WHERE EACH COLUMN COMES FROM (15 unless stated; 18 §2.2 defines each flag):
--   * `default_commitments` must be a SUBSET of what the command passes (`v_required <@ v_commitments`, else
--     `STANDING.COMMITMENTS_REMOVED`). `DecideTimeCorrection` passes `{C1,C5}` for both outcomes. `accept` carries
--     `{C1}`: it credits time the practitioner worked. `reject` carries `{C1,C5}`: it refuses claimed time, which
--     is the C5 surface 15 §3.7 routes to 17's pay query from E-31.
--   * `allowed_actor_kinds` is `{staff}` for both. 15 §3.7's guard is "Staff `time_corrections:decide` scoped to
--     the tenant; decider ≠ practitioner (D-55 self-exclusion)" and §5.1 names the actor "delivery lead". The
--     command enforces the exclusion by reading `app.practitioner_id_for_user(ctx.actor.userId)`, which a system
--     actor has no value for, so there is no system path to admit.
--   * `is_adverse` is true for `reject` and false for `accept`. 18 §2.2 reads the flag as a decision that goes
--     against the practitioner and must carry a route to contest it; 15 §3.7's rejected row gives exactly that
--     ("E-31 shows the reason and 'Query this line' (17 pay query)"). Accepting a correction grants the time
--     asked for and contests nothing.
--   * `requires_second_approver` is false for both: neither §3.7 nor §5.1 names a second person, and the control
--     15 does name is the self-exclusion, which the command enforces.
--   * `is_c4` and `is_c10` are false for both. `is_c4` makes the kernel demand ≥ 1 evidence citation and a review
--     route and `is_c10` a challenge or appeal route (18 §4.1 step 2); `DecideTimeCorrection` passes neither, and
--     15 §3.7's route for a rejected correction is 17's pay query, not 18's appeal.
--   * `requires_field_qualification` is false for both: no `actorFieldId` is passed, and a true flag refuses the
--     command outright. The scope 15 names is the tenant, which `time_corrections:decide` already carries.
--   * `min_reasoning_chars` is the floor the command already enforces, so the database never refuses reasoning a
--     command accepted (the rule `20261010500000` set for labs): `reason` is `z.string().trim().min(1).max(1000)`,
--     so 1 for both.
--
-- [decided in build] `requires_snapshot` is FALSE for `reject`, and 15 §3.7 asks for one: "**DR**
-- `TIME-CORR/reject` with practitioner snapshot". The command passes no `snapshot`, so a true flag would refuse
-- the one command that records this action and the correction would stay `pending` for a different reason. The
-- flag is therefore false and the gap is reported rather than papered over: either `DecideTimeCorrection` passes
-- the snapshot 18 §4.1 step 1 renders, or §3.7 drops the requirement. The same shape
-- `20261016150200` recorded for 14's per-notice issue DR.
--
-- [decided in build] the code names. 15 names no reason code for either outcome, so each is the second half of
-- its own action -- the convention `20261009120100`, `20261016150200` and `20261016170100` all follow. The command
-- defaulted `reasonCode` to the single literal `'TIME-CORR-REVIEWED'`, which the taxonomy structurally cannot
-- hold (`ck_reason_codes__code` is `^[a-z][a-z0-9_]{1,63}$`, and `_record_decision` splits `reasonCode` on `/`
-- into family and code) and which said nothing about which way the decision went. It is replaced in the same
-- commit by the code of whichever action the outcome selects, so the Decision Record's reason and its action can
-- no longer disagree.
--
-- RLS: unchanged. Both tables keep the policies their own migrations set; this migration adds reference rows and
-- creates no object.

insert into standing.decision_action_types
  (action, owning_module, allowed_families, is_c4, is_c10, is_adverse, requires_second_approver,
   requires_field_qualification, requires_snapshot, min_reasoning_chars, default_commitments, allowed_actor_kinds) values
  ('TIME-CORR/accept', 'work', '{TIME-CORR}', false, false, false, false, false, false, 1, '{C1}',    '{staff}'),
  ('TIME-CORR/reject', 'work', '{TIME-CORR}', false, false, true,  false, false, false, 1, '{C1,C5}', '{staff}')
on conflict (action) do update set
  owning_module = excluded.owning_module, allowed_families = excluded.allowed_families, is_c4 = excluded.is_c4,
  is_c10 = excluded.is_c10, is_adverse = excluded.is_adverse, requires_second_approver = excluded.requires_second_approver,
  requires_field_qualification = excluded.requires_field_qualification, requires_snapshot = excluded.requires_snapshot,
  min_reasoning_chars = excluded.min_reasoning_chars,
  default_commitments = excluded.default_commitments, allowed_actor_kinds = excluded.allowed_actor_kinds;

-- The two reason codes. A published taxonomy version is frozen (18 §2.2, `reason_codes__freeze`), so the codes go
-- through `standing.seed_reason_codes`, which copies the published version into a new one, adds the codes and
-- publishes that -- the shape `DraftReasonCodeVersion` + `PublishReasonCodeVersion` produce at run time. It
-- returns 0 and changes nothing when every code is already present, so this migration is idempotent.
--
-- `practitioner_label_key` is set for both: a time correction is the practitioner's own request and both outcomes
-- are shown to them on E-31, so both need a practitioner-facing label. Keys only -- the wording stays Legal's
-- until the taxonomy is published for them (18 §3.7, `35` R-112). Neither code requires evidence (the evidence is
-- the Work log itself, which the DR's `facts` already carry as logged, requested and delta seconds) and neither
-- sets `allowed_scopes`, so neither needs an `in_flight_policy`.
select standing.seed_reason_codes(
  'Module 15 (work) time-correction reason codes: TIME-CORR/accept and TIME-CORR/reject for the delivery lead''s decision on a practitioner''s correction to their own Work log (15 sections 3.7, 5.1; C1, C5, D-55). Code names and labels decided in build for Legal review.',
  jsonb_build_array(
    jsonb_build_object(
      'family', 'TIME-CORR', 'code', 'accept',
      'practitioner_label_key', 'standing.reason.TIME-CORR.accept',
      'description', 'A correction to the Work log was accepted, so the corrected time stands (15 section 3.7).',
      'default_commitments', jsonb_build_array('C1')),
    jsonb_build_object(
      'family', 'TIME-CORR', 'code', 'reject',
      'practitioner_label_key', 'standing.reason.TIME-CORR.reject',
      'description', 'A correction to the Work log was not accepted, so the logged time stands; the practitioner may query the pay line it affects (15 section 3.7).',
      'default_commitments', jsonb_build_array('C1', 'C5'))
  )
);
