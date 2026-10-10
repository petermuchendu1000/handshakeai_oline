-- module: vetting
-- class: reference
-- forward-fix: reference rows are insert-or-update by natural key and never deleted; a later reference migration corrects a row.
--
-- Module 12 build: the consequential vetting actions in 18's action catalogue (35 R-112: "each later module seeds its
-- own actions in its own reference migration"), from the DR table of 12 §5, and the reason codes those actions need,
-- added to taxonomy v1 only while it is still a draft (18 §3.7: publication stays a two-person act after Legal writes
-- the practitioner wording; labels are i18n keys, no wording is invented).
-- [decided in build]
--   * The clock pause of an application is `CLOCK/application_pause` (owned by vetting) rather than a shared
--     `CLOCK/pause`, so no module owns another module's pauses.
--   * `QUAL-RESULT/revise` is not seeded: a revised result carries the source DR of 16's challenge or 18's appeal
--     decision and records none of its own (12 §5.1 ReviseQualificationResult).
--   * Code names where 12 names the action but no code: APP admit `meets_panel_requirements`, APP request_info
--     `information_needed`, CLOCK `waiting_for_applicant` / `requirements_changed` (12 §3.1), QUAL-RESULT
--     `qualified` / `not_qualified`, QUAL-DEF `version_published` / `qualification_retired` / `band_scheme_published`,
--     ELIGIBILITY `jurisdiction_set`.

insert into standing.decision_action_types
  (action, owning_module, allowed_families, is_c4, is_c10, is_adverse, requires_second_approver,
   requires_field_qualification, requires_snapshot, default_commitments, allowed_actor_kinds) values
  ('APP/admit',                'vetting', '{APP}',         false, false, false, false, true,  true,  '{C7,C8}',    '{staff}'),
  ('APP/waitlist',             'vetting', '{APP}',         true,  false, true,  false, true,  true,  '{C4,C7,C8}', '{staff}'),
  ('APP/decline',              'vetting', '{APP}',         true,  false, true,  false, true,  true,  '{C4,C8}',    '{staff}'),
  ('APP/request_info',         'vetting', '{APP}',         false, false, false, false, true,  true,  '{C8}',       '{staff}'),
  ('CLOCK/application_pause',  'vetting', '{CLOCK}',       false, false, false, false, false, false, '{C8}',       '{staff,system}'),
  ('QUAL-RESULT/issue',        'vetting', '{QUAL-RESULT}', false, true,  false, false, true,  true,  '{C8,C10}',   '{staff,practitioner}'),
  ('QUAL-DEF/publish',         'vetting', '{QUAL-DEF}',    false, false, false, true,  false, false, '{C1,C8}',    '{staff}'),
  ('QUAL-DEF/retire',          'vetting', '{QUAL-DEF}',    false, false, false, false, false, false, '{C8}',       '{staff}'),
  ('QUAL-DEF/band_scheme',     'vetting', '{QUAL-DEF}',    false, false, false, true,  false, false, '{C8}',       '{staff}'),
  ('ELIGIBILITY/set',          'vetting', '{ELIGIBILITY}', false, false, false, false, false, false, '{C7}',       '{staff}')
on conflict (action) do update set
  owning_module = excluded.owning_module, allowed_families = excluded.allowed_families, is_c4 = excluded.is_c4,
  is_c10 = excluded.is_c10, is_adverse = excluded.is_adverse, requires_second_approver = excluded.requires_second_approver,
  requires_field_qualification = excluded.requires_field_qualification, requires_snapshot = excluded.requires_snapshot,
  default_commitments = excluded.default_commitments, allowed_actor_kinds = excluded.allowed_actor_kinds;

insert into standing.reason_codes (reason_code_version_id, family, code, practitioner_label_key, description,
                                   required_evidence_types, min_evidence_count, excluded_sole_evidence_sources,
                                   standalone_banned, default_commitments)
select v.id, c.family, c.code, 'standing.reason.' || c.family || '.' || c.code, c.description, '{}'::text[], 0, '{}'::text[], false, c.commitments
  from standing.reason_code_versions v
  cross join (values
    ('APP',         'meets_panel_requirements', 'Meets the panel''s published requirements; admitted within forecast capacity (C7).', '{C7,C8}'::text[]),
    ('APP',         'information_needed',       'One named item is needed before a decision (12 §4.6).',                             '{C8}'),
    ('APP',         'appeal_reinstated',        'Reinstated after an upheld appeal: the remedy restores the application to a person (12 §4.7).', '{C8}'),
    ('CLOCK',       'waiting_for_applicant',    'Decision clock paused while the applicant provides a requested item.',              '{C8}'),
    ('CLOCK',       'requirements_changed',     'Decision clock paused because the target added a required step.',                   '{C8}'),
    ('QUAL-RESULT', 'qualified',                'Qualification result at or above the threshold band.',                              '{C8,C10}'),
    ('QUAL-RESULT', 'not_qualified',            'Qualification result below the threshold band.',                                    '{C8,C10}'),
    ('QUAL-DEF',    'version_published',        'A qualification version was published.',                                            '{C1,C8}'),
    ('QUAL-DEF',    'qualification_retired',    'A qualification was retired; results stay valid where accepted.',                   '{C8}'),
    ('QUAL-DEF',    'band_scheme_published',    'A score-band scheme version was published.',                                        '{C8}'),
    ('ELIGIBILITY', 'jurisdiction_set',         'Jurisdiction eligibility set or changed by the legal approver.',                    '{C7}')
  ) as c(family, code, description, commitments)
 where v.version_no = 1 and v.status = 'draft'
on conflict (reason_code_version_id, family, code) do nothing;
