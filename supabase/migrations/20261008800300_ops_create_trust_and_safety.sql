-- module: ops
-- class: expand
-- forward-fix: append-only rows and approved findings are never edited by a migration; a faulty guard is replaced with create or replace in a later ops migration.
--
-- Module 25 (Ops, Trust & Safety), trust-and-safety part: the signal-input catalogue (C9) with its seed, versioned
-- T&S rules and their inputs, signals, cases, case signals, findings, the evidence locker, erasable case texts,
-- proposed actions with the G1–G10 database guards, fraud findings (the only gateway to forfeiture, C5) and
-- protective locks (25 §2.2.1–§2.2.11, §3.1–§3.5, §3.13, §4.1–§4.5, §6.2; 35 R-043, R-095, R-108, R-121, R-129).
--
-- Database guards here mirror the domain guards so a bypass fails closed: OPS.RULE_INPUT_FORBIDDEN (C9),
-- OPS.FINDING_REQUIRES_EVIDENCE, OPS.DETECTOR_ONLY_EVIDENCE (C16), OPS.PRACTITIONER_ACCOUNT_MISSING,
-- OPS.SCOPE_NOT_LEAST_RESTRICTIVE, OPS.INTERIM_SCOPE_NOT_PERMITTED, OPS.PREVIEW_CHECKLIST_INCOMPLETE,
-- OPS.SECOND_APPROVER_REQUIRED, OPS.ACTOR_EXCLUDED, OPS.AUTOMATED_ACTOR_NOT_ALLOWED. The reasoning length
-- (`ops.min_reasoning_chars`, an operational parameter) and the 22 banned-word lint stay in the command layer.
-- Build decisions (report): case_texts keeps `id` as primary key with `sha256` unique (00 §3.1, MIG-PK);
-- ops.is_excluded_from_case / ops.is_lead of 25 §6.2 are app.* helpers (35 R-086); ts_cases.conflict_exclusion_set_id
-- is the case id under standing.conflict_exclusions case_type `ts_case`.

-- ---------------------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------------------

-- True when the request runs for a system actor (claims actor_kind = system, or the app_system role): the actor
-- kinds that AP4 forbids from restricting, locking, finding fraud or dismissing on its own.
create function ops.is_system_actor() returns boolean
language sql stable set search_path = '' as $$
  select coalesce(app.claims() ->> 'actor_kind', '') = 'system' or app.calling_role() = 'app_system'
$$;

-- ---------------------------------------------------------------------------------------
-- ops.case_texts: erasable companion text (00 §8.4)
-- ---------------------------------------------------------------------------------------
create table ops.case_texts (
  id uuid not null default app.uuid_v7(),
  sha256 char(64) not null,
  body text not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_case_texts primary key (id),
  constraint uq_case_texts__sha256 unique (sha256),
  constraint ck_case_texts__sha256 check (sha256 ~ '^[0-9a-f]{64}$' and sha256 = encode(sha256(convert_to(body, 'UTF8')), 'hex')),
  constraint ck_case_texts__body check (char_length(body) between 1 and 10000)
);
comment on table ops.case_texts is 'class:append_only_erasable (update forbidden; whole-row delete by app_retention only, with a deletion receipt); scope:staff; retention:ts_case';
create trigger case_texts__append_only before update or delete on ops.case_texts
  for each row execute function platform.forbid_mutation('retention_deletable');
create trigger case_texts__no_truncate before truncate on ops.case_texts
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------
-- ops.signal_input_catalogue (C9) and its seed
-- ---------------------------------------------------------------------------------------
create table ops.signal_input_catalogue (
  id uuid not null default app.uuid_v7(),
  input_key text not null,
  source_module text,
  source_query text,
  description_key text not null,
  c9_class text not null,
  disclosed_on_m11_version text,
  decision_ref text,
  retention_category text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_signal_input_catalogue primary key (id),
  constraint uq_signal_input_catalogue__input_key unique (input_key),
  constraint ck_signal_input_catalogue__key check (input_key ~ '^[a-z_]+\.[a-z_]+$'),
  constraint ck_signal_input_catalogue__source_module check (source_module is null or source_module in
    ('iam','profile','vetting','labs','staffing','work','quality','pay','standing','record','ledger','delivery','comms','content','support','ops','platform')),
  constraint ck_signal_input_catalogue__source check (c9_class = 'forbidden' or source_module is not null),
  constraint ck_signal_input_catalogue__c9_class check (c9_class in ('allowed','disclosure_required','forbidden')),
  constraint ck_signal_input_catalogue__decision_ref check (decision_ref is null or decision_ref ~ '^D-[0-9]{2,3}$')
);
create index ix_signal_input_catalogue__c9_class on ops.signal_input_catalogue (c9_class);
comment on table ops.signal_input_catalogue is 'class:reference (mutable; every change audited and a DR COMMIT/monitoring_input); scope:staff, public summary on M-11; retention:permanent';
create trigger signal_input_catalogue__set_audit_columns before insert or update on ops.signal_input_catalogue
  for each row execute function platform.set_audit_columns();

insert into ops.signal_input_catalogue (input_key, source_module, source_query, description_key, c9_class, decision_ref, retention_category) values
  ('work_log.session_intervals',            'work',    null, 'ops.signal_input.work_log.session_intervals',            'allowed',             null,   'work_log'),
  ('work.submission_text_similarity',       'quality', null, 'ops.signal_input.work.submission_text_similarity',       'allowed',             null,   'ts_signal'),
  ('auth.sign_in_events',                   'iam',     null, 'ops.signal_input.auth.sign_in_events',                   'allowed',             null,   'security_event'),
  ('auth.concurrent_sessions',              'iam',     null, 'ops.signal_input.auth.concurrent_sessions',              'allowed',             null,   'security_event'),
  ('pay.payout_destination_fingerprint',    'pay',     null, 'ops.signal_input.pay.payout_destination_fingerprint',    'allowed',             null,   'ts_signal'),
  ('profile.identity_verification_result',  'profile', null, 'ops.signal_input.profile.identity_verification_result',  'allowed',             null,   'biometric_result'),
  ('profile.credential_verification_result','profile', null, 'ops.signal_input.profile.credential_verification_result','allowed',             null,   'credential_evidence'),
  ('reports.conduct_report',                'ops',     null, 'ops.signal_input.reports.conduct_report',                'allowed',             null,   'ts_signal'),
  ('quality.investigation_finding',         'quality', null, 'ops.signal_input.quality.investigation_finding',         'allowed',             null,   'ts_signal'),
  ('work.paste_event_count',                'work',    null, 'ops.signal_input.work.paste_event_count',                'disclosure_required', 'D-06', 'ts_signal'),
  ('screen.capture',                        null,      null, 'ops.signal_input.screen.capture',                        'forbidden',           null,   'reference'),
  ('screen.screenshot',                     null,      null, 'ops.signal_input.screen.screenshot',                     'forbidden',           null,   'reference'),
  ('media.webcam',                          null,      null, 'ops.signal_input.media.webcam',                          'forbidden',           null,   'reference'),
  ('media.microphone',                      null,      null, 'ops.signal_input.media.microphone',                      'forbidden',           null,   'reference'),
  ('input.keystrokes',                      null,      null, 'ops.signal_input.input.keystrokes',                      'forbidden',           null,   'reference'),
  ('input.keystroke_timing',                null,      null, 'ops.signal_input.input.keystroke_timing',                'forbidden',           null,   'reference'),
  ('input.pointer_movement',                null,      null, 'ops.signal_input.input.pointer_movement',                'forbidden',           null,   'reference'),
  ('input.clipboard_content',               null,      null, 'ops.signal_input.input.clipboard_content',               'forbidden',           null,   'reference'),
  ('browser.other_tabs',                    null,      null, 'ops.signal_input.browser.other_tabs',                    'forbidden',           null,   'reference'),
  ('device.installed_apps',                 null,      null, 'ops.signal_input.device.installed_apps',                 'forbidden',           null,   'reference'),
  ('device.fingerprint_canvas',             null,      null, 'ops.signal_input.device.fingerprint_canvas',             'forbidden',           null,   'reference'),
  ('location.precise',                      null,      null, 'ops.signal_input.location.precise',                      'forbidden',           null,   'reference')
on conflict (input_key) do update set source_module = excluded.source_module, description_key = excluded.description_key,
  decision_ref = excluded.decision_ref, retention_category = excluded.retention_category;

-- ---------------------------------------------------------------------------------------
-- ops.ts_rules and ops.ts_rule_inputs (AP4: rules produce signals only)
-- ---------------------------------------------------------------------------------------
create table ops.ts_rules (
  id uuid not null default app.uuid_v7(),
  rule_key text not null,
  version_no int not null,
  status text not null default 'draft',
  signal_type text not null,
  severity_default text not null,
  detector_kind text not null,
  description_key text not null,
  params jsonb not null,
  params_schema_version int not null,
  evaluation_mode text not null,
  activated_at timestamptz,
  activated_by uuid,
  retired_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_ts_rules primary key (id),
  constraint uq_ts_rules__rule_key_version_no unique (rule_key, version_no),
  constraint ck_ts_rules__rule_key check (rule_key ~ '^[a-z][a-z0-9_]{2,63}$'),
  constraint ck_ts_rules__version_no check (version_no > 0),
  constraint ck_ts_rules__status check (status in ('draft','active','retired')),
  constraint ck_ts_rules__signal_type check (signal_type in ('identity_mismatch','account_sharing','payout_anomaly','impersonation_report',
    'harassment_report','confidentiality_report','authenticity_escalation','credential_forgery','overlapping_work_sessions',
    'takeover_suspected','other_report')),
  constraint ck_ts_rules__severity_default check (severity_default in ('low','medium','high','critical')),
  constraint ck_ts_rules__detector_kind check (detector_kind in ('heuristic','similarity','provider_flag','threshold')),
  constraint ck_ts_rules__params check (jsonb_typeof(params) = 'object'),
  constraint ck_ts_rules__params_schema_version check (params_schema_version > 0),
  constraint ck_ts_rules__evaluation_mode check (evaluation_mode in ('event','batch')),
  constraint ck_ts_rules__active check (status = 'draft' or (activated_at is not null and activated_by is not null)),
  constraint ck_ts_rules__retired check ((status = 'retired') = (retired_at is not null))
);
create index ix_ts_rules__status on ops.ts_rules (status);
create unique index uq_ts_rules__one_active_per_key on ops.ts_rules (rule_key) where status = 'active';
comment on table ops.ts_rules is 'class:versioned_document (mutable while draft; immutable from active except status and retired_at); scope:staff; retention:permanent';
create trigger ts_rules__set_audit_columns before insert or update on ops.ts_rules
  for each row execute function platform.set_audit_columns();

create table ops.ts_rule_inputs (
  id uuid not null default app.uuid_v7(),
  rule_id uuid not null,
  input_key text not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_ts_rule_inputs primary key (id),
  constraint fk_ts_rule_inputs__rule_id foreign key (rule_id) references ops.ts_rules (id),
  constraint fk_ts_rule_inputs__input_key foreign key (input_key) references ops.signal_input_catalogue (input_key),
  constraint uq_ts_rule_inputs__rule_id_input_key unique (rule_id, input_key)
);
comment on table ops.ts_rule_inputs is 'class:append_only (written with the draft rule version); scope:staff; retention:permanent';
create trigger ts_rule_inputs__append_only before update or delete on ops.ts_rule_inputs
  for each row execute function platform.forbid_mutation();
create trigger ts_rule_inputs__no_truncate before truncate on ops.ts_rule_inputs
  for each statement execute function platform.forbid_mutation();

-- C9 (OTS-3): an input is usable only when the catalogue allows it, or it is disclosure_required and listed on M-11.
create function ops.assert_rule_inputs_allowed(p_rule_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_bad text;
begin
  select string_agg(i.input_key, ', ' order by i.input_key) into v_bad
    from ops.ts_rule_inputs i
    join ops.signal_input_catalogue c on c.input_key = i.input_key
   where i.rule_id = p_rule_id
     and (c.c9_class = 'forbidden' or not c.is_active
          or (c.c9_class = 'disclosure_required' and c.disclosed_on_m11_version is null));
  if v_bad is not null then
    raise exception 'OPS.RULE_INPUT_FORBIDDEN: %', v_bad using errcode = 'P0001';
  end if;
  if not exists (select 1 from ops.ts_rule_inputs i where i.rule_id = p_rule_id) then
    raise exception 'OPS.RULE_INPUT_FORBIDDEN: a rule declares its inputs' using errcode = 'P0001';
  end if;
end;
$$;

create function ops.ts_rules_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'OPS.RULE_IMMUTABLE: rules are never deleted' using errcode = 'restrict_violation';
  end if;
  if tg_op = 'INSERT' then
    if new.status <> 'draft' then
      raise exception 'OPS.RULE_TRANSITION_INVALID: a rule version starts as a draft' using errcode = 'P0001';
    end if;
    return new;
  end if;
  if old.status <> 'draft' and (new.id, new.rule_key, new.version_no, new.signal_type, new.severity_default, new.detector_kind,
      new.description_key, new.params, new.params_schema_version, new.evaluation_mode, new.activated_at, new.activated_by)
     is distinct from
     (old.id, old.rule_key, old.version_no, old.signal_type, old.severity_default, old.detector_kind,
      old.description_key, old.params, old.params_schema_version, old.evaluation_mode, old.activated_at, old.activated_by) then
    raise exception 'OPS.RULE_IMMUTABLE: version % is %', old.version_no, old.status using errcode = 'restrict_violation';
  end if;
  if new.status <> old.status and (old.status, new.status) not in (('draft','active'), ('active','retired')) then
    raise exception 'OPS.RULE_TRANSITION_INVALID: % -> %', old.status, new.status using errcode = 'P0001';
  end if;
  if new.status = 'active' and old.status = 'draft' then
    perform ops.assert_rule_inputs_allowed(new.id);
  end if;
  return new;
end;
$$;
create trigger ts_rules__immutable_after_draft before insert or update or delete on ops.ts_rules
  for each row execute function ops.ts_rules_guard();
create trigger ts_rules__no_truncate before truncate on ops.ts_rules
  for each statement execute function platform.forbid_mutation();

-- Inputs freeze with their rule version.
create function ops.ts_rule_inputs_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from ops.ts_rules r where r.id = new.rule_id and r.status = 'draft') then
    raise exception 'OPS.RULE_IMMUTABLE: inputs are declared while the rule version is a draft' using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;
create trigger ts_rule_inputs__draft_only before insert on ops.ts_rule_inputs
  for each row execute function ops.ts_rule_inputs_guard();

-- Catalogue guard (25 §6.2): seeded forbidden inputs are never reclassified, renamed or deactivated; a
-- disclosure_required input used by an active rule keeps its M-11 listing.
create function ops.signal_input_catalogue_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'OPS.SIGNAL_INPUT_IMMUTABLE: catalogue rows are never deleted' using errcode = 'restrict_violation';
  end if;
  if new.input_key <> old.input_key then
    raise exception 'OPS.SIGNAL_INPUT_IMMUTABLE: an input key never changes' using errcode = 'restrict_violation';
  end if;
  if old.c9_class = 'forbidden' and (new.c9_class <> 'forbidden' or new.is_active <> old.is_active) then
    raise exception 'OPS.RULE_INPUT_FORBIDDEN: % is a forbidden input (C9) and cannot be reclassified', old.input_key using errcode = 'P0001';
  end if;
  if exists (select 1 from ops.ts_rule_inputs i join ops.ts_rules r on r.id = i.rule_id
              where i.input_key = new.input_key and r.status = 'active')
     and (new.c9_class = 'forbidden' or not new.is_active
          or (new.c9_class = 'disclosure_required' and new.disclosed_on_m11_version is null)) then
    raise exception 'OPS.RULE_INPUT_FORBIDDEN: % is read by an active rule', new.input_key using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger signal_input_catalogue__guard before update or delete on ops.signal_input_catalogue
  for each row execute function ops.signal_input_catalogue_guard();
create trigger signal_input_catalogue__no_truncate before truncate on ops.signal_input_catalogue
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------
-- ops.ts_signals and ops.ts_cases
-- ---------------------------------------------------------------------------------------
create table ops.ts_signals (
  id uuid not null default app.uuid_v7(),
  source_kind text not null,
  rule_id uuid,
  source_event_id uuid,
  source_ref text,
  signal_type text not null,
  severity text not null,
  subject_practitioner_id uuid not null,
  lab_org_id uuid,
  reporter_kind text,
  reporter_user_id uuid,
  report_text text,
  facts jsonb not null default '{}',
  facts_schema_version int not null,
  detected_at timestamptz not null,
  status text not null default 'new',
  case_id uuid,
  merged_into_signal_id uuid,
  dismissed_reason_code text,
  dismissed_dr_id uuid,
  dedupe_key text not null,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_ts_signals primary key (id),
  constraint uq_ts_signals__lab_org_id__id unique (lab_org_id, id),
  constraint uq_ts_signals__dedupe_key unique (dedupe_key),
  constraint fk_ts_signals__rule_id foreign key (rule_id) references ops.ts_rules (id),
  constraint fk_ts_signals__merged_into_signal_id foreign key (merged_into_signal_id) references ops.ts_signals (id),
  constraint ck_ts_signals__source_kind check (source_kind in ('rule','report','staff','module_event')),
  constraint ck_ts_signals__rule_source check (source_kind <> 'rule' or rule_id is not null),
  constraint ck_ts_signals__signal_type check (signal_type in ('identity_mismatch','account_sharing','payout_anomaly','impersonation_report',
    'harassment_report','confidentiality_report','authenticity_escalation','credential_forgery','overlapping_work_sessions',
    'takeover_suspected','other_report')),
  constraint ck_ts_signals__severity check (severity in ('low','medium','high','critical')),
  constraint ck_ts_signals__reporter_kind check (reporter_kind is null or reporter_kind in ('practitioner','lab_member','staff','public')),
  constraint ck_ts_signals__report_text check (report_text is null or char_length(report_text) <= 5000),
  constraint ck_ts_signals__facts check (jsonb_typeof(facts) = 'object'),
  constraint ck_ts_signals__status check (status in ('new','triaged_to_case','dismissed','merged')),
  constraint ck_ts_signals__triaged check ((status = 'triaged_to_case') = (case_id is not null)),
  constraint ck_ts_signals__merged check ((status = 'merged') = (merged_into_signal_id is not null)),
  constraint ck_ts_signals__dismissed check (status <> 'dismissed' or (dismissed_reason_code is not null and dismissed_dr_id is not null)),
  constraint ck_ts_signals__dismissed_reason_code check (dismissed_reason_code is null or dismissed_reason_code ~ '^TS-SIGNAL/[a-z][a-z0-9_]+$'),
  constraint ck_ts_signals__dedupe_key check (char_length(dedupe_key) between 1 and 300)
);
create index ix_ts_signals__status_severity_detected_at on ops.ts_signals (status, severity, detected_at);
create index ix_ts_signals__subject_practitioner_id on ops.ts_signals (subject_practitioner_id);
create index ix_ts_signals__case_id on ops.ts_signals (case_id);
create index ix_ts_signals__lab_org_id on ops.ts_signals (lab_org_id) where lab_org_id is not null;
comment on table ops.ts_signals is 'class:mutable (status only; facts immutable, trigger ts_signals__facts_immutable); scope:staff, tenant-scoped when lab_org_id is set; retention:ts_signal';
create trigger ts_signals__set_audit_columns before insert or update on ops.ts_signals
  for each row execute function platform.set_audit_columns();

create function ops.ts_signals_facts_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if current_user = 'app_retention' or app.calling_role() = 'app_retention' then
      return old;
    end if;
    raise exception 'OPS.SIGNAL_IMMUTABLE: signals are deleted only by retention' using errcode = 'restrict_violation';
  end if;
  -- report_text may only be redacted to null (retention, 25 §6.2); everything else describing the signal is frozen.
  if (new.id, new.source_kind, new.rule_id, new.source_event_id, new.source_ref, new.signal_type, new.severity,
      new.subject_practitioner_id, new.lab_org_id, new.reporter_kind, new.reporter_user_id, new.facts, new.facts_schema_version,
      new.detected_at, new.dedupe_key)
     is distinct from
     (old.id, old.source_kind, old.rule_id, old.source_event_id, old.source_ref, old.signal_type, old.severity,
      old.subject_practitioner_id, old.lab_org_id, old.reporter_kind, old.reporter_user_id, old.facts, old.facts_schema_version,
      old.detected_at, old.dedupe_key)
     or (new.report_text is distinct from old.report_text and new.report_text is not null) then
    raise exception 'OPS.SIGNAL_IMMUTABLE: signal facts never change' using errcode = 'restrict_violation';
  end if;
  if new.status <> old.status and (old.status, new.status) not in (('new','triaged_to_case'), ('new','dismissed'), ('new','merged'),
       ('dismissed','new')) then
    raise exception 'OPS.SIGNAL_TRANSITION_INVALID: % -> %', old.status, new.status using errcode = 'P0001';
  end if;
  if new.status in ('dismissed') and old.status = 'new' and ops.is_system_actor() then
    raise exception 'OPS.AUTOMATED_ACTOR_NOT_ALLOWED: signals are dismissed by a person (AP4, AP13)' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger ts_signals__facts_immutable before update or delete on ops.ts_signals
  for each row execute function ops.ts_signals_facts_immutable();
create trigger ts_signals__no_truncate before truncate on ops.ts_signals
  for each statement execute function platform.forbid_mutation();

create table ops.ts_cases (
  id uuid not null default app.uuid_v7(),
  ref text not null,
  case_type text not null,
  stage text not null default 'investigating',
  subject_practitioner_id uuid not null,
  lab_org_id uuid,
  case_group_id uuid,
  origin text not null,
  origin_ref text,
  assigned_investigator_id uuid,
  conflict_exclusion_set_id uuid,
  account_request_status text not null default 'not_requested',
  account_requested_at timestamptz,
  account_response_due_at timestamptz,
  account_waiver_dr_id uuid,
  account_review_id uuid,
  practitioner_informed_at timestamptz,
  active_proposal_id uuid,
  opened_dr_id uuid not null,
  outcome text,
  closed_at timestamptz,
  closed_dr_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_ts_cases primary key (id),
  constraint uq_ts_cases__lab_org_id__id unique (lab_org_id, id),
  constraint uq_ts_cases__ref unique (ref),
  constraint ck_ts_cases__ref check (ref ~ '^TS-[0-9A-HJKMNP-TV-Z]{6}$'),
  constraint ck_ts_cases__case_type check (case_type in ('fraud','impersonation','account_sharing','undisclosed_ai_use','confidentiality','harassment')),
  constraint ck_ts_cases__stage check (stage in ('investigating','restriction_proposed','notice_sent','under_review','closed')),
  constraint ck_ts_cases__origin check (origin in ('signal','quality_investigation','credential_forgery','staff')),
  constraint ck_ts_cases__account_request_status check (account_request_status in ('not_requested','requested','received','waived')),
  constraint ck_ts_cases__account_requested check (account_request_status = 'not_requested'
    or (account_requested_at is not null or account_request_status = 'waived')),
  constraint ck_ts_cases__requested_due check (account_request_status <> 'requested' or account_response_due_at is not null),
  constraint ck_ts_cases__waiver check ((account_request_status = 'waived') = (account_waiver_dr_id is not null)),
  constraint ck_ts_cases__outcome check (outcome is null or outcome in ('no_action','coaching','restriction_upheld','restriction_overturned',
    'restriction_lifted','fraud_finding_upheld','fraud_finding_reversed','referred_to_ending','withdrawn')),
  constraint ck_ts_cases__outcome_when_closed check ((stage = 'closed') = (outcome is not null)),
  constraint ck_ts_cases__closed check (stage <> 'closed' or (closed_at is not null and closed_dr_id is not null)),
  constraint ck_ts_cases__notice check (stage not in ('notice_sent','under_review') or account_review_id is not null)
);
create index ix_ts_cases__stage_created_at on ops.ts_cases (stage, created_at);
create index ix_ts_cases__subject_practitioner_id on ops.ts_cases (subject_practitioner_id);
create index ix_ts_cases__assigned_investigator_id_stage on ops.ts_cases (assigned_investigator_id, stage);
create index ix_ts_cases__case_group_id on ops.ts_cases (case_group_id) where case_group_id is not null;
create index ix_ts_cases__lab_org_id on ops.ts_cases (lab_org_id) where lab_org_id is not null;
comment on table ops.ts_cases is 'class:mutable; scope:staff, tenant-scoped when lab_org_id is set; practitioners never see it; retention:ts_case (pay_tax_records when it carries an approved fraud finding, 35 R-129)';
create trigger ts_cases__set_audit_columns before insert or update on ops.ts_cases
  for each row execute function platform.set_audit_columns();

alter table ops.ts_signals add constraint fk_ts_signals__case_id foreign key (case_id) references ops.ts_cases (id);

-- Stage moves along 25 §3.2; the case's facts are frozen; the investigator is never in the case's exclusions
-- (OTS-15, ops.sod.self_and_excluded_refused).
create function ops.ts_cases_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'OPS.CASE_IMMUTABLE: cases are never deleted' using errcode = 'restrict_violation';
  end if;
  if tg_op = 'UPDATE' then
    if (new.id, new.ref, new.case_type, new.subject_practitioner_id, new.lab_org_id, new.origin, new.origin_ref, new.opened_dr_id)
       is distinct from (old.id, old.ref, old.case_type, old.subject_practitioner_id, old.lab_org_id, old.origin, old.origin_ref, old.opened_dr_id) then
      raise exception 'OPS.CASE_IMMUTABLE: the facts of a case never change' using errcode = 'restrict_violation';
    end if;
    if old.stage = 'closed' then
      raise exception 'OPS.CASE_TRANSITION_INVALID: a closed case never changes' using errcode = 'P0001';
    end if;
    if new.stage <> old.stage and (old.stage, new.stage) not in (('investigating','restriction_proposed'),
         ('restriction_proposed','investigating'), ('restriction_proposed','notice_sent'), ('notice_sent','under_review'),
         ('notice_sent','closed'), ('under_review','closed'), ('investigating','closed')) then
      raise exception 'OPS.CASE_TRANSITION_INVALID: % -> %', old.stage, new.stage using errcode = 'P0001';
    end if;
    if old.stage = 'investigating' and new.stage = 'closed'
       and new.outcome not in ('no_action','coaching','referred_to_ending','withdrawn') then
      raise exception 'OPS.CASE_TRANSITION_INVALID: an investigating case closes with no_action, coaching, referred_to_ending or withdrawn'
        using errcode = 'P0001';
    end if;
  end if;
  if new.assigned_investigator_id is not null
     and (tg_op = 'INSERT' or new.assigned_investigator_id is distinct from old.assigned_investigator_id)
     and app.user_excluded_from_case('ts_case', new.id, new.assigned_investigator_id) then
    raise exception 'OPS.ACTOR_EXCLUDED: the assignee is in the case''s conflict exclusions' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger ts_cases__guard before insert or update or delete on ops.ts_cases
  for each row execute function ops.ts_cases_guard();
create trigger ts_cases__no_truncate before truncate on ops.ts_cases
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------
-- Case children: signals, findings, evidence locker (append-only)
-- ---------------------------------------------------------------------------------------
create table ops.case_signals (
  id uuid not null default app.uuid_v7(),
  case_id uuid not null,
  signal_id uuid not null,
  is_independent boolean not null default true,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_case_signals primary key (id),
  constraint fk_case_signals__case_id foreign key (case_id) references ops.ts_cases (id),
  constraint fk_case_signals__signal_id foreign key (signal_id) references ops.ts_signals (id),
  constraint uq_case_signals__case_id_signal_id unique (case_id, signal_id)
);
comment on table ops.case_signals is 'class:append_only; scope:staff; retention:ts_case';
create trigger case_signals__append_only before update or delete on ops.case_signals
  for each row execute function platform.forbid_mutation();
create trigger case_signals__no_truncate before truncate on ops.case_signals
  for each statement execute function platform.forbid_mutation();

create table ops.case_findings (
  id uuid not null default app.uuid_v7(),
  case_id uuid not null,
  finding_no int not null,
  kind text not null,
  supersedes_finding_id uuid,
  finding_category text not null,
  rule_ref_kind text,
  rule_ref text,
  statement_sha256 char(64) not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_case_findings primary key (id),
  constraint fk_case_findings__case_id foreign key (case_id) references ops.ts_cases (id),
  constraint fk_case_findings__supersedes_finding_id foreign key (supersedes_finding_id) references ops.case_findings (id),
  constraint fk_case_findings__statement_sha256 foreign key (statement_sha256) references ops.case_texts (sha256),
  constraint uq_case_findings__case_id_finding_no_kind unique (case_id, finding_no, kind),
  constraint ck_case_findings__finding_no check (finding_no >= 1),
  constraint ck_case_findings__kind check (kind in ('assert','withdraw')),
  constraint ck_case_findings__withdraw check ((kind = 'withdraw') = (supersedes_finding_id is not null)),
  constraint ck_case_findings__finding_category check (finding_category in ('conduct','identity','payment','authenticity','confidentiality','analysis')),
  constraint ck_case_findings__rule_ref_kind check (rule_ref_kind is null or rule_ref_kind in ('agreement_clause','community_rule','engagement_policy','standard_clause')),
  constraint ck_case_findings__rule_ref check (kind = 'withdraw' or finding_category = 'analysis'
    or (rule_ref_kind is not null and nullif(btrim(rule_ref), '') is not null)),
  constraint ck_case_findings__rule_ref_length check (rule_ref is null or char_length(rule_ref) <= 120)
);
comment on table ops.case_findings is 'class:append_only (withdrawal is a new row of kind withdraw); scope:staff; retention:ts_case';
create trigger case_findings__append_only before update or delete on ops.case_findings
  for each row execute function platform.forbid_mutation();
create trigger case_findings__no_truncate before truncate on ops.case_findings
  for each statement execute function platform.forbid_mutation();

create table ops.case_evidence_links (
  id uuid not null default app.uuid_v7(),
  case_id uuid not null,
  finding_id uuid,
  evidence_item_id uuid not null,
  evidence_role text not null,
  is_detector_output boolean not null default false,
  action text not null,
  unlink_reason_code text,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_case_evidence_links primary key (id),
  constraint fk_case_evidence_links__case_id foreign key (case_id) references ops.ts_cases (id),
  constraint fk_case_evidence_links__finding_id foreign key (finding_id) references ops.case_findings (id),
  constraint ck_case_evidence_links__evidence_role check (evidence_role in ('rule_output','corroborating','primary','practitioner_account','analysis')),
  constraint ck_case_evidence_links__rule_output_is_detector check (evidence_role <> 'rule_output' or is_detector_output),
  constraint ck_case_evidence_links__action check (action in ('link','unlink')),
  constraint ck_case_evidence_links__unlink check ((action = 'unlink') = (unlink_reason_code is not null))
);
create index ix_case_evidence_links__case_id_finding_id on ops.case_evidence_links (case_id, finding_id);
comment on table ops.case_evidence_links is 'class:append_only (link/unlink actions; the current locker is ops.case_evidence_current); scope:staff; retention:ts_case. evidence_item_id is 18''s standing.evidence_items.id';
create trigger case_evidence_links__append_only before update or delete on ops.case_evidence_links
  for each row execute function platform.forbid_mutation();
create trigger case_evidence_links__no_truncate before truncate on ops.case_evidence_links
  for each statement execute function platform.forbid_mutation();

-- The current locker: latest action per (case, evidence item, finding) is a link.
create view ops.case_evidence_current with (security_invoker = true, security_barrier = true) as
  select distinct on (l.case_id, l.evidence_item_id, l.finding_id)
         l.id, l.case_id, l.finding_id, l.evidence_item_id, l.evidence_role, l.is_detector_output, l.action, l.recorded_at
    from ops.case_evidence_links l
   order by l.case_id, l.evidence_item_id, l.finding_id, l.recorded_at desc, l.id desc;

-- ---------------------------------------------------------------------------------------
-- ops.proposed_actions (G1–G10) and ops.fraud_findings
-- ---------------------------------------------------------------------------------------
create table ops.proposed_actions (
  id uuid not null default app.uuid_v7(),
  case_id uuid not null,
  version_no int not null,
  status text not null default 'draft',
  restriction_scope text not null,
  engagement_id uuid,
  is_interim boolean not null default false,
  review_on date not null,
  least_restrictive_rationale_sha256 char(64),
  reason_code text not null,
  reason_code_version int not null,
  reasoning_sha256 char(64) not null,
  evidence_item_ids uuid[] not null,
  pay_effect text not null,
  hold_ids uuid[] not null default '{}',
  notice_template_version_id uuid not null,
  practitioner_snapshot_sha256 char(64),
  preview_checklist jsonb not null default '{}',
  preview_checklist_schema_version int not null,
  proposed_by uuid,
  proposed_at timestamptz,
  approved_by uuid,
  approved_at timestamptz,
  decision_dr_id uuid,
  account_review_id uuid,
  restriction_id uuid,
  rejected_reason_sha256 char(64),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_proposed_actions primary key (id),
  constraint fk_proposed_actions__case_id foreign key (case_id) references ops.ts_cases (id),
  constraint fk_proposed_actions__reasoning_sha256 foreign key (reasoning_sha256) references ops.case_texts (sha256),
  constraint uq_proposed_actions__case_id_version_no unique (case_id, version_no),
  constraint ck_proposed_actions__version_no check (version_no > 0),
  constraint ck_proposed_actions__status check (status in ('draft','proposed','approved','rejected','withdrawn','superseded')),
  constraint ck_proposed_actions__restriction_scope check (restriction_scope in ('engagement','new_briefs','referee','account')),
  constraint ck_proposed_actions__engagement_scope check ((restriction_scope = 'engagement') = (engagement_id is not null)),
  constraint ck_proposed_actions__reason_code check (reason_code ~ '^RESTRICT/[a-z][a-z0-9_]+$'),
  constraint ck_proposed_actions__reason_code_version check (reason_code_version > 0),
  constraint ck_proposed_actions__evidence_item_ids check (cardinality(evidence_item_ids) >= 1),
  constraint ck_proposed_actions__pay_effect check (pay_effect in ('none','hold_lines','fraud_finding_required')),
  constraint ck_proposed_actions__hold_ids check (pay_effect <> 'hold_lines' or cardinality(hold_ids) >= 1),
  constraint ck_proposed_actions__preview_checklist check (jsonb_typeof(preview_checklist) = 'object'),
  constraint ck_proposed_actions__hashes check (
    (least_restrictive_rationale_sha256 is null or least_restrictive_rationale_sha256 ~ '^[0-9a-f]{64}$')
    and (practitioner_snapshot_sha256 is null or practitioner_snapshot_sha256 ~ '^[0-9a-f]{64}$')
    and (rejected_reason_sha256 is null or rejected_reason_sha256 ~ '^[0-9a-f]{64}$')),
  constraint ck_proposed_actions__proposed check (status = 'draft' or status = 'withdrawn'
    or (proposed_by is not null and proposed_at is not null and practitioner_snapshot_sha256 is not null)),
  constraint ck_proposed_actions__two_person check (approved_by is null or approved_by <> proposed_by),
  -- C4 (OTS-1): an approval is a second person's, and leaves a DR, an account review (the review route) and a restriction.
  constraint ck_proposed_actions__approved check (status <> 'approved' or (approved_by is not null and approved_at is not null
    and decision_dr_id is not null and account_review_id is not null and restriction_id is not null)),
  constraint ck_proposed_actions__rejected check (status <> 'rejected' or rejected_reason_sha256 is not null)
);
create index ix_proposed_actions__status_proposed_at on ops.proposed_actions (status, proposed_at);
create unique index uq_proposed_actions__one_open_per_case on ops.proposed_actions (case_id) where status in ('draft','proposed');
comment on table ops.proposed_actions is 'class:mutable while draft; immutable after proposed except status columns (trigger proposed_actions__guard); scope:staff; retention:ts_case';
create trigger proposed_actions__set_audit_columns before insert or update on ops.proposed_actions
  for each row execute function platform.set_audit_columns();

alter table ops.ts_cases add constraint fk_ts_cases__active_proposal_id foreign key (active_proposal_id) references ops.proposed_actions (id);

-- G1–G9 on proposal, G1–G10 on approval (25 §4.2). Reads only 25's own tables and 25's parameters.
create function ops.assert_proposal_guards(p ops.proposed_actions, p_approving boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c ops.ts_cases;
  v_bad_findings int;
  v_permitted jsonb;
  v_key text;
begin
  select * into c from ops.ts_cases x where x.id = p.case_id;
  -- G1
  if c.stage <> (case when p_approving then 'restriction_proposed' else 'investigating' end) then
    raise exception 'OPS.CASE_NOT_ASSIGNED_TO_ACTOR: the case is %', c.stage using errcode = 'P0001';
  end if;
  if app.user_excluded_from_case('ts_case', c.id, p.proposed_by) then
    raise exception 'OPS.ACTOR_EXCLUDED: the proposer is in the case''s conflict exclusions' using errcode = 'P0001';
  end if;
  -- G2: >= 1 active assert finding with a rule reference; every active non-analysis finding has evidence that is not
  -- a rule output. A lab's request alone is never evidence (25 §4.13).
  if not exists (select 1 from ops.case_findings f
                  where f.case_id = c.id and f.kind = 'assert' and f.rule_ref is not null
                    and not exists (select 1 from ops.case_findings w where w.supersedes_finding_id = f.id)) then
    raise exception 'OPS.FINDING_REQUIRES_EVIDENCE: no active finding citing a rule' using errcode = 'P0001';
  end if;
  select count(*)::int into v_bad_findings
    from ops.case_findings f
   where f.case_id = c.id and f.kind = 'assert' and f.finding_category <> 'analysis'
     and not exists (select 1 from ops.case_findings w where w.supersedes_finding_id = f.id)
     and not exists (select 1 from ops.case_evidence_current e
                      where e.case_id = c.id and e.finding_id = f.id and e.action = 'link' and e.evidence_role <> 'rule_output');
  if v_bad_findings > 0 then
    raise exception 'OPS.FINDING_REQUIRES_EVIDENCE: % finding(s) rest on rule outputs only', v_bad_findings using errcode = 'P0001';
  end if;
  -- G3 (C16)
  if c.case_type = 'undisclosed_ai_use' and (
       (select count(*) from ops.case_signals s where s.case_id = c.id and s.is_independent) < 2
       or not exists (select 1 from ops.case_evidence_current e where e.case_id = c.id and e.action = 'link' and not e.is_detector_output)
       or not exists (select 1 from ops.case_findings f where f.case_id = c.id and f.kind = 'assert' and f.finding_category = 'analysis'
                       and not exists (select 1 from ops.case_findings w where w.supersedes_finding_id = f.id))) then
    raise exception 'OPS.DETECTOR_ONLY_EVIDENCE: undisclosed AI use needs two independent signals, non-detector evidence and a written analysis'
      using errcode = 'P0001';
  end if;
  -- G4
  if not (c.account_request_status in ('received','waived')
          or (c.account_request_status = 'requested' and c.account_response_due_at < pg_catalog.now())) then
    raise exception 'OPS.PRACTITIONER_ACCOUNT_MISSING' using errcode = 'P0001';
  end if;
  -- G5
  if p.restriction_scope = 'account' and p.least_restrictive_rationale_sha256 is null then
    raise exception 'OPS.SCOPE_NOT_LEAST_RESTRICTIVE: an account-wide scope states why a narrower one does not address the risk'
      using errcode = 'P0001';
  end if;
  if p.is_interim then
    select x.value into v_permitted from ops.get_commitment_parameter('C4.permitted_interim_scopes', pg_catalog.now()) x;
    if not (v_permitted @> pg_catalog.jsonb_build_array(p.restriction_scope)) then
      raise exception 'OPS.INTERIM_SCOPE_NOT_PERMITTED: %', p.restriction_scope using errcode = 'P0001';
    end if;
  end if;
  -- G9: every preview check passed.
  foreach v_key in array array['reason_specific','evidence_visible_or_redacted','review_route_shown','pay_effect_stated',
                               'no_banned_words','dr_id_placeholder'] loop
    if coalesce((p.preview_checklist ->> v_key)::boolean, false) is not true then
      raise exception 'OPS.PREVIEW_CHECKLIST_INCOMPLETE: %', v_key using errcode = 'P0001';
    end if;
  end loop;
  -- G10
  if p_approving then
    if ops.is_system_actor() then
      raise exception 'OPS.AUTOMATED_ACTOR_NOT_ALLOWED: a restriction is approved by a person (AP4)' using errcode = 'P0001';
    end if;
    if p.approved_by is null or p.approved_by = p.proposed_by then
      raise exception 'OPS.SECOND_APPROVER_REQUIRED' using errcode = 'P0001';
    end if;
    if app.user_excluded_from_case('ts_case', c.id, p.approved_by) then
      raise exception 'OPS.ACTOR_EXCLUDED: the approver is in the case''s conflict exclusions' using errcode = 'P0001';
    end if;
  end if;
end;
$$;

create function ops.proposed_actions_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'OPS.PROPOSAL_IMMUTABLE: proposals are never deleted' using errcode = 'restrict_violation';
  end if;
  if tg_op = 'INSERT' then
    if new.status not in ('draft','proposed') then
      raise exception 'OPS.PROPOSAL_TRANSITION_INVALID: a proposal starts as a draft' using errcode = 'P0001';
    end if;
    if new.status = 'proposed' then
      perform ops.assert_proposal_guards(new, false);
    end if;
    return new;
  end if;
  if old.status <> 'draft' and (new.id, new.case_id, new.version_no, new.restriction_scope, new.engagement_id, new.is_interim,
      new.review_on, new.least_restrictive_rationale_sha256, new.reason_code, new.reason_code_version, new.reasoning_sha256,
      new.evidence_item_ids, new.pay_effect, new.hold_ids, new.notice_template_version_id, new.practitioner_snapshot_sha256,
      new.preview_checklist, new.preview_checklist_schema_version, new.proposed_by, new.proposed_at)
     is distinct from
     (old.id, old.case_id, old.version_no, old.restriction_scope, old.engagement_id, old.is_interim,
      old.review_on, old.least_restrictive_rationale_sha256, old.reason_code, old.reason_code_version, old.reasoning_sha256,
      old.evidence_item_ids, old.pay_effect, old.hold_ids, old.notice_template_version_id, old.practitioner_snapshot_sha256,
      old.preview_checklist, old.preview_checklist_schema_version, old.proposed_by, old.proposed_at) then
    raise exception 'OPS.PROPOSAL_IMMUTABLE: a proposed action is frozen; propose a new version' using errcode = 'restrict_violation';
  end if;
  if new.status <> old.status and (old.status, new.status) not in (('draft','proposed'), ('draft','withdrawn'),
       ('proposed','approved'), ('proposed','rejected'), ('proposed','withdrawn'), ('proposed','superseded')) then
    raise exception 'OPS.PROPOSAL_TRANSITION_INVALID: % -> %', old.status, new.status using errcode = 'P0001';
  end if;
  if old.status in ('approved','rejected','withdrawn','superseded') and new is distinct from old then
    raise exception 'OPS.PROPOSAL_TRANSITION_INVALID: % is final', old.status using errcode = 'P0001';
  end if;
  if new.status = 'proposed' and old.status = 'draft' then
    perform ops.assert_proposal_guards(new, false);
  elsif new.status = 'approved' and old.status = 'proposed' then
    perform ops.assert_proposal_guards(new, true);
  end if;
  return new;
end;
$$;
create trigger proposed_actions__guard before insert or update or delete on ops.proposed_actions
  for each row execute function ops.proposed_actions_guard();
create trigger proposed_actions__no_truncate before truncate on ops.proposed_actions
  for each statement execute function platform.forbid_mutation();

create table ops.fraud_findings (
  id uuid not null default app.uuid_v7(),
  case_id uuid not null,
  status text not null default 'proposed',
  basis_finding_ids uuid[] not null,
  affected_pay_line_ids uuid[] not null,
  amount_minor bigint not null,
  currency char(3) not null,
  standard_of_proof_param_id uuid not null,
  reasoning_sha256 char(64) not null,
  proposed_by uuid not null,
  proposed_at timestamptz not null,
  approved_by uuid,
  approver_role text,
  approved_at timestamptz,
  dr_id uuid,
  reversed_by_dr_id uuid,
  reversed_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_fraud_findings primary key (id),
  constraint fk_fraud_findings__case_id foreign key (case_id) references ops.ts_cases (id),
  constraint fk_fraud_findings__standard_of_proof_param_id foreign key (standard_of_proof_param_id) references ops.commitment_parameters (id),
  constraint fk_fraud_findings__reasoning_sha256 foreign key (reasoning_sha256) references ops.case_texts (sha256),
  constraint ck_fraud_findings__status check (status in ('proposed','approved','rejected','withdrawn','reversed')),
  constraint ck_fraud_findings__basis_finding_ids check (cardinality(basis_finding_ids) >= 1),
  constraint ck_fraud_findings__affected_pay_line_ids check (cardinality(affected_pay_line_ids) >= 1),
  constraint ck_fraud_findings__amount_minor check (amount_minor >= 0),
  constraint ck_fraud_findings__currency check (currency ~ '^[A-Z]{3}$'),
  constraint ck_fraud_findings__two_person check (approved_by is null or approved_by <> proposed_by),
  constraint ck_fraud_findings__approver_role check (approver_role is null or approver_role in ('legal_approver','ts_lead')),
  constraint ck_fraud_findings__approved check (status not in ('approved','reversed')
    or (approved_by is not null and approver_role is not null and approved_at is not null and dr_id is not null)),
  constraint ck_fraud_findings__reversed check ((status = 'reversed') = (reversed_by_dr_id is not null and reversed_at is not null))
);
create index ix_fraud_findings__case_id_status on ops.fraud_findings (case_id, status);
comment on table ops.fraud_findings is 'class:mutable (status; facts immutable after proposed, trigger fraud_findings__guard); scope:staff; retention:pay_tax_records (35 R-121, R-129)';
create trigger fraud_findings__set_audit_columns before insert or update on ops.fraud_findings
  for each row execute function platform.set_audit_columns();

-- C5 (OTS-5): a finding rests on active payment, conduct or authenticity findings of its case; the approval is a
-- different, non-excluded person in an approver role, never a system actor.
create function ops.fraud_findings_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'OPS.FRAUD_FINDING_IMMUTABLE: fraud findings are never deleted' using errcode = 'restrict_violation';
  end if;
  if tg_op = 'INSERT' then
    if new.status <> 'proposed' then
      raise exception 'OPS.FRAUD_FINDING_TRANSITION_INVALID: a fraud finding starts proposed' using errcode = 'P0001';
    end if;
    if exists (select 1 from unnest(new.basis_finding_ids) b(id)
                where not exists (select 1 from ops.case_findings f
                                   where f.id = b.id and f.case_id = new.case_id and f.kind = 'assert'
                                     and f.finding_category in ('payment','conduct','authenticity')
                                     and not exists (select 1 from ops.case_findings w where w.supersedes_finding_id = f.id))) then
      raise exception 'OPS.FRAUD_FINDING_BASIS_INVALID: every basis is an active payment, conduct or authenticity finding of the case'
        using errcode = 'P0001';
    end if;
    return new;
  end if;
  if (new.id, new.case_id, new.basis_finding_ids, new.affected_pay_line_ids, new.amount_minor, new.currency,
      new.standard_of_proof_param_id, new.reasoning_sha256, new.proposed_by, new.proposed_at)
     is distinct from
     (old.id, old.case_id, old.basis_finding_ids, old.affected_pay_line_ids, old.amount_minor, old.currency,
      old.standard_of_proof_param_id, old.reasoning_sha256, old.proposed_by, old.proposed_at) then
    raise exception 'OPS.FRAUD_FINDING_IMMUTABLE: the facts of a fraud finding are frozen' using errcode = 'restrict_violation';
  end if;
  if new.status <> old.status and (old.status, new.status) not in (('proposed','approved'), ('proposed','rejected'),
       ('proposed','withdrawn'), ('approved','reversed')) then
    raise exception 'OPS.FRAUD_FINDING_TRANSITION_INVALID: % -> %', old.status, new.status using errcode = 'P0001';
  end if;
  if old.status in ('rejected','withdrawn','reversed') and new is distinct from old then
    raise exception 'OPS.FRAUD_FINDING_TRANSITION_INVALID: % is final', old.status using errcode = 'P0001';
  end if;
  if new.status = 'approved' and old.status = 'proposed' then
    if ops.is_system_actor() then
      raise exception 'OPS.AUTOMATED_ACTOR_NOT_ALLOWED: a fraud finding is approved by a person' using errcode = 'P0001';
    end if;
    if new.approved_by is null or new.approved_by = new.proposed_by then
      raise exception 'OPS.SECOND_APPROVER_REQUIRED' using errcode = 'P0001';
    end if;
    if app.user_excluded_from_case('ts_case', new.case_id, new.approved_by) then
      raise exception 'OPS.ACTOR_EXCLUDED: the approver is in the case''s conflict exclusions' using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;
create trigger fraud_findings__guard before insert or update or delete on ops.fraud_findings
  for each row execute function ops.fraud_findings_guard();
create trigger fraud_findings__no_truncate before truncate on ops.fraud_findings
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------
-- ops.protective_locks (A-21 exception; not a restriction; never withholds pay owed)
-- ---------------------------------------------------------------------------------------
create table ops.protective_locks (
  id uuid not null default app.uuid_v7(),
  practitioner_id uuid not null,
  trigger text not null,
  status text not null default 'active',
  signal_id uuid,
  applied_by uuid not null,
  applied_at timestamptz not null,
  applied_dr_id uuid not null,
  notify_clock_id uuid not null,
  notified_message_id uuid,
  review_clock_id uuid not null,
  reviewed_by uuid,
  reviewed_at timestamptz,
  review_outcome text,
  review_dr_id uuid,
  recovery_requirements text[] not null default '{}',
  released_at timestamptz,
  release_dr_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_protective_locks primary key (id),
  constraint fk_protective_locks__signal_id foreign key (signal_id) references ops.ts_signals (id),
  constraint ck_protective_locks__trigger check (trigger in ('self_report','staff_confirmed_takeover')),
  constraint ck_protective_locks__staff_signal check (trigger <> 'staff_confirmed_takeover' or signal_id is not null),
  constraint ck_protective_locks__status check (status in ('active','confirmed','released')),
  constraint ck_protective_locks__reviewer_differs check (reviewed_by is null or reviewed_by <> applied_by),
  constraint ck_protective_locks__review_outcome check (review_outcome is null or review_outcome in ('takeover_confirmed','no_takeover')),
  constraint ck_protective_locks__reviewed check ((review_outcome is null) = (reviewed_by is null)
    and (reviewed_by is null) = (reviewed_at is null) and (reviewed_by is null) = (review_dr_id is null)),
  constraint ck_protective_locks__confirmed check (status <> 'confirmed' or review_outcome = 'takeover_confirmed'),
  constraint ck_protective_locks__released check ((status = 'released') = (released_at is not null)
    and (status <> 'released' or release_dr_id is not null or review_outcome = 'no_takeover')),
  constraint ck_protective_locks__recovery_requirements check (recovery_requirements <@ array['reverify_identity','reset_mfa','confirm_payout_method']::text[])
);
create unique index uq_protective_locks__one_open on ops.protective_locks (practitioner_id) where status in ('active','confirmed');
create index ix_protective_locks__status on ops.protective_locks (status);
comment on table ops.protective_locks is 'class:mutable; scope:staff, the practitioner reads their own state through ops.my_protective_lock; never a restriction, never changes Standing, never withholds pay owed (C5, 35 R-043); retention:security_event';
create trigger protective_locks__set_audit_columns before insert or update on ops.protective_locks
  for each row execute function platform.set_audit_columns();

-- OTS-7: applied by a human (never a rule), reviewed by a different person, moving along 25 §3.5 only.
create function ops.protective_locks_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'OPS.LOCK_IMMUTABLE: locks are never deleted' using errcode = 'restrict_violation';
  end if;
  if tg_op = 'INSERT' then
    if ops.is_system_actor() then
      raise exception 'OPS.AUTOMATED_ACTOR_NOT_ALLOWED: a protective lock is applied by a person (AP4)' using errcode = 'P0001';
    end if;
    if new.status <> 'active' then
      raise exception 'OPS.LOCK_TRANSITION_INVALID: a lock starts active' using errcode = 'P0001';
    end if;
    return new;
  end if;
  if (new.id, new.practitioner_id, new.trigger, new.signal_id, new.applied_by, new.applied_at, new.applied_dr_id,
      new.notify_clock_id, new.review_clock_id)
     is distinct from
     (old.id, old.practitioner_id, old.trigger, old.signal_id, old.applied_by, old.applied_at, old.applied_dr_id,
      old.notify_clock_id, old.review_clock_id) then
    raise exception 'OPS.LOCK_IMMUTABLE: the facts of a lock never change' using errcode = 'restrict_violation';
  end if;
  if new.status <> old.status and (old.status, new.status) not in (('active','confirmed'), ('active','released'), ('confirmed','released')) then
    raise exception 'OPS.LOCK_TRANSITION_INVALID: % -> %', old.status, new.status using errcode = 'P0001';
  end if;
  if old.status = 'released' and new is distinct from old then
    raise exception 'OPS.LOCK_TRANSITION_INVALID: a released lock never changes' using errcode = 'P0001';
  end if;
  if old.status = 'active' and new.status <> 'active' and (new.reviewed_by is null or ops.is_system_actor()) then
    raise exception 'OPS.LOCK_REVIEW_REQUIRED: a person other than the applier reviews the lock' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger protective_locks__guard before insert or update or delete on ops.protective_locks
  for each row execute function ops.protective_locks_guard();
create trigger protective_locks__no_truncate before truncate on ops.protective_locks
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------
-- Access views (00 §6; 25 §6.2)
-- ---------------------------------------------------------------------------------------
-- Reporter identity and report text stay masked unless the reader may reveal them (each reveal is audited by the command).
create view ops.ts_signals_masked with (security_invoker = true, security_barrier = true) as
  select s.id, s.source_kind, s.rule_id, s.source_ref, s.signal_type, s.severity, s.subject_practitioner_id, s.lab_org_id,
         s.reporter_kind,
         case when (select app.staff_can('ts_cases:reveal_pii', s.lab_org_id)) then s.reporter_user_id end as reporter_user_id,
         case when (select app.staff_can('ts_cases:reveal_pii', s.lab_org_id)) then s.report_text end as report_text,
         s.facts, s.detected_at, s.status, s.case_id, s.merged_into_signal_id, s.dismissed_reason_code, s.dismissed_dr_id
    from ops.ts_signals s;

-- The practitioner's own lock: status, review due, requirements only.
create function ops.my_protective_lock_rows()
returns table (lock_id uuid, status text, applied_at timestamptz, review_clock_id uuid, recovery_requirements text[], released_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select l.id, l.status, l.applied_at, l.review_clock_id, l.recovery_requirements, l.released_at
    from ops.protective_locks l
   where l.practitioner_id = app.practitioner_id()
$$;
create view ops.my_protective_lock with (security_invoker = true, security_barrier = true) as
  select * from ops.my_protective_lock_rows();

-- Public summary of the catalogue for M-11 (C9): which inputs are captured and which are never captured.
create view ops.signal_inputs_public with (security_invoker = true, security_barrier = true) as
  select c.input_key, c.description_key, c.c9_class, c.disclosed_on_m11_version
    from ops.signal_input_catalogue c
   where c.is_active;

-- ---------------------------------------------------------------------------------------
-- PII classification (00 §14)
-- ---------------------------------------------------------------------------------------
select platform.tag_columns('ops.case_texts', 'internal', '{"body":"pii:direct","recorded_by":"pii:indirect"}');
select platform.tag_columns('ops.ts_signals', 'internal', '{"subject_practitioner_id":"pii:indirect","reporter_user_id":"pii:direct","report_text":"pii:direct","lab_org_id":"tenant:confidential"}');
select platform.tag_columns('ops.ts_cases', 'internal', '{"subject_practitioner_id":"pii:indirect","assigned_investigator_id":"pii:indirect","lab_org_id":"tenant:confidential"}');
select platform.tag_columns('ops.case_findings', 'internal', '{"recorded_by":"pii:indirect"}');
select platform.tag_columns('ops.proposed_actions', 'internal', '{"proposed_by":"pii:indirect","approved_by":"pii:indirect"}');
select platform.tag_columns('ops.fraud_findings', 'internal', '{"proposed_by":"pii:indirect","approved_by":"pii:indirect"}');
select platform.tag_columns('ops.protective_locks', 'internal', '{"practitioner_id":"pii:indirect","applied_by":"pii:indirect","reviewed_by":"pii:indirect"}');

-- ---------------------------------------------------------------------------------------
-- RLS (25 §6.2). No lab policy exists on any ops table (OTS-16, ops.c20.no_lab_access).
-- ---------------------------------------------------------------------------------------
do $rls$
declare t text;
begin
  foreach t in array array['case_texts','signal_input_catalogue','ts_rules','ts_rule_inputs','ts_signals','ts_cases',
    'case_signals','case_findings','case_evidence_links','proposed_actions','fraud_findings','protective_locks'] loop
    execute format('alter table ops.%I enable row level security', t);
    execute format('alter table ops.%I force row level security', t);
    execute format('create policy %I on ops.%I for select to app_system using (true)', t || '__select__system', t);
    execute format('create policy %I on ops.%I for select to writer_ops using (true)', t || '__select__writer', t);
    execute format('create policy %I on ops.%I for select to ops_owner using (true)', t || '__select__kernel', t);
  end loop;
end
$rls$;

create policy case_texts__select__staff on ops.case_texts
  for select to authenticated using ((select app.staff_can('ts_cases:read_masked')) or (select app.staff_can('commitments:read')));
create policy case_texts__insert__writer on ops.case_texts for insert to writer_ops with check (true);
create policy case_texts__select__retention on ops.case_texts for select to app_retention using (true);
create policy case_texts__delete__retention on ops.case_texts for delete to app_retention using (true);

create policy signal_input_catalogue__select__public on ops.signal_input_catalogue
  for select to anon, authenticated using (is_active);
create policy signal_input_catalogue__insert__writer on ops.signal_input_catalogue for insert to writer_ops with check (true);
create policy signal_input_catalogue__update__writer on ops.signal_input_catalogue for update to writer_ops using (true) with check (true);

create policy ts_rules__select__staff on ops.ts_rules
  for select to authenticated using ((select app.staff_can('ts_signals:read')));
create policy ts_rules__insert__writer on ops.ts_rules for insert to writer_ops with check (true);
create policy ts_rules__update__writer on ops.ts_rules for update to writer_ops using (true) with check (true);
create policy ts_rule_inputs__select__staff on ops.ts_rule_inputs
  for select to authenticated using ((select app.staff_can('ts_signals:read')));
create policy ts_rule_inputs__insert__writer on ops.ts_rule_inputs for insert to writer_ops with check (true);

create policy ts_signals__select__staff on ops.ts_signals
  for select to authenticated using ((select app.staff_can('ts_signals:read', lab_org_id)));
create policy ts_signals__insert__writer on ops.ts_signals for insert to writer_ops with check (true);
create policy ts_signals__update__writer on ops.ts_signals for update to writer_ops using (true) with check (true);
create policy ts_signals__select__retention on ops.ts_signals for select to app_retention using (true);
create policy ts_signals__update__retention on ops.ts_signals for update to app_retention using (true) with check (report_text is null);
create policy ts_signals__delete__retention on ops.ts_signals for delete to app_retention using (true);

create policy ts_cases__select__staff on ops.ts_cases
  for select to authenticated
  using ((select app.staff_can('ts_cases:read_masked', lab_org_id)) and not (select app.is_excluded_from_case('ts_case', id)));
create policy ts_cases__select__appeal_reviewer on ops.ts_cases
  for select to authenticated
  using ((select app.staff_can('appeals:read')) and (select app.is_assigned_to_case('account_review', account_review_id)));
create policy ts_cases__insert__writer on ops.ts_cases for insert to writer_ops with check (true);
create policy ts_cases__update__writer on ops.ts_cases for update to writer_ops using (true) with check (true);

create policy case_signals__select__staff on ops.case_signals
  for select to authenticated using (exists (select 1 from ops.ts_cases c where c.id = case_id));
create policy case_signals__insert__writer on ops.case_signals for insert to writer_ops with check (true);
create policy case_findings__select__staff on ops.case_findings
  for select to authenticated using (exists (select 1 from ops.ts_cases c where c.id = case_id));
create policy case_findings__insert__writer on ops.case_findings for insert to writer_ops with check (true);
create policy case_evidence_links__select__staff on ops.case_evidence_links
  for select to authenticated using (exists (select 1 from ops.ts_cases c where c.id = case_id));
create policy case_evidence_links__insert__writer on ops.case_evidence_links for insert to writer_ops with check (true);

create policy proposed_actions__select__staff on ops.proposed_actions
  for select to authenticated using (exists (select 1 from ops.ts_cases c where c.id = case_id));
create policy proposed_actions__insert__writer on ops.proposed_actions for insert to writer_ops with check (true);
create policy proposed_actions__update__writer on ops.proposed_actions for update to writer_ops using (true) with check (true);
create policy fraud_findings__select__staff on ops.fraud_findings
  for select to authenticated using (exists (select 1 from ops.ts_cases c where c.id = case_id));
create policy fraud_findings__insert__writer on ops.fraud_findings for insert to writer_ops with check (true);
create policy fraud_findings__update__writer on ops.fraud_findings for update to writer_ops using (true) with check (true);

create policy protective_locks__select__owner on ops.protective_locks
  for select to authenticated using (false);
create policy protective_locks__select__staff on ops.protective_locks
  for select to authenticated using ((select app.staff_can('protective_locks:write')) or (select app.staff_can('protective_locks:approve')));
create policy protective_locks__insert__writer on ops.protective_locks for insert to writer_ops with check (true);
create policy protective_locks__update__writer on ops.protective_locks for update to writer_ops using (true) with check (true);

-- ---------------------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------------------
revoke all on ops.case_texts, ops.signal_input_catalogue, ops.ts_rules, ops.ts_rule_inputs, ops.ts_signals, ops.ts_cases,
  ops.case_signals, ops.case_findings, ops.case_evidence_links, ops.proposed_actions, ops.fraud_findings, ops.protective_locks,
  ops.case_evidence_current, ops.ts_signals_masked, ops.my_protective_lock, ops.signal_inputs_public
  from public, anon, authenticated, app_system, app_retention;

grant select on ops.case_texts, ops.signal_input_catalogue, ops.ts_rules, ops.ts_rule_inputs, ops.ts_signals, ops.ts_cases,
  ops.case_signals, ops.case_findings, ops.case_evidence_links, ops.proposed_actions, ops.fraud_findings, ops.protective_locks,
  ops.case_evidence_current, ops.ts_signals_masked
  to authenticated, app_system, writer_ops;
grant select on ops.signal_input_catalogue, ops.signal_inputs_public to anon;
grant select on ops.signal_inputs_public, ops.my_protective_lock to authenticated;
grant insert on ops.case_texts, ops.ts_rule_inputs, ops.case_signals, ops.case_findings, ops.case_evidence_links to writer_ops;
grant insert, update on ops.signal_input_catalogue, ops.ts_rules, ops.ts_signals, ops.ts_cases, ops.proposed_actions,
  ops.fraud_findings, ops.protective_locks to writer_ops;
grant select, delete on ops.case_texts to app_retention;
grant select, update (report_text), delete on ops.ts_signals to app_retention;

-- 18's kernel reads 25's parameters (C4.permitted_interim_scopes, 00 §12.3); 25's own guards read them as ops_owner.
grant usage on schema ops to standing_owner;
grant execute on function ops.get_commitment_parameter(text, timestamptz) to standing_owner;

select platform.apply_schema_ownership('ops');

revoke all on function ops.is_system_actor() from public;
revoke all on function ops.assert_rule_inputs_allowed(uuid) from public;
revoke all on function ops.ts_rules_guard() from public;
revoke all on function ops.ts_rule_inputs_guard() from public;
revoke all on function ops.signal_input_catalogue_guard() from public;
revoke all on function ops.ts_signals_facts_immutable() from public;
revoke all on function ops.ts_cases_guard() from public;
revoke all on function ops.assert_proposal_guards(ops.proposed_actions, boolean) from public;
revoke all on function ops.proposed_actions_guard() from public;
revoke all on function ops.fraud_findings_guard() from public;
revoke all on function ops.protective_locks_guard() from public;
revoke all on function ops.my_protective_lock_rows() from public;
grant execute on function ops.is_system_actor() to writer_ops, app_system, app_retention;
grant execute on function ops.my_protective_lock_rows() to authenticated;

-- app.is_assigned_to_case (platform_owner) reads case assignment (18 §6.2, 35 R-086).
grant select on ops.ts_cases to platform_owner;
create policy ts_cases__select__helper on ops.ts_cases for select to platform_owner using (true);
