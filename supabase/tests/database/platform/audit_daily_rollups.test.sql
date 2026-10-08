-- platform.audit_daily_rollups (26 §2.2): tenant projection for L-19; cross-tenant denied.
begin;
select plan(7);

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.act_as_system();
insert into platform.audit_daily_rollups (lab_org_id, day_on, actor_kind, action, object_type, result, event_count, distinct_actor_count, computed_at)
values (:'lab_a', current_date, 'practitioner', 'view', 'item', 'success', 412, 37, now());
select throws_ok(format($$ insert into platform.audit_daily_rollups (lab_org_id, day_on, actor_kind, action, object_type, result, event_count, distinct_actor_count, computed_at)
                           values (%L, current_date, 'practitioner', 'view', 'item', 'success', 1, 1, now()) $$, :'lab_a'),
                 '23505', null, 'platform.audit_daily_rollups.one_row_per_key');
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_auditor'), :'lab_a');
select is((select count(*)::int from platform.audit_daily_rollups), 1, 'platform.rls.audit_daily_rollups_tenant_reads');
select tests.reset_actor();
select * from tests.assert_cross_tenant_denied('platform.audit_daily_rollups', :'lab_a', :'lab_b');
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_researcher'), :'lab_a');
select is((select count(*)::int from platform.audit_daily_rollups), 0, 'platform.rls.audit_daily_rollups_tenant_without_audit_read_denied');

select * from finish();
rollback;
