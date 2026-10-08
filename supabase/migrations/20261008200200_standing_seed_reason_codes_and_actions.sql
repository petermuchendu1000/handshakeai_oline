-- module: standing
-- class: reference
-- forward-fix: reference rows are insert-or-update by natural key and never deleted; a later reference migration corrects a row.
--
-- M2 trust kernel, part 3 of 3 for module 18: reference data.
--   1. standing.reason_code_families: the 50 families seeded by 35 R-112 (18 §2.2). Former families
--      STD-RELEASE and OTHER are not seeded; APP replaces APP-DECLINE/APP-ADMIT/APP-WAITLIST/APP-INFO;
--      CONFIG absorbs PLATFORM-CONFIG; CRED absorbs CRED-VERIFY.
--   2. standing.decision_action_types: the consequential actions of the modules built in M2 (18 Standing
--      kernel, 17 Pay, 25 Ops, 23 Content), named in their documents. Each later module seeds its own
--      actions in its own reference migration (35 R-112: families and actions are data, not checks).
--   3. standing.reason_code_versions v1 as a DRAFT holding the codes the documents name (blueprint Ops §0.6,
--      17 §2.2.3 PAY-ADJ). Publishing it is a two-person staff decision (ts_lead + legal_approver, 18 §3.7)
--      after Legal writes the practitioner wording (90 §4.2 "Decisions first", R-112); until then no DR can
--      be recorded in production, by design. Labels are i18n keys; no wording is invented here.

-- ---------------------------------------------------------------------------------------
-- 1. Reason-code families (35 R-112)
-- practitioner_label_key is set for families whose decisions reach a practitioner (C4 wording reviewed by
-- Legal before any version is published); null for staff-only families.
-- ---------------------------------------------------------------------------------------
insert into standing.reason_code_families (code, staff_label, practitioner_label_key, owner_module, requires_evidence) values
  ('ACCESS',        'Staff access and break-glass',              null,                                         'iam',      false),
  ('ACCOUNT',       'Account lifecycle',                         'standing.reason_family.ACCOUNT',             'iam',      false),
  ('APP',           'Application decisions',                     'standing.reason_family.APP',                 'vetting',  false),
  ('AUTH',          'Authenticity outcomes',                     'standing.reason_family.AUTH',                'quality',  false),
  ('BGC',           'Background checks',                         'standing.reason_family.BGC',                 'profile',  false),
  ('BILLING',       'Lab billing',                               null,                                         'labs',     false),
  ('BREACH',        'Personal-data breach handling',             null,                                         'platform', false),
  ('CLOCK',         'SLA clock pauses and extensions',           'standing.reason_family.CLOCK',               'platform', false),
  ('COMMIT',        'Commitment Register',                       null,                                         'ops',      false),
  ('CONFIG',        'Configuration changes',                     null,                                         'platform', false),
  ('CRED',          'Credential verification',                   'standing.reason_family.CRED',                'profile',  false),
  ('ELIGIBILITY',   'Jurisdiction eligibility',                  'standing.reason_family.ELIGIBILITY',         'vetting',  false),
  ('ENG-END',       'Engagement endings',                        'standing.reason_family.ENG-END',             'staffing', false),
  ('ENG-TERMS',     'Engagement terms',                          'standing.reason_family.ENG-TERMS',           'labs',     false),
  ('FRAUD',         'Fraud findings',                            'standing.reason_family.FRAUD',               'ops',      true),
  ('GOLD',          'Gold sets',                                 null,                                         'quality',  false),
  ('IDV',           'Identity verification',                     'standing.reason_family.IDV',                 'profile',  false),
  ('INTAKE',        'Work-First Intake',                         null,                                         'staffing', false),
  ('LEDGER',        'Open Ledger figures',                       null,                                         'ledger',   false),
  ('LEVEL',         'Levels',                                    'standing.reason_family.LEVEL',               'record',   false),
  ('MATCH-POLICY',  'Matching policy',                           null,                                         'staffing', false),
  ('MATCH-SKIP',    'Matching exceptions',                       null,                                         'staffing', false),
  ('METHOD',        'Quality methods',                           null,                                         'quality',  false),
  ('MODERATE',      'Open Floor moderation (v2)',                null,                                         'ops',      false),
  ('PANEL',         'Panel membership',                          'standing.reason_family.PANEL',               'staffing', false),
  ('PAY-ADJ',       'Pay adjustments',                           'standing.reason_family.PAY-ADJ',             'pay',      false),
  ('PAY-HOLD',      'Pay held aside',                            'standing.reason_family.PAY-HOLD',            'pay',      false),
  ('PAY-RUN',       'Pay runs',                                  null,                                         'pay',      false),
  ('PILOT',         'Pilot decisions',                           null,                                         'quality',  false),
  ('PLACEMENT',     'Placements',                                'standing.reason_family.PLACEMENT',           'staffing', false),
  ('PRIVACY',       'Privacy requests',                          'standing.reason_family.PRIVACY',             'support',  false),
  ('PROTECT',       'Protective locks',                          'standing.reason_family.PROTECT',             'ops',      false),
  ('QUAL-DEF',      'Qualification definitions',                 null,                                         'vetting',  false),
  ('QUAL-RESULT',   'Qualification results',                     'standing.reason_family.QUAL-RESULT',         'vetting',  false),
  ('RATE',          'Pay method and rates',                      null,                                         'pay',      false),
  ('REASON-CODES',  'Reason-code taxonomy',                      null,                                         'standing', false),
  ('RECORD',        'Practice Record',                           'standing.reason_family.RECORD',              'record',   false),
  ('REFEREE',       'Referee status',                            'standing.reason_family.REFEREE',             'quality',  false),
  ('REFERRAL',      'Referrals',                                 'standing.reason_family.REFERRAL',            'staffing', false),
  ('RESTRICT',      'Account restrictions',                      'standing.reason_family.RESTRICT',            'standing', true),
  ('RETENTION',     'Retention policies',                        null,                                         'platform', false),
  ('REVIEW',        'Reviews and appeals',                       'standing.reason_family.REVIEW',              'standing', false),
  ('SIGN',          'Engagement documents',                      'standing.reason_family.SIGN',                'staffing', false),
  ('STD-CHANGE',    'Standard changes',                          'standing.reason_family.STD-CHANGE',          'labs',     false),
  ('TERMS-CHANGE',  'Practitioner agreement changes',            'standing.reason_family.TERMS-CHANGE',        'content',  false),
  ('TIME-CORR',     'Time corrections',                          'standing.reason_family.TIME-CORR',           'work',     false),
  ('TIME-CREDIT',   'Time credits',                              'standing.reason_family.TIME-CREDIT',         'work',     false),
  ('TS-CASE',       'Trust and safety cases',                    null,                                         'ops',      false),
  ('TS-SIGNAL',     'Trust and safety signals',                  null,                                         'ops',      false),
  ('WELFARE',       'Protected Assignments welfare',             'standing.reason_family.WELFARE',             'ops',      false)
on conflict (code) do update set
  staff_label = excluded.staff_label,
  practitioner_label_key = excluded.practitioner_label_key,
  owner_module = excluded.owner_module,
  requires_evidence = excluded.requires_evidence;

-- ---------------------------------------------------------------------------------------
-- 2. Decision action types of the M2 modules (18, 17, 25, 23)
-- Flags follow the documents: is_c4 (18 §1.3 C4, 00 §12.1), two-person (blueprint Ops §0.5, 17 §6.1,
-- 25 §4.12), adverse (actor must be human or a system executing a human DR, X6), snapshot (practitioner
-- is notified). Kernel actions recorded through 18's kernel commands are owned by `standing`.
-- ---------------------------------------------------------------------------------------
insert into standing.decision_action_types
  (action, owning_module, allowed_families, is_c4, is_c10, is_adverse, requires_second_approver,
   requires_field_qualification, requires_snapshot, default_commitments, allowed_actor_kinds) values
  -- 18 Standing (kernel and own commands)
  ('RESTRICT/impose',                    'standing', '{RESTRICT}',              true,  false, true,  true,  false, true,  '{C4,C5}', '{staff,system}'),
  ('RESTRICT/lift',                      'standing', '{RESTRICT}',              false, false, false, false, false, true,  '{C4}',    '{staff,system}'),
  ('RESTRICT/lift_moot',                 'standing', '{RESTRICT}',              false, false, false, false, false, false, '{C4}',    '{system}'),
  ('REVIEW/open',                        'standing', '{RESTRICT,ENG-END,FRAUD,AUTH,CRED,IDV,PAY-HOLD,REVIEW}',
                                                                                true,  false, true,  false, false, true,  '{C4,C5}', '{staff,system}'),
  ('REVIEW/decide_appeal',               'standing', '{REVIEW}',                false, false, true,  false, false, true,  '{C4}',    '{staff}'),
  ('REVIEW/withdraw',                    'standing', '{REVIEW}',                false, false, false, false, false, false, '{C4}',    '{staff,system}'),
  ('REVIEW/close_information_request',   'standing', '{REVIEW}',                false, false, false, false, false, false, '{C4}',    '{staff}'),
  ('REVIEW/remedy_not_applicable',       'standing', '{REVIEW}',                false, false, false, false, false, false, '{C4}',    '{staff}'),
  ('REASON-CODES/publish',               'standing', '{REASON-CODES}',          false, false, false, true,  false, false, '{C4}',    '{staff}'),
  ('CLOCK/extend',                       'standing', '{CLOCK}',                 false, false, false, false, false, false, '{C4}',    '{practitioner}'),
  -- 17 Pay
  ('RATE/publish',                       'pay',      '{RATE}',                  false, false, false, true,  false, false, '{C17}',   '{staff}'),
  ('PAY-RUN/approve',                    'pay',      '{PAY-RUN}',               false, false, false, true,  false, false, '{C5}',    '{staff}'),
  ('PAY-HOLD/forfeit',                   'pay',      '{PAY-HOLD,FRAUD}',        false, false, true,  true,  false, true,  '{C5}',    '{staff}'),
  ('PAY-ADJ/journal_correction',         'pay',      '{PAY-ADJ}',               false, false, false, true,  false, false, '{C5}',    '{staff}'),
  -- 25 Ops, Trust & Safety
  ('COMMIT/parameter',                   'ops',      '{COMMIT}',                false, false, false, true,  false, false, '{}',      '{staff}'),
  ('COMMIT/signoff',                     'ops',      '{COMMIT}',                false, false, false, false, false, false, '{}',      '{staff}'),
  ('COMMIT/claimable',                   'ops',      '{COMMIT}',                false, false, false, false, false, false, '{}',      '{staff,system}'),
  ('COMMIT/announce',                    'ops',      '{COMMIT}',                false, false, false, true,  false, false, '{}',      '{staff}'),
  ('COMMIT/revoke',                      'ops',      '{COMMIT}',                false, false, false, false, false, false, '{}',      '{staff,system}'),
  ('COMMIT/monitoring_input',            'ops',      '{COMMIT}',                false, false, false, true,  false, false, '{C9}',    '{staff}'),
  ('FRAUD/find',                         'ops',      '{FRAUD}',                 false, false, true,  true,  false, false, '{C5}',    '{staff}'),
  ('FRAUD/reverse',                      'ops',      '{FRAUD}',                 false, false, false, false, false, false, '{C5}',    '{staff,system}'),
  ('PROTECT/lock',                       'ops',      '{PROTECT}',               false, false, true,  false, false, true,  '{C4}',    '{staff}'),
  ('PROTECT/review',                     'ops',      '{PROTECT}',               false, false, false, false, false, true,  '{C4}',    '{staff}'),
  ('PROTECT/release',                    'ops',      '{PROTECT}',               false, false, false, false, false, true,  '{C4}',    '{staff,system}'),
  ('TS-CASE/open',                       'ops',      '{TS-CASE}',               false, false, false, false, false, false, '{}',      '{staff}'),
  ('TS-CASE/close',                      'ops',      '{TS-CASE}',               false, false, false, false, false, false, '{}',      '{staff}'),
  ('TS-CASE/account_waiver',             'ops',      '{TS-CASE}',               false, false, false, false, false, false, '{}',      '{staff}'),
  ('TS-SIGNAL/dismiss',                  'ops',      '{TS-SIGNAL}',             false, false, false, false, false, false, '{}',      '{staff}'),
  ('WELFARE/cap_override',               'ops',      '{WELFARE}',               false, false, false, false, false, false, '{C14}',   '{staff}'),
  ('WELFARE/category',                   'ops',      '{WELFARE}',               false, false, false, false, false, false, '{C14}',   '{staff}'),
  -- 23 Content
  ('TERMS-CHANGE/publish',               'content',  '{TERMS-CHANGE}',          false, false, false, false, false, false, '{C19}',   '{staff}')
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

-- ---------------------------------------------------------------------------------------
-- 3. Reason-code taxonomy version 1, draft (18 §3.7). Codes named in the documents only.
-- ---------------------------------------------------------------------------------------
insert into standing.reason_code_versions (id, version_no, status, change_summary)
values ('0192f2a0-0000-7000-8000-000000000001', 1, 'draft',
        'Initial taxonomy from blueprint Ops §0.6 and 17 §2.2.3; practitioner wording and restriction scopes pending Legal and T&S (35 R-112).')
on conflict (version_no) do nothing;

insert into standing.reason_codes (reason_code_version_id, family, code, practitioner_label_key, description,
                                   required_evidence_types, min_evidence_count, excluded_sole_evidence_sources,
                                   standalone_banned, default_commitments)
select v.id, c.family, c.code, c.label_key, c.description, c.required_types, c.min_evidence, c.excluded_sole, c.banned, c.commitments
  from standing.reason_code_versions v
  cross join (values
    -- Ops §0.6 RESTRICT; C16: undisclosed AI use needs non-detector evidence.
    ('RESTRICT', 'identity_mismatch',         'standing.reason.RESTRICT.identity_mismatch',        'Identity does not match the verified identity.',                    '{}'::text[], 1, '{}'::text[], false, '{C4,C5}'::text[]),
    ('RESTRICT', 'account_sharing',           'standing.reason.RESTRICT.account_sharing',          'Account used by someone other than the practitioner.',               '{}', 1, '{}', false, '{C4,C5}'),
    ('RESTRICT', 'undisclosed_ai_use',        'standing.reason.RESTRICT.undisclosed_ai_use',       'Undisclosed AI use; detector output alone is never sufficient (C16).', '{}', 1, '{authenticity_detector}', false, '{C4,C5,C16}'),
    ('RESTRICT', 'confidentiality_breach',    'standing.reason.RESTRICT.confidentiality_breach',   'Breach of client confidentiality.',                                  '{}', 1, '{}', false, '{C4,C5}'),
    ('RESTRICT', 'harassment',                'standing.reason.RESTRICT.harassment',               'Harassment of a person on or through the platform.',                 '{}', 1, '{}', false, '{C4,C5}'),
    ('RESTRICT', 'payment_fraud',             'standing.reason.RESTRICT.payment_fraud',            'Payment fraud.',                                                     '{}', 1, '{}', false, '{C4,C5}'),
    -- Ops §0.6 ENG-END; quality requires the review evidence and is never used alone.
    ('ENG-END',  'client_scope_reduced',      'standing.reason.ENG-END.client_scope_reduced',      'The client reduced the scope of the engagement.',                    '{}', 0, '{}', false, '{C2}'),
    ('ENG-END',  'client_paused',             'standing.reason.ENG-END.client_paused',             'The client paused the engagement.',                                  '{}', 0, '{}', false, '{C2}'),
    ('ENG-END',  'engagement_complete',       'standing.reason.ENG-END.engagement_complete',       'The engagement is complete.',                                        '{}', 0, '{}', false, '{C2}'),
    ('ENG-END',  'quality',                   'standing.reason.ENG-END.quality',                   'Quality-based ending; requires the review evidence, never alone.',   '{review}', 1, '{}', true, '{C2,C4}'),
    ('ENG-END',  'practitioner_request',      'standing.reason.ENG-END.practitioner_request',      'The practitioner asked to end the engagement.',                      '{}', 0, '{}', false, '{C2}'),
    -- Ops §0.6 application decisions (family APP, 35 R-112); panel at capacity waitlists (C7), never declines.
    ('APP',      'credential_not_verifiable', 'standing.reason.APP.credential_not_verifiable',     'A required credential could not be verified against a primary record.', '{}', 0, '{}', false, '{C8}'),
    ('APP',      'field_mismatch',            'standing.reason.APP.field_mismatch',                'Expertise does not match the field applied for.',                    '{}', 0, '{}', false, '{C8}'),
    ('APP',      'score_band_below_threshold','standing.reason.APP.score_band_below_threshold',    'Qualification score band below the published threshold.',          '{}', 0, '{}', false, '{C8}'),
    ('APP',      'panel_at_capacity',         'standing.reason.APP.panel_at_capacity',             'Panel at forecast capacity: waitlisted, not declined (C7).',        '{}', 0, '{}', false, '{C7}'),
    ('APP',      'eligibility_jurisdiction',  'standing.reason.APP.eligibility_jurisdiction',      'Not eligible in the applicant''s jurisdiction.',                     '{}', 0, '{}', false, '{C8}'),
    -- Ops §0.6 PAY-HOLD.
    ('PAY-HOLD', 'open_fraud_investigation',  'standing.reason.PAY-HOLD.open_fraud_investigation', 'Open fraud investigation linked to a case.',                         '{}', 0, '{}', false, '{C5}'),
    ('PAY-HOLD', 'disputed_time',             'standing.reason.PAY-HOLD.disputed_time',            'Disputed time on a specific submission.',                            '{}', 0, '{}', false, '{C5}'),
    ('PAY-HOLD', 'rail_failure',              'standing.reason.PAY-HOLD.rail_failure',             'Payout rail failure.',                                               '{}', 0, '{}', false, '{C5}'),
    -- Ops §0.6 REVIEW outcomes; 35 R-112 adds not_accepted.
    ('REVIEW',   'upheld',                    'standing.reason.REVIEW.upheld',                     'The original decision is upheld.',                                   '{}', 0, '{}', false, '{C4}'),
    ('REVIEW',   'revised',                   'standing.reason.REVIEW.revised',                    'The original decision is revised.',                                  '{}', 0, '{}', false, '{C4}'),
    ('REVIEW',   'overturned',                'standing.reason.REVIEW.overturned',                 'The original decision is overturned.',                               '{}', 0, '{}', false, '{C4}'),
    ('REVIEW',   'not_accepted',              'standing.reason.REVIEW.not_accepted',               'Submission not accepted after review.',                              '{}', 0, '{}', false, '{C10}'),
    -- 17 §2.2.3 adjustments (family PAY-ADJ); a fraud offset is the only debit (C5).
    ('PAY-ADJ',  'time_underpaid',            'standing.reason.PAY-ADJ.time_underpaid',            'Time was underpaid.',                                                '{}', 0, '{}', false, '{C1,C5}'),
    ('PAY-ADJ',  'rate_underpaid',            'standing.reason.PAY-ADJ.rate_underpaid',            'Rate was underpaid.',                                                '{}', 0, '{}', false, '{C3,C5}'),
    ('PAY-ADJ',  'work_missing',              'standing.reason.PAY-ADJ.work_missing',              'Work was missing from pay.',                                         '{}', 0, '{}', false, '{C1,C5}'),
    ('PAY-ADJ',  'remedy_compensation',       'standing.reason.PAY-ADJ.remedy_compensation',       'Compensation ordered by a review remedy.',                           '{}', 0, '{}', false, '{C4,C5}'),
    ('PAY-ADJ',  'dispute_outcome',           'standing.reason.PAY-ADJ.dispute_outcome',           'Outcome of a pay query.',                                            '{}', 0, '{}', false, '{C5}'),
    ('PAY-ADJ',  'fraud_offset',              'standing.reason.PAY-ADJ.fraud_offset',              'Offset after a human fraud finding (C5).',                           '{}', 1, '{}', false, '{C5}')
  ) as c(family, code, label_key, description, required_types, min_evidence, excluded_sole, banned, commitments)
 where v.version_no = 1 and v.status = 'draft'
on conflict (reason_code_version_id, family, code) do nothing;
