-- iam.tenant_staff_access_rows (10 §5.2 ListStaffWithTenantAccess; D-82, C16).
--
-- The control: a lab member reading L-21 must see the staff grants that cover their tenant. Through RLS the
-- read is empty — those are our staff records — and L-21 renders an empty read as "No Pantheons AI staff
-- currently hold access to your data", which would be the opposite of the truth on the page we offer as
-- proof of C16. These tests fix the scope: this tenant's grants, no other tenant's, and nothing revoked.
begin;
select plan(6);

set local role postgres;

select tests.make_tenant('staff-access-a') as lab_a \gset
select tests.make_tenant('staff-access-b') as lab_b \gset
select tests.lab_admin(:'lab_a') as admin_a \gset

-- Three staff: one listed on tenant A, one listed on tenant B only, one revoked on A.
select tests.make_staff(array['support_agent'], array[:'lab_a']::uuid[]) as stf_a \gset
select tests.make_staff(array['support_agent'], array[:'lab_b']::uuid[]) as stf_b \gset
select tests.make_staff(array['support_agent'], array[:'lab_a']::uuid[]) as stf_gone \gset

insert into iam.access_grant_revocations (access_grant_id, kind, reason_code, decision_record_id)
select g.id, 'offboarding', 'offboarding', gen_random_uuid()
  from iam.access_grants g
 where g.staff_member_id = tests.staff_member_id(:'stf_gone');

-- The display names are read here, as postgres: iam.staff_members is hidden from a lab member by RLS, so a
-- subquery against it after the actor switch would return null and the assertion would pass for the wrong
-- reason.
select display_name from iam.staff_members where user_id = :'stf_a' \gset name_a_
select display_name from iam.staff_members where user_id = :'stf_b' \gset name_b_
select display_name from iam.staff_members where user_id = :'stf_gone' \gset name_gone_

-- 1. The tenant's own grant is returned.
select is(
  (select count(*) from iam.tenant_staff_access_rows(:'lab_a') where display_name = :'name_a_display_name'),
  1::bigint,
  'a live grant listing this tenant is returned');

-- 2. Another tenant's grant is not.
select is(
  (select count(*) from iam.tenant_staff_access_rows(:'lab_a') where display_name = :'name_b_display_name'),
  0::bigint,
  'a grant listed on another tenant only is not returned');

-- 3. A revoked grant is not, however recently it was revoked.
select is(
  (select count(*) from iam.tenant_staff_access_rows(:'lab_a') where display_name = :'name_gone_display_name'),
  0::bigint,
  'a revoked grant is not returned');

-- 4. Null tenant returns nothing rather than everything.
select is((select count(*) from iam.tenant_staff_access_rows(null)), 0::bigint, 'a null tenant returns no rows');

-- 5 and 6. The point of the definer: the lab admin cannot read the grant through RLS, and still gets the row.
select tests.act_as_lab(:'admin_a', :'lab_a');
select is((select count(*) from iam.access_grants), 0::bigint,
  'a lab admin cannot read iam.access_grants through RLS');
select is(
  (select count(*) from iam.tenant_staff_access_rows(:'lab_a') where display_name = :'name_a_display_name'),
  1::bigint,
  'the lab admin is nevertheless told, by name, which of our staff can reach their data (D-82)');

select * from finish();
rollback;
