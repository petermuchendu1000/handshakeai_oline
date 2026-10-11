-- module: standing
-- class: reference
-- forward-fix: reference rows are insert-or-update by natural key and never deleted; reason codes are added by
--              publishing the NEXT taxonomy version (standing.seed_reason_codes), never by editing a published one.
--
-- Integration fix for module 26 (platform). Four of 26's commands are consequential — they record a Decision
-- Record in their own transaction (26 §5.1) — and `standing.record_decision` validates three things before it
-- writes one: the action is registered in `standing.decision_action_types`, the reason code exists in the
-- PUBLISHED taxonomy version, and the subject type is registered. The subject types are all there
-- (`20261010510000`: `config_parameter`, `retention_policy`, `security_finding`, `incident`), but neither the
-- actions nor the reason codes were, so each of these four failed closed on a fresh database:
--
--   | Command                               | Action                 | Reason code              | Doc                |
--   |---------------------------------------|------------------------|--------------------------|--------------------|
--   | `platform.ApproveChange`              | `CONFIG/change`        | `CONFIG/config_change`   | 26 §4.8 item 2     |
--   | `platform.PublishRetentionPolicy`     | `RETENTION/publish`    | `RETENTION/publish`      | 26 §3.5, §5.1, C15 |
--   | `platform.AcceptSecurityRisk`         | `ACCESS/risk_accepted` | `ACCESS/risk_accepted`   | 26 §3.11           |
--   | `platform.RecordBreachAssessment`     | `BREACH/assess`        | `BREACH/breach_assessed` | 26 §4.13 item 5    |
--
-- Why this is a `standing` migration and not a `platform` one: `35` R-112 makes families and actions data, and the
-- pattern every later module follows is a reference migration in the owning schema
-- (`20261010500000_standing_seed_labs_decision_actions.sql` does exactly this for 13). The four FAMILIES are
-- already seeded and already owned by `platform` (`20261008200200`: ACCESS, BREACH, CONFIG, RETENTION).
--
-- Why the codes go through `standing.seed_reason_codes` and not an insert into version 1: version 1 is
-- `published` as of `20261010590000`, and a published version is frozen (18 §2.2, `reason_codes__freeze`).
-- The function copies the published version into a new one, adds the codes and publishes that — the same shape
-- `DraftReasonCodeVersion` + `PublishReasonCodeVersion` produce at run time. It returns 0 and changes nothing
-- when every code is already present, so this migration is idempotent.
--
-- [decided in build] the action flags are not tabulated per action in 26, so they follow what the commands
-- themselves already enforce:
--   * `requires_second_approver` is true for all four. Every one is a documented two-person decision and every
--     one passes a second approver to `recordDecision` (`ApproveChange` passes the proposer, so an approval of a
--     proposal nobody made now fails — which is the two-person rule, not a regression).
--   * `is_adverse`, `is_c4` and `is_c10` are false throughout: none of the four restricts a practitioner's
--     standing or access, so none may demand C4's evidence and review route or C10's challenge route.
--   * `requires_snapshot` is false: 18's snapshot is a rendered practitioner message, and none of these four
--     decisions is delivered to a practitioner.
--   * `requires_field_qualification` is false (26 names no field-qualified decider).
--   * `min_reasoning_chars` is 3, which is the floor 26's own `reasonText` (`z.string().min(3)`) already
--     enforces on every one of these commands. The catalogue default of 40 would make the database refuse
--     reasoning the command had just accepted, which is a defect rather than a policy. [reported to 26: if 40 is
--     the intended floor, `reasonText` is where it belongs, and this row follows it]
--   * `allowed_actor_kinds` is `{staff}`: all four authorize staff roles only (`config:configure`,
--     `legal_approver`/`data_owner`, `security_admin`).
--   * `default_commitments` is exactly what each command passes to `recordDecision`, because
--     `record_decision` requires the action's and the code's commitments to be a SUBSET of the ones the command
--     passes (`v_required <@ v_commitments`, else `STANDING.COMMITMENTS_REMOVED`): `CONFIG/change` and
--     `ACCESS/risk_accepted` pass none, `RETENTION/publish` passes C15, `BREACH/assess` passes C15 and C16.

insert into standing.decision_action_types
  (action, owning_module, allowed_families, is_c4, is_c10, is_adverse, requires_second_approver,
   requires_field_qualification, requires_snapshot, min_reasoning_chars, default_commitments, allowed_actor_kinds) values
  ('CONFIG/change',        'platform', '{CONFIG}',    false, false, false, true, false, false, 3, '{}',        '{staff}'),
  ('RETENTION/publish',    'platform', '{RETENTION}', false, false, false, true, false, false, 3, '{C15}',     '{staff}'),
  ('ACCESS/risk_accepted', 'platform', '{ACCESS}',    false, false, false, true, false, false, 3, '{}',        '{staff}'),
  ('BREACH/assess',        'platform', '{BREACH}',    false, false, false, true, false, false, 3, '{C15,C16}', '{staff}')
on conflict (action) do update set
  owning_module = excluded.owning_module, allowed_families = excluded.allowed_families, is_c4 = excluded.is_c4,
  is_c10 = excluded.is_c10, is_adverse = excluded.is_adverse, requires_second_approver = excluded.requires_second_approver,
  requires_field_qualification = excluded.requires_field_qualification, requires_snapshot = excluded.requires_snapshot,
  min_reasoning_chars = excluded.min_reasoning_chars, default_commitments = excluded.default_commitments,
  allowed_actor_kinds = excluded.allowed_actor_kinds;

-- The four reason codes, as the next published taxonomy version. `practitioner_label_key` is null for all four:
-- their families carry no practitioner label in `standing.reason_code_families`, because none of these decisions
-- is shown to a practitioner, and 18 §3.7 forbids inventing practitioner wording here. No evidence is required
-- (none is an adverse finding about a person) and no `allowed_scopes`, so no `in_flight_policy`.
select standing.seed_reason_codes(
  'Platform (26) consequential commands: CONFIG/config_change, RETENTION/publish, ACCESS/risk_accepted and BREACH/breach_assessed.',
  jsonb_build_array(
    jsonb_build_object(
      'family', 'CONFIG', 'code', 'config_change',
      'description', 'A configuration parameter or feature flag was changed through an approved two-person change proposal (26 §4.8).',
      'default_commitments', jsonb_build_array()),
    jsonb_build_object(
      'family', 'RETENTION', 'code', 'publish',
      'description', 'A retention policy version was published, with the notice period its category requires (26 §3.5, C15).',
      'default_commitments', jsonb_build_array('C15')),
    jsonb_build_object(
      'family', 'ACCESS', 'code', 'risk_accepted',
      'description', 'A security finding that is not critical was accepted as a known risk by two people (26 §3.11).',
      'default_commitments', jsonb_build_array()),
    jsonb_build_object(
      'family', 'BREACH', 'code', 'breach_assessed',
      'description', 'A personal-data breach was assessed: risk level, regimes, and whether the authority and the people affected are notified (26 §4.13, ADR-0019).',
      'default_commitments', jsonb_build_array('C15', 'C16'))
  )
);

select platform.apply_schema_ownership('standing');
