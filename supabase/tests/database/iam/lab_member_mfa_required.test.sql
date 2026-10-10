-- iam.lab_member_mfa_required (10 §4.2 item 3, 35 R-080; GetActorContext).
--
-- The control: the answer must match what `app.has_lab_permission` actually enforces. If the helper says
-- "nudged" where the permission check demands aal2, the member is refused by RLS on every query and is never
-- asked to enrol — which is how the defect presented: nine pages saying "we could not load this".
begin;
select plan(5);

set local role postgres;

select tests.make_tenant('mfa-required') as lab \gset
select tests.lab_admin(:'lab') as admin \gset
select tests.lab_member(:'lab', 'lab_finance') as finance \gset

-- 1. A role with requires_mfa (lab_admin) requires it.
select ok(iam.lab_member_mfa_required(:'lab', :'admin'), 'a role with requires_mfa requires two-step sign-in');

-- 2. A role without it (lab_finance is nudged, not required — 10 §2.2) does not, while the org policy is off.
update iam.lab_access_policies set mfa_required_all = false where lab_org_id = :'lab';
select ok(not iam.lab_member_mfa_required(:'lab', :'finance'), 'a role without requires_mfa does not, by itself');

-- 3. The organisation policy widens it to everyone, which is what `app.has_lab_permission` also honours.
update iam.lab_access_policies set mfa_required_all = true where lab_org_id = :'lab';
select ok(iam.lab_member_mfa_required(:'lab', :'finance'), 'the organisation policy widens the requirement to every role');

-- 4. Someone who is not a member of that tenant gets false rather than an error or another tenant's answer.
select ok(not iam.lab_member_mfa_required(gen_random_uuid(), :'finance'), 'a non-member of the tenant reads false');

-- 5. The helper and the permission check agree: at aal1 the admin holds no org:configure, and the helper says
--    two-step is required — the pairing the browser needs in order to ask the person to enrol.
select tests.act_as_lab(:'admin', :'lab', 'aal1');
select ok(
  not app.has_lab_permission(:'lab', 'org:configure') and iam.lab_member_mfa_required(:'lab', :'admin'),
  'at aal1 the permission is refused and the helper says why');

select * from finish();
rollback;
