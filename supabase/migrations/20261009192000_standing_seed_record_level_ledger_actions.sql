-- module: standing (reference data for 19 and 20)
-- class: expand
-- forward-fix: action rows are upserted by action; reason codes are added to the draft taxonomy version only, never to
-- a published one (a published version is changed by REASON-CODES/publish of a new version).
--
-- The Decision Record actions of 19 (RECORD/*, LEVEL/*) and 20 (LEDGER/*) and their reason codes. The families exist
-- (20261008200200); the actions and codes did not, so every consequential 19/20 command would fail with
-- STANDING.UNKNOWN_ACTION. Flags follow 19 §3, §5.1 and 20 §3, §5.1:
--   * two-person: RECORD/revoke_code (staff issued_in_error), LEVEL/publish_criteria (data_owner + finance_approver),
--     LEDGER/definition, LEDGER/method, LEDGER/publish_metric, LEDGER/retire, LEDGER/restate (20 §6.1 "2p").
--     RECORD/supersede (two-person only on the staff data_correction path) and LEDGER/publish (system at publish_at)
--     enforce the second person in the command.
--   * human-only (is_adverse, X6): LEVEL/decline_promotion ("only a human may decline", record.no_automated_promotion_decline)
--     and LEVEL/apply_from_appeal (a system actor executing the published 18 appeal DR named in authorised_by_dr_id).
--   * field-gated (C10): LEVEL/promote and LEVEL/decline_promotion carry the decider's qualifying field; the decline
--     needs a review route (appeal, 18 subject level_change).
-- Reason codes are the enumerations 19 and 20 name (supersede reasons, decline reasons, restatement causes) plus one
-- code per action where the documents name none [decided in build: the code mirrors the action; reported].

insert into standing.decision_action_types
  (action, owning_module, allowed_families, is_c4, is_c10, is_adverse, requires_second_approver,
   requires_field_qualification, requires_snapshot, default_commitments, allowed_actor_kinds) values
  ('RECORD/supersede',              'record', '{RECORD}', false, false, false, false, false, false, '{C11}',          '{staff,system}'),
  ('RECORD/approve_description',    'record', '{RECORD}', false, false, false, false, false, false, '{C11,C13}',      '{lab_member}'),
  ('RECORD/decline_description',    'record', '{RECORD}', false, false, false, false, false, false, '{C11}',          '{lab_member}'),
  ('RECORD/withdraw_named_credit',  'record', '{RECORD}', false, false, false, false, false, false, '{C13}',          '{lab_member}'),
  ('RECORD/sign_letter',            'record', '{RECORD}', false, false, false, false, false, false, '{C10,C11}',      '{practitioner}'),
  ('RECORD/decline_letter',         'record', '{RECORD}', false, false, false, false, false, false, '{C11}',          '{practitioner}'),
  ('RECORD/revoke_code',            'record', '{RECORD}', false, false, false, true,  false, false, '{C11}',          '{staff}'),
  ('LEVEL/initial',                 'record', '{LEVEL}',  false, false, false, false, false, false, '{C18}',          '{system}'),
  ('LEVEL/promote_auto',            'record', '{LEVEL}',  false, false, false, false, false, false, '{C18}',          '{system}'),
  ('LEVEL/promote',                 'record', '{LEVEL}',  false, false, false, false, true,  false, '{C10,C18}',      '{practitioner,staff}'),
  ('LEVEL/decline_promotion',       'record', '{LEVEL}',  false, true,  true,  false, true,  false, '{C8,C10,C18}',   '{practitioner,staff}'),
  ('LEVEL/apply_from_appeal',       'record', '{LEVEL}',  false, false, true,  false, false, false, '{C4,C18}',       '{system}'),
  ('LEVEL/publish_criteria',        'record', '{LEVEL}',  false, false, false, true,  false, false, '{C17,C18}',      '{staff}'),
  ('LEDGER/definition',             'ledger', '{LEDGER}', false, false, false, true,  false, false, '{C6}',           '{staff}'),
  ('LEDGER/method',                 'ledger', '{LEDGER}', false, false, false, true,  false, false, '{C6}',           '{staff}'),
  ('LEDGER/publish_metric',         'ledger', '{LEDGER}', false, false, false, true,  false, false, '{C6}',           '{staff}'),
  ('LEDGER/retire',                 'ledger', '{LEDGER}', false, false, false, true,  false, false, '{C6}',           '{staff}'),
  ('LEDGER/freeze',                 'ledger', '{LEDGER}', false, false, false, false, false, false, '{C6}',           '{staff}'),
  ('LEDGER/publish',                'ledger', '{LEDGER}', false, false, false, false, false, false, '{C6}',           '{staff,system}'),
  ('LEDGER/restate',                'ledger', '{LEDGER}', false, false, false, true,  false, false, '{C6}',           '{staff}')
on conflict (action) do update set
  owning_module = excluded.owning_module,
  allowed_families = excluded.allowed_families,
  is_c4 = excluded.is_c4,
  is_c10 = excluded.is_c10,
  is_adverse = excluded.is_adverse,
  requires_second_approver = excluded.requires_second_approver,
  requires_field_qualification = excluded.requires_field_qualification,
  requires_snapshot = excluded.requires_snapshot,
  default_commitments = excluded.default_commitments,
  allowed_actor_kinds = excluded.allowed_actor_kinds;

insert into standing.reason_codes (reason_code_version_id, family, code, practitioner_label_key, description, default_commitments)
select v.id, c.family, c.code, 'standing.reason.' || c.family || '.' || c.code, c.description, c.commitments
  from standing.reason_code_versions v
  cross join (values
    -- 19 §2.2 record_entries.supersede_reason
    ('RECORD', 'challenge_outcome',          'A challenge outcome changed facts on a Record entry.',                       '{C11}'::text[]),
    ('RECORD', 'description_approved',       'The client resolved the Record description of the engagement.',             '{C11,C13}'),
    ('RECORD', 'named_credit_changed',       'The client changed named credit for the engagement.',                       '{C13}'),
    ('RECORD', 'appeal_remedy',              'A published appeal decision ordered the Record change.',                    '{C4,C11}'),
    ('RECORD', 'data_correction',            'An upstream fact was corrected at its source and the entry re-derived.',    '{C11}'),
    -- 19 §3.2 description decisions by the client
    ('RECORD', 'client_approved',            'The client approved the Record description.',                               '{C11,C13}'),
    ('RECORD', 'client_declined',            'The client declined the proposed Record description.',                      '{C11}'),
    ('RECORD', 'client_withdrew_named_credit','The client withdrew permission to name it on the Record.',                 '{C13}'),
    ('RECORD', 'description_lapsed',         'The client did not answer the proposal in time; the sector default stays.',  '{C11}'),
    -- 19 §3.7 letters
    ('RECORD', 'letter_signed',              'A same-field signer signed a reference letter drafted from Record facts.',  '{C10,C11}'),
    ('RECORD', 'client_terms_limit_detail',  'Client terms limit what the letter can say beyond the sector.',             '{C11}'),
    ('RECORD', 'insufficient_shared_work',   'The signer has too little shared work to sign the letter.',                 '{C11}'),
    ('RECORD', 'conflict_of_interest',       'The signer has a conflict of interest.',                                    '{C11}'),
    ('RECORD', 'other',                      'Another reason, stated in the decline text.',                               '{C11}'),
    -- 19 §3.6 revoked_reason issued_in_error
    ('RECORD', 'issued_in_error',            'A verify code was issued in error.',                                        '{C11}'),
    -- 19 §3.11 level changes and §3.9 criteria
    ('LEVEL',  'panel_admission',            'Initial level on admission to a field panel.',                              '{C18}'),
    ('LEVEL',  'criteria_met',               'Every published criterion for the next level is met.',                      '{C18}'),
    ('LEVEL',  'criteria_not_met',           'One or more published criteria for the level are not met.',                '{C8,C18}'),
    ('LEVEL',  'appeal_decision',            'A published appeal decision ordered the level change.',                     '{C4,C18}'),
    ('LEVEL',  'criteria_published',         'Level criteria and pay-step reference published.',                          '{C17,C18}'),
    -- 20 §5.1 LEDGER actions and §2.2 restatement causes
    ('LEDGER', 'definition_approved',        'A metric definition version was approved.',                                 '{C6}'),
    ('LEDGER', 'method_published',           'A method version was published.',                                           '{C6}'),
    ('LEDGER', 'metric_published',           'A metric moved to the public Ledger.',                                       '{C6}'),
    ('LEDGER', 'metric_retired',             'A metric was retired in public with a reason.',                             '{C6}'),
    ('LEDGER', 'quarter_frozen',             'A quarter was frozen with its snapshot hashes.',                            '{C6}'),
    ('LEDGER', 'quarter_published',          'A quarter of the Open Ledger was published.',                               '{C6}'),
    ('LEDGER', 'source_correction',          'A source fact was corrected in its owning module.',                         '{C6}'),
    ('LEDGER', 'late_records',               'Records for the period arrived after the freeze.',                          '{C6}'),
    ('LEDGER', 'computation_defect',         'The computation had a defect.',                                             '{C6}'),
    ('LEDGER', 'definition_defect',          'The definition had a defect.',                                              '{C6}')
  ) as c(family, code, description, commitments)
 where v.status = 'draft'
   and v.version_no = (select max(x.version_no) from standing.reason_code_versions x where x.status = 'draft')
on conflict (reason_code_version_id, family, code) do nothing;
