-- module: standing
-- class: reference
-- forward-fix: reference rows are insert-or-update by natural key and never deleted; reason codes are added by
--              publishing the NEXT taxonomy version (standing.seed_reason_codes), never by editing a published one.
--
-- A `standing` migration for module 14's actions, following the pattern `20261010500000` set for 13 and
-- `20261011000000` for 26: `35` R-112 makes families and actions data, and the reference migration lives in the
-- owning schema. The INTAKE and PANEL families are already seeded and already carry `owner_module = 'staffing'`.
--
-- Module 14's supply-side actions in 18's action catalogue, and the reason codes they need.
--
-- `35` R-112 settles who does this: "each later module seeds its own actions in its own reference migration"
-- (quoted in `20261009120100_vetting_seed_decision_actions.sql`). Every other module did -- iam 8 actions, labs
-- 17, ops 24, pay 21, quality 20, record 13, standing 11, vetting 10, and so on -- and module 14 never did.
-- `standing.decision_action_types` held ZERO rows for `owning_module = 'staffing'` on a clean database.
--
-- That is not a missing catalogue entry, it is a closed door. `standing._record_decision` resolves the action
-- first and raises `STANDING.UNKNOWN_ACTION` when there is no row, and `standing.decision_records.action` carries
-- a foreign key to this table, so a DR for an unlisted action cannot be written at all. Every consequential
-- command in 14 records a DR in its own transaction (14 section 8), so every one of them was refused. Measured on
-- a clean 139-migration database with the seeded slice world:
--
--   staffing.SetPanelIntake -> STANDING.UNKNOWN_ACTION {"detail":"INTAKE/set"}
--
-- which is the step that opens a panel's intake at all (C7 Work-First Intake), with `AdmitToPanel`'s capacity
-- outcome, promotion from the waitlist, leaving a panel and every published expected wait behind the same door.
-- 14 section 11 Q-2 listed exactly these families and was marked "Resolved by `35` R-112" because the FAMILIES
-- were seeded in `standing.reason_code_families` -- INTAKE, PANEL, PLACEMENT, MATCH-POLICY, MATCH-SKIP, SIGN,
-- REFERRAL all exist -- but not one action and not one reason code inside them ever was.
--
-- WHAT THIS MIGRATION SEEDS: the supply half of 14 (14 section 2.2 "Supply: panels, intake, forecasts,
-- waitlists"), which is the whole INTAKE and PANEL vocabulary, taken from the DR columns of 14 sections 3.1, 3.2,
-- 4.1, 4.2 and 8 and from the actions the module's code actually records.
--
-- WHAT IT DOES NOT SEED, deliberately and reported rather than guessed: the demand half's actions --
-- `PLACEMENT/start`, `PLACEMENT/rate_raise`, `PLACEMENT/extend`, `MATCH-POLICY/publish`, `REFERRAL/qualify`,
-- `REFERRAL/disqualify`, `SIGN/engagement_document`, and the `ENG-END/*` additions 14 records
-- (`amend`, `approve_batch`, `hours_reduced`, `practitioner_agreement`, `withdraw`, plus the per-reason notice
-- actions `issue-ending-notice` derives from the notice's own reason code). Each of those needs a C2 or C4
-- judgement this migration will not make on its own: an ending notice is the C2 path and a quality-based ending
-- is routed through an account review (C4), so `is_adverse`, `is_c4` and the evidence minimum on each of their
-- reason codes decide whether a practitioner gets an appeal route and what evidence a staff member must attach.
-- Getting that wrong would silently weaken a commitment control, which is worse than the clear
-- `STANDING.UNKNOWN_ACTION` they raise today. They are listed in `docs/founder_decisions_needed.md` with the one
-- question each needs answered, and 14's offers, placements and endings stay refused until they are seeded.
--
-- [decided in build], each from the document that states the behaviour:
--   * `INTAKE/set` has `requires_second_approver = false`. The second approver is CONDITIONAL in 14 -- required
--     only when `places_set > places_recommended` (section 3.1, section 4.2 "Above recommendation requires a
--     second approver with `intake:approve`") -- and `SetPanelIntake` enforces exactly that and refuses
--     `STAFFING.SECOND_APPROVER_REQUIRED`. A catalogue flag of true would demand two people for every intake
--     change, including closing a panel, which no document asks for. Same shape as labs' `STD-CHANGE/*`.
--   * `PANEL/waitlist` is not adverse and not C4. 14 section 4.1 item 2: the capacity conversion is
--     "favourable-neutral (admitted to the line, not declined)", it cites 12's `APP/admit` DR as
--     `related_dr_id`, and it is 12's own `APP/waitlist` -- already seeded by vetting as adverse and C4 with its
--     appeal route -- that carries the appealable waitlist decision (D-47, `35` R-165).
--   * Actor kinds follow the commands that record each action: `INTAKE/set` is supply_ops only (section 8);
--     `INTAKE/forecast_lapsed` is the system DR of the forecast job (section 3.3); `INTAKE/publish_wait` is
--     "supply_ops; system (daily)" (section 8); `PANEL/admit_from_waitlist` is written by
--     `PromoteFromWaitlist` inside `SetPanelIntake`'s transaction, so under the staff actor as well as the
--     system one (section 3.2); `PANEL/leave` is "actor practitioner or system" (section 3.2), the system case
--     being `iam.account_deletion.completed`.
--   * `default_commitments` is exactly what each command passes to `recordDecision`, because `record_decision`
--     requires the action's and the code's commitments to be a SUBSET of the command's (`v_required <@
--     v_commitments`, else `STANDING.COMMITMENTS_REMOVED`). All six pass `['C7']`, so all six are `{C7}` --
--     `PANEL/waitlist` carries C8's admission decision from 12 but passes only C7 itself.
--   * `requires_snapshot = false` throughout: 14 passes no subject snapshot for any of these, and no section of
--     14 asks for one. (Vetting's `APP/*` do require one, which is why they set it.)
--   * Reason-code names: the families are 14's and the document names no codes inside them, so each code is the
--     second half of the action it belongs to, which is what `decide()` in
--     `modules/staffing/src/commands/_shared.ts` already sends (`reasonCode: d.reasonCode ?? d.action`).
--   * `practitioner_label_key` is set only where a practitioner is shown the decision -- the two membership
--     outcomes and leaving (E-05, E-14) -- and is null for the three INTAKE decisions, which are staff decisions
--     on A-05 (14 section 2.2 records the published wait as "public values; staff-only reason"). Keys only; no
--     practitioner wording is invented here, which stays Legal's before the taxonomy is published (`35` R-112).
--
-- Added to taxonomy version 1 only while it is still a draft, exactly as module 12 and 18 do: publication is a
-- two-person staff act after Legal writes the wording (18 section 3.7), and `DraftReasonCodeVersion` copies the
-- current version's codes forward, so a code added to the draft reaches every later version.
--
-- RLS: unchanged. Both tables keep the policies their own migrations set
-- (`decision_action_types` is staff/system/writer select only, `reason_codes` likewise with a
-- `writer_standing` insert policy); this migration adds reference rows and creates no object.

insert into standing.decision_action_types
  (action, owning_module, allowed_families, is_c4, is_c10, is_adverse, requires_second_approver,
   requires_field_qualification, requires_snapshot, default_commitments, allowed_actor_kinds) values
  ('INTAKE/set',                'staffing', '{INTAKE}', false, false, false, false, false, false, '{C7}',    '{staff}'),
  ('INTAKE/forecast_lapsed',    'staffing', '{INTAKE}', false, false, false, false, false, false, '{C7}',    '{system}'),
  ('INTAKE/publish_wait',       'staffing', '{INTAKE}', false, false, false, false, false, false, '{C7}',    '{staff,system}'),
  ('PANEL/waitlist',            'staffing', '{PANEL}',  false, false, false, false, false, false, '{C7}',    '{staff,system}'),
  ('PANEL/admit_from_waitlist', 'staffing', '{PANEL}',  false, false, false, false, false, false, '{C7}',    '{staff,system}'),
  ('PANEL/leave',               'staffing', '{PANEL}',  false, false, false, false, false, false, '{C7}',    '{practitioner,system}')
on conflict (action) do update set
  owning_module = excluded.owning_module, allowed_families = excluded.allowed_families, is_c4 = excluded.is_c4,
  is_c10 = excluded.is_c10, is_adverse = excluded.is_adverse, requires_second_approver = excluded.requires_second_approver,
  requires_field_qualification = excluded.requires_field_qualification, requires_snapshot = excluded.requires_snapshot,
  default_commitments = excluded.default_commitments, allowed_actor_kinds = excluded.allowed_actor_kinds;

-- Taxonomy version 1 is `published` as of `20261010590000`, and a published version is frozen (18 §2.2,
-- `reason_codes__freeze`), so the codes go through `standing.seed_reason_codes`: it copies the published version
-- into a new one, adds the codes and publishes that -- the same shape `DraftReasonCodeVersion` +
-- `PublishReasonCodeVersion` produce at run time. It returns 0 and changes nothing when every code is already
-- present, so this migration is idempotent.
--
-- `practitioner_label_key` follows the family: `standing.reason_code_families` carries
-- `standing.reason_family.PANEL` for PANEL and NULL for INTAKE, so the three membership codes get a key and the
-- three intake codes do not. Keys only -- the practitioner wording stays Legal's (18 §3.7). No code requires
-- evidence (none is an adverse finding about a person) and none sets `allowed_scopes`, so none needs an
-- `in_flight_policy`.
select standing.seed_reason_codes(
  'Module 14 (staffing) supply-side reason codes: INTAKE/set, INTAKE/forecast_lapsed, INTAKE/publish_wait, PANEL/waitlist, PANEL/admit_from_waitlist and PANEL/leave (14 sections 3.1-3.3, 4.1-4.2, 8; 35 R-112, resolving 14 Q-2 for the supply half). Code names and labels decided in build for Legal review; 14''s offer, placement, ending, referral and matching actions are not yet seeded.',
  jsonb_build_array(
    jsonb_build_object(
      'family', 'INTAKE', 'code', 'set',
      'description', 'A versioned intake decision for a panel: places opened, the waitlist order rule, and the reason, with a second approver above the forecast recommendation (14 section 3.1).',
      'default_commitments', jsonb_build_array('C7')),
    jsonb_build_object(
      'family', 'INTAKE', 'code', 'forecast_lapsed',
      'description', 'The demand forecast is no longer current, so intake fails closed to waitlist only (14 section 3.3, Work-First Intake).',
      'default_commitments', jsonb_build_array('C7')),
    jsonb_build_object(
      'family', 'INTAKE', 'code', 'publish_wait',
      'description', 'A staff member published an expected wait longer than the computed one; the published wait is never shorter (14 section 4.2).',
      'default_commitments', jsonb_build_array('C7')),
    jsonb_build_object(
      'family', 'PANEL', 'code', 'waitlist',
      'practitioner_label_key', 'standing.reason.PANEL.waitlist',
      'description', 'The panel had no open place when the vetting decision admitted the practitioner, so they join the line for the next opening (14 section 4.1).',
      'default_commitments', jsonb_build_array('C7')),
    jsonb_build_object(
      'family', 'PANEL', 'code', 'admit_from_waitlist',
      'practitioner_label_key', 'standing.reason.PANEL.admit_from_waitlist',
      'description', 'A place opened and the practitioner was admitted in the panel''s published waitlist order (14 section 4.2).',
      'default_commitments', jsonb_build_array('C7')),
    jsonb_build_object(
      'family', 'PANEL', 'code', 'leave',
      'practitioner_label_key', 'standing.reason.PANEL.leave',
      'description', 'The practitioner left the panel, or their account was closed; never a staff removal, which is a C4 restriction (14 section 3.2).',
      'default_commitments', jsonb_build_array('C7'))
  )
);
