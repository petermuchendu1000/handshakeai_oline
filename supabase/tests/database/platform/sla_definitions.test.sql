-- platform.sla_definitions (26 §2.2, §3.7; 31 §9.7): versioned and immutable once active; C-linked clocks need
-- an A-27 sign-off before they become active; authenticated read of non-draft definitions.
begin;
select plan(8);

select tests.make_practitioner() as prc_1 \gset
select tests.act_as_writer('platform');
insert into platform.sla_definitions (clock_code, version_no, status, name, starts_on, stops_on, unit, target_parameter_key, calendar_rule, commitment_ids, owner_module)
values ('SLA-TEST-C4', 1, 'draft', 'Appeal decided', 'Appeal submitted', 'Decision DR', 'business_days', 'C4.appeal_sla_business_days', 'contracting_entity', '{C4}', 'standing');
select throws_ok($$ update platform.sla_definitions set status = 'active' where clock_code = 'SLA-TEST-C4' $$, '23514', null,
                 'platform.sla_definitions.commitment_clock_needs_signoff');
update platform.sla_definitions set status = 'active', signoff_ref = 'cso_test', effective_from = now() where clock_code = 'SLA-TEST-C4';
select throws_like($$ update platform.sla_definitions set allowed_pause_reasons = '{x}' where clock_code = 'SLA-TEST-C4' $$, '%APPEND_ONLY_VIOLATION%',
                   'platform.sla_definitions.immutable_after_active');
select throws_ok($$ insert into platform.sla_definitions (clock_code, version_no, status, name, starts_on, stops_on, unit, target_parameter_key, calendar_rule, owner_module)
                    values ('SLA-TEST-C4', 2, 'active', 'x', 'x', 'x', 'hours', 'standing.x', 'contracting_entity', 'standing') $$,
                 '23505', null, 'platform.sla_definitions.one_active_version');
select lives_ok($$ update platform.sla_definitions set status = 'superseded' where clock_code = 'SLA-TEST-C4' $$, 'platform.sla_definitions.active_can_be_superseded');
select tests.reset_actor();
select throws_like($$ delete from platform.sla_definitions where clock_code = 'SLA-TEST-C4' $$, '%APPEND_ONLY_VIOLATION%', 'platform.sla_definitions.non_draft_never_deleted');
select tests.act_as_writer('platform');
insert into platform.sla_definitions (clock_code, version_no, status, name, starts_on, stops_on, unit, target_parameter_key, calendar_rule, owner_module)
values ('SLA-TEST-DRAFT', 1, 'draft', 'x', 'x', 'x', 'hours', 'support.x', 'contracting_entity', 'support');
select tests.reset_actor();

select tests.act_as_practitioner(:'prc_1');
select is((select count(*)::int from platform.sla_definitions where clock_code like 'SLA-TEST-%'), 1, 'platform.rls.sla_definitions_authenticated_reads_non_draft');
select tests.act_as_anon();
select throws_ok($$ select * from platform.sla_definitions $$, '42501', null, 'platform.rls.sla_definitions_anon_denied');
select tests.act_as_system();
select is((select count(*)::int from platform.sla_definitions where clock_code like 'SLA-TEST-%'), 2, 'platform.rls.sla_definitions_system_reads');

select * from finish();
rollback;
