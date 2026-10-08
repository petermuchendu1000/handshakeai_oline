-- platform.audit_log (26 §2.2, §4.6, §6.2): append-only, monthly partitions; tenant slice for audit:read;
-- practitioner rows only as aggregates (PLT-16); staff by grant scope (null tenant needs scope `all`);
-- own security events for E-50; request roles cannot choose the actor; reveal_pii needs a purpose.
begin;
select plan(19);

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.make_practitioner() as prc_1 \gset
select tests.practitioner_user(:'prc_1') as usr_1 \gset
select tests.make_staff(array['legal_approver']) as stf_all \gset
select tests.make_staff(array['support_agent'], array[:'lab_b']::uuid[]) as stf_b \gset

select tests.record_audit(:'lab_a', 'staff') as aud_staff_a \gset
select tests.record_audit(:'lab_a', 'practitioner') as aud_prac_a \gset
select tests.record_audit(null, 'system') as aud_none \gset
select tests.record_audit(null, 'practitioner', :'usr_1', 'login') as aud_login \gset

select is((select client_visibility from platform.audit_log where id = :'aud_staff_a'), 'visible', 'platform.audit_log.staff_action_on_tenant_is_visible');
select is((select client_visibility from platform.audit_log where id = :'aud_prac_a'), 'aggregate_only', 'platform.l19_practitioner_rows_aggregated: practitioner rows are aggregate_only');
select is((select client_visibility from platform.audit_log where id = :'aud_none'), 'none', 'platform.audit_log.no_tenant_not_visible');

select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_security_reviewer'), :'lab_a');
select is((select count(*)::int from platform.audit_log), 1, 'platform.rls.audit_log_tenant_reads_visible_rows');
select is((select count(*)::int from platform.audit_log where id = :'aud_prac_a'), 0, 'platform.l19_practitioner_rows_aggregated: no individual practitioner rows');
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_finance'), :'lab_a');
select is((select count(*)::int from platform.audit_log), 0, 'platform.rls.audit_log_tenant_without_audit_read_denied');
select tests.act_as_lab(tests.lab_admin(:'lab_b'), :'lab_b');
select is((select count(*)::int from platform.audit_log where lab_org_id = :'lab_a'), 0, 'sec.cross_tenant_select_platform_audit_log');

select tests.act_as_staff(:'stf_all');
select ok((select count(*)::int from platform.audit_log where id in (:'aud_staff_a', :'aud_prac_a', :'aud_none')) = 3, 'platform.rls.audit_log_staff_all_scope_reads');
select tests.act_as_staff(:'stf_b');
select is((select count(*)::int from platform.audit_log where id in (:'aud_staff_a', :'aud_none')), 0, 'platform.rls.audit_log_staff_out_of_scope_denied');

select tests.act_as_practitioner(:'prc_1');
select is((select count(*)::int from platform.audit_log), 1, 'platform.rls.audit_log_own_security_events');

-- A request role records views in its own transaction but cannot choose who the actor is.
select platform.record_audit('view', 'item', gen_random_uuid(), 'staff', p_actor_user_id => gen_random_uuid(), p_lab_org_id => :'lab_a') as aud_self \gset
select tests.reset_actor();
select is((select actor_kind || ':' || actor_user_id from platform.audit_log where id = :'aud_self'), 'practitioner:' || :'usr_1',
          'platform.audit_log.request_role_cannot_forge_actor');
select tests.act_as_writer('platform');
select throws_ok($$ insert into platform.audit_log (actor_kind, action, object_type, result, correlation_id, client_visibility) values ('system', 'view', 'x', 'success', gen_random_uuid(), 'none') $$,
                 '42501', null, 'platform.audit_log.written_only_through_kernel');
select throws_ok($$ select platform.record_audit('reveal_pii', 'practitioner_identity', gen_random_uuid(), 'staff') $$, '23514', null, 'platform.audit_log.reveal_pii_requires_purpose');
select tests.reset_actor();

select * from tests.assert_append_only('platform.audit_log');
select ok((select count(*) from pg_inherits where inhparent = 'platform.audit_log'::regclass) >= 4, 'platform.audit_log.partitions_three_months_ahead');
select ok((select bool_and(c.relrowsecurity and c.relforcerowsecurity) from pg_inherits i join pg_class c on c.oid = i.inhrelid where i.inhparent = 'platform.audit_log'::regclass),
          'platform.audit_log.partitions_rls_forced');

select * from finish();
rollback;
