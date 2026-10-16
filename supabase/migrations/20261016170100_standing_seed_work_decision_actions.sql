-- module: standing
-- class: reference
-- forward-fix: reference rows are insert-or-update by natural key and never deleted; reason codes are added by
--              publishing the NEXT taxonomy version (standing.seed_reason_codes), never by editing a published one.
--
-- Module 15's two actions in 18's action catalogue (`35` R-112: "each later module seeds its own actions in its own
-- reference migration"), from 15 §3.4 and §5.1. `standing.decision_action_types` held ZERO rows for
-- `owning_module = 'work'` on a clean database, so both of 15's Decision Records were refused by
-- `standing._record_decision` with `STANDING.UNKNOWN_ACTION` -- and because
-- `standing.decision_records.action` carries a foreign key to this table, neither could have been written even if
-- the action check had passed. Measured on a clean 141-migration database: both.
--
-- What was blocked:
--   `CONFIG/publish`      15 §3.4 `draft → scheduled`: a `judgment` change to the brief configuration of an OPEN
--                         engagement, which is "what work is judged by" and only takes effect behind a 13 Standard
--                         release with notice and grace (C3 Rule Lock, I3). 15 §5.1 `PublishBriefConfigVersion`.
--                         The other publish paths (initial, presentation-only, estimate-only, and any change before
--                         the engagement opens) record no DR and were never affected.
--   `TIME-CREDIT/outage`  15 §4.13, §5.1 `CreditOutageTime` (D-35): the C1 Work log credit for time a platform
--                         incident cost, "automatic, never on request", with "no credit applied without" a DR. So
--                         no outage credit could be applied at all.
--
-- WHERE EACH COLUMN COMES FROM (15 unless stated; 18 §2.2 defines each flag):
--   * `default_commitments` is exactly what each command passes to `recordDecision`, because `record_decision`
--     requires the action's and the code's commitments to be a SUBSET of the command's (`v_required <@
--     v_commitments`, else `STANDING.COMMITMENTS_REMOVED`): `{C3}` for the configuration publish (15 §1.3 "C3 Rule
--     Lock … a configuration change on an open engagement only takes effect through a Standard release") and
--     `{C1}` for the outage credit (15 §1.3 "C1 Whole-Time Pay … automatic outage credit (D-35)").
--   * `allowed_actor_kinds` for `CONFIG/publish` is `{staff,lab_member}`: 15 §3.4's guard is "Staff
--     `brief_configs:write` or lab `standards:write` (13 permission) on the project", which is what
--     `mayWriteConfigs` tests. `TIME-CREDIT/outage` is `{system}` (15 §5.1 actor `system`).
--   * `requires_second_approver` is true for `CONFIG/publish`. 15 §5.1 names the actors "staff Standards Author +
--     lab approver (same two as a Standard release, D-44)", 15 §6.1 marks it `2p` in both columns, and Ops §0.5
--     carries the same rule for the release it rides on (`standards.publish`, 25 §4.12). It is unconditional on the
--     only transition that records this DR -- §3.4 `draft → scheduled`, i.e. a judgment change on an open
--     engagement -- so the catalogue can enforce it. [decided in build: `work.PublishBriefConfigVersion`'s input
--     makes `secondApproverUserId` OPTIONAL and the command has no domain guard for it, so this flag is the only
--     place D-44 is enforced; without it the two-person rule does not exist. A caller that omits the approver now
--     gets `STANDING.SECOND_APPROVER_REQUIRED`, which is the refusal D-44 asks for, not a closed door. Reported:
--     the input should be required on the judgment path.]
--   * `is_adverse` is false for both. `TIME-CREDIT/outage` is named "favourable" by 15 §5.1 in so many words, and a
--     configuration publish is not a decision about a practitioner: its subject is a `brief_config_version`, it
--     carries no `subjectPractitionerId`, and the practitioner's protection is the release's notice and grace
--     (C3), which §3.4 makes a precondition. This is the same reading `20261010500000` recorded for labs'
--     `STD-CHANGE/*`, the release decisions these configuration changes ride on.
--   * `is_c4` and `is_c10` are false for both: `is_c4` makes the kernel demand ≥ 1 evidence citation and a review
--     route, `is_c10` a `challenge`/`appeal` route (18 §4.1 step 2), and neither command passes either; 15 §1.3
--     claims neither commitment for these controls.
--   * `requires_field_qualification` is false for both. Ops §0.5 does give the Standard release a field gate
--     (`standards.publish`, 25 §4.12), but labs' own release actions were seeded false for the same reason that
--     holds here: no `actorFieldId` is passed, so a true flag refuses the command outright. (The gate's absence on
--     this path is reported with labs', not patched here.)
--   * `requires_snapshot` is false for both: 18 §2.2 reads it as "practitioner is notified", and neither command
--     passes a `snapshot`. 15 notifies through the release's notice and grace (13 §3.15) and, for a credit, through
--     `work.work_session.credited` and the Work log the practitioner reads on S-09/S-12.
--   * `min_reasoning_chars` is the floor each command already enforces, so the database never refuses reasoning a
--     command accepted (the rule `20261010500000` set for labs): 1 for `CONFIG/publish`, whose `reasoning` input is
--     `min(1)` and optional with a 98-character fallback in code, and 40 (the catalogue default) for
--     `TIME-CREDIT/outage`, whose two reasoning sentences are built in code and are both over 40 characters.
--
-- [decided in build] the `CONFIG` family is owned by `platform` in `standing.reason_code_families` and already
-- carries platform's `CONFIG/change` action, while this action is work's. Nothing couples the two:
-- `_record_decision` checks only that the code's family is in the action's `allowed_families`, and `owning_module`
-- is matched against the producing module. 15 §3.4 names this DR `CONFIG/publish` verbatim, so the name follows the
-- document -- the same reasoning `20261010500000` recorded for labs' `CLOCK/pause` beside vetting's
-- `CLOCK/application_pause`.
--
-- RLS: unchanged. Both tables keep the policies their own migrations set; this migration adds reference rows and
-- creates no object.

insert into standing.decision_action_types
  (action, owning_module, allowed_families, is_c4, is_c10, is_adverse, requires_second_approver,
   requires_field_qualification, requires_snapshot, min_reasoning_chars, default_commitments, allowed_actor_kinds) values
  ('CONFIG/publish',     'work', '{CONFIG}',      false, false, false, true,  false, false,  1, '{C3}', '{staff,lab_member}'),
  ('TIME-CREDIT/outage', 'work', '{TIME-CREDIT}', false, false, false, false, false, false, 40, '{C1}', '{system}')
on conflict (action) do update set
  owning_module = excluded.owning_module, allowed_families = excluded.allowed_families, is_c4 = excluded.is_c4,
  is_c10 = excluded.is_c10, is_adverse = excluded.is_adverse, requires_second_approver = excluded.requires_second_approver,
  requires_field_qualification = excluded.requires_field_qualification, requires_snapshot = excluded.requires_snapshot,
  min_reasoning_chars = excluded.min_reasoning_chars,
  default_commitments = excluded.default_commitments, allowed_actor_kinds = excluded.allowed_actor_kinds;

-- The reason codes the two actions record under. Taxonomy version 1 is `published` as of `20261010590000` and a
-- published version is frozen (18 §2.2, `reason_codes__freeze`), so the codes go through
-- `standing.seed_reason_codes`, which copies the published version into a new one, adds the codes and publishes
-- that -- the shape `DraftReasonCodeVersion` + `PublishReasonCodeVersion` produce at run time. It returns 0 and
-- changes nothing when every code is already present, so this migration is idempotent.
--
-- Code names: 15 names neither code, so each is the second half of the action it belongs to, which is the
-- convention `20261016150200` and `20261009120100` already follow and the form `_record_decision` requires -- it
-- splits `reasonCode` on `/` into family and code, so a reason code that is not `FAMILY/code` can never resolve.
-- Both of 15's call sites passed exactly that (`'CONFIG-PUBLISH'` and `'TIME-CREDIT-OUTAGE'`), which the taxonomy
-- structurally cannot hold (`ck_reason_codes__code` is `^[a-z][a-z0-9_]{1,63}$` and the family must be a seeded
-- one), so the two literals are corrected in the same commit as this migration.
--
-- `practitioner_label_key` follows the family, as `20261016150200` did: `standing.reason_code_families` carries
-- `standing.reason_family.TIME-CREDIT` for `TIME-CREDIT` and NULL for `CONFIG` (a staff and lab decision, whose
-- practitioner-facing half is the Standard release's own notice). Keys only -- the practitioner wording stays
-- Legal's until the taxonomy is published for them (18 §3.7, `35` R-112). Neither code requires evidence and
-- neither sets `allowed_scopes`, so neither needs an `in_flight_policy`.
select standing.seed_reason_codes(
  'Module 15 (work) reason codes: CONFIG/publish for a judgment brief-configuration change carried by a Standard release (15 sections 3.4, 5.1; C3) and TIME-CREDIT/outage for the automatic Work log credit for a platform incident (15 sections 4.13, 5.1; C1, D-35). Code names and labels decided in build for Legal review.',
  jsonb_build_array(
    jsonb_build_object(
      'family', 'CONFIG', 'code', 'publish',
      'description', 'A judgment change to the brief configuration of an open engagement, which takes effect only behind a published Standard release with notice and grace (15 section 3.4).',
      'default_commitments', jsonb_build_array('C3')),
    jsonb_build_object(
      'family', 'TIME-CREDIT', 'code', 'outage',
      'practitioner_label_key', 'standing.reason.TIME-CREDIT.outage',
      'description', 'Work log time lost to a resolved platform incident, credited automatically and never on request (15 section 4.13).',
      'default_commitments', jsonb_build_array('C1'))
  )
);
