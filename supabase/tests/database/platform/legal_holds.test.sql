-- platform.legal_holds (26 §2.2, §3.6; 35 R-122) and platform.legal_hold_blocks_deletion (PLT-17): a hold wins
-- over every erasure path; held erasures leave a `held` receipt and a deferral.
begin;
select plan(12);

select tests.make_tenant('A') as lab_a \gset
select tests.make_practitioner() as prc_1 \gset
select tests.make_staff(array['legal_approver']) as stf_legal \gset
select tests.make_staff(array['support_agent']) as stf_support \gset
select tests.make_file('practitioner', null, :'prc_1') as fil_1 \gset
select tests.make_file('practitioner', null, :'prc_1') as fil_2 \gset

select tests.act_as_writer('platform');
insert into platform.legal_holds (scope_type, scope_id, reason_code, reference, status, placed_by_staff_member_id, placed_at)
values ('practitioner', :'prc_1', 'litigation', 'MATTER-0001', 'active', tests.staff_member_id(:'stf_legal'), now());
select throws_ok($$ insert into platform.legal_holds (scope_type, reason_code, reference, status, placed_by_staff_member_id, placed_at)
                    values ('object', 'litigation', 'MATTER-0002', 'active', gen_random_uuid(), now()) $$,
                 '23514', null, 'platform.legal_holds.scope_id_required');
select tests.reset_actor();

select ok(platform.is_under_legal_hold('practitioner', :'prc_1'), 'platform.legal_holds.is_under_legal_hold_practitioner');
select ok(not platform.is_under_legal_hold('lab_org', :'lab_a'), 'platform.legal_holds.other_scope_not_held');

-- RequestFileDeletion defers instead of deleting (35 R-122).
select tests.act_as_writer('work');
select is(platform.request_file_deletion(:'fil_1'), 'deferred', 'platform.legal_hold_blocks_deletion: file deletion deferred');
select tests.reset_actor();
select is((select status from platform.files where id = :'fil_1'), 'available', 'platform.legal_hold_blocks_deletion: file kept');
select is((select count(*)::int from platform.retention_deferrals where :'fil_1'::uuid = any (target_ids)), 1, 'platform.legal_hold_blocks_deletion: deferral recorded');
select is((select d.status from platform.deletion_receipts d join platform.retention_deferrals r on r.held_receipt_id = d.id
            where :'fil_1'::uuid = any (r.target_ids)), 'held', 'platform.legal_hold_blocks_deletion: held receipt without matter reference');

-- After release the same request proceeds.
update platform.legal_holds set status = 'released', released_at = now(), released_by_staff_member_id = tests.staff_member_id(:'stf_legal');
select tests.act_as_writer('work');
select is(platform.request_file_deletion(:'fil_2'), 'deletion_pending', 'platform.legal_holds.released_hold_allows_deletion');
select tests.reset_actor();

select tests.act_as_staff(:'stf_legal');
select is((select count(*)::int from platform.legal_holds), 1, 'platform.rls.legal_holds_legal_approver_reads');
select tests.act_as_staff(:'stf_support');
select is((select count(*)::int from platform.legal_holds), 0, 'platform.rls.legal_holds_other_staff_denied');
select tests.act_as_practitioner(:'prc_1');
select is((select count(*)::int from platform.legal_holds), 0, 'platform.rls.legal_holds_subject_never_sees_hold');
select tests.act_as_system();
select is((select count(*)::int from platform.legal_holds), 1, 'platform.rls.legal_holds_system_reads');

select * from finish();
rollback;
