-- iam.lab_member_last_active (10 §5.2 ListLabMembers; L-21 "Last active").
--
-- The control that matters: a lab admin reading a colleague's row gets the real timestamp, not the empty
-- read RLS would give them on iam.session_contexts — an empty read renders as "never signed in", which is a
-- lie about a colleague who signs in every day.
begin;
select plan(5);

set local role postgres;

select tests.make_tenant('last-active') as lab \gset
select tests.lab_admin(:'lab') as admin \gset
select tests.lab_member(:'lab', 'lab_engineer') as engineer \gset

-- `tests.make_tenant` creates each member through `tests.make_user`, which does not touch session_contexts,
-- so the engineer below genuinely has no labs session until one is inserted here.
insert into iam.session_contexts (session_id, user_id, actor_kind, host, lab_org_id, auth_method, aal,
                                  last_seen_at, idle_expires_at, absolute_expires_at)
values (gen_random_uuid(), :'admin', 'lab_member', 'labs', :'lab', 'email_link', 'aal1',
        timestamptz '2026-10-01 09:00:00+00', now() + interval '1 day', now() + interval '7 days'),
       (gen_random_uuid(), :'admin', 'lab_member', 'labs', :'lab', 'email_link', 'aal1',
        timestamptz '2026-10-05 11:30:00+00', now() + interval '1 day', now() + interval '7 days');

-- 1. The latest of the member's labs sessions, not the first.
select is(
  iam.lab_member_last_active(:'lab', :'admin'),
  timestamptz '2026-10-05 11:30:00+00',
  'returns the most recent last_seen_at for that member on the labs host');

-- 2. A member who has never signed in reads as null, which L-21 renders as "—", not as a date.
select is(
  iam.lab_member_last_active(:'lab', :'engineer'),
  null::timestamptz,
  'a member with no labs session reads as null');

-- 3. Another tenant's id never borrows this tenant's sessions.
select is(
  iam.lab_member_last_active(gen_random_uuid(), :'admin'),
  null::timestamptz,
  'scoped to one tenant: a different lab org reads as null');

-- 4. The point of the definer: a signed-in lab member who is NOT the session owner still gets the timestamp,
--    where a direct select through RLS returns nothing.
select tests.act_as_lab(:'engineer', :'lab');
select is((select count(*) from iam.session_contexts where user_id = :'admin'), 0::bigint,
  'the colleague cannot read the admin session rows through RLS');
select is(
  iam.lab_member_last_active(:'lab', :'admin'),
  timestamptz '2026-10-05 11:30:00+00',
  'a caller who cannot read the session row through RLS still gets the timestamp');

select * from finish();
rollback;
