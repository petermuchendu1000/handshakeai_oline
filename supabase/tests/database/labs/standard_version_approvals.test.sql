-- labs.standard_version_approvals (13 §2.2, D-44): labs.c3_approval_invalidated_by_content_change (L4), append-only,
-- cross-tenant denial.
begin;
\ir _fixtures.psql
select plan(12);

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.labs_world(:'lab_a') as w \gset
select (:'w'::jsonb ->> 'version') as v1 \gset

select throws_like(format($$ insert into labs.standard_version_approvals (lab_org_id, standard_version_id, approver_user_id, approver_side,
                               approver_role, decision, content_sha256) values (%L, %L, gen_random_uuid(), 'lab', 'lab_admin', 'approved', repeat('a', 64)) $$,
                          :'lab_a', :'v1'),
                   '%LABS.APPROVAL_HASH_STALE%', 'labs.c3_approval_invalidated_by_content_change (draft cannot be approved)');
select tests.labs_submit_version(:'v1') as hash1 \gset
insert into labs.standard_version_approvals (lab_org_id, standard_version_id, approver_user_id, approver_side, approver_role, decision, content_sha256)
values (:'lab_a', :'v1', gen_random_uuid(), 'lab', 'lab_admin', 'approved', :'hash1');
select throws_like(format($$ insert into labs.standard_version_approvals (lab_org_id, standard_version_id, approver_user_id, approver_side,
                               approver_role, decision, content_sha256) values (%L, %L, gen_random_uuid(), 'lab', 'qa_lead', 'approved', %L) $$,
                          :'lab_a', :'v1', :'hash1'),
                   '%ck_standard_version_approvals__side_role%', 'labs.standard_version_approvals_side_matches_role');
-- Changes requested: back to draft, edited, resubmitted under a new hash; the old approval no longer counts.
update labs.standard_versions set status = 'draft', content_sha256 = null, submitted_at = null, submitted_by = null where id = :'v1';
update labs.standard_clauses set title = 'Accuracy, revised' where standard_version_id = :'v1';
select tests.labs_submit_version(:'v1') as hash2 \gset
select is((select count(*)::int from labs.standard_version_approvals a join labs.standard_versions v on v.id = a.standard_version_id
            where a.standard_version_id = :'v1' and a.content_sha256 = v.content_sha256), 0,
          'labs.c3_approval_invalidated_by_content_change');
select throws_like(format($$ insert into labs.standard_version_approvals (lab_org_id, standard_version_id, approver_user_id, approver_side,
                               approver_role, decision, content_sha256) values (%L, %L, gen_random_uuid(), 'platform', 'qa_lead', 'approved', %L) $$,
                          :'lab_a', :'v1', :'hash1'),
                   '%LABS.APPROVAL_HASH_STALE%', 'labs.c3_approval_invalidated_by_content_change (stale hash rejected)');
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_finance'), :'lab_a');
select is(tests.visible_count('labs.standard_version_approvals'), 1, 'labs.rls.standard_version_approvals_tenant_reads');
select tests.reset_actor();
select tests.assert_append_only('labs.standard_version_approvals');
select tests.assert_cross_tenant_denied('labs.standard_version_approvals', :'lab_a', :'lab_b');

select * from finish();
rollback;
