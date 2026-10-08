-- iam.access_reviews (10 §2.2): quarterly review headers; visible to approvers and to reviewers with items.
begin;
select plan(5);

select tests.make_staff(array['qa_lead']) as stf_reviewer \gset
select tests.make_staff(array['security_admin']) as stf_sec \gset
select tests.make_staff(array['support_agent']) as stf_other \gset

select tests.act_as_writer('iam');
insert into iam.access_reviews (period_label, opened_at, due_at, status) values ('2026-Q4', now(), now() + interval '14 days', 'open');
select throws_ok($$ insert into iam.access_reviews (period_label, opened_at, due_at, status) values ('2026-Q5', now(), now() + interval '1 day', 'open') $$,
                 '23514', null, 'iam.access_reviews.period_label_format');
insert into iam.access_review_items (access_review_id, access_grant_id, reviewer_staff_member_id, outcome)
select (select id from iam.access_reviews where period_label = '2026-Q4'), g.id, tests.staff_member_id(:'stf_reviewer'), 'pending'
  from iam.access_grants g where g.staff_member_id = tests.staff_member_id(:'stf_other');
select tests.reset_actor();

select tests.act_as_staff(:'stf_sec');
select is((select count(*)::int from iam.access_reviews), 1, 'iam.rls.access_reviews_approver_reads');
select tests.act_as_staff(:'stf_reviewer');
select is((select count(*)::int from iam.access_reviews), 1, 'iam.rls.access_reviews_reviewer_reads');
select tests.act_as_staff(:'stf_other');
select is((select count(*)::int from iam.access_reviews), 0, 'iam.rls.access_reviews_other_staff_denied');
select tests.act_as_anon();
select throws_ok($$ select * from iam.access_reviews $$, '42501', null, 'iam.rls.access_reviews_anon_denied');

select * from finish();
rollback;
