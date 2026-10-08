-- iam.lab_invitations (10 §2.2, §6.2): tenant read with org:configure; the token hash is never readable by
-- request roles; cross-tenant denial.
begin;
select plan(8);

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.act_as_writer('iam');
insert into iam.lab_memberships (lab_org_id, role_id, project_scope, status)
values (:'lab_a', (select id from iam.roles where code = 'lab_guest'), 'selected', 'invited') returning id as m_id \gset
insert into iam.lab_invitations (lab_org_id, membership_id, email_normalised, email_sha256, kind, token_sha256, status, expires_at, last_sent_at)
values (:'lab_a', :'m_id', 'canary-guest@example.test', repeat('1', 64), 'guest', repeat('2', 64), 'pending', now() + interval '7 days', now());
select throws_ok(format($$ insert into iam.lab_invitations (lab_org_id, membership_id, email_sha256, kind, token_sha256, status, expires_at, last_sent_at)
                           values (%L, %L, repeat('3', 64), 'guest', repeat('2', 64), 'pending', now(), now()) $$, :'lab_a', :'m_id'),
                 '23505', null, 'iam.lab_invitations.token_unique');
select tests.reset_actor();

select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select is((select count(*)::int from iam.lab_invitations), 1, 'iam.rls.lab_invitations_tenant_reads');
select throws_ok($$ select token_sha256 from iam.lab_invitations $$, '42501', null, 'iam.rls.lab_invitations_token_hash_withheld');
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_project_manager'), :'lab_a');
select is((select count(*)::int from iam.lab_invitations), 0, 'iam.rls.lab_invitations_tenant_without_org_configure_denied');
select tests.reset_actor();

select * from tests.assert_cross_tenant_denied('iam.lab_invitations', :'lab_a', :'lab_b',
  format($$insert into iam.lab_invitations (lab_org_id, membership_id, email_sha256, kind, token_sha256, status, expires_at, last_sent_at)
           values (%L, %L, repeat('4', 64), 'guest', repeat('5', 64), 'pending', now(), now())$$, :'lab_a', :'m_id'));

select * from finish();
rollback;
