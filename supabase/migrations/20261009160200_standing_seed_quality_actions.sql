-- module: standing (reference data for 16 Quality)
-- class: expand
-- forward-fix: action rows are upserted by action; reason codes are added to the DRAFT taxonomy version only, never to
-- a published one (a published version changes only through REASON-CODES/publish of a new version).
--
-- The Decision Record actions of 16 (REVIEW/*, REFEREE/*, GOLD/*, METHOD/*, PILOT/*, AUTH/*) and their reason codes.
-- The families exist (20261008200200); these actions and codes did not, so every consequential 16 command would fail
-- with STANDING.UNKNOWN_ACTION. Flags follow 16 §5.1 and §6.1:
--   * field-qualified (C10): REFEREE/qualify|assign|assign_adjacent|end_assignment and REVIEW/* decided by a Referee
--     carry the decider's qualifying field.
--   * adverse (X6, human or a system executing a human DR): REVIEW/not_accepted and AUTH/restriction_proposed.
--   * snapshot (practitioner notified): REVIEW/* outcomes and AUTH/coaching reach the author; GOLD/METHOD/PILOT are
--     staff/lab internal, no snapshot.
-- Reason codes are the enumerations 16 names (challenge outcomes, retire reasons, pilot decisions, authenticity
-- outcomes) plus one code per action where the document names none [decided in build; reported].

insert into standing.decision_action_types
  (action, owning_module, allowed_families, is_c4, is_c10, is_adverse, requires_second_approver,
   requires_field_qualification, requires_snapshot, default_commitments, allowed_actor_kinds) values
  -- Reviews and challenges (16 §4.2, §4.3; C10)
  ('REVIEW/upheld',             'quality', '{REVIEW}',  true,  true,  false, false, true,  true,  '{C10}',        '{practitioner}'),
  ('REVIEW/revised',            'quality', '{REVIEW}',  true,  true,  false, false, true,  true,  '{C10}',        '{practitioner}'),
  ('REVIEW/overturned',         'quality', '{REVIEW}',  true,  true,  false, false, true,  true,  '{C10}',        '{practitioner}'),
  ('REVIEW/not_accepted',       'quality', '{REVIEW}',  true,  true,  true,  false, true,  true,  '{C10,C5,C1}',  '{practitioner,system}'),
  ('REVIEW/escalation_decided', 'quality', '{REVIEW}',  true,  true,  false, false, true,  true,  '{C10}',        '{practitioner}'),
  -- Referee status, assignment, calibration (16 §4.12; C10, C18)
  ('REFEREE/qualify',             'quality', '{REFEREE}', false, true,  false, false, true,  false, '{C10,C18}', '{staff}'),
  ('REFEREE/calibration_required','quality', '{REFEREE}', true,  true,  false, false, false, false, '{C10,C18}', '{staff}'),
  ('REFEREE/reinstate',           'quality', '{REFEREE}', true,  true,  false, false, false, false, '{C10,C18}', '{staff}'),
  ('REFEREE/assign',              'quality', '{REFEREE}', false, true,  false, false, true,  false, '{C10}',     '{staff}'),
  ('REFEREE/assign_adjacent',     'quality', '{REFEREE}', false, true,  false, false, true,  false, '{C10}',     '{staff}'),
  ('REFEREE/end_assignment',      'quality', '{REFEREE}', false, true,  false, false, true,  false, '{C10}',     '{staff,system}'),
  -- Gold sets (16 §4.5; C16, C3)
  ('GOLD/publish', 'quality', '{GOLD}', false, false, false, false, true,  false, '{C16,C3}', '{staff,practitioner}'),
  ('GOLD/retire',  'quality', '{GOLD}', false, false, false, false, false, false, '{C16}',    '{staff}'),
  -- Agreement method (16 §4.8.11; C6)
  ('METHOD/publish', 'quality', '{METHOD}', false, false, false, false, false, false, '{C6,C16}', '{staff}'),
  -- Pilot go / revise / stop (16 §4.7; lab decision, delivery lead)
  ('PILOT/go',     'quality', '{PILOT}', false, false, false, false, false, false, '{C1,C2}', '{lab_member,staff}'),
  ('PILOT/revise', 'quality', '{PILOT}', false, false, false, false, false, false, '{C1,C2}', '{lab_member,staff}'),
  ('PILOT/stop',   'quality', '{PILOT}', false, false, false, false, false, false, '{C1,C2}', '{lab_member,staff}'),
  -- Authenticity outcomes (16 §4.10; C16, C9, C4). restriction_proposed is adverse and reaches 25.
  ('AUTH/cleared',              'quality', '{AUTH}', true,  false, false, false, false, false, '{C16,C9,C4}', '{staff}'),
  ('AUTH/coaching',             'quality', '{AUTH}', true,  false, false, false, false, true,  '{C16,C9,C4}', '{staff}'),
  ('AUTH/restriction_proposed', 'quality', '{AUTH}', true,  false, true,  false, false, false, '{C16,C9,C4}', '{staff}')
on conflict (action) do update set
  owning_module = excluded.owning_module, allowed_families = excluded.allowed_families, is_c4 = excluded.is_c4,
  is_c10 = excluded.is_c10, is_adverse = excluded.is_adverse, requires_second_approver = excluded.requires_second_approver,
  requires_field_qualification = excluded.requires_field_qualification, requires_snapshot = excluded.requires_snapshot,
  default_commitments = excluded.default_commitments, allowed_actor_kinds = excluded.allowed_actor_kinds;

insert into standing.reason_codes (reason_code_version_id, family, code, practitioner_label_key, description, default_commitments)
select v.id, c.family, c.code, 'standing.reason.' || c.family || '.' || c.code, c.description, c.commitments
  from standing.reason_code_versions v
  cross join (values
    -- REVIEW outcomes used by DecideChallenge and DecideEscalatedReview (upheld/revised/overturned/not_accepted exist
    -- already from 20261008200200; escalation_decided adds its own code).
    ('REVIEW', 'escalation_decided', 'The escalated review was decided.',                                   '{C10}'::text[]),
    -- REFEREE (16 §4.12, §3.5)
    ('REFEREE', 'qualified',       'The practitioner is qualified to referee this field.',                   '{C10,C18}'),
    ('REFEREE', 'calibration_flag','A calibration flag requires recalibration before more reviews.',         '{C10,C18}'),
    ('REFEREE', 'field_match',     'Assigned to the project in their qualifying field.',                     '{C10}'),
    ('REFEREE', 'adjacent_field',  'Assigned in an adjacent field with a written reason (C10).',             '{C10}'),
    ('REFEREE', 'project_complete','Assignment ended: the project is complete.',                             '{C10}'),
    ('REFEREE', 'referee_request', 'Assignment ended at the Referee''s request.',                            '{C10}'),
    ('REFEREE', 'reassigned',      'Assignment ended: reassigned to another Referee.',                       '{C10}'),
    ('REFEREE', 'conflict',        'Assignment ended for a conflict of interest.',                           '{C10}'),
    -- GOLD (16 §4.5, §3.7)
    ('GOLD', 'publish',             'A gold set version was published as the reference.',                    '{C16,C3}'),
    ('GOLD', 'incorrect_reference', 'The reference value was wrong.',                                        '{C16}'),
    ('GOLD', 'leaked',              'The item or its reference leaked.',                                     '{C16}'),
    ('GOLD', 'standard_changed',    'The Standard changed and the reference no longer applies.',             '{C16,C3}'),
    ('GOLD', 'ambiguous',           'The item is ambiguous and has no single reference.',                    '{C16}'),
    ('GOLD', 'over_exposed',        'The item was served too many times.',                                   '{C16}'),
    -- METHOD (16 §4.8.11)
    ('METHOD', 'method_published',  'A new agreement method version was published.',                         '{C6,C16}'),
    -- PILOT (16 §4.7)
    ('PILOT', 'go',     'The pilot meets its exit criteria; proceed to production.',                         '{C1,C2}'),
    ('PILOT', 'revise', 'The pilot needs Standard or workflow revisions before production.',                 '{C1,C2}'),
    ('PILOT', 'stop',   'The pilot does not meet its criteria; stop.',                                       '{C1,C2}'),
    -- AUTH outcomes (16 §4.10)
    ('AUTH', 'no_substitution_found', 'No undisclosed AI use or substitution was found.',                    '{C16,C9,C4}'),
    ('AUTH', 'coaching_offered',      'Coaching and paid rework were offered.',                              '{C16,C9,C4}'),
    ('AUTH', 'evidence_standard_met', 'The AE-1 evidence standard was met; a restriction is proposed to 25.', '{C16,C9,C4}')
  ) as c(family, code, description, commitments)
 where v.version_no = 1 and v.status = 'draft'
on conflict (reason_code_version_id, family, code) do nothing;
