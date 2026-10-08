-- module: platform
-- class: expand
-- forward-fix: tables are never dropped; columns are added by later expand migrations (ledgers: add-only).
--
-- 26 Platform, milestone M1 tables in final shape (26 §2.2, §6.2; 90 §4.1; 34 §3.17; 35 R-079, R-121,
-- R-122, R-126, R-133, R-139): outbox_events, outbox_pending, consumer_receipts, job_runs,
-- job_run_daily_counts, schedules, webhook_inbox, idempotency_keys, reference_codes, audit_log (monthly
-- partitions), audit_daily_rollups, files, retention_policies, retention_targets, legal_holds,
-- retention_deferrals, deletion_receipts, sla_definitions, sla_clocks, sla_clock_events, business_calendars,
-- business_calendar_holidays, feature_flags, feature_flag_versions, config_parameters,
-- config_parameter_versions, countries, currencies, languages, rate_limit_counters, change_proposals,
-- signing_keys, incidents, incident_updates.
--
-- Write paths (26 §6.2): kernel tables are written only through security definer functions owned by
-- platform_owner (next migration); writer_platform writes Platform's own commands; app_system reads all;
-- app_retention deletes only erasable rows. No authenticated insert/update policy exists on any of them.

-- =========================================================================================================
-- Reference data
-- =========================================================================================================
create table platform.currencies (
  id uuid not null default app.uuid_v7(),
  code char(3) not null,
  name text not null,
  minor_units smallint not null,
  is_active boolean not null default true,
  constraint pk_currencies primary key (id),
  constraint uq_currencies__code unique (code),
  constraint ck_currencies__code check (code ~ '^[A-Z]{3}$'),
  constraint ck_currencies__minor_units check (minor_units between 0 and 4)
);
comment on table platform.currencies is 'ISO 4217 currencies with minor units (00 §7.1). class:reference. Retention: reference.';

create table platform.languages (
  id uuid not null default app.uuid_v7(),
  code text not null,
  name text not null,
  native_name text not null,
  is_ui_locale boolean not null default false,
  constraint pk_languages primary key (id),
  constraint uq_languages__code unique (code),
  constraint ck_languages__code check (code ~ '^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$')
);
comment on table platform.languages is 'BCP 47 languages (35 R-006). class:reference. Retention: reference.';

create table platform.business_calendars (
  id uuid not null default app.uuid_v7(),
  code text not null,
  name text not null,
  time_zone text not null,
  weekend_isodows int[] not null default '{6,7}',
  business_hours_start time not null default '09:00',
  business_hours_end time not null default '17:00',
  status text not null default 'active',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_business_calendars primary key (id),
  constraint uq_business_calendars__code unique (code),
  constraint ck_business_calendars__code check (code ~ '^[A-Z]{2}(-[A-Z0-9]{2,6})?$'),
  constraint ck_business_calendars__weekend check (weekend_isodows <@ array[1,2,3,4,5,6,7]),
  constraint ck_business_calendars__hours check (business_hours_end > business_hours_start),
  constraint ck_business_calendars__status check (status in ('active','retired'))
);
comment on table platform.business_calendars is 'Jurisdiction calendars for business-day clocks (26 §2.2). class:reference. Retention: reference.';
create trigger business_calendars__set_audit_columns before insert or update on platform.business_calendars
  for each row execute function platform.set_audit_columns();

create table platform.business_calendar_holidays (
  id uuid not null default app.uuid_v7(),
  calendar_id uuid not null,
  holiday_on date not null,
  name text not null,
  source text not null,
  created_at timestamptz not null default now(),
  constraint pk_business_calendar_holidays primary key (id),
  constraint fk_business_calendar_holidays__calendar_id foreign key (calendar_id) references platform.business_calendars (id),
  constraint uq_business_calendar_holidays__calendar_id__holiday_on unique (calendar_id, holiday_on)
);
comment on table platform.business_calendar_holidays is 'Holidays per calendar, civil dates in the calendar time zone (26 §2.2). class:reference. Retention: reference.';

create table platform.countries (
  id uuid not null default app.uuid_v7(),
  code char(2) not null,
  name text not null,
  region_group text not null,
  default_currency char(3) not null,
  default_calendar_id uuid,
  is_active boolean not null default true,
  constraint pk_countries primary key (id),
  constraint uq_countries__code unique (code),
  constraint ck_countries__code check (code ~ '^[A-Z]{2}$'),
  constraint ck_countries__region_group check (region_group ~ '^[a-z_]+$'),
  constraint fk_countries__default_currency foreign key (default_currency) references platform.currencies (code),
  constraint fk_countries__default_calendar_id foreign key (default_calendar_id) references platform.business_calendars (id)
);
comment on table platform.countries is 'ISO 3166-1 countries; region_group is the Ledger grouping (35 R-004). class:reference. Retention: reference.';

-- =========================================================================================================
-- Outbox, consumers, jobs and schedules (ADR-0020, 35 R-133, R-139)
-- =========================================================================================================
create table platform.outbox_events (
  id uuid not null default app.uuid_v7(),
  type text not null,
  version int not null,
  producer_module text not null,
  producer_release text not null,
  aggregate_type text not null,
  aggregate_id uuid not null,
  aggregate_seq bigint not null,
  actor_kind text not null,
  actor_id uuid,
  actor_role text,
  actor_job text,
  tenant_id uuid,
  subject_practitioner_id uuid,
  decision_record_id uuid,
  correlation_id uuid not null,
  causation_id uuid,
  pii text not null,
  payload jsonb not null,
  is_urgent boolean not null default false,
  occurred_at timestamptz not null,
  recorded_at timestamptz not null default now(),
  constraint pk_outbox_events primary key (id),
  constraint uq_outbox_events__aggregate unique (aggregate_type, aggregate_id, aggregate_seq),
  constraint ck_outbox_events__type check (type ~ '^[a-z_]+\.[a-z_]+\.[a-z_]+$'),
  constraint ck_outbox_events__version check (version >= 1),
  constraint ck_outbox_events__producer_module check (producer_module in ('iam','profile','vetting','labs','staffing','work','quality','pay','standing','record','ledger','delivery','comms','content','support','ops','platform')),
  constraint ck_outbox_events__type_matches_producer check (split_part(type, '.', 1) = producer_module),
  constraint ck_outbox_events__aggregate_seq check (aggregate_seq >= 1),
  constraint ck_outbox_events__actor_kind check (actor_kind in ('anonymous','practitioner','lab_member','staff','api_key','system')),
  constraint ck_outbox_events__actor_job check (actor_kind <> 'system' or actor_job is not null),
  -- `personal` is rejected (00 §9.1, PLT-5).
  constraint ck_outbox_events__pii check (pii in ('none','pseudonymous')),
  constraint ck_outbox_events__payload check (jsonb_typeof(payload) = 'object')
);
comment on table platform.outbox_events is 'Domain-event ledger (00 §9.1, ADR-0020). class:append_only. Retention: outbox_event.';
create index ix_outbox_events__recorded_at__id on platform.outbox_events (recorded_at, id);
create index ix_outbox_events__type__recorded_at on platform.outbox_events (type, recorded_at);
create index ix_outbox_events__tenant_id__recorded_at on platform.outbox_events (tenant_id, recorded_at) where tenant_id is not null;
create index ix_outbox_events__subject_practitioner_id__recorded_at on platform.outbox_events (subject_practitioner_id, recorded_at) where subject_practitioner_id is not null;
-- Strictly insert-only; app_retention may delete rows older than 400 days after archiving (26 §4.1 step 11).
create trigger outbox_events__append_only before update or delete on platform.outbox_events
  for each row execute function platform.forbid_mutation('retention_deletable', '400', 'recorded_at');
create trigger outbox_events__no_truncate before truncate on platform.outbox_events
  for each statement execute function platform.forbid_mutation();

-- The relay's work queue (35 R-133). Keyed by the event (26 §2.2), not by a separate id.
create table platform.outbox_pending (
  event_id uuid not null,
  recorded_at timestamptz not null,
  available_at timestamptz not null default now(),
  claimed_until timestamptz,
  claim_token uuid,
  relay_attempts int not null default 0,
  constraint pk_outbox_pending primary key (event_id),
  constraint fk_outbox_pending__event_id foreign key (event_id) references platform.outbox_events (id),
  constraint ck_outbox_pending__relay_attempts check (relay_attempts >= 0)
);
comment on table platform.outbox_pending is 'Relay work queue; row deleted once the event is handed to the queue (26 §2.2). class:ephemeral. Retention: ephemeral.';
create index ix_outbox_pending__available_at__recorded_at on platform.outbox_pending (available_at, recorded_at);

create table platform.consumer_receipts (
  id uuid not null default app.uuid_v7(),
  consumer text not null,
  event_id uuid not null,
  source text not null,
  aggregate_type text,
  aggregate_id uuid,
  aggregate_seq bigint,
  status text not null,
  attempts int not null default 0,
  last_error_code text,
  last_error_ref text,
  first_failed_at timestamptz,
  processed_at timestamptz,
  dead_at timestamptz,
  replay_requested_by uuid,
  replay_requested_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_consumer_receipts primary key (id),
  constraint uq_consumer_receipts__consumer__event_id unique (consumer, event_id),
  constraint ck_consumer_receipts__consumer check (consumer ~ '^[a-z_]+\.[a-z_.]+$'),
  constraint ck_consumer_receipts__source check (source in ('outbox','webhook_inbox')),
  constraint ck_consumer_receipts__status check (status in ('failing','processed','dead','replay_requested')),
  constraint ck_consumer_receipts__attempts check (attempts >= 0),
  constraint ck_consumer_receipts__processed_at check (status <> 'processed' or processed_at is not null),
  constraint ck_consumer_receipts__dead_at check (status <> 'dead' or dead_at is not null),
  constraint ck_consumer_receipts__last_error_ref check (last_error_ref ~ '^ERR-[0-9A-HJKMNP-TV-Z]{6}$')
);
comment on table platform.consumer_receipts is 'One row per (consumer, event) once acted on or given up (26 §2.2). class:mutable. Retention: operational_log_400d.';
create index ix_consumer_receipts__status on platform.consumer_receipts (status) where status in ('failing','dead','replay_requested');
create index ix_consumer_receipts__consumer__aggregate on platform.consumer_receipts (consumer, aggregate_type, aggregate_id, aggregate_seq);
create trigger consumer_receipts__set_audit_columns before insert or update on platform.consumer_receipts
  for each row execute function platform.set_audit_columns();

create table platform.schedules (
  id uuid not null default app.uuid_v7(),
  job_name text not null,
  owner_module text not null,
  cron_expression text not null,
  is_enabled boolean not null default true,
  environment_scope text not null,
  is_commitment_critical boolean not null default false,
  max_runtime_seconds int not null,
  grace_seconds int,
  heartbeat_ref text,
  declared_in_release text not null,
  last_run_id uuid,
  last_succeeded_at timestamptz,
  next_due_at timestamptz not null,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_schedules primary key (id),
  constraint uq_schedules__job_name unique (job_name),
  constraint ck_schedules__job_name check (job_name ~ '^[a-z_]+\.[a-z_]+$'),
  constraint ck_schedules__cron_expression check (cron_expression ~ '^\S+ \S+ \S+ \S+ \S+$'),
  constraint ck_schedules__environment_scope check (environment_scope in ('production','all')),
  constraint ck_schedules__max_runtime_seconds check (max_runtime_seconds > 0),
  constraint ck_schedules__grace_seconds check (not is_commitment_critical or grace_seconds is not null)
);
comment on table platform.schedules is 'Every schedule in the system, mirrored from code by release sync (35 R-140). class:mutable. Retention: permanent.';
create trigger schedules__set_audit_columns before insert or update on platform.schedules
  for each row execute function platform.set_audit_columns();

create table platform.job_runs (
  id uuid not null default app.uuid_v7(),
  job_name text not null,
  trigger_kind text not null,
  schedule_id uuid,
  idempotency_key text not null,
  attempt int not null default 1,
  workflow_instance_id text,
  step_key text,
  status text not null,
  started_at timestamptz not null,
  finished_at timestamptz,
  duration_ms int,
  input_summary jsonb not null default '{}',
  output_summary jsonb not null default '{}',
  error_code text,
  error_ref text,
  correlation_id uuid not null,
  triggered_by_user_id uuid,
  constraint pk_job_runs primary key (id),
  constraint fk_job_runs__schedule_id foreign key (schedule_id) references platform.schedules (id),
  -- A slot runs at most once per attempt (PLT-6, platform.dispatcher_no_double_run).
  constraint uq_job_runs__job_name__idempotency_key__attempt unique (job_name, idempotency_key, attempt),
  constraint ck_job_runs__job_name check (job_name ~ '^[a-z_]+\.[a-z_]+$'),
  constraint ck_job_runs__trigger_kind check (trigger_kind in ('cron','event','manual','workflow_step','after_commit')),
  constraint ck_job_runs__attempt check (attempt >= 1),
  constraint ck_job_runs__status check (status in ('running','succeeded','failed','skipped','timed_out')),
  constraint ck_job_runs__finished check (status = 'running' or finished_at is not null),
  constraint ck_job_runs__duration_ms check (duration_ms >= 0),
  constraint ck_job_runs__error_ref check (error_ref ~ '^ERR-[0-9A-HJKMNP-TV-Z]{6}$')
);
comment on table platform.job_runs is 'Every job execution with its outcome (ADR-0020). class:mutable (append-mostly). Retention: operational_log_400d.';
create index ix_job_runs__job_name__started_at on platform.job_runs (job_name, started_at);
create index ix_job_runs__status on platform.job_runs (status) where status in ('running','failed','timed_out');
-- One successful run per slot, however many attempts (PLT-6).
create unique index uq_job_runs__job_name__idempotency_key__succeeded on platform.job_runs (job_name, idempotency_key) where status = 'succeeded';

alter table platform.schedules
  add constraint fk_schedules__last_run_id foreign key (last_run_id) references platform.job_runs (id);

create table platform.job_run_daily_counts (
  id uuid not null default app.uuid_v7(),
  job_name text not null,
  day_on date not null,
  outcome text not null,
  run_count int not null,
  total_duration_ms bigint not null default 0,
  recorded_at timestamptz not null default now(),
  constraint pk_job_run_daily_counts primary key (id),
  constraint uq_job_run_daily_counts__job_name__day_on__outcome unique (job_name, day_on, outcome),
  constraint ck_job_run_daily_counts__outcome check (outcome in ('skipped','succeeded_empty')),
  constraint ck_job_run_daily_counts__run_count check (run_count >= 0),
  constraint ck_job_run_daily_counts__total_duration_ms check (total_duration_ms >= 0)
);
comment on table platform.job_run_daily_counts is 'Daily rollup of no-op runs of short-cadence jobs (35 R-139). class:append_only. Retention: operational_log_400d.';
create trigger job_run_daily_counts__append_only before update or delete on platform.job_run_daily_counts
  for each row execute function platform.forbid_mutation();
create trigger job_run_daily_counts__no_truncate before truncate on platform.job_run_daily_counts
  for each statement execute function platform.forbid_mutation();

-- =========================================================================================================
-- Edge: webhooks, idempotency, error references, rate limits
-- =========================================================================================================
create table platform.webhook_inbox (
  id uuid not null default app.uuid_v7(),
  provider text not null,
  endpoint text not null,
  provider_event_id text,
  provider_event_type text,
  signature_valid boolean not null,
  signature_scheme text not null,
  raw_body_sha256 char(64) not null,
  payload jsonb,
  headers jsonb not null default '{}',
  lab_org_id uuid,
  recorded_at timestamptz not null default now(),
  constraint pk_webhook_inbox primary key (id),
  constraint ck_webhook_inbox__provider check (provider in ('stripe','wise','didit','resend','better_stack','documenso','cal_com')),
  constraint ck_webhook_inbox__raw_body_sha256 check (raw_body_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_webhook_inbox__payload check (signature_valid or payload is null),
  constraint ck_webhook_inbox__headers check (jsonb_typeof(headers) = 'object')
);
comment on table platform.webhook_inbox is 'Raw inbound provider payloads (00 §14, 35 R-092, R-126). class:append_only_retention_deletable. Retention: webhook_payload_<provider>.';
create unique index uq_webhook_inbox__provider__provider_event_id on platform.webhook_inbox (provider, provider_event_id) where provider_event_id is not null;
create index ix_webhook_inbox__provider__recorded_at on platform.webhook_inbox (provider, recorded_at);
create trigger webhook_inbox__append_only before update or delete on platform.webhook_inbox
  for each row execute function platform.forbid_mutation('retention_deletable');
create trigger webhook_inbox__no_truncate before truncate on platform.webhook_inbox
  for each statement execute function platform.forbid_mutation();

create table platform.idempotency_keys (
  id uuid not null default app.uuid_v7(),
  scope text not null,
  command text not null,
  key text not null,
  request_sha256 char(64) not null,
  status text not null,
  response jsonb,
  response_status int,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  expires_at timestamptz not null,
  constraint pk_idempotency_keys primary key (id),
  constraint uq_idempotency_keys__scope__command__key unique (scope, command, key),
  constraint ck_idempotency_keys__scope check (scope ~ '^(user|api_key):[0-9a-f-]{36}$' or scope = 'system'),
  constraint ck_idempotency_keys__command check (command ~ '^[a-z_]+\.[A-Z][A-Za-z]+$'),
  constraint ck_idempotency_keys__key check (char_length(key) between 8 and 255),
  constraint ck_idempotency_keys__request_sha256 check (request_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_idempotency_keys__status check (status in ('in_progress','completed')),
  constraint ck_idempotency_keys__completed check ((status = 'completed') = (completed_at is not null))
);
comment on table platform.idempotency_keys is 'Client-supplied keys for retried commands (00 §8.5). class:ephemeral. Retention: ephemeral.';
create index ix_idempotency_keys__expires_at on platform.idempotency_keys (expires_at);

create table platform.reference_codes (
  id uuid not null default app.uuid_v7(),
  code text not null,
  kind text not null default 'error',
  correlation_id uuid not null,
  page_id text,
  component text,
  error_code text not null,
  http_status int not null,
  actor_kind text,
  recorded_at timestamptz not null default now(),
  expires_at timestamptz not null,
  constraint pk_reference_codes primary key (id),
  constraint uq_reference_codes__code unique (code),
  constraint ck_reference_codes__code check (code ~ '^ERR-[0-9A-HJKMNP-TV-Z]{6}$'),
  constraint ck_reference_codes__kind check (kind in ('error')),
  constraint ck_reference_codes__page_id check (page_id ~ '^[MEWLAS]-[0-9]{2,3}$'),
  constraint ck_reference_codes__error_code check (error_code ~ '^[A-Z_]+(\.[A-Z0-9_]+)?$'),
  constraint ck_reference_codes__http_status check (http_status between 100 and 599),
  constraint ck_reference_codes__actor_kind check (actor_kind in ('anonymous','practitioner','lab_member','staff','api_key','system'))
);
comment on table platform.reference_codes is 'ERR- references shown on S-07 (26 §2.2). class:ephemeral. Retention: ephemeral.';
create index ix_reference_codes__expires_at on platform.reference_codes (expires_at);

create table platform.rate_limit_counters (
  id uuid not null default app.uuid_v7(),
  policy_key text not null,
  subject_key text not null,
  window_started_at timestamptz not null,
  hit_count int not null default 0,
  blocked_until timestamptz,
  updated_at timestamptz not null default now(),
  constraint pk_rate_limit_counters primary key (id),
  constraint uq_rate_limit_counters__policy_key__subject_key__window_started_at unique (policy_key, subject_key, window_started_at),
  constraint ck_rate_limit_counters__policy_key check (policy_key ~ '^[a-z_]+\.[a-z0-9_]+$'),
  -- `<kind>:<id or keyed hash>`; never a raw IP or email.
  constraint ck_rate_limit_counters__subject_key check (subject_key ~ '^[a-z_]+:[0-9a-zA-Z_-]+$'),
  constraint ck_rate_limit_counters__hit_count check (hit_count >= 0)
);
comment on table platform.rate_limit_counters is 'Exact counters for non-auth rate limits (35 R-088). class:ephemeral. Retention: ephemeral.';

-- =========================================================================================================
-- Audit
-- =========================================================================================================
create table platform.audit_log (
  id uuid not null default app.uuid_v7(),
  recorded_at timestamptz not null default now(),
  actor_kind text not null,
  actor_user_id uuid,
  actor_staff_member_id uuid,
  actor_role text,
  actor_api_key_id uuid,
  actor_job text,
  access_grant_id uuid,
  action text not null,
  object_type text not null,
  object_id uuid,
  object_ref text,
  lab_org_id uuid,
  project_id uuid,
  subject_practitioner_id uuid,
  subject_user_id uuid,
  purpose_code text,
  justification_ref text,
  result text not null,
  denial_code text,
  ip_region text,
  correlation_id uuid not null,
  decision_record_id uuid,
  client_visibility text not null,
  details jsonb not null default '{}',
  details_schema_version int not null default 1,
  recorded_by uuid,
  constraint pk_audit_log primary key (id, recorded_at),
  constraint ck_audit_log__actor_kind check (actor_kind in ('anonymous','practitioner','lab_member','staff','api_key','system')),
  constraint ck_audit_log__action check (action in ('view','view_masked','reveal_pii','search','export','download','upload','create','edit','publish','delete','permission_change','config_change','flag_change','login','logout','key_use','webhook_received','retention_execute')),
  constraint ck_audit_log__object_type check (object_type ~ '^[a-z_]+$'),
  constraint ck_audit_log__purpose_code check (purpose_code in ('verification','payment','legal_request','safety','project_support','security_review','support_request','incident','break_glass','appeal_review','audit')),
  constraint ck_audit_log__reveal_needs_purpose check (action <> 'reveal_pii' or purpose_code is not null),
  constraint ck_audit_log__result check (result in ('success','denied')),
  constraint ck_audit_log__denial_code check (result = 'success' or denial_code is not null),
  constraint ck_audit_log__ip_region check (ip_region ~ '^[A-Z]{2}(-[A-Z0-9]{1,3})?$'),
  constraint ck_audit_log__client_visibility check (client_visibility in ('none','visible','aggregate_only')),
  constraint ck_audit_log__client_visibility_tenant check (client_visibility = 'none' or lab_org_id is not null),
  constraint ck_audit_log__details check (jsonb_typeof(details) = 'object')
) partition by range (recorded_at);
comment on table platform.audit_log is 'Access and action log, monthly partitions (26 §2.2). class:append_only. Retention: audit_log.';
create index ix_audit_log__lab_org_id__recorded_at on platform.audit_log (lab_org_id, recorded_at) where client_visibility <> 'none';
create index ix_audit_log__object_type__object_id__recorded_at on platform.audit_log (object_type, object_id, recorded_at);
create index ix_audit_log__actor_user_id__recorded_at on platform.audit_log (actor_user_id, recorded_at);
create index ix_audit_log__subject_practitioner_id__recorded_at on platform.audit_log (subject_practitioner_id, recorded_at) where subject_practitioner_id is not null;
create index ix_audit_log__subject_user_id__recorded_at on platform.audit_log (subject_user_id, recorded_at) where subject_user_id is not null;
create index ix_audit_log__action__recorded_at on platform.audit_log (action, recorded_at) where action in ('reveal_pii','export','permission_change');
-- Row triggers on the partitioned parent are cloned onto every partition. TRUNCATE triggers sit on the parent
-- and, for direct truncates of a partition, on every partition (platform.create_audit_partitions()).
create trigger audit_log__append_only before update or delete on platform.audit_log
  for each row execute function platform.forbid_mutation();
create trigger audit_log__no_truncate before truncate on platform.audit_log
  for each statement execute function platform.forbid_mutation();

create table platform.audit_daily_rollups (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  project_id uuid,
  day_on date not null,
  actor_kind text not null,
  action text not null,
  object_type text not null,
  result text not null,
  event_count bigint not null,
  distinct_actor_count int not null,
  computed_at timestamptz not null,
  constraint pk_audit_daily_rollups primary key (id),
  constraint uq_audit_daily_rollups__lab_org_id__id unique (lab_org_id, id),
  constraint uq_audit_daily_rollups__key unique nulls not distinct (lab_org_id, project_id, day_on, actor_kind, action, object_type, result),
  constraint ck_audit_daily_rollups__event_count check (event_count >= 0),
  constraint ck_audit_daily_rollups__distinct_actor_count check (distinct_actor_count >= 0)
);
comment on table platform.audit_daily_rollups is 'Per-tenant daily audit counts for L-19 (26 §2.2). class:projection. Retention: audit_log.';

-- =========================================================================================================
-- Retention, legal holds, deletion receipts (ADR-0023, 35 R-121, R-122)
-- =========================================================================================================
create table platform.retention_policies (
  id uuid not null default app.uuid_v7(),
  category_code text not null,
  version_no int not null,
  status text not null,
  data_description text not null,
  practitioner_label text,
  practitioner_example text,
  purpose_text text,
  visible_to_text text,
  retain_days int,
  trigger_basis text not null,
  legal_basis text not null,
  is_provisional boolean not null default true,
  is_practitioner_visible boolean not null default false,
  is_lab_visible boolean not null default false,
  effective_from timestamptz,
  published_by uuid,
  second_approver uuid,
  decision_record_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_retention_policies primary key (id),
  constraint uq_retention_policies__category_code__version_no unique (category_code, version_no),
  constraint ck_retention_policies__category_code check (category_code ~ '^[a-z0-9_]+$' and category_code <> 'unspecified'),
  constraint ck_retention_policies__version_no check (version_no >= 1),
  constraint ck_retention_policies__status check (status in ('draft','published','superseded')),
  constraint ck_retention_policies__retain_days check (retain_days is null or retain_days >= 0),
  constraint ck_retention_policies__trigger_basis check (trigger_basis in ('created','decision','account_deleted','placement_ended','sow_retention_end','last_activity','statutory_period_end')),
  -- Two different people publish (legal_approver + data_owner, 26 §3.5).
  constraint ck_retention_policies__second_approver check (second_approver is null or second_approver is distinct from published_by),
  constraint ck_retention_policies__published check (status = 'draft' or (published_by is not null and second_approver is not null and effective_from is not null))
);
comment on table platform.retention_policies is 'Versioned retention schedule, one policy per category (D-08, 34 §4.2). class:versioned. Retention: permanent.';
create unique index uq_retention_policies__published on platform.retention_policies (category_code) where status = 'published';
create trigger retention_policies__set_audit_columns before insert or update on platform.retention_policies
  for each row execute function platform.set_audit_columns();

-- Versioned documents are mutable while draft and immutable afterwards; the only later change is the
-- status move to the terminal superseded state (00 §8.1, 31 §8.2 M6).
create or replace function platform.versioned_document_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_live text := tg_argv[0];        -- the first non-draft status (published, active)
  v_exempt constant text[] := array['status','updated_at','updated_by','lock_version'];
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then
      raise exception 'APPEND_ONLY_VIOLATION: %.% version % is %, not draft', tg_table_schema, tg_table_name, old.id, old.status
        using errcode = 'restrict_violation';
    end if;
    return old;
  end if;
  if old.status = 'draft' then
    return new;
  end if;
  if (pg_catalog.to_jsonb(new) - v_exempt) is distinct from (pg_catalog.to_jsonb(old) - v_exempt)
     or not (new.status = old.status or (old.status = v_live and new.status = 'superseded')) then
    raise exception 'APPEND_ONLY_VIOLATION: %.% is immutable once %', tg_table_schema, tg_table_name, v_live
      using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;
create trigger retention_policies__immutable_after_publish before update or delete on platform.retention_policies
  for each row execute function platform.versioned_document_guard('published');

create table platform.retention_targets (
  id uuid not null default app.uuid_v7(),
  category_code text not null,
  owner_module text not null,
  target_kind text not null,
  target_name text not null,
  candidates_function text not null,
  erase_function text not null,
  erase_mode text not null,
  batch_size int not null default 500,
  is_enabled boolean not null default true,
  created_at timestamptz not null default now(),
  constraint pk_retention_targets primary key (id),
  constraint uq_retention_targets__category_code__target_name unique (category_code, target_name),
  constraint ck_retention_targets__category_code check (category_code ~ '^[a-z0-9_]+$' and category_code <> 'unspecified'),
  constraint ck_retention_targets__owner_module check (owner_module in ('iam','profile','vetting','labs','staffing','work','quality','pay','standing','record','ledger','delivery','comms','content','support','ops','platform')),
  constraint ck_retention_targets__target_kind check (target_kind in ('table','bucket','partition')),
  constraint ck_retention_targets__erase_mode check (erase_mode in ('delete','redact','object_delete','drop_partition')),
  constraint ck_retention_targets__batch_size check (batch_size between 1 and 10000)
);
comment on table platform.retention_targets is 'What each category deletes and which module function does it (26 §2.2). class:reference. Retention: reference.';

create table platform.legal_holds (
  id uuid not null default app.uuid_v7(),
  scope_type text not null,
  scope_id uuid,
  category_codes text[] not null default '{}',
  reason_code text not null,
  reference text not null,
  status text not null,
  placed_by_staff_member_id uuid not null,
  placed_at timestamptz not null,
  released_by_staff_member_id uuid,
  released_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_legal_holds primary key (id),
  constraint ck_legal_holds__scope_type check (scope_type in ('practitioner','lab_org','project','object','category')),
  constraint ck_legal_holds__scope_id check (scope_type = 'category' or scope_id is not null),
  constraint ck_legal_holds__category_scope check (scope_type <> 'category' or cardinality(category_codes) > 0),
  constraint ck_legal_holds__reason_code check (reason_code in ('litigation','regulator_request','open_case','law_enforcement','internal_investigation')),
  constraint ck_legal_holds__reference check (char_length(reference) between 1 and 200),
  constraint ck_legal_holds__status check (status in ('active','released')),
  constraint ck_legal_holds__released check ((status = 'released') = (released_at is not null))
);
comment on table platform.legal_holds is 'The only legal-hold mechanism (35 R-122). class:mutable. Retention: legal_hold_record.';
create index ix_legal_holds__scope on platform.legal_holds (scope_type, scope_id) where status = 'active';
create trigger legal_holds__set_audit_columns before insert or update on platform.legal_holds
  for each row execute function platform.set_audit_columns();

create table platform.deletion_receipts (
  id uuid not null default app.uuid_v7(),
  ref text not null,
  kind text not null,
  status text not null default 'executed',
  deferral_id uuid,
  category_code text,
  policy_id uuid,
  retention_target_id uuid,
  owner_module text not null,
  subject_practitioner_id uuid,
  lab_org_id uuid,
  executed_at timestamptz not null,
  job_run_id uuid,
  row_count bigint not null default 0,
  object_count bigint not null default 0,
  bytes_deleted bigint not null default 0,
  scope_digest_sha256 char(64) not null,
  certificate_file_id uuid,
  is_lab_visible boolean not null default false,
  is_practitioner_visible boolean not null default false,
  recorded_at timestamptz not null default now(),
  recorded_by uuid default app.uid(),
  constraint pk_deletion_receipts primary key (id),
  constraint uq_deletion_receipts__ref unique (ref),
  constraint ck_deletion_receipts__ref check (ref ~ '^DEL-[0-9A-HJKMNP-TV-Z]{6}$'),
  constraint ck_deletion_receipts__kind check (kind in ('retention','account_deletion','tenant_content_deletion','privacy_request','outbox_archive','manual_legal')),
  constraint ck_deletion_receipts__status check (status in ('executed','held')),
  constraint fk_deletion_receipts__policy_id foreign key (policy_id) references platform.retention_policies (id),
  constraint fk_deletion_receipts__retention_target_id foreign key (retention_target_id) references platform.retention_targets (id),
  constraint ck_deletion_receipts__owner_module check (owner_module in ('iam','profile','vetting','labs','staffing','work','quality','pay','standing','record','ledger','delivery','comms','content','support','ops','platform')),
  constraint ck_deletion_receipts__counts check (row_count >= 0 and object_count >= 0 and bytes_deleted >= 0),
  constraint ck_deletion_receipts__scope_digest_sha256 check (scope_digest_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_deletion_receipts__lab_visible check (not is_lab_visible or lab_org_id is not null),
  constraint ck_deletion_receipts__practitioner_visible check (not is_practitioner_visible or subject_practitioner_id is not null)
);
comment on table platform.deletion_receipts is 'Proof of every deletion or held erasure; no personal data (00 §8.3, 35 R-122). class:append_only. Retention: permanent.';
create index ix_deletion_receipts__subject_practitioner_id on platform.deletion_receipts (subject_practitioner_id) where subject_practitioner_id is not null;
create index ix_deletion_receipts__lab_org_id on platform.deletion_receipts (lab_org_id) where lab_org_id is not null;
create trigger deletion_receipts__append_only before update or delete on platform.deletion_receipts
  for each row execute function platform.forbid_mutation();
create trigger deletion_receipts__no_truncate before truncate on platform.deletion_receipts
  for each statement execute function platform.forbid_mutation();

create table platform.retention_deferrals (
  id uuid not null default app.uuid_v7(),
  legal_hold_id uuid not null,
  category_code text not null,
  owner_module text not null,
  retention_target_id uuid,
  erase_function text not null,
  target_ids uuid[] not null,
  held_receipt_id uuid not null,
  recorded_at timestamptz not null default now(),
  constraint pk_retention_deferrals primary key (id),
  constraint fk_retention_deferrals__legal_hold_id foreign key (legal_hold_id) references platform.legal_holds (id),
  constraint fk_retention_deferrals__retention_target_id foreign key (retention_target_id) references platform.retention_targets (id),
  constraint fk_retention_deferrals__held_receipt_id foreign key (held_receipt_id) references platform.deletion_receipts (id),
  constraint ck_retention_deferrals__owner_module check (owner_module in ('iam','profile','vetting','labs','staffing','work','quality','pay','standing','record','ledger','delivery','comms','content','support','ops','platform')),
  constraint ck_retention_deferrals__target_ids check (cardinality(target_ids) > 0)
);
comment on table platform.retention_deferrals is 'Erasures deferred by a legal hold (35 R-122). class:append_only. Retention: legal_hold_record.';
create index ix_retention_deferrals__legal_hold_id on platform.retention_deferrals (legal_hold_id);
create trigger retention_deferrals__append_only before update or delete on platform.retention_deferrals
  for each row execute function platform.forbid_mutation();
create trigger retention_deferrals__no_truncate before truncate on platform.retention_deferrals
  for each statement execute function platform.forbid_mutation();

alter table platform.deletion_receipts
  add constraint fk_deletion_receipts__deferral_id foreign key (deferral_id) references platform.retention_deferrals (id);

-- =========================================================================================================
-- Files (ADR-0007, 35 R-023, R-076, R-078, R-093)
-- =========================================================================================================
create table platform.files (
  id uuid not null default app.uuid_v7(),
  bucket text not null,
  object_path text not null,
  path_scope text not null,
  lab_org_id uuid,
  practitioner_id uuid,
  owner_module text not null,
  owner_type text not null,
  owner_id uuid not null,
  classification text not null,
  access_permission text,
  declared_mime_type text not null,
  sniffed_mime_type text,
  size_bytes bigint,
  max_size_bytes bigint not null,
  age_identity_ref text,
  sha256 char(64),
  original_filename text,
  status text not null,
  scan_status text not null default 'pending',
  scan_engine text,
  scan_detail_code text,
  retention_policy_id uuid,
  retain_until timestamptz,
  uploaded_by_user_id uuid,
  upload_expires_at timestamptz,
  available_at timestamptz,
  deleted_at timestamptz,
  deletion_receipt_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_files primary key (id),
  constraint uq_files__bucket__object_path unique (bucket, object_path),
  constraint uq_files__lab_org_id__id unique (lab_org_id, id),
  constraint ck_files__bucket check (bucket in ('cv-documents','screening','evidence','item-content','deliveries','statements','tax-forms','record-documents','data-exports','ledger-exports','audit-exports','certificates','diligence','support-attachments','public-assets')),
  constraint ck_files__path_scope check (path_scope in ('tenant','practitioner','staff','public')),
  constraint ck_files__lab_org_id check ((path_scope = 'tenant') = (lab_org_id is not null)),
  constraint ck_files__practitioner_id check ((path_scope = 'practitioner') = (practitioner_id is not null)),
  -- PLT-13, platform.storage_prefix_matches_tenant: the storage prefix always matches scope and tenant.
  constraint ck_files__prefix_matches_scope check (
       (path_scope = 'tenant' and object_path like 't/' || lab_org_id::text || '/%')
    or (path_scope = 'practitioner' and object_path like 'p/' || practitioner_id::text || '/%')
    or (path_scope = 'staff' and object_path like 's/%')
    or (path_scope = 'public' and object_path like 'public/%')),
  constraint ck_files__object_path check (object_path !~ '\.\.' and object_path !~ '//' and char_length(object_path) <= 1024),
  constraint ck_files__owner_module check (owner_module in ('iam','profile','vetting','labs','staffing','work','quality','pay','standing','record','ledger','delivery','comms','content','support','ops','platform')),
  constraint ck_files__owner_type check (owner_type ~ '^[a-z_]+$'),
  constraint ck_files__classification check (classification in ('public','internal','tenant_confidential','pii_direct','pii_sensitive','pii_indirect')),
  constraint ck_files__access_permission check (path_scope in ('practitioner','public') or access_permission is not null),
  constraint ck_files__size_bytes check (size_bytes >= 0),
  constraint ck_files__max_size_bytes check (max_size_bytes > 0),
  constraint ck_files__size_within_max check (size_bytes is null or size_bytes <= max_size_bytes),
  constraint ck_files__age_identity_ref check (classification <> 'pii_sensitive' or bucket not in ('tax-forms','screening') or age_identity_ref is not null),
  constraint ck_files__sha256 check (sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_files__original_filename check (char_length(original_filename) <= 255),
  constraint ck_files__status check (status in ('pending_upload','uploaded','scanning','available','quarantined','rejected','deletion_pending','deleted')),
  constraint ck_files__scan_status check (scan_status in ('pending','clean','blocked','not_applicable')),
  constraint ck_files__available_is_clean check (status <> 'available' or scan_status in ('clean','not_applicable')),
  constraint ck_files__deleted check ((status = 'deleted') = (deleted_at is not null)),
  constraint fk_files__retention_policy_id foreign key (retention_policy_id) references platform.retention_policies (id),
  constraint fk_files__deletion_receipt_id foreign key (deletion_receipt_id) references platform.deletion_receipts (id)
);
comment on table platform.files is 'Metadata of every stored object (26 §2.2). class:mutable. Retention: per_owner_policy.';
create index ix_files__owner on platform.files (owner_module, owner_type, owner_id);
create index ix_files__lab_org_id on platform.files (lab_org_id) where lab_org_id is not null;
create index ix_files__practitioner_id on platform.files (practitioner_id) where practitioner_id is not null;
create index ix_files__retain_until on platform.files (retain_until) where status = 'available';
create index ix_files__status on platform.files (status) where status in ('pending_upload','uploaded','scanning','deletion_pending');
create trigger files__set_audit_columns before insert or update on platform.files
  for each row execute function platform.set_audit_columns();

alter table platform.deletion_receipts
  add constraint fk_deletion_receipts__certificate_file_id foreign key (certificate_file_id) references platform.files (id);

-- =========================================================================================================
-- SLA clocks (00 §12.2, 31 §9.7, 35 R-113, R-136)
-- =========================================================================================================
create table platform.sla_definitions (
  id uuid not null default app.uuid_v7(),
  clock_code text not null,
  version_no int not null,
  status text not null,
  name text not null,
  starts_on text not null,
  stops_on text not null,
  unit text not null,
  target_parameter_key text not null,
  at_risk_fraction_bps int not null default 8000,
  calendar_rule text not null,
  fixed_calendar_id uuid,
  allows_explicit_due_at boolean not null default false,
  allowed_pause_reasons text[] not null default '{}',
  allowed_extension_reasons text[] not null default '{}',
  commitment_ids text[] not null default '{}',
  owner_module text not null,
  practitioner_page_id text,
  ledger_metric_key text,
  signoff_ref text,
  effective_from timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_sla_definitions primary key (id),
  constraint uq_sla_definitions__clock_code__version_no unique (clock_code, version_no),
  constraint ck_sla_definitions__clock_code check (clock_code ~ '^SLA-[A-Z0-9-]+$'),
  constraint ck_sla_definitions__version_no check (version_no >= 1),
  constraint ck_sla_definitions__status check (status in ('draft','active','superseded')),
  constraint ck_sla_definitions__unit check (unit in ('business_days','business_hours','hours','calendar_days','same_day')),
  constraint ck_sla_definitions__target_parameter_key check (target_parameter_key ~ '^([a-z_]+|C[0-9]+)\.[a-z0-9_.]+$'),
  constraint ck_sla_definitions__at_risk_fraction_bps check (at_risk_fraction_bps between 1 and 9999),
  constraint ck_sla_definitions__calendar_rule check (calendar_rule in ('contracting_entity','practitioner_residence','lab_org','fixed')),
  constraint fk_sla_definitions__fixed_calendar_id foreign key (fixed_calendar_id) references platform.business_calendars (id),
  constraint ck_sla_definitions__fixed_calendar check (calendar_rule <> 'fixed' or fixed_calendar_id is not null),
  constraint ck_sla_definitions__commitment_ids check (commitment_ids <@ array['C1','C2','C3','C4','C5','C6','C7','C8','C9','C10','C11','C12','C13','C14','C15','C16','C17','C18','C19','C20','C21','C22']),
  -- C-linked clocks need an A-27 sign-off before they become active (00 §12.2).
  constraint ck_sla_definitions__signoff check (status <> 'active' or cardinality(commitment_ids) = 0 or signoff_ref is not null),
  constraint ck_sla_definitions__owner_module check (owner_module in ('iam','profile','vetting','labs','staffing','work','quality','pay','standing','record','ledger','delivery','comms','content','support','ops','platform')),
  constraint ck_sla_definitions__practitioner_page_id check (practitioner_page_id ~ '^[MEWLAS]-[0-9]{2,3}$'),
  constraint ck_sla_definitions__ledger_metric_key check (ledger_metric_key ~ '^LG-[A-Z0-9-]+$')
);
comment on table platform.sla_definitions is 'Clock definitions; 31 §9.7 is the catalogue (35 R-136). class:versioned. Retention: permanent.';
create unique index uq_sla_definitions__active on platform.sla_definitions (clock_code) where status = 'active';
create trigger sla_definitions__set_audit_columns before insert or update on platform.sla_definitions
  for each row execute function platform.set_audit_columns();
create trigger sla_definitions__immutable_after_active before update or delete on platform.sla_definitions
  for each row execute function platform.versioned_document_guard('active');

create table platform.sla_clocks (
  id uuid not null default app.uuid_v7(),
  definition_id uuid not null,
  clock_code text not null,
  owner_module text not null,
  subject_type text not null,
  subject_id uuid not null,
  lab_org_id uuid,
  subject_practitioner_id uuid,
  calendar_id uuid,
  status text not null,
  target_value int not null,
  target_unit text not null,
  parameter_version_ref text not null,
  started_at timestamptz not null,
  start_decision_record_id uuid,
  due_at timestamptz not null,
  paused_at timestamptz,
  paused_reason text,
  paused_total_seconds bigint not null default 0,
  is_at_risk boolean not null default false,
  at_risk_at timestamptz,
  breached_at timestamptz,
  stopped_at timestamptz,
  outcome text,
  stop_reason text,
  breach_explanation_code text,
  breach_explained_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_sla_clocks primary key (id),
  constraint uq_sla_clocks__lab_org_id__id unique (lab_org_id, id),
  constraint fk_sla_clocks__definition_id foreign key (definition_id) references platform.sla_definitions (id),
  constraint fk_sla_clocks__calendar_id foreign key (calendar_id) references platform.business_calendars (id),
  constraint ck_sla_clocks__subject_type check (subject_type ~ '^[a-z_]+$'),
  constraint ck_sla_clocks__status check (status in ('running','paused','breached','stopped')),
  constraint ck_sla_clocks__target_value check (target_value >= 0),
  constraint ck_sla_clocks__target_unit check (target_unit in ('business_days','business_hours','hours','calendar_days','same_day')),
  constraint ck_sla_clocks__calendar check (target_unit not in ('business_days','business_hours') or calendar_id is not null),
  constraint ck_sla_clocks__paused check ((status = 'paused') = (paused_at is not null)),
  constraint ck_sla_clocks__paused_total_seconds check (paused_total_seconds >= 0),
  constraint ck_sla_clocks__breached check (status <> 'breached' or breached_at is not null),
  constraint ck_sla_clocks__outcome check (outcome in ('met','missed')),
  constraint ck_sla_clocks__stopped check ((status = 'stopped') = (outcome is not null) and (status = 'stopped') = (stopped_at is not null)),
  -- PLT-9: a breached clock's outcome is never `met`.
  constraint ck_sla_clocks__missed_if_breached check (breached_at is null or outcome is distinct from 'met'),
  constraint ck_sla_clocks__at_risk check (not is_at_risk or at_risk_at is not null)
);
comment on table platform.sla_clocks is 'One clock per (definition, subject) (26 §2.2). class:mutable. Retention: sla_history.';
create unique index uq_sla_clocks__open_subject on platform.sla_clocks (clock_code, subject_type, subject_id) where status <> 'stopped';
create index ix_sla_clocks__status__due_at on platform.sla_clocks (status, due_at) where status in ('running','breached');
create index ix_sla_clocks__subject on platform.sla_clocks (subject_type, subject_id);
create index ix_sla_clocks__subject_practitioner_id on platform.sla_clocks (subject_practitioner_id) where subject_practitioner_id is not null;
create index ix_sla_clocks__lab_org_id on platform.sla_clocks (lab_org_id) where lab_org_id is not null;
create trigger sla_clocks__set_audit_columns before insert or update on platform.sla_clocks
  for each row execute function platform.set_audit_columns();

create table platform.sla_clock_events (
  id uuid not null default app.uuid_v7(),
  clock_id uuid not null,
  event_type text not null,
  reason_code text,
  note text,
  decision_record_id uuid,
  due_at_after timestamptz,
  actor_kind text not null,
  actor_id uuid,
  recorded_at timestamptz not null default now(),
  recorded_by uuid default app.uid(),
  constraint pk_sla_clock_events primary key (id),
  constraint fk_sla_clock_events__clock_id foreign key (clock_id) references platform.sla_clocks (id),
  constraint ck_sla_clock_events__event_type check (event_type in ('started','paused','resumed','extended','at_risk','breached','stopped','breach_explained')),
  constraint ck_sla_clock_events__reason_code check (event_type not in ('paused','breach_explained','extended') or reason_code is not null),
  constraint ck_sla_clock_events__note check (char_length(note) <= 500),
  -- Pauses, resumes and extensions are Decision Records (00 §12.2, PLT-8, PLT-31).
  constraint ck_sla_clock_events__decision_record_id check (event_type not in ('paused','resumed','extended') or decision_record_id is not null),
  constraint ck_sla_clock_events__actor_kind check (actor_kind in ('anonymous','practitioner','lab_member','staff','api_key','system'))
);
comment on table platform.sla_clock_events is 'Append-only history of every clock transition (26 §2.2). class:append_only. Retention: sla_history.';
create index ix_sla_clock_events__clock_id__recorded_at on platform.sla_clock_events (clock_id, recorded_at);
create trigger sla_clock_events__append_only before update or delete on platform.sla_clock_events
  for each row execute function platform.forbid_mutation();
create trigger sla_clock_events__no_truncate before truncate on platform.sla_clock_events
  for each statement execute function platform.forbid_mutation();

-- =========================================================================================================
-- Flags, configuration and two-person change proposals (ADR-0029)
-- =========================================================================================================
create table platform.feature_flags (
  id uuid not null default app.uuid_v7(),
  key text not null,
  owner_module text not null,
  kind text not null,
  description text not null,
  current_version_no int not null default 1,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_feature_flags primary key (id),
  constraint uq_feature_flags__key unique (key),
  constraint ck_feature_flags__key check (key ~ '^[a-z_]+\.[a-z_]+$'),
  constraint ck_feature_flags__owner_module check (owner_module in ('iam','profile','vetting','labs','staffing','work','quality','pay','standing','record','ledger','delivery','comms','content','support','ops','platform')),
  constraint ck_feature_flags__key_owner check (split_part(key, '.', 1) = owner_module),
  constraint ck_feature_flags__kind check (kind in ('release','kill_switch','experiment','ops')),
  constraint ck_feature_flags__current_version_no check (current_version_no >= 1)
);
comment on table platform.feature_flags is 'The only flag store (ADR-0029). class:mutable. Retention: permanent.';
create trigger feature_flags__set_audit_columns before insert or update on platform.feature_flags
  for each row execute function platform.set_audit_columns();

create table platform.feature_flag_versions (
  id uuid not null default app.uuid_v7(),
  flag_id uuid not null,
  version_no int not null,
  rules jsonb not null,
  rules_schema_version int not null default 1,
  reason text not null,
  set_by_user_id uuid not null,
  recorded_at timestamptz not null default now(),
  constraint pk_feature_flag_versions primary key (id),
  constraint fk_feature_flag_versions__flag_id foreign key (flag_id) references platform.feature_flags (id),
  constraint uq_feature_flag_versions__flag_id__version_no unique (flag_id, version_no),
  constraint ck_feature_flag_versions__version_no check (version_no >= 1),
  constraint ck_feature_flag_versions__rules check (jsonb_typeof(rules) = 'object'),
  constraint ck_feature_flag_versions__reason check (char_length(reason) between 5 and 500)
);
comment on table platform.feature_flag_versions is 'Versions of flag rules (26 §2.2). class:append_only. Retention: permanent.';
create trigger feature_flag_versions__append_only before update or delete on platform.feature_flag_versions
  for each row execute function platform.forbid_mutation();
create trigger feature_flag_versions__no_truncate before truncate on platform.feature_flag_versions
  for each statement execute function platform.forbid_mutation();

create table platform.config_parameters (
  id uuid not null default app.uuid_v7(),
  key text not null,
  owner_module text not null,
  value_type text not null,
  unit text,
  description text not null,
  constraints jsonb not null default '{}',
  is_public boolean not null default false,
  is_consequential boolean not null default false,
  requires_two_person boolean not null default false,
  current_version_no int not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_config_parameters primary key (id),
  constraint uq_config_parameters__key unique (key),
  -- Commitment parameters (C-prefixed) live in 25 and are rejected here (PLT-21).
  constraint ck_config_parameters__key check (key ~ '^[a-z_]+\.[a-z0-9_.]+$' and key !~ '^C[0-9]+\.'),
  constraint ck_config_parameters__owner_module check (owner_module in ('iam','profile','vetting','labs','staffing','work','quality','pay','standing','record','ledger','delivery','comms','content','support','ops','platform')),
  constraint ck_config_parameters__key_owner check (split_part(key, '.', 1) = owner_module),
  constraint ck_config_parameters__value_type check (value_type in ('int','bigint','bool','text','seconds','bps','money','json')),
  constraint ck_config_parameters__constraints check (jsonb_typeof(constraints) = 'object'),
  constraint ck_config_parameters__current_version_no check (current_version_no >= 1)
);
comment on table platform.config_parameters is 'Operational N values (00 §12.3). class:mutable. Retention: permanent.';
create trigger config_parameters__set_audit_columns before insert or update on platform.config_parameters
  for each row execute function platform.set_audit_columns();

create table platform.config_parameter_versions (
  id uuid not null default app.uuid_v7(),
  parameter_id uuid not null,
  version_no int not null,
  value jsonb not null,
  effective_from timestamptz not null,
  reason text not null,
  set_by_user_id uuid not null,
  second_approver_user_id uuid,
  decision_record_id uuid,
  recorded_at timestamptz not null default now(),
  constraint pk_config_parameter_versions primary key (id),
  constraint fk_config_parameter_versions__parameter_id foreign key (parameter_id) references platform.config_parameters (id),
  constraint uq_config_parameter_versions__parameter_id__version_no unique (parameter_id, version_no),
  constraint ck_config_parameter_versions__version_no check (version_no >= 1),
  constraint ck_config_parameter_versions__reason check (char_length(reason) between 5 and 500),
  constraint ck_config_parameter_versions__second_approver check (second_approver_user_id is distinct from set_by_user_id)
);
comment on table platform.config_parameter_versions is 'Parameter values with effective dates (26 §2.2). class:append_only. Retention: permanent.';
create index ix_config_parameter_versions__parameter_id__effective_from on platform.config_parameter_versions (parameter_id, effective_from);
create trigger config_parameter_versions__append_only before update or delete on platform.config_parameter_versions
  for each row execute function platform.forbid_mutation();
create trigger config_parameter_versions__no_truncate before truncate on platform.config_parameter_versions
  for each statement execute function platform.forbid_mutation();

create table platform.change_proposals (
  id uuid not null default app.uuid_v7(),
  target_kind text not null,
  target_key text not null,
  proposed_change jsonb not null,
  proposed_change_schema_version int not null default 1,
  base_version_no int,
  reason text not null,
  status text not null,
  proposed_by_user_id uuid not null,
  proposed_at timestamptz not null,
  expires_at timestamptz not null,
  approved_by_user_id uuid,
  decided_at timestamptz,
  rejection_reason text,
  decision_record_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_change_proposals primary key (id),
  constraint ck_change_proposals__target_kind check (target_kind in ('config_parameter','feature_flag','schedule')),
  constraint ck_change_proposals__proposed_change check (jsonb_typeof(proposed_change) = 'object'),
  constraint ck_change_proposals__reason check (char_length(reason) between 5 and 500),
  constraint ck_change_proposals__status check (status in ('pending','approved','rejected','withdrawn','expired')),
  constraint ck_change_proposals__expires_at check (expires_at > proposed_at),
  -- Approver differs from proposer (PLT-7).
  constraint ck_change_proposals__approver check (approved_by_user_id is distinct from proposed_by_user_id),
  constraint ck_change_proposals__approved check (status <> 'approved' or (approved_by_user_id is not null and decided_at is not null))
);
comment on table platform.change_proposals is 'Pending two-person changes to platform settings (26 §2.2). class:mutable. Retention: security_record.';
create unique index uq_change_proposals__pending_target on platform.change_proposals (target_kind, target_key) where status = 'pending';
create index ix_change_proposals__status__expires_at on platform.change_proposals (status, expires_at);
create trigger change_proposals__set_audit_columns before insert or update on platform.change_proposals
  for each row execute function platform.set_audit_columns();

-- =========================================================================================================
-- Signing keys (ADR-0018, 35 R-079)
-- =========================================================================================================
create table platform.signing_keys (
  id uuid not null default app.uuid_v7(),
  key_ref text not null,
  purpose text not null,
  public_key text not null,
  fingerprint_sha256 char(64) not null,
  status text not null,
  activated_at timestamptz,
  retired_at timestamptz,
  compromised_at timestamptz,
  activation_decision_record_id uuid,
  compromise_decision_record_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_signing_keys primary key (id),
  constraint uq_signing_keys__key_ref unique (key_ref),
  constraint uq_signing_keys__fingerprint_sha256 unique (fingerprint_sha256),
  constraint ck_signing_keys__key_ref check (key_ref ~ '^(rec|art)-[0-9]{4}-[0-9]{2}(-[a-z0-9]+)?$'),
  constraint ck_signing_keys__purpose check (purpose in ('record','artifact')),
  -- Base64url raw Ed25519 public key: 32 bytes = 43 characters unpadded.
  constraint ck_signing_keys__public_key check (public_key ~ '^[A-Za-z0-9_-]{43}$'),
  constraint ck_signing_keys__fingerprint_sha256 check (fingerprint_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_signing_keys__status check (status in ('active','retired','compromised')),
  constraint ck_signing_keys__activated check (status <> 'active' or activated_at is not null),
  constraint ck_signing_keys__retired check (status <> 'retired' or retired_at is not null),
  constraint ck_signing_keys__compromised check (status <> 'compromised' or (compromised_at is not null and compromise_decision_record_id is not null))
);
comment on table platform.signing_keys is 'The one Ed25519 signing-key registry; private keys live in Doppler (ADR-0018). class:mutable. Retention: permanent.';
-- PLT-27: at most one active key per purpose.
create unique index uq_signing_keys__active_per_purpose on platform.signing_keys (purpose) where status = 'active';
create trigger signing_keys__set_audit_columns before insert or update on platform.signing_keys
  for each row execute function platform.set_audit_columns();

-- =========================================================================================================
-- Incidents (S-07, S-12)
-- =========================================================================================================
create table platform.incidents (
  id uuid not null default app.uuid_v7(),
  ref text not null,
  kind text not null default 'service',
  provider_incident_id text,
  title text not null,
  status text not null,
  impact text not null,
  affected_components text[] not null,
  what_it_means text not null,
  work_log_credit boolean not null default false,
  affects_tenant_data boolean not null default false,
  affected_lab_org_ids uuid[] not null default '{}',
  started_at timestamptz not null,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_incidents primary key (id),
  constraint uq_incidents__ref unique (ref),
  constraint uq_incidents__provider_incident_id unique (provider_incident_id),
  constraint ck_incidents__ref check (ref ~ '^INC-[0-9A-HJKMNP-TV-Z]{6}$'),
  constraint ck_incidents__kind check (kind in ('service','pay_run','integrity','personal_data_breach')),
  constraint ck_incidents__title check (char_length(title) between 1 and 200),
  constraint ck_incidents__status check (status in ('investigating','identified','monitoring','resolved')),
  constraint ck_incidents__impact check (impact in ('none','minor','major','critical')),
  constraint ck_incidents__affected_components check (affected_components <@ array['sign_in','workspace','work_log','pay_pages','notifications','pay_runs','client_portal','deliveries_api','data_downloads','public_site']),
  constraint ck_incidents__what_it_means check (char_length(what_it_means) between 1 and 500),
  constraint ck_incidents__resolved check ((status = 'resolved') = (resolved_at is not null)),
  constraint ck_incidents__resolved_after_start check (resolved_at is null or resolved_at >= started_at)
);
comment on table platform.incidents is 'Service state for S-07 and S-12, mirrored from Better Stack (26 §2.2). class:mutable. Retention: incident_record.';
create trigger incidents__set_audit_columns before insert or update on platform.incidents
  for each row execute function platform.set_audit_columns();

create table platform.incident_updates (
  id uuid not null default app.uuid_v7(),
  incident_id uuid not null,
  status text not null,
  body text not null,
  provider_update_id text,
  recorded_at timestamptz not null default now(),
  recorded_by uuid default app.uid(),
  constraint pk_incident_updates primary key (id),
  constraint fk_incident_updates__incident_id foreign key (incident_id) references platform.incidents (id),
  constraint uq_incident_updates__provider_update_id unique (provider_update_id),
  constraint ck_incident_updates__status check (status in ('investigating','identified','monitoring','resolved')),
  constraint ck_incident_updates__body check (char_length(body) between 1 and 2000)
);
comment on table platform.incident_updates is 'Incident timeline (26 §2.2). class:append_only. Retention: incident_record.';
create index ix_incident_updates__incident_id__recorded_at on platform.incident_updates (incident_id, recorded_at);
create trigger incident_updates__append_only before update or delete on platform.incident_updates
  for each row execute function platform.forbid_mutation();
create trigger incident_updates__no_truncate before truncate on platform.incident_updates
  for each statement execute function platform.forbid_mutation();

-- =========================================================================================================
-- Row-level security (26 §6.2)
-- =========================================================================================================
do $rls$
declare
  v_table text;
  v_all text[] := array['currencies','languages','business_calendars','business_calendar_holidays','countries',
    'outbox_events','outbox_pending','consumer_receipts','schedules','job_runs','job_run_daily_counts',
    'webhook_inbox','idempotency_keys','reference_codes','rate_limit_counters','audit_log','audit_daily_rollups',
    'retention_policies','retention_targets','legal_holds','deletion_receipts','retention_deferrals','files',
    'sla_definitions','sla_clocks','sla_clock_events','feature_flags','feature_flag_versions','config_parameters',
    'config_parameter_versions','change_proposals','signing_keys','incidents','incident_updates'];
  v_append_only text[] := array['outbox_events','job_run_daily_counts','webhook_inbox','audit_log',
    'deletion_receipts','retention_deferrals','sla_clock_events','feature_flag_versions',
    'config_parameter_versions','incident_updates'];
  -- Written only through the kernel functions (owned by platform_owner), never by writer_platform directly.
  v_kernel_only text[] := array['outbox_events','outbox_pending','audit_log','deletion_receipts',
    'retention_deferrals','sla_clocks','sla_clock_events','idempotency_keys','rate_limit_counters','reference_codes'];
  -- Reference data written only by migrations.
  v_reference text[] := array['currencies','languages','countries','retention_targets'];
begin
  foreach v_table in array v_all loop
    execute format('alter table platform.%I enable row level security', v_table);
    execute format('alter table platform.%I force row level security', v_table);
    execute format('revoke all on platform.%I from public, anon, authenticated', v_table);
    -- app_system reads every Platform table (26 §6.2).
    execute format('grant select on platform.%I to app_system', v_table);
    execute format('create policy %I on platform.%I for select to app_system using (true)', v_table || '__select__system', v_table);
    -- The kernel owner (platform_owner) is the table owner; with forced RLS it needs explicit policies.
    execute format('create policy %I on platform.%I for select to platform_owner using (true)', v_table || '__select__kernel', v_table);
    execute format('create policy %I on platform.%I for insert to platform_owner with check (true)', v_table || '__insert__kernel', v_table);
    if not (v_table = any (v_append_only)) then
      execute format('create policy %I on platform.%I for update to platform_owner using (true) with check (true)', v_table || '__update__kernel', v_table);
    end if;
    -- writer_platform runs Platform's own commands.
    execute format('grant select on platform.%I to writer_platform', v_table);
    execute format('create policy %I on platform.%I for select to writer_platform using (true)', v_table || '__select__writer', v_table);
    if not (v_table = any (v_kernel_only)) and not (v_table = any (v_reference)) then
      execute format('grant insert on platform.%I to writer_platform', v_table);
      execute format('create policy %I on platform.%I for insert to writer_platform with check (true)', v_table || '__insert__writer', v_table);
      if not (v_table = any (v_append_only)) then
        execute format('grant update on platform.%I to writer_platform', v_table);
        execute format('create policy %I on platform.%I for update to writer_platform using (true) with check (true)', v_table || '__update__writer', v_table);
      end if;
    end if;
  end loop;

  -- app_retention: erasable rows only (00 §8.1, 26 §6.2).
  foreach v_table in array array['webhook_inbox','outbox_events','outbox_pending','consumer_receipts',
    'job_runs','idempotency_keys','reference_codes','rate_limit_counters'] loop
    execute format('grant select, delete on platform.%I to app_retention', v_table);
    execute format('create policy %I on platform.%I for select to app_retention using (true)', v_table || '__select__retention', v_table);
    execute format('create policy %I on platform.%I for delete to app_retention using (true)', v_table || '__delete__retention', v_table);
  end loop;
  -- Kernel owner needs delete on the ephemeral tables it maintains (relay hand-off, purge).
  foreach v_table in array array['outbox_pending','idempotency_keys','rate_limit_counters','reference_codes'] loop
    execute format('create policy %I on platform.%I for delete to platform_owner using (true)', v_table || '__delete__kernel', v_table);
  end loop;
end
$rls$;

-- The relay deletes claimed pending rows by claim token (26 §4.1 step 3).
grant delete on platform.outbox_pending to writer_platform;
create policy outbox_pending__delete__writer on platform.outbox_pending for delete to writer_platform using (true);
-- writer_platform runs the dispatcher and relay (pending rows: update of claims and back-off).
grant update on platform.outbox_pending to writer_platform;
create policy outbox_pending__update__writer on platform.outbox_pending for update to writer_platform using (true) with check (true);

-- Staff reads ------------------------------------------------------------------------------------------------
grant select on platform.outbox_events, platform.outbox_pending, platform.consumer_receipts,
  platform.job_runs, platform.schedules, platform.job_run_daily_counts, platform.retention_deferrals,
  platform.reference_codes, platform.retention_targets, platform.legal_holds,
  platform.feature_flags, platform.feature_flag_versions, platform.change_proposals to authenticated;
create policy outbox_events__select__staff on platform.outbox_events for select to authenticated
  using ((select app.staff_can('outbox:read')));
create policy outbox_pending__select__staff on platform.outbox_pending for select to authenticated
  using ((select app.staff_can('outbox:read')));
create policy consumer_receipts__select__staff on platform.consumer_receipts for select to authenticated
  using ((select app.staff_can('outbox:read')));
create policy job_runs__select__staff on platform.job_runs for select to authenticated
  using ((select app.staff_can('jobs:read')));
create policy schedules__select__staff on platform.schedules for select to authenticated
  using ((select app.staff_can('jobs:read')));
create policy job_run_daily_counts__select__staff on platform.job_run_daily_counts for select to authenticated
  using ((select app.staff_can('jobs:read')));
create policy retention_deferrals__select__staff on platform.retention_deferrals for select to authenticated
  using ((select app.staff_can('retention:read')));
create policy reference_codes__select__support on platform.reference_codes for select to authenticated
  using ((select app.staff_can('support:read')));
create policy retention_targets__select__staff on platform.retention_targets for select to authenticated
  using ((select app.staff_can('retention:read')));
create policy legal_holds__select__staff on platform.legal_holds for select to authenticated
  using ((select app.staff_can('legal_holds:write')));
create policy feature_flags__select__staff on platform.feature_flags for select to authenticated
  using ((select app.staff_can('config:read')));
create policy feature_flag_versions__select__staff on platform.feature_flag_versions for select to authenticated
  using ((select app.staff_can('config:read')));
create policy change_proposals__select__staff on platform.change_proposals for select to authenticated
  using ((select app.staff_can('config:read')));

-- webhook_inbox: staff read without the payload column; payloads are read through an audited reveal path.
grant select (id, provider, endpoint, provider_event_id, provider_event_type, signature_valid, signature_scheme,
              raw_body_sha256, headers, lab_org_id, recorded_at) on platform.webhook_inbox to authenticated;
create policy webhook_inbox__select__staff on platform.webhook_inbox for select to authenticated
  using ((select app.staff_can('webhook_inbox:read')));

-- System-only tables: explicit deny for request roles.
grant select on platform.idempotency_keys, platform.rate_limit_counters to authenticated, anon;
create policy idempotency_keys__select__none on platform.idempotency_keys for select to authenticated, anon using (false);
create policy rate_limit_counters__select__none on platform.rate_limit_counters for select to authenticated, anon using (false);

-- audit_log --------------------------------------------------------------------------------------------------
grant select on platform.audit_log, platform.audit_daily_rollups to authenticated;
create policy audit_log__select__tenant on platform.audit_log for select to authenticated
  using (client_visibility = 'visible' and lab_org_id is not null
         and (select app.has_lab_permission(lab_org_id, 'audit:read')));
-- A null lab_org_id needs a grant with client scope `all` (26 §6.2): the nil UUID is never in a listed scope.
create policy audit_log__select__staff on platform.audit_log for select to authenticated
  using ((select app.staff_can('audit_log:read', coalesce(lab_org_id, '00000000-0000-0000-0000-000000000000'::uuid))));
create policy audit_log__select__own_security on platform.audit_log for select to authenticated
  using (subject_user_id = (select app.uid())
         and action in ('login','logout','permission_change','key_use','export'));
create policy audit_daily_rollups__select__tenant on platform.audit_daily_rollups for select to authenticated
  using ((select app.has_lab_permission(lab_org_id, 'audit:read')));
create policy audit_daily_rollups__select__staff on platform.audit_daily_rollups for select to authenticated
  using ((select app.staff_can('audit_log:read', lab_org_id)));
grant select, insert, update on platform.audit_daily_rollups to app_system;
create policy audit_daily_rollups__insert__system on platform.audit_daily_rollups for insert to app_system with check (true);
create policy audit_daily_rollups__update__system on platform.audit_daily_rollups for update to app_system using (true) with check (true);

-- files ------------------------------------------------------------------------------------------------------
grant select on platform.files to authenticated, anon;
create policy files__select__practitioner_owner on platform.files for select to authenticated
  using (path_scope = 'practitioner' and practitioner_id = (select app.practitioner_id()));
create policy files__select__tenant on platform.files for select to authenticated
  using (path_scope = 'tenant' and (select app.has_lab_permission(lab_org_id, access_permission)));
create policy files__select__staff on platform.files for select to authenticated
  using ((select app.staff_can(access_permission, lab_org_id)));
create policy files__select__public on platform.files for select to anon, authenticated
  using (path_scope = 'public' and status = 'available');

-- retention policies and deletion receipts ---------------------------------------------------------------------
grant select on platform.retention_policies, platform.deletion_receipts to authenticated;
grant select on platform.retention_policies to anon;
create policy retention_policies__select__public on platform.retention_policies for select to anon, authenticated
  using (status in ('published','superseded') and (is_practitioner_visible or is_lab_visible));
create policy retention_policies__select__staff on platform.retention_policies for select to authenticated
  using ((select app.staff_can('retention:read')));
create policy deletion_receipts__select__practitioner on platform.deletion_receipts for select to authenticated
  using (is_practitioner_visible and subject_practitioner_id = (select app.practitioner_id()));
create policy deletion_receipts__select__tenant on platform.deletion_receipts for select to authenticated
  using (is_lab_visible and (select app.has_lab_permission(lab_org_id, 'security:read')));
create policy deletion_receipts__select__staff on platform.deletion_receipts for select to authenticated
  using ((select app.staff_can('retention:read', lab_org_id)));

-- SLA definitions, calendars, clocks ----------------------------------------------------------------------------
grant select on platform.sla_definitions, platform.business_calendars, platform.business_calendar_holidays,
  platform.sla_clocks, platform.sla_clock_events to authenticated;
create policy sla_definitions__select__authenticated on platform.sla_definitions for select to authenticated
  using (status <> 'draft');
create policy business_calendars__select__authenticated on platform.business_calendars for select to authenticated
  using (true);
create policy business_calendar_holidays__select__authenticated on platform.business_calendar_holidays for select to authenticated
  using (true);
create policy sla_clocks__select__practitioner on platform.sla_clocks for select to authenticated
  using (subject_practitioner_id = (select app.practitioner_id()));
create policy sla_clocks__select__tenant on platform.sla_clocks for select to authenticated
  using (lab_org_id is not null and (select app.has_lab_permission(lab_org_id, 'projects:read')));
create policy sla_clocks__select__staff on platform.sla_clocks for select to authenticated
  using ((select app.staff_can(owner_module || ':read', lab_org_id)));
-- Clock events are visible exactly when their clock is (the subquery runs under the caller's clock policies).
create policy sla_clock_events__select__practitioner on platform.sla_clock_events for select to authenticated
  using (exists (select 1 from platform.sla_clocks c
                  where c.id = sla_clock_events.clock_id and c.subject_practitioner_id = (select app.practitioner_id())));
create policy sla_clock_events__select__tenant on platform.sla_clock_events for select to authenticated
  using (exists (select 1 from platform.sla_clocks c
                  where c.id = sla_clock_events.clock_id and c.lab_org_id is not null
                    and (select app.has_lab_permission(c.lab_org_id, 'projects:read'))));
create policy sla_clock_events__select__staff on platform.sla_clock_events for select to authenticated
  using (exists (select 1 from platform.sla_clocks c
                  where c.id = sla_clock_events.clock_id
                    and (select app.staff_can(c.owner_module || ':read', c.lab_org_id))));

-- Configuration ---------------------------------------------------------------------------------------------------
grant select on platform.config_parameters, platform.config_parameter_versions to authenticated, anon;
create policy config_parameters__select__staff on platform.config_parameters for select to authenticated
  using ((select app.staff_can('config:read')));
create policy config_parameters__select__public on platform.config_parameters for select to anon, authenticated
  using (is_public);
create policy config_parameter_versions__select__staff on platform.config_parameter_versions for select to authenticated
  using ((select app.staff_can('config:read')));
create policy config_parameter_versions__select__public on platform.config_parameter_versions for select to anon, authenticated
  using (exists (select 1 from platform.config_parameters p
                  where p.id = config_parameter_versions.parameter_id and p.is_public));

-- Public reference data ---------------------------------------------------------------------------------------------
grant select on platform.countries, platform.currencies, platform.languages to anon, authenticated;
create policy countries__select__public on platform.countries for select to anon, authenticated using (true);
create policy currencies__select__public on platform.currencies for select to anon, authenticated using (true);
create policy languages__select__public on platform.languages for select to anon, authenticated using (true);

-- Signing keys: public columns only (26 §6.2); DR columns stay with system and writer roles.
grant select (id, key_ref, purpose, public_key, fingerprint_sha256, status, activated_at, retired_at, compromised_at)
  on platform.signing_keys to anon, authenticated;
create policy signing_keys__select__public on platform.signing_keys for select to anon, authenticated using (true);

-- Incidents: public columns; affected_lab_org_ids withheld (tenant state through GetTenantSecurity).
grant select (id, ref, kind, title, status, impact, affected_components, what_it_means, work_log_credit,
              affects_tenant_data, started_at, resolved_at, created_at, updated_at)
  on platform.incidents to anon, authenticated;
grant select on platform.incident_updates to anon, authenticated;
create policy incidents__select__public on platform.incidents for select to anon, authenticated using (true);
create policy incident_updates__select__public on platform.incident_updates for select to anon, authenticated using (true);

-- =========================================================================================================
-- Audit partitions (26 §2.2: created three months ahead by pg_cron)
-- =========================================================================================================
create or replace function platform.create_audit_partitions(p_months_ahead int default 3)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_start date := pg_catalog.date_trunc('month', pg_catalog.now() at time zone 'UTC')::date;
  v_from date;
  v_to date;
  v_name text;
  v_created int := 0;
  i int;
begin
  if p_months_ahead is null or p_months_ahead < 0 or p_months_ahead > 24 then
    raise exception 'PLATFORM.VALUE_INVALID: months ahead %', p_months_ahead using errcode = '22023';
  end if;
  for i in 0 .. p_months_ahead loop
    v_from := (v_start + pg_catalog.make_interval(months => i))::date;
    v_to := (v_from + interval '1 month')::date;
    v_name := 'audit_log_y' || pg_catalog.to_char(v_from, 'YYYY') || 'm' || pg_catalog.to_char(v_from, 'MM');
    if pg_catalog.to_regclass('platform.' || v_name) is null then
      execute format('create table platform.%I partition of platform.audit_log for values from (%L) to (%L)',
                     v_name, v_from::timestamptz, v_to::timestamptz);
      execute format('alter table platform.%I enable row level security', v_name);
      execute format('alter table platform.%I force row level security', v_name);
      execute format('revoke all on platform.%I from public, anon, authenticated', v_name);
      execute format('create trigger %I before truncate on platform.%I for each statement execute function platform.forbid_mutation()',
                     v_name || '__no_truncate', v_name);
      execute format('comment on table platform.%I is %L', v_name, 'Monthly partition of platform.audit_log. class:append_only.');
      v_created := v_created + 1;
    end if;
  end loop;
  return v_created;
end;
$$;
comment on function platform.create_audit_partitions(int) is 'Creates monthly audit_log partitions from the current month to N months ahead (26 §2.2, §7).';

-- Every table, function and partition belongs to platform_owner before partitions are created by it.
select platform.apply_schema_ownership('platform');
revoke all on function platform.create_audit_partitions(int) from public;
grant execute on function platform.create_audit_partitions(int) to app_system;
revoke all on function platform.versioned_document_guard() from public;

-- Current month plus three ahead, created as the table owner.
set role platform_owner;
select platform.create_audit_partitions(3);
reset role;

-- Classification of tables that can hold indirect personal data (00 §14).
select platform.tag_columns('platform.files', 'internal',
  '{"original_filename":"pii:indirect","practitioner_id":"pii:indirect","uploaded_by_user_id":"pii:indirect","lab_org_id":"tenant:confidential"}');
select platform.tag_columns('platform.audit_log', 'internal',
  '{"actor_user_id":"pii:indirect","actor_staff_member_id":"pii:indirect","subject_practitioner_id":"pii:indirect","subject_user_id":"pii:indirect","ip_region":"pii:indirect","lab_org_id":"tenant:confidential","project_id":"tenant:confidential"}');
select platform.tag_columns('platform.webhook_inbox', 'internal',
  '{"payload":"pii:sensitive","headers":"internal","lab_org_id":"tenant:confidential"}');
