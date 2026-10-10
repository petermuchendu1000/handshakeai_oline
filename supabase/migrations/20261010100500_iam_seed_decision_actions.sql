-- module: iam
-- class: reference
-- forward-fix: reference rows are insert-or-update by natural key and never deleted; a later reference migration corrects a row.
--
-- Module 10's consequential actions in 18's action catalogue (10 §5.1, §11 Q-10-1; 35 R-112). The M2 seed
-- (20261008200200) created the families ACCESS and ACCOUNT with owner_module 'iam' but no actions or reason
-- codes; without them every consequential IAM command fails closed, which is correct but makes A-29
-- unusable. Reason codes are added to the taxonomy only while version 1 is still a draft (18 §3.7: publishing
-- it stays a two-person act after Legal writes the practitioner wording); labels are i18n keys, so no wording
-- is invented here.
--
-- requires_second_approver marks the actions whose DR must name a second person (C16, I-10-03). Break-glass
-- is deliberately NOT one of them: it is granted immediately and reviewed after the fact within 24 hours
-- (10 §4.5 item 4), which is what SLA-BREAK-GLASS-REVIEW measures.

insert into standing.decision_action_types
  (action, owning_module, allowed_families, is_c4, is_c10, is_adverse, requires_second_approver,
   requires_field_qualification, requires_snapshot, default_commitments, allowed_actor_kinds) values
  ('ACCESS/grant',           'iam', '{ACCESS}',  false, false, false, true,  false, false, '{C16}',    '{staff,system}'),
  ('ACCESS/revoke',          'iam', '{ACCESS}',  false, false, false, false, false, false, '{C16}',    '{staff,system}'),
  ('ACCESS/confirm',         'iam', '{ACCESS}',  false, false, false, false, false, false, '{C16}',    '{staff,system}'),
  ('ACCESS/break_glass',     'iam', '{ACCESS}',  false, false, false, false, false, false, '{C16}',    '{staff}'),
  ('ACCESS/mfa_reset',       'iam', '{ACCESS}',  false, false, false, false, false, false, '{C15,C16}','{staff}'),
  ('ACCESS/db_break_glass',  'iam', '{ACCESS}',  false, false, false, false, false, false, '{C16}',    '{staff}'),
  ('ACCESS/key_destroyed',   'iam', '{ACCESS}',  false, false, false, false, false, false, '{C15,C16}','{staff}'),
  -- The person asked us to delete their account: not adverse, and never a forfeiture of pay (C5).
  ('ACCOUNT/delete_on_request', 'iam', '{ACCOUNT}', false, false, false, false, false, false, '{C5,C15}', '{practitioner,staff,system}')
on conflict (action) do update set
  owning_module = excluded.owning_module, allowed_families = excluded.allowed_families, is_c4 = excluded.is_c4,
  is_c10 = excluded.is_c10, is_adverse = excluded.is_adverse, requires_second_approver = excluded.requires_second_approver,
  requires_field_qualification = excluded.requires_field_qualification, requires_snapshot = excluded.requires_snapshot,
  default_commitments = excluded.default_commitments, allowed_actor_kinds = excluded.allowed_actor_kinds;

insert into standing.reason_codes (reason_code_version_id, family, code, practitioner_label_key, description,
                                   required_evidence_types, min_evidence_count, excluded_sole_evidence_sources,
                                   standalone_banned, default_commitments)
select v.id, c.family, c.code,
       case when c.family = 'ACCOUNT' then 'standing.reason.' || c.family || '.' || c.code else null end,
       c.description, '{}'::text[], 0, '{}'::text[], false, c.commitments
  from standing.reason_code_versions v
  cross join (values
    -- ACCESS is staff-only (the M2 seed gives the family no practitioner label), so these codes carry none.
    ('ACCESS',  'role_needed_for_work',    'The role is needed for work the person is assigned to.',                  '{C16}'::text[]),
    ('ACCESS',  'project_support',         'Support of a named client project, with a ticket or project reference.',   '{C16}'),
    ('ACCESS',  'incident_response',       'Response to a named incident.',                                           '{C16}'),
    ('ACCESS',  'cover_for_absence',       'Temporary cover for an absent colleague.',                                 '{C16}'),
    ('ACCESS',  'review_confirmed',        'Confirmed in the quarterly access review and re-issued.',                 '{C16}'),
    ('ACCESS',  'review_not_confirmed',    'Not confirmed in the quarterly access review; the grant ends.',            '{C16}'),
    ('ACCESS',  'no_longer_needed',        'The access is no longer needed.',                                          '{C16}'),
    ('ACCESS',  'self_relinquished',       'The grantee gave the access up.',                                          '{C16}'),
    ('ACCESS',  'offboarding',             'The person is leaving; every grant ends.',                                 '{C16}'),
    ('ACCESS',  'security_incident',       'Revoked as part of a security incident.',                                  '{C16}'),
    ('ACCESS',  'identity_reverified',     'Identity re-verified by a person before two-step sign-in was reset.',      '{C15,C16}'),
    -- ACCOUNT has a practitioner label key (the M2 seed declares one for the family).
    ('ACCOUNT', 'user_request',            'The person asked us to delete their account.',                            '{C5,C15}'),
    ('ACCOUNT', 'support_request',         'The person asked support to cancel or carry out the deletion for them.',   '{C5,C15}')
  ) as c(family, code, description, commitments)
 where v.version_no = 1 and v.status = 'draft'
on conflict (reason_code_version_id, family, code) do nothing;

-- ---------------------------------------------------------------------------------------------------------
-- SLA-BREAK-GLASS-REVIEW (10 §4.5 item 4, §11 Q-10-10; 35 R-136). The resolution says 26 seeds it, and 26
-- has not; without the definition `platform.start_clock` raises PLATFORM.DEFINITION_MISSING and
-- `iam.InvokeBreakGlass` cannot run at all, so 10 seeds it with owner_module 'iam' (10 §5.1: IAM starts the
-- clock; 25 opens the post-hoc review task on the event). Internal: no practitioner page, no ledger metric.
-- [decided in build: owner_module 'iam' and a 24-hour calendar-hours target. Reported to 26.]
-- ---------------------------------------------------------------------------------------------------------
insert into platform.config_parameters (key, owner_module, value_type, unit, description)
values ('iam.break_glass_review_hours', 'iam', 'int', 'hours',
        'How long a break-glass grant has before its post-hoc review is overdue (10 §4.5 item 4, 35 R-136).')
on conflict (key) do update set description = excluded.description, unit = excluded.unit;

insert into platform.config_parameter_versions (parameter_id, version_no, value, effective_from, reason, set_by_user_id)
select p.id, 1, '24'::jsonb, pg_catalog.now(), 'Build default from 10 §4.5 item 4 (24 h post-hoc review)',
       '00000000-0000-0000-0000-000000000000'
  from platform.config_parameters p where p.key = 'iam.break_glass_review_hours'
on conflict (parameter_id, version_no) do nothing;

insert into platform.sla_definitions (clock_code, version_no, status, name, starts_on, stops_on, unit,
    target_parameter_key, calendar_rule, allows_explicit_due_at, allowed_pause_reasons,
    allowed_extension_reasons, commitment_ids, owner_module, effective_from)
values ('SLA-BREAK-GLASS-REVIEW', 1, 'active', 'Break-glass post-hoc review', 'InvokeBreakGlass',
        'ops review of the break-glass grant', 'hours', 'iam.break_glass_review_hours', 'contracting_entity',
        -- commitment_ids stays empty: an active C-linked clock needs an A-27 sign-off reference (00 §12.2),
        -- and this clock is an internal staff control with no practitioner-facing promise. A-27 tracks C16's
        -- two-person coverage separately. [decided in build]
        false, '{}'::text[], '{}'::text[], '{}'::text[], 'iam', pg_catalog.now())
on conflict (clock_code, version_no) do nothing;
