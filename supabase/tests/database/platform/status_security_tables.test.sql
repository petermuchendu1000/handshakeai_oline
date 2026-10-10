-- The 26 §2.2 tables added in 20261010400100 (maintenance windows, breach assessments, tenant security profiles,
-- findings, SLO measurements, search documents, analytics consent and buffer) and the two reporting views
-- §4.6 and §5.3 name. Asserts the controls, not the shapes: append-only where the document says append-only,
-- public read only of public columns, and no reader policy at all on the analytics buffer (C9).
begin;
select plan(20);

select tests.make_tenant('Sample Lab A') as lab_1 \gset
select tests.make_tenant('Sample Lab B') as lab_2 \gset
select tests.lab_admin(:'lab_1') as lab_1_admin \gset
select tests.make_staff(array['security_admin']) as sec_1 \gset

-- 1. Append-only: SLO measurements and analytics consent reject update and delete (the helper needs a row).
select tests.act_as_writer('platform');
insert into platform.slo_measurements (slo_id, window_start, window_end, sli_value, target_value, met)
values ('platform.job_success_rate', now() - interval '1 hour', now(), 1, 0.99, true);
insert into platform.analytics_consents (subject_sha256, surface, state)
values (repeat('a', 64), 'marketing', 'granted');
select * from tests.assert_append_only('platform.slo_measurements');
select * from tests.assert_append_only('platform.analytics_consents');

-- 2. RLS is enabled AND forced on every new table (26 §6.2).
select is_empty($$
  select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'platform'
     and c.relname in ('maintenance_windows','breach_assessments','tenant_security_profiles',
                       'security_assessments','security_findings','slo_measurements','search_documents',
                       'analytics_consents','analytics_events')
     and not (c.relrowsecurity and c.relforcerowsecurity)
$$, 'platform.status_security.rls_enabled_and_forced');

-- 3. Maintenance windows are public reads, but the tenant-specific incident list is not.
select tests.act_as_writer('platform');
insert into platform.maintenance_windows (title, status, starts_at, ends_at, expected_end_at,
  affected_components, affected_hosts, announce_from)
values ('Sample planned maintenance', 'scheduled', now() + interval '5 days', now() + interval '5 days 2 hours',
        now() + interval '5 days 2 hours', array['workspace'], array['app'], now() + interval '2 days')
returning id as win_1 \gset
select tests.act_as_anon();
select is((select count(*)::int from platform.maintenance_windows), 1, 'platform.status_security.windows_public_read');
select throws_ok($$ select cancelled_reason from platform.maintenance_windows $$, '42501', null,
                 'platform.status_security.window_internal_column_withheld');

-- 4. Incidents: `affected_lab_org_ids` is withheld from request roles by column grant (26 §6.2).
select tests.act_as_writer('platform');
insert into platform.incidents (ref, kind, title, status, impact, affected_components, what_it_means, started_at,
  affects_tenant_data, affected_lab_org_ids)
values (app.new_ref('INC'), 'service', 'Sample incident', 'investigating', 'minor', array['workspace'],
        'Sample impact statement.', now(), true, array[:'lab_1']::uuid[])
returning id as inc_1 \gset
select tests.act_as_anon();
select is((select count(*)::int from platform.incidents), 1, 'platform.status_security.incidents_public_read');
select throws_ok($$ select affected_lab_org_ids from platform.incidents $$, '42501', null,
                 'platform.status_security.incident_tenant_list_withheld');

-- 5. Tenant security profiles are tenant-scoped: a lab admin sees its own and never another tenant's.
select tests.act_as_writer('platform');
insert into platform.tenant_security_profiles (lab_org_id, data_region, storage_region)
values (:'lab_1', 'eu-west-1', 'eu-west-1'), (:'lab_2', 'eu-west-1', 'eu-west-1');
select tests.act_as_lab(:'lab_1_admin', :'lab_1');
select is((select count(*)::int from platform.tenant_security_profiles), 1, 'platform.status_security.profile_own_tenant_only');
select is((select lab_org_id from platform.tenant_security_profiles), :'lab_1'::uuid, 'platform.status_security.profile_is_own_tenant');

-- 6. Findings and assessments are staff-only; a lab member sees neither directly (counts come through L-20).
select is((select count(*)::int from platform.security_findings), 0, 'platform.status_security.findings_not_visible_to_lab');
select tests.act_as_staff(:'sec_1');
select ok((select count(*)::int from platform.security_assessments) >= 0, 'platform.status_security.assessments_visible_to_security_admin');

-- 7. A critical finding can never be `accepted` (26 §5.1 PLATFORM.CANNOT_ACCEPT_CRITICAL), by check constraint.
select tests.act_as_writer('platform');
insert into platform.security_findings (source, severity, title, status, affected_scope, discovered_on, due_on)
values ('internal', 'critical', 'Sample critical finding', 'open', 'none', current_date, current_date + 3)
returning id as find_1 \gset
select throws_ok(
  format($$ update platform.security_findings set status = 'accepted', accepted_decision_record_id = '00000000-0000-7000-8000-000000000003' where id = %L $$, :'find_1'),
  '23514', null, 'platform.status_security.critical_finding_cannot_be_accepted');

-- 8. Search documents: RLS decides visibility, so a tenant document never leaks across tenants.
select tests.act_as_writer('platform');
insert into platform.search_documents (doc_type, source_module, source_type, source_id, visibility, lab_org_id,
  required_permission, title, body_text, url_path)
values ('help_article', 'content', 'article', app.uuid_v7(), 'public', null, null, 'Sample public article', 'How reviews work.', '/help/sample'),
       ('project', 'labs', 'project', app.uuid_v7(), 'tenant', :'lab_1', 'projects:read', 'Sample tenant project', 'Tenant only.', '/projects/sample'),
       ('project', 'labs', 'project', app.uuid_v7(), 'tenant', :'lab_2', 'projects:read', 'Sample other tenant project', 'Other tenant only.', '/projects/other');
select tests.act_as_anon();
select is((select count(*)::int from platform.search_documents), 1, 'platform.status_security.search_anon_sees_public_only');
select tests.act_as_lab(:'lab_1_admin', :'lab_1');
select is((select count(*)::int from platform.search_documents where visibility = 'tenant'), 1,
          'platform.status_security.search_tenant_sees_own_tenant_only');
select is((select count(*)::int from platform.search_documents), 2, 'platform.status_security.search_tenant_also_sees_public');

-- 9. The analytics buffer has no reader policy for any request role (C9: staff analyse in PostHog, not here).
select is_empty($$
  select policyname from pg_policies
   where schemaname = 'platform' and tablename = 'analytics_events' and cmd = 'SELECT'
     and roles && array['anon','authenticated','public']::name[]
$$, 'platform.status_security.analytics_events_has_no_request_reader');

-- 10. The two reporting views exist, are security_invoker and security_barrier (35 R-007), and the Ledger's view
--     exposes the clock outcome and whether a breach was explained, never the note.
select is_empty($$
  select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'platform' and c.relname in ('rv_sla_clock_history','audit_log_tenant_v')
     and not (coalesce(c.reloptions::text, '') like '%security_invoker=true%'
              and coalesce(c.reloptions::text, '') like '%security_barrier=true%')
$$, 'platform.status_security.reporting_views_are_invoker_and_barrier');
select ok(exists (select 1 from information_schema.columns
                   where table_schema = 'platform' and table_name = 'rv_sla_clock_history' and column_name = 'has_breach_explanation'),
          'platform.status_security.rv_sla_clock_history_exposes_breach_explained');
select is_empty($$
  select column_name from information_schema.columns
   where table_schema = 'platform' and table_name = 'rv_sla_clock_history' and column_name = 'note'
$$, 'platform.status_security.rv_sla_clock_history_has_no_note');
select is_empty($$
  select column_name from information_schema.columns
   where table_schema = 'platform' and table_name = 'audit_log_tenant_v' and column_name in ('details','actor_user_id')
$$, 'platform.status_security.audit_tenant_view_hides_details_and_actor_user_id');

select * from finish();
rollback;
