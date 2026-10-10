-- module: standing
-- class: reference
-- forward-fix: a module that needs a new Decision Record subject type inserts a row into
--              `standing.decision_subject_types` in its own reference migration, exactly as it seeds its own
--              `decision_action_types` and reason codes (35 R-112). This migration is never edited.
--
-- Forward fix for the biggest defect in the build: `ck_decision_records__subject_type` allowed 29 subject types
-- (18 §2.2 `decision_records.subject_type`), while the built commands pass 97 — 68 of them rejected. Every
-- consequential command whose subject is not one of the 29 failed at the Decision Record insert with
-- `new row for relation "decision_records" violates check constraint "ck_decision_records__subject_type"`, which
-- is to say most of the system's auditable decisions could not be recorded at all: `engagement`, `project`,
-- `panel`, `qualification`, `score_band_scheme`, `standard_version`, `pay_line`, `pay_hold`, `pay_adjustment`,
-- `credential`, `identity_verification`, `gold_set_version`, `level_criteria_version`, `privacy_request`,
-- `legal_document_version`, `staff_member`, `ts_signal` and 51 more.
--
-- REGISTRY, NOT A WIDER CHECK. The choice matters, so here is the reasoning.
--   * A longer `in (…)` list works today and drifts tomorrow: the next module to add a subject type has to find and
--     replace a constraint that 18's migration owns, and until it does, its commands fail in production with an
--     error that names a constraint and not the cause. That is exactly how this defect arose.
--   * The repository has already settled this question once, for the same table, in the same way: 35 R-112 replaced
--     `reason_codes.family`'s check constraint with the seeded table `standing.reason_code_families` and an FK,
--     with the stated rationale "families become data, so a new module does not need a migration of 18's check".
--     `decision_action_types` is the same shape: data each module seeds for itself. `subject_type` is the third
--     member of that family and the only one still frozen in a check.
--   * `00` §12.1 makes a Decision Record the record of a consequential action in *any* module, and 18 §2.2 calls
--     `subject_type` polymorphic (`03` §6.5 note 6). A polymorphic key whose values every module must contribute
--     is reference data by construction.
-- So: a reference table with the natural key as its primary key, an FK from the ledger, and a registration row per
-- subject type naming the module that records it. Drift is then caught twice: by the FK at write time (a clear
-- `fk_decision_records__subject_type` violation naming the value), and before that by the module-graph check
-- `tooling/arch` (check 9), which reads every `subject: { type: '…' }` in `modules/*/src` and fails when one is not
-- registered here.
--
-- `subject_type` is part of the canonical serialisation `standing.dr_canonical_v1` (18 §2.2) only as a value, so
-- neither the registry nor the FK changes any hash, and no new `hash_version` is needed.
-- [reported: 18 §2.2's `subject_type` row and `03` §6.5 note 6 still describe the 29-value check and need rewriting
--  to name this registry.]

create table standing.decision_subject_types (
  id uuid not null default app.uuid_v7(),
  code text not null,
  owning_module text not null,
  note text not null,
  constraint pk_decision_subject_types primary key (id),
  constraint uq_decision_subject_types__code unique (code),
  constraint ck_decision_subject_types__code check (code ~ '^[a-z][a-z0-9_]{1,63}$'),
  constraint ck_decision_subject_types__note check (char_length(note) <= 200),
  constraint ck_decision_subject_types__owning_module check (owning_module in
    ('iam','profile','vetting','labs','staffing','work','quality','pay','standing','record','ledger','delivery','comms','content','support','ops','platform'))
);
comment on table standing.decision_subject_types is 'class:reference; retention:standing_ledger; the Decision Record subject-type registry (18 §2.2 subject_type, polymorphic). Seeded by migration, one row per subject a module records a DR against; each module adds its own in its own reference migration (35 R-112 pattern). `code` is the unique natural key `decision_records` references by value; the primary key is the uuid_v7 `id` every table carries (00 §3.1, MIG-PK), as on reason_code_families.';

alter table standing.decision_subject_types enable row level security;
alter table standing.decision_subject_types force row level security;
-- Same audience as the other reference tables of this schema (18 §6.2): staff read, jobs read, standing's writer
-- and the kernel's owner role read.
create policy decision_subject_types__select__staff on standing.decision_subject_types
  for select to authenticated using ((select app.actor_kind()) = 'staff');
create policy decision_subject_types__select__system on standing.decision_subject_types
  for select to app_system using (true);
create policy decision_subject_types__select__writer on standing.decision_subject_types
  for select to writer_standing using (true);
create policy decision_subject_types__select__kernel on standing.decision_subject_types
  for select to standing_owner using (true);
create trigger decision_subject_types__no_truncate
  before truncate on standing.decision_subject_types
  for each statement execute function platform.forbid_mutation();

grant select on standing.decision_subject_types to authenticated, app_system, writer_standing;

-- The registry: every subject type 18 §2.2 named, plus every one a built command passes today, with the module
-- that records it. `note` says where each is used so a later reader can tell a live subject from a reserved one.
insert into standing.decision_subject_types (code, owning_module, note) values
  ('access_grant',                'iam',       'used by iam'),
  ('access_review_item',          'iam',       'used by iam'),
  ('account_review',              'standing',  'used by standing'),
  ('accounting_period',           'pay',       'used by pay'),
  ('adjustment',                  'pay',       'in 18 §2.2; no command passes it yet'),
  ('agreement_method',            'quality',   'used by quality'),
  ('appeal',                      'standing',  'in 18 §2.2; no command passes it yet'),
  ('application',                 'vetting',   'used by vetting'),
  ('authenticity_investigation',  'quality',   'used by quality'),
  ('background_check',            'profile',   'used by profile'),
  ('brief_config_version',        'work',      'used by work'),
  ('challenge',                   'quality',   'used by quality'),
  ('commitment',                  'ops',       'used by ops'),
  ('commitment_parameter',        'ops',       'used by ops'),
  ('commitment_version',          'ops',       'used by ops'),
  ('config_parameter',            'platform',  'used by platform'),
  ('credential',                  'profile',   'used by profile'),
  ('ending_notice',               'staffing',  'used by staffing'),
  ('ending_notice_batch',         'staffing',  'used by staffing'),
  ('engagement',                  'labs',      'used by labs'),
  ('engagement_notice',           'labs',      'used by labs'),
  ('exposure_cap_override',       'ops',       'used by ops'),
  ('feature_flag',                'platform',  'used by platform'),
  ('fraud_finding',               'ops',       'used by ops, pay'),
  ('gold_item',                   'quality',   'used by quality'),
  ('gold_set_version',            'quality',   'used by quality'),
  ('hold',                        'pay',       'in 18 §2.2; no command passes it yet'),
  ('identity_verification',       'profile',   'used by profile'),
  ('incident',                    'platform',  'used by platform, work'),
  ('journal_entry',               'pay',       'used by pay'),
  ('jurisdiction',                'vetting',   'used by vetting'),
  ('late_pay_incident',           'pay',       'used by pay'),
  ('legal_document',              'content',   'used by content'),
  ('legal_document_version',      'content',   'used by content'),
  ('level_assignment',            'record',    'in 18 §2.2; no command passes it yet'),
  ('level_change',                'record',    'used by record'),
  ('level_criteria_version',      'record',    'used by record'),
  ('matching_policy_version',     'staffing',  'used by staffing'),
  ('method_version',              'ledger',    'used by ledger'),
  ('metric_definition',           'ledger',    'used by ledger'),
  ('metric_definition_version',   'ledger',    'used by ledger'),
  ('moderation_report',           'ops',       'used by ops'),
  ('offer',                       'staffing',  'used by staffing'),
  ('other',                       'standing',  'used by standing'),
  ('panel',                       'staffing',  'used by staffing'),
  ('panel_membership',            'staffing',  'used by staffing'),
  ('pay_adjustment',              'pay',       'used by pay'),
  ('pay_dispute',                 'pay',       'used by pay'),
  ('pay_hold',                    'pay',       'used by pay'),
  ('pay_line',                    'pay',       'used by pay'),
  ('pay_rail',                    'pay',       'used by pay'),
  ('pay_run',                     'pay',       'used by pay'),
  ('pay_run_exception',           'pay',       'used by pay'),
  ('pilot_round',                 'quality',   'used by quality'),
  ('placement',                   'staffing',  'used by staffing'),
  ('practitioner',                'standing',  'in 18 §2.2; no command passes it yet'),
  ('practitioner_identity',       'profile',   'used by profile'),
  ('privacy_request',             'support',   'used by support'),
  ('project',                     'labs',      'used by labs'),
  ('project_scope',               'labs',      'used by labs'),
  ('promotion_application',       'record',    'in 18 §2.2; no command passes it yet'),
  ('protective_lock',             'ops',       'used by ops'),
  ('publication',                 'ledger',    'used by ledger'),
  ('qualification',               'vetting',   'used by vetting'),
  ('qualification_attempt',       'vetting',   'used by vetting'),
  ('qualification_result',        'vetting',   'in 18 §2.2; no command passes it yet'),
  ('qualification_version',       'vetting',   'used by vetting'),
  ('quarter_freeze',              'ledger',    'used by ledger'),
  ('rate_method_version',         'pay',       'used by pay'),
  ('reason_code_version',         'standing',  'used by standing'),
  ('reconciliation_exception',    'pay',       'used by pay'),
  ('record_description',          'record',    'used by record'),
  ('record_entry',                'record',    'used by record'),
  ('referee_assignment',          'quality',   'used by quality'),
  ('referee_qualification',       'quality',   'used by quality'),
  ('reference_letter',            'record',    'used by record'),
  ('reference_letter_request',    'record',    'used by record'),
  ('referral',                    'staffing',  'used by staffing'),
  ('restatement',                 'ledger',    'used by ledger'),
  ('restriction',                 'standing',  'in 18 §2.2; no command passes it yet'),
  ('retention_policy',            'platform',  'used by platform'),
  ('review',                      'quality',   'used by quality'),
  ('schedule',                    'platform',  'used by platform'),
  ('score_band_scheme',           'vetting',   'used by vetting'),
  ('security_finding',            'platform',  'used by platform'),
  ('signal_input',                'ops',       'used by ops'),
  ('sla_clock',                   'standing',  'used by standing'),
  ('staff_member',                'iam',       'used by iam'),
  ('standard_release',            'labs',      'used by labs'),
  ('standard_version',            'labs',      'used by labs'),
  ('tax_profile',                 'pay',       'used by pay'),
  ('time_correction',             'work',      'used by work'),
  ('ts_case',                     'ops',       'used by ops'),
  ('ts_signal',                   'ops',       'used by ops'),
  ('verify_code',                 'record',    'used by record'),
  ('work_session',                'work',      'used by work'),
  ('workflow_version',            'labs',      'used by labs');

-- The check becomes a foreign key on the natural key (`reason_codes.family` references
-- `reason_code_families(code)` the same way). Append-only and hash-chained rows are unaffected: an FK is validated
-- on insert and the registry's rows are never deleted (no row may be removed while a DR references it).
alter table standing.decision_records drop constraint ck_decision_records__subject_type;
alter table standing.decision_records
  add constraint fk_decision_records__subject_type foreign key (subject_type)
  references standing.decision_subject_types (code);

select platform.apply_schema_ownership('standing');
