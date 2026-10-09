-- labs.sow_comments (13 §2.2): only the resolution columns change; tenant reads with sow:read; cross-tenant denial.
begin;
\ir _fixtures.psql
select plan(9);

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.labs_org(:'lab_a');
select tests.labs_org(:'lab_b');
select tests.labs_project(:'lab_a') as prj \gset
select tests.labs_sow_draft(:'lab_a', :'prj') as ver \gset
insert into labs.sow_comments (lab_org_id, sow_version_id, clause_key, author_user_id, author_actor_kind, body)
values (:'lab_a', :'ver', 'ending-early', gen_random_uuid(), 'lab_member', 'Please clarify the notice.') returning id as cmt \gset

select throws_like(format($$ update labs.sow_comments set body = 'changed' where id = %L $$, :'cmt'), '%LABS.COMMENT_IMMUTABLE%',
                   'labs.sow_comments_only_resolution_mutable');
select lives_ok(format($$ update labs.sow_comments set resolved_at = now(), resolved_by = gen_random_uuid() where id = %L $$, :'cmt'),
                'labs.sow_comments_resolution_mutable');
select throws_like(format($$ delete from labs.sow_comments where id = %L $$, :'cmt'), '%LABS.COMMENT_IMMUTABLE%', 'labs.sow_comments_never_deleted');
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_finance'), :'lab_a');
select is(tests.visible_count('labs.sow_comments'), 1, 'labs.rls.sow_comments_tenant_reads');
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_researcher'), :'lab_a');
select is(tests.visible_count('labs.sow_comments'), 0, 'labs.rls.sow_comments_tenant_without_sow_read_denied');
select tests.reset_actor();
select tests.assert_cross_tenant_denied('labs.sow_comments', :'lab_a', :'lab_b');

select * from finish();
rollback;
