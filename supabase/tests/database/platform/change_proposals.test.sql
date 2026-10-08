-- platform.change_proposals (26 §2.2, §3.12; PLT-7): approver differs from proposer; one pending per target.
begin;
select plan(6);

select tests.make_staff(array['security_admin']) as stf_sec \gset
select tests.make_practitioner() as prc_1 \gset
select tests.act_as_writer('platform');
insert into platform.change_proposals (target_kind, target_key, proposed_change, reason, status, proposed_by_user_id, proposed_at, expires_at)
values ('schedule', 'pay.close_cycle', '{"is_enabled": false}', 'Planned migration window', 'pending', :'stf_sec', now(), now() + interval '72 hours')
returning id as cpr \gset
select throws_ok($$ insert into platform.change_proposals (target_kind, target_key, proposed_change, reason, status, proposed_by_user_id, proposed_at, expires_at)
                    values ('schedule', 'pay.close_cycle', '{}', 'Second proposal', 'pending', gen_random_uuid(), now(), now() + interval '1 hour') $$,
                 '23505', null, 'platform.change_proposals.one_pending_per_target');
select throws_ok(format($$ update platform.change_proposals set status = 'approved', approved_by_user_id = %L, decided_at = now() where id = %L $$, :'stf_sec', :'cpr'),
                 '23514', null, 'platform.critical_schedule_disable_requires_two_people: proposer cannot approve');
select lives_ok(format($$ update platform.change_proposals set status = 'approved', approved_by_user_id = gen_random_uuid(), decided_at = now() where id = %L $$, :'cpr'),
                'platform.change_proposals.second_person_approves');
select tests.act_as_staff(:'stf_sec');
select is((select count(*)::int from platform.change_proposals), 1, 'platform.rls.change_proposals_staff_reads');
select tests.act_as_practitioner(:'prc_1');
select is((select count(*)::int from platform.change_proposals), 0, 'platform.rls.change_proposals_practitioner_denied');
select tests.act_as_system();
select is((select count(*)::int from platform.change_proposals), 1, 'platform.rls.change_proposals_system_reads');

select * from finish();
rollback;
