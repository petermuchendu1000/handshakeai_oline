-- labs.standard_clause_comments (13 §2.2): only resolution columns change; content readers only; cross-tenant denial.
begin;
\ir _fixtures.psql
select plan(9);

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.labs_world(:'lab_a') as w \gset
select (:'w'::jsonb ->> 'standard') as stn, (:'w'::jsonb ->> 'version') as v1 \gset
insert into labs.standard_clause_comments (lab_org_id, standard_id, standard_version_id, clause_key, kind, author_actor_kind, body)
values (:'lab_a', :'stn', :'v1', 'criterion-1', 'clarification_request', 'system', 'Referees disagree on clause 1.') returning id as cmt \gset

select throws_like($$ insert into labs.standard_clause_comments (lab_org_id, standard_id, standard_version_id, kind, author_actor_kind, body)
                      select lab_org_id, standard_id, standard_version_id, 'comment', 'staff', 'x' from labs.standard_clause_comments limit 1 $$,
                   '%ck_standard_clause_comments__author%', 'labs.standard_clause_comments_human_author_named');
select throws_like(format($$ update labs.standard_clause_comments set body = 'changed' where id = %L $$, :'cmt'), '%LABS.COMMENT_IMMUTABLE%',
                   'labs.standard_clause_comments_only_resolution_mutable');
select lives_ok(format($$ update labs.standard_clause_comments set resolved_at = now(), resolved_by = gen_random_uuid() where id = %L $$, :'cmt'),
                'labs.standard_clause_comments_resolution_mutable');
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_researcher'), :'lab_a');
select is(tests.visible_count('labs.standard_clause_comments'), 1, 'labs.rls.standard_clause_comments_tenant_content_reads');
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_signer'), :'lab_a');
select is(tests.visible_count('labs.standard_clause_comments'), 0, 'labs.rls.standard_clause_comments_tenant_without_standards_read_denied');
select tests.reset_actor();
select tests.assert_cross_tenant_denied('labs.standard_clause_comments', :'lab_a', :'lab_b');

select * from finish();
rollback;
