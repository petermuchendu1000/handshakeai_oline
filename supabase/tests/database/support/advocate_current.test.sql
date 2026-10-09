-- support.advocate_current (24 §2.2): projection, one row per scope, rebuildable (job support.rebuild_advocate_current).
begin;
select no_plan();

select tests.make_practitioner() as prc_1 \gset
select tests.make_staff(array['practitioner_advocate']) as adv \gset
select tests.make_staff(array['support_agent']) as agent \gset

insert into support.advocate_assignments (scope_kind, advocate_staff_member_id, action, reason_code, effective_at)
values ('default', tests.staff_member_id(:'adv'), 'assign', 'rule_change', now());
insert into support.advocate_assignments (scope_kind, practitioner_id, advocate_staff_member_id, action, reason_code, effective_at)
values ('practitioner', :'prc_1', tests.staff_member_id(:'adv'), 'assign', 'first_contact', now());
select is((select count(*)::int from support.advocate_current), 2, 'support.advocate_current.one_row_per_scope');
select throws_ok($$ insert into support.advocate_current (scope_key, scope_kind, advocate_staff_member_id, source_assignment_id, since_at)
                    select 'default', 'default', advocate_staff_member_id, source_assignment_id, now() from support.advocate_current limit 1 $$,
                 '23505', null, 'support.advocate_current.scope_key_unique');
select throws_ok($$ update support.advocate_current set scope_key = 'p:00000000-0000-0000-0000-000000000000' where scope_kind = 'default' $$,
                 '23514', null, 'support.advocate_current.scope_key_matches_scope');

-- Drift is repaired by the rebuild.
delete from support.advocate_current where scope_kind = 'default';
select tests.act_as_writer('support');
select is(support.rebuild_advocate_current(), 1, 'support.rebuild_advocate_current: a diff is reported (alert)');
select is(support.rebuild_advocate_current(), 0, 'support.rebuild_advocate_current: idempotent');
select tests.reset_actor();
select is((select count(*)::int from support.advocate_current), 2, 'support.rebuild_advocate_current: the projection is whole again');

select tests.act_as_staff(:'adv');
select is(tests.visible_count('support.advocate_current'), 2, 'support.rls.advocate_current_advocacy_read');
select tests.act_as_staff(:'agent');
select is(tests.visible_count('support.advocate_current'), 0, 'support.rls.advocate_current_staff_without_grant_denied');
select tests.act_as_practitioner(:'prc_1');
select is(tests.visible_count('support.advocate_current'), 0, 'support.rls.advocate_current_practitioner_denied (GetContactOptions shows the card)');
select tests.reset_actor();

select * from finish();
rollback;
