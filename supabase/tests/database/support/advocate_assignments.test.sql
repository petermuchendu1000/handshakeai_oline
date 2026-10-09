-- support.advocate_assignments (24 §2.2, §4.8; D-49; 35 R-085, R-086): append-only staff decisions projected into
-- advocate_current in the same transaction; app.is_advocate_for feeds 18's read policy and conflict exclusion.
begin;
select no_plan();

select tests.make_practitioner() as prc_1 \gset
select tests.make_practitioner() as prc_2 \gset
select tests.make_staff(array['practitioner_advocate']) as adv_1 \gset
select tests.make_staff(array['practitioner_advocate']) as adv_2 \gset
select tests.make_staff(array['support_agent']) as agent \gset
select gen_random_uuid() as field \gset

insert into support.advocate_assignments (scope_kind, practitioner_id, advocate_staff_member_id, action, reason_code, effective_at)
values ('practitioner', :'prc_1', tests.staff_member_id(:'adv_1'), 'assign', 'new_case', now() - interval '1 minute');
insert into support.advocate_assignments (scope_kind, field_id, advocate_staff_member_id, action, reason_code, effective_at)
values ('field', :'field', tests.staff_member_id(:'adv_2'), 'assign', 'rule_change', now());
select is((select advocate_staff_member_id from support.advocate_current where scope_key = 'p:' || :'prc_1'),
          tests.staff_member_id(:'adv_1'), 'support.advocate_current.projected_in_the_same_transaction');
select throws_ok($$ insert into support.advocate_assignments (scope_kind, advocate_staff_member_id, action, reason_code, effective_at)
                    values ('practitioner', gen_random_uuid(), 'assign', 'new_case', now()) $$,
                 '23514', null, 'support.advocate_assignments.scope_matches_ids');

-- app.is_advocate_for (35 R-086): only the practitioner-scope advocate, only with advocacy:read.
select tests.act_as_staff(:'adv_1');
select ok(app.is_advocate_for(:'prc_1'), 'support.advocate_is_excluded_from_deciding: is_advocate_for names the assigned Advocate (18 exclusion input)');
select ok(not app.is_advocate_for(:'prc_2'), 'support.advocate_is_excluded_from_deciding: not for other practitioners');
select tests.act_as_staff(:'adv_2');
select ok(not app.is_advocate_for(:'prc_1'), 'support.advocate_assignments.field_rules_grant_no_access (24 §4.8)');
select tests.act_as_staff(:'agent');
select ok(not app.is_advocate_for(:'prc_1'), 'support.advocate_assignments.only_advocates');
select is(tests.visible_count('support.advocate_assignments'), 0, 'support.rls.advocate_assignments_staff_without_advocacy_read_denied');
select tests.act_as_practitioner(:'prc_1');
select ok(not app.is_advocate_for(:'prc_1'), 'support.advocate_assignments.not_for_practitioners');
select is(tests.visible_count('support.advocate_assignments'), 0, 'support.rls.advocate_assignments_practitioner_denied');
select tests.act_as_staff(:'adv_2');
select is(tests.visible_count('support.advocate_assignments'), 2, 'support.rls.advocate_assignments_advocacy_read');
select tests.reset_actor();

-- Ending is a new row (CLAUDE.md rule 2), and the projection follows.
insert into support.advocate_assignments (scope_kind, practitioner_id, advocate_staff_member_id, action, reason_code, effective_at)
values ('practitioner', :'prc_1', tests.staff_member_id(:'adv_1'), 'end', 'advocate_left', now());
select is((select count(*)::int from support.advocate_current where scope_key = 'p:' || :'prc_1'), 0, 'support.reassign_orphaned_advocates: an end row clears the projection');
select tests.act_as_staff(:'adv_1');
select ok(not app.is_advocate_for(:'prc_1'), 'support.advocate_is_excluded_from_deciding: access ends with the assignment');
select tests.reset_actor();
select * from tests.assert_append_only('support.advocate_assignments');

select * from finish();
rollback;
