-- iam.access_review_items (10 §2.2): reviewer and approver visibility; one item per grant per review.
begin;
select plan(5);

select tests.make_staff(array['qa_lead']) as stf_reviewer \gset
select tests.make_staff(array['security_admin']) as stf_sec \gset
select tests.make_staff(array['support_agent']) as stf_other \gset

select tests.act_as_writer('iam');
insert into iam.access_reviews (period_label, opened_at, due_at, status) values ('2027-Q1', now(), now() + interval '14 days', 'open');
insert into iam.access_review_items (access_review_id, access_grant_id, reviewer_staff_member_id, outcome)
select (select id from iam.access_reviews where period_label = '2027-Q1'), g.id, tests.staff_member_id(:'stf_reviewer'), 'pending'
  from iam.access_grants g where g.staff_member_id = tests.staff_member_id(:'stf_other');
select throws_ok($$ insert into iam.access_review_items (access_review_id, access_grant_id, reviewer_staff_member_id, outcome)
                    select access_review_id, access_grant_id, reviewer_staff_member_id, 'pending' from iam.access_review_items limit 1 $$,
                 '23505', null, 'iam.access_review_items.one_item_per_grant');
select tests.reset_actor();

select tests.act_as_staff(:'stf_reviewer');
select is((select count(*)::int from iam.access_review_items), 1, 'iam.rls.access_review_items_reviewer_reads');
select tests.act_as_staff(:'stf_sec');
select is((select count(*)::int from iam.access_review_items), 1, 'iam.rls.access_review_items_approver_reads');
select tests.act_as_staff(:'stf_other');
select is((select count(*)::int from iam.access_review_items), 0, 'iam.rls.access_review_items_grantee_denied');
select tests.act_as_system();
select is((select count(*)::int from iam.access_review_items), 1, 'iam.rls.access_review_items_system_reads');

select * from finish();
rollback;
