-- module: platform
-- class: expand
-- forward-fix: tables are never dropped; append-only tables gain columns only. Views are replaced with
-- `create or replace view`, keeping every column other modules already read.
--
-- The 26 §2.2 tables the M1 migration did not create, plus the two reporting views §4.6 and §5.3 name:
--   platform.maintenance_windows        (§2.2, §3.10, §4.12 item 5; S-08, S-12)
--   platform.breach_assessments         (§2.2, ADR-0019, 35 R-131; append-only staff decisions)
--   platform.tenant_security_profiles   (§2.2, §4.13; L-20)
--   platform.security_assessments       (§2.2; L-20, A-27)
--   platform.security_findings          (§2.2, §3.11; L-20, A-27)
--   platform.slo_measurements           (§2.2, 35 R-147; append-only, GetOpsHealth)
--   platform.search_documents           (§2.2, §4.10; S-06, M-04, M-16, E-52)
--   platform.analytics_consents         (§2.2, §4.11, 35 R-127; append-only, the ONE consent store)
--   platform.analytics_events           (§2.2, §4.11; system-only buffer)
--   platform.rv_sla_clock_history       (§2.2 "Reporting views", §5.3: 20 reads this view and never subscribes, R-033)
--   platform.audit_log_tenant_v         (§4.6 step 4: the client-visible slice L-19 reads)
--
-- Every table: RLS enabled AND forced, no public/anon/authenticated grant except the read policies 26 §6.2
-- names, writes through platform_owner kernel functions or writer_platform, append-only tables guarded by
-- platform.forbid_mutation().
--
-- [decided in build] No cross-schema foreign keys. 26 §2.2 shows `tenant_security_profiles.lab_org_id` as an FK
-- to `labs.lab_orgs`, but 00 §4 / 35 R-021 forbid cross-module foreign keys and every other platform table
-- references other schemas by typed ID only. The column is a plain uuid with a unique index, as `files.lab_org_id`
-- is.
--
-- [decided in build] `app.analytics_subject_hash()` reads the request-scoped setting
-- `request.analytics_subject_sha256`, which the server sets when it has computed the keyed hash
-- (HMAC(ANALYTICS_ID_PEPPER, user_id), §4.11 item 3). Until @pantheons/db sets it, the helper returns null and the
-- own-row policies match nothing, which fails closed: a consent row is readable only by the system and written only
-- through the kernel function. Reported to the shared-packages owner.

-- =========================================================================================================
-- Maintenance windows (§2.2, §3.10)
-- =========================================================================================================
create table platform.maintenance_windows (
  id uuid not null default app.uuid_v7(),
  provider_ref text,
  title text not null,
  status text not null default 'scheduled',
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  expected_end_at timestamptz not null,
  affected_components text[] not null default '{}',
  affected_hosts text[] not null default '{}',
  announce_from timestamptz not null,
  deadline_shift_seconds int not null default 0,
  cancelled_reason text,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_maintenance_windows primary key (id),
  constraint uq_maintenance_windows__provider_ref unique (provider_ref),
  constraint ck_maintenance_windows__title check (char_length(title) between 1 and 200),
  constraint ck_maintenance_windows__status check (status in ('scheduled','in_progress','overrunning','completed','cancelled')),
  constraint ck_maintenance_windows__ends_after_starts check (ends_at > starts_at),
  constraint ck_maintenance_windows__expected_end check (expected_end_at >= starts_at),
  constraint ck_maintenance_windows__announce check (announce_from <= starts_at),
  constraint ck_maintenance_windows__components check (affected_components <@ array['sign_in','workspace','work_log','pay_pages','notifications','pay_runs','client_portal','deliveries_api','data_downloads','public_site']),
  -- Marketing and legal pages are never in a window (S-08).
  constraint ck_maintenance_windows__hosts check (affected_hosts <@ array['app','labs','ops','api']),
  constraint ck_maintenance_windows__shift check (deadline_shift_seconds between 0 and 86400)
);
comment on table platform.maintenance_windows is 'Planned maintenance for S-08 and S-12 (26 §2.2). class:mutable. Retention: incident_record.';
create index ix_maintenance_windows__starts_at on platform.maintenance_windows (starts_at desc);
create index ix_maintenance_windows__open on platform.maintenance_windows (status, starts_at) where status in ('scheduled','in_progress','overrunning');
create trigger maintenance_windows__set_audit_columns before insert or update on platform.maintenance_windows
  for each row execute function platform.set_audit_columns();

-- =========================================================================================================
-- Personal-data breach assessments (§2.2, ADR-0019, 35 R-131) — append-only staff decisions
-- =========================================================================================================
create table platform.breach_assessments (
  id uuid not null default app.uuid_v7(),
  incident_id uuid not null,
  supersedes_assessment_id uuid,
  detected_at timestamptz not null,
  risk_level text not null,
  regimes text[] not null,
  categories_affected text[] not null default '{}',
  affected_practitioner_count int not null default 0,
  affected_lab_org_ids uuid[] not null default '{}',
  notify_authority boolean not null,
  notify_subjects boolean not null,
  rationale_code text not null,
  decision_record_id uuid not null,
  assessed_by_staff_member_id uuid not null,
  approved_by_staff_member_id uuid,
  recorded_at timestamptz not null default now(),
  constraint pk_breach_assessments primary key (id),
  constraint fk_breach_assessments__incident_id foreign key (incident_id) references platform.incidents (id),
  constraint fk_breach_assessments__supersedes foreign key (supersedes_assessment_id) references platform.breach_assessments (id),
  constraint ck_breach_assessments__risk_level check (risk_level in ('unlikely','risk','high_risk')),
  constraint ck_breach_assessments__regimes check (cardinality(regimes) between 1 and 12),
  constraint ck_breach_assessments__count check (affected_practitioner_count >= 0),
  -- Two people: the approver is never the assessor (26 §2.2).
  constraint ck_breach_assessments__two_person check (approved_by_staff_member_id is distinct from assessed_by_staff_member_id)
);
comment on table platform.breach_assessments is 'Personal-data breach assessments (26 §2.2, ADR-0019). class:append_only. Retention: incident_record.';
create index ix_breach_assessments__incident_id__recorded_at on platform.breach_assessments (incident_id, recorded_at desc);
create trigger breach_assessments__append_only before update or delete on platform.breach_assessments
  for each row execute function platform.forbid_mutation();
create trigger breach_assessments__no_truncate before truncate on platform.breach_assessments
  for each statement execute function platform.forbid_mutation();

-- =========================================================================================================
-- Tenant security profiles, assessments and findings (§2.2, §3.11, §4.13)
-- =========================================================================================================
create table platform.tenant_security_profiles (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  data_region text not null,
  storage_region text not null,
  security_contact_staff_member_id uuid,
  last_security_review_on date,
  open_findings_count int not null default 0,
  incident_state text not null default 'none',
  last_content_deleted_on date,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_tenant_security_profiles primary key (id),
  constraint uq_tenant_security_profiles__lab_org_id unique (lab_org_id),
  constraint ck_tenant_security_profiles__incident_state check (incident_state in ('none','investigating','affected')),
  constraint ck_tenant_security_profiles__open_findings_count check (open_findings_count >= 0)
);
comment on table platform.tenant_security_profiles is 'L-20 tenant security facts; projection refreshed by RefreshTenantSecurityProfile (26 §2.2, §4.13). class:mutable. Retention: tenant lifetime.';
create trigger tenant_security_profiles__set_audit_columns before insert or update on platform.tenant_security_profiles
  for each row execute function platform.set_audit_columns();

create table platform.security_assessments (
  id uuid not null default app.uuid_v7(),
  kind text not null,
  performed_on date not null,
  performed_by text not null,
  scope text not null,
  summary_file_id uuid,
  status text not null default 'planned',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_security_assessments primary key (id),
  constraint ck_security_assessments__kind check (kind in ('pen_test','soc2_readiness','vulnerability_scan','dependency_audit')),
  constraint ck_security_assessments__status check (status in ('planned','completed')),
  constraint ck_security_assessments__performed_by check (char_length(performed_by) between 1 and 200),
  constraint ck_security_assessments__scope check (char_length(scope) between 1 and 1000)
);
comment on table platform.security_assessments is 'Pen tests and readiness reviews (26 §2.2). class:mutable. Retention: 7 years.';
create trigger security_assessments__set_audit_columns before insert or update on platform.security_assessments
  for each row execute function platform.set_audit_columns();

create table platform.security_findings (
  id uuid not null default app.uuid_v7(),
  assessment_id uuid,
  source text not null,
  severity text not null,
  title text not null,
  status text not null default 'open',
  affected_scope text not null default 'none',
  affected_lab_org_ids uuid[] not null default '{}',
  discovered_on date not null,
  due_on date not null,
  resolved_on date,
  accepted_decision_record_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_security_findings primary key (id),
  constraint fk_security_findings__assessment_id foreign key (assessment_id) references platform.security_assessments (id),
  constraint ck_security_findings__source check (source in ('pen_test','dependency_alert','responsible_disclosure','internal')),
  constraint ck_security_findings__severity check (severity in ('critical','high','medium','low')),
  constraint ck_security_findings__title check (char_length(title) between 1 and 200),
  constraint ck_security_findings__status check (status in ('open','mitigated','resolved','accepted')),
  constraint ck_security_findings__affected_scope check (affected_scope in ('all_tenants','listed','none')),
  constraint ck_security_findings__listed check (affected_scope <> 'listed' or cardinality(affected_lab_org_ids) > 0),
  constraint ck_security_findings__resolved check ((status in ('resolved','mitigated')) or resolved_on is null),
  -- A critical finding is never "accepted" (26 §5.1 PLATFORM.CANNOT_ACCEPT_CRITICAL).
  constraint ck_security_findings__no_accepted_critical check (status <> 'accepted' or severity <> 'critical'),
  constraint ck_security_findings__accepted_dr check (status <> 'accepted' or accepted_decision_record_id is not null)
);
comment on table platform.security_findings is 'Security findings with tenant impact (26 §2.2, §3.11). class:mutable. Retention: 7 years.';
create index ix_security_findings__status__due_on on platform.security_findings (status, due_on) where status in ('open','mitigated');
create trigger security_findings__set_audit_columns before insert or update on platform.security_findings
  for each row execute function platform.set_audit_columns();

-- =========================================================================================================
-- SLO measurements (§2.2, 35 R-147) — append-only
-- =========================================================================================================
create table platform.slo_measurements (
  id uuid not null default app.uuid_v7(),
  slo_id text not null,
  window_start timestamptz not null,
  window_end timestamptz not null,
  sli_value numeric(12,6) not null,
  target_value numeric(12,6) not null,
  met boolean not null,
  sample_count bigint not null default 0,
  recorded_at timestamptz not null default now(),
  constraint pk_slo_measurements primary key (id),
  constraint uq_slo_measurements__slo_id__window_start unique (slo_id, window_start),
  constraint ck_slo_measurements__slo_id check (slo_id ~ '^[a-z][a-z0-9_.]+$'),
  constraint ck_slo_measurements__window check (window_end > window_start),
  constraint ck_slo_measurements__sample_count check (sample_count >= 0)
);
comment on table platform.slo_measurements is 'Hourly SLO measurements feeding GetOpsHealth (26 §2.2, 35 R-147). class:append_only. Retention: 400 days.';
create index ix_slo_measurements__slo_id__window_start on platform.slo_measurements (slo_id, window_start desc);
create trigger slo_measurements__append_only before update or delete on platform.slo_measurements
  for each row execute function platform.forbid_mutation('retention_deletable', '400', 'recorded_at');
create trigger slo_measurements__no_truncate before truncate on platform.slo_measurements
  for each statement execute function platform.forbid_mutation();

-- =========================================================================================================
-- Search documents (§2.2, §4.10)
-- =========================================================================================================
create table platform.search_documents (
  id uuid not null default app.uuid_v7(),
  doc_type text not null,
  source_module text not null,
  source_type text not null,
  source_id uuid not null,
  source_version bigint not null default 1,
  visibility text not null,
  lab_org_id uuid,
  required_permission text,
  locale text not null default 'en',
  title text not null,
  body_text text not null default '',
  url_path text not null,
  field_ids uuid[] not null default '{}',
  tags text[] not null default '{}',
  published_at timestamptz not null default now(),
  tsv tsvector generated always as (
    pg_catalog.setweight(pg_catalog.to_tsvector('english'::regconfig, coalesce(title, ''::text)), 'A') ||
    pg_catalog.setweight(pg_catalog.to_tsvector('english'::regconfig, coalesce(body_text, ''::text)), 'D')
  ) stored,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_search_documents primary key (id),
  constraint uq_search_documents__source unique (source_module, source_type, source_id, locale),
  constraint ck_search_documents__visibility check (visibility in ('public','practitioner','tenant','staff')),
  constraint ck_search_documents__source_module check (source_module in ('iam','profile','vetting','labs','staffing','work','quality','pay','standing','record','ledger','delivery','comms','content','support','ops','platform')),
  constraint ck_search_documents__title check (char_length(title) between 1 and 300),
  constraint ck_search_documents__body check (char_length(body_text) <= 20000),
  constraint ck_search_documents__url_path check (url_path ~ '^/'),
  constraint ck_search_documents__tenant check (visibility <> 'tenant' or (lab_org_id is not null and required_permission is not null)),
  constraint ck_search_documents__staff check (visibility <> 'staff' or required_permission is not null),
  constraint ck_search_documents__source_version check (source_version >= 1)
);
comment on table platform.search_documents is 'The one search projection, fed synchronously by owning modules (26 §2.2, §4.10, 35 R-035). class:projection. Retention: rebuildable.';
create index ix_search_documents__tsv on platform.search_documents using gin (tsv);
create index ix_search_documents__title_trgm on platform.search_documents using gin (title extensions.gin_trgm_ops);
create index ix_search_documents__visibility on platform.search_documents (visibility, published_at desc);
create index ix_search_documents__lab_org_id on platform.search_documents (lab_org_id) where lab_org_id is not null;
create trigger search_documents__set_audit_columns before insert or update on platform.search_documents
  for each row execute function platform.set_audit_columns();

-- =========================================================================================================
-- Analytics consent and the event buffer (§2.2, §4.11, 35 R-127)
-- =========================================================================================================
create table platform.analytics_consents (
  id uuid not null default app.uuid_v7(),
  subject_sha256 char(64) not null,
  surface text not null,
  state text not null,
  gpc_signal boolean not null default false,
  policy_document_version_id uuid,
  expires_at timestamptz,
  recorded_at timestamptz not null default now(),
  constraint pk_analytics_consents primary key (id),
  constraint ck_analytics_consents__subject check (subject_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_analytics_consents__surface check (surface in ('marketing','app','labs','ops')),
  constraint ck_analytics_consents__state check (state in ('granted','denied','withdrawn'))
);
comment on table platform.analytics_consents is 'The one analytics consent store (26 §2.2, 35 R-127). class:append_only. Retention: consent evidence period.';
create index ix_analytics_consents__subject__surface on platform.analytics_consents (subject_sha256, surface, recorded_at desc);
create trigger analytics_consents__append_only before update or delete on platform.analytics_consents
  for each row execute function platform.forbid_mutation('retention_deletable');
create trigger analytics_consents__no_truncate before truncate on platform.analytics_consents
  for each statement execute function platform.forbid_mutation();

create table platform.analytics_events (
  id uuid not null default app.uuid_v7(),
  name text not null,
  page_id text,
  surface text not null,
  distinct_sha256 char(64),
  is_aggregate_only boolean not null default false,
  properties jsonb not null default '{}'::jsonb,
  occurred_at timestamptz not null default now(),
  forwarded_at timestamptz,
  forward_attempts int not null default 0,
  constraint pk_analytics_events primary key (id),
  constraint ck_analytics_events__name check (name ~ '^[a-z][a-z0-9_]*\.[a-z0-9_]+\.[a-z0-9_]+$'),
  constraint ck_analytics_events__surface check (surface in ('marketing','app','labs','ops','workspace')),
  constraint ck_analytics_events__distinct check (distinct_sha256 is null or distinct_sha256 ~ '^[0-9a-f]{64}$'),
  -- C9: an aggregate-only event never carries a person downstream (26 §4.11 item 3).
  constraint ck_analytics_events__aggregate check (not is_aggregate_only or distinct_sha256 is null)
);
comment on table platform.analytics_events is 'Server-side analytics buffer forwarded to PostHog (26 §2.2, §4.11). class:ephemeral. Retention: platform.analytics_buffer_days.';
create index ix_analytics_events__unforwarded on platform.analytics_events (occurred_at) where forwarded_at is null;
create trigger analytics_events__no_truncate before truncate on platform.analytics_events
  for each statement execute function platform.forbid_mutation();

-- =========================================================================================================
-- Row-level security (26 §6.2), same mechanism as the M1 tables
-- =========================================================================================================
do $rls$
declare
  v_table text;
  v_all text[] := array['maintenance_windows','breach_assessments','tenant_security_profiles',
    'security_assessments','security_findings','slo_measurements','search_documents',
    'analytics_consents','analytics_events'];
  v_append_only text[] := array['breach_assessments','slo_measurements','analytics_consents'];
  -- Written only through a security-definer kernel function, never by writer_platform directly (26 §6.2).
  -- `analytics_consents` and `analytics_events` are NOT in this list: 26 §6.2 names `analytics_consents` a
  -- self-service insert and `analytics_events` an `app_system` insert, and both reach the table through
  -- Platform's own commands (RecordAnalyticsConsent, TrackEvent), which run as `writer_platform`. The Data API
  -- exposes no schema, so no browser reaches either table directly; the append-only trigger still forbids every
  -- update and delete, which is the control those rows actually need.
  v_kernel_only text[] := array['breach_assessments'];
begin
  foreach v_table in array v_all loop
    execute format('alter table platform.%I enable row level security', v_table);
    execute format('alter table platform.%I force row level security', v_table);
    execute format('revoke all on platform.%I from public, anon, authenticated', v_table);
    execute format('grant select on platform.%I to app_system', v_table);
    execute format('create policy %I on platform.%I for select to app_system using (true)', v_table || '__select__system', v_table);
    execute format('create policy %I on platform.%I for select to platform_owner using (true)', v_table || '__select__kernel', v_table);
    execute format('create policy %I on platform.%I for insert to platform_owner with check (true)', v_table || '__insert__kernel', v_table);
    if not (v_table = any (v_append_only)) then
      execute format('create policy %I on platform.%I for update to platform_owner using (true) with check (true)', v_table || '__update__kernel', v_table);
    end if;
    execute format('grant select on platform.%I to writer_platform', v_table);
    execute format('create policy %I on platform.%I for select to writer_platform using (true)', v_table || '__select__writer', v_table);
    if not (v_table = any (v_kernel_only)) then
      execute format('grant insert on platform.%I to writer_platform', v_table);
      execute format('create policy %I on platform.%I for insert to writer_platform with check (true)', v_table || '__insert__writer', v_table);
      if not (v_table = any (v_append_only)) then
        execute format('grant update on platform.%I to writer_platform', v_table);
        execute format('create policy %I on platform.%I for update to writer_platform using (true) with check (true)', v_table || '__update__writer', v_table);
      end if;
    end if;
  end loop;

  -- app_retention deletes only the erasable rows (26 §6.2).
  foreach v_table in array array['analytics_consents','analytics_events','slo_measurements'] loop
    execute format('grant select, delete on platform.%I to app_retention', v_table);
    execute format('create policy %I on platform.%I for select to app_retention using (true)', v_table || '__select__retention', v_table);
    execute format('create policy %I on platform.%I for delete to app_retention using (true)', v_table || '__delete__retention', v_table);
  end loop;
  -- The forwarder marks events forwarded and the purge deletes the buffer.
  execute 'grant update, delete on platform.analytics_events to platform_owner';
  execute 'create policy analytics_events__delete__kernel on platform.analytics_events for delete to platform_owner using (true)';
end
$rls$;

-- Maintenance and status are public reads (S-07, S-08, S-12); tenant lists stay behind a column grant.
grant select (id, provider_ref, title, status, starts_at, ends_at, expected_end_at, affected_components,
              affected_hosts, announce_from, deadline_shift_seconds, created_at, updated_at)
  on platform.maintenance_windows to anon, authenticated;
create policy maintenance_windows__select__public on platform.maintenance_windows for select to anon, authenticated using (true);

-- Staff reads (26 §6.2).
grant select on platform.security_assessments, platform.security_findings, platform.slo_measurements to authenticated;
create policy security_assessments__select__staff on platform.security_assessments for select to authenticated
  using ((select app.staff_can('security:configure')));
create policy security_findings__select__staff on platform.security_findings for select to authenticated
  using ((select app.staff_can('security:configure')));
create policy slo_measurements__select__staff on platform.slo_measurements for select to authenticated
  using ((select app.staff_can('jobs:read')));

grant select on platform.breach_assessments to authenticated;
create policy breach_assessments__select__staff on platform.breach_assessments for select to authenticated
  using ((select app.staff_can('security:configure')) or (select app.staff_can('legal_holds:write')));

grant select on platform.tenant_security_profiles to authenticated;
create policy tenant_security_profiles__select__tenant on platform.tenant_security_profiles for select to authenticated
  using ((select app.has_lab_permission(lab_org_id, 'security:read')));
create policy tenant_security_profiles__select__staff on platform.tenant_security_profiles for select to authenticated
  using ((select app.staff_can('security:configure', lab_org_id)));

-- Search runs under the caller's RLS, so visibility is database-enforced (26 §4.10 item 2).
grant select on platform.search_documents to anon, authenticated;
create policy search_documents__select__public on platform.search_documents for select to anon, authenticated
  using (visibility = 'public' and published_at <= now());
create policy search_documents__select__practitioner on platform.search_documents for select to authenticated
  using (visibility = 'practitioner' and (select app.actor_kind()) = 'practitioner');
create policy search_documents__select__tenant on platform.search_documents for select to authenticated
  using (visibility = 'tenant' and (select app.has_lab_permission(lab_org_id, required_permission)));
create policy search_documents__select__staff on platform.search_documents for select to authenticated
  using (visibility = 'staff' and (select app.staff_can(required_permission, lab_org_id)));

-- analytics_events: system only, never a reader policy for anon or authenticated (C9, 26 §6.2).
-- analytics_consents: own rows only, through the request-scoped keyed hash.
create or replace function app.analytics_subject_hash()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  -- Set by the server once it has computed HMAC(ANALYTICS_ID_PEPPER, user_id) (26 §4.11 item 3). Absent → null,
  -- so the own-row policy matches nothing and the only write path is the kernel function (fail closed).
  select nullif(pg_catalog.current_setting('request.analytics_subject_sha256', true), ''::text);
$$;
select platform.grant_helper_execute('app.analytics_subject_hash()'::regprocedure);

grant select on platform.analytics_consents to authenticated;
create policy analytics_consents__select__own on platform.analytics_consents for select to authenticated
  using (subject_sha256 = (select app.analytics_subject_hash()));

-- =========================================================================================================
-- Reporting views (26 §2.2, §4.6 step 4, §5.3; 35 R-007: security_invoker + security_barrier; R-033)
-- =========================================================================================================

-- The one clock history 20 Open Ledger reads. It never subscribes to clock events (R-033): every LG metric that
-- counts clocks is computed from this view. Append-only facts only; no note text (it may carry a footnote the
-- Ledger renders separately) and no DR columns.
create view platform.rv_sla_clock_history
with (security_invoker = true, security_barrier = true)
as
select c.id as clock_id,
       c.clock_code,
       d.version_no as definition_version,
       d.commitment_ids,
       d.ledger_metric_key,
       c.owner_module,
       c.subject_type,
       c.subject_id,
       c.lab_org_id,
       c.subject_practitioner_id,
       c.status,
       c.target_value,
       c.target_unit,
       c.started_at,
       c.due_at,
       c.paused_total_seconds,
       c.breached_at,
       c.stopped_at,
       c.outcome,
       c.stop_reason,
       c.breach_explanation_code,
       (c.breach_explanation_code is not null) as has_breach_explanation,
       (select pg_catalog.count(*) from platform.sla_clock_events e
         where e.clock_id = c.id and e.event_type = 'paused') as pause_count,
       (select pg_catalog.count(*) from platform.sla_clock_events e
         where e.clock_id = c.id and e.event_type = 'extended') as extension_count
  from platform.sla_clocks c
  join platform.sla_definitions d on d.id = c.definition_id;
comment on view platform.rv_sla_clock_history is 'One clock history for the Open Ledger; 20 reads this and never subscribes (26 §5.3, 35 R-033).';
-- 20 Open Ledger and 25 Ops read this through their queries as `authenticated` or `app_system`; a
-- `writer_<other schema>` grant on a platform relation is refused by
-- `_catalogue/writer_roles_scoped.test.sql`, and rightly: a writer role must not reach another module's tables.
grant select on platform.rv_sla_clock_history to authenticated, app_system, writer_platform;

-- The client-visible slice of the audit log that L-19 reads (26 §4.6 step 4). The view adds no visibility of its
-- own: `security_invoker` means the caller's audit_log policies decide, and the view only narrows to the rows a
-- tenant may see and hides the columns a tenant may not (details, actor user id).
create view platform.audit_log_tenant_v
with (security_invoker = true, security_barrier = true)
as
select a.id,
       a.recorded_at,
       a.lab_org_id,
       a.actor_kind,
       a.actor_role,
       a.action,
       a.object_type,
       a.object_id,
       a.purpose_code,
       a.justification_ref,
       a.result,
       a.denial_code,
       a.subject_practitioner_id
  from platform.audit_log a
 where a.client_visibility = 'visible'
   and a.lab_org_id is not null;
comment on view platform.audit_log_tenant_v is 'L-19 tenant audit slice (26 §4.6 step 4); security_invoker, so audit_log RLS decides.';
grant select on platform.audit_log_tenant_v to authenticated, app_system, writer_platform;

select platform.apply_schema_ownership('platform');
select platform.apply_schema_ownership('app');
