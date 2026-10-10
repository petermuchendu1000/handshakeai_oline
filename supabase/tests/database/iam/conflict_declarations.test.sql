-- iam.conflict_declarations (10 §2.2, §6.2): append-only, owner reads own, staff with staff_access:read read all,
-- other users read nothing, and a staff session below aal2 reads nothing (I-10-05).
-- Source of iam.ListDeclaredConflicts (35 R-085).
begin;
select plan(8);

select tests.make_practitioner() as prc_1 \gset
select tests.make_practitioner() as prc_2 \gset
select tests.practitioner_user(:'prc_1') as usr_1 \gset
select tests.practitioner_user(:'prc_2') as usr_2 \gset
select tests.make_staff(array['security_admin']) as usr_stf \gset

select tests.act_as_writer('iam');
insert into iam.conflict_declarations (id, user_id, subject_type, subject_id, kind, note, recorded_by)
values ('0192f2a0-0000-7000-8000-00000000c001', :'usr_1', 'practitioner', :'prc_2', 'personal', 'Known personally.', :'usr_1'),
       ('0192f2a0-0000-7000-8000-00000000c002', :'usr_2', 'user', :'usr_1', 'employment', null, :'usr_2');

-- I-10-04 shape: a declaration is never updated or deleted; ending one is a new row.
select tests.reset_actor();
select * from tests.assert_append_only('iam.conflict_declarations');

select tests.act_as_practitioner(:'prc_1');
select is((select count(*)::int from iam.conflict_declarations), 1, 'iam.rls.conflict_declarations_owner_reads_own');
select is((select user_id from iam.conflict_declarations), :'usr_1'::uuid, 'iam.rls.conflict_declarations_owner_row_is_theirs');

select tests.act_as_staff(:'usr_stf');
select is((select count(*)::int from iam.conflict_declarations), 2, 'iam.rls.conflict_declarations_staff_access_read_sees_all');

select tests.act_as_staff(:'usr_stf', 'aal1');
select is((select count(*)::int from iam.conflict_declarations), 0, 'iam.staff_rls_requires_aal2.conflict_declarations');

select tests.act_as_system();
select is((select count(*)::int from iam.conflict_declarations), 2, 'iam.rls.conflict_declarations_system_reads_all');

select * from finish();
rollback;
