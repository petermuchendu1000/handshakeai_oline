-- iam.session_contexts (10 §2.2, §4.3, §6.2) and the gate tests iam.revoked_session_reads_nothing (I-10-06,
-- 35 R-075) and iam.phone_not_auth_factor (I-10-11, DB part: no phone authentication method can be recorded).
begin;
select plan(16);

select tests.make_practitioner() as prc_1 \gset
select tests.make_practitioner() as prc_2 \gset
select tests.practitioner_user(:'prc_1') as usr_1 \gset
select tests.make_staff(array['support_agent']) as stf_support \gset

select tests.act_as_practitioner(:'prc_1');
select is((select count(*)::int from iam.session_contexts), 1, 'iam.rls.session_contexts_owner_reads_own');
select is((select count(*)::int from profile.practitioners), 1, 'iam.revoked_session_reads_nothing: live session reads its profile');
select tests.act_as_practitioner(:'prc_2');
select is((select count(*)::int from iam.session_contexts where user_id = :'usr_1'), 0, 'iam.rls.session_contexts_other_user_denied');
select tests.act_as_staff(:'stf_support');
select ok((select count(*)::int from iam.session_contexts) >= 3, 'iam.rls.session_contexts_staff_reads');

-- Revocation is immediate: the same JWT claims read nothing once the session context is revoked.
select tests.act_as_practitioner(:'prc_1');
select tests.reset_actor();
update iam.session_contexts set revoked_at = now(), revoked_reason = 'revoked_by_user' where user_id = :'usr_1';
select tests.set_claims(jsonb_build_object('sub', :'usr_1', 'user_id', :'usr_1', 'actor_kind', 'practitioner',
  'practitioner_id', :'prc_1', 'aal', 'aal1',
  'session_id', (select session_id from iam.session_contexts where user_id = :'usr_1' limit 1)));
select set_config('role', 'authenticated', true);
select is(app.actor_kind(), 'anonymous', 'iam.revoked_session_reads_nothing: actor kind becomes anonymous');
select is((select count(*)::int from profile.practitioners), 0, 'iam.revoked_session_reads_nothing: profile');
select is((select count(*)::int from iam.users), 0, 'iam.revoked_session_reads_nothing: account');
select is((select count(*)::int from iam.session_contexts), 0, 'iam.revoked_session_reads_nothing: sessions');
select is((select count(*)::int from iam.contact_points), 0, 'iam.revoked_session_reads_nothing: contact points');

-- Past absolute expiry is treated the same way.
select tests.reset_actor();
update iam.session_contexts set revoked_at = null, revoked_reason = null, absolute_expires_at = now() - interval '1 second'
 where user_id = :'usr_1';
select tests.set_claims(jsonb_build_object('sub', :'usr_1', 'actor_kind', 'practitioner', 'aal', 'aal1',
  'session_id', (select session_id from iam.session_contexts where user_id = :'usr_1' limit 1)));
select set_config('role', 'authenticated', true);
select is((select count(*)::int from profile.practitioners), 0, 'iam.revoked_session_reads_nothing: expired session');
select tests.reset_actor();

-- iam.phone_not_auth_factor (DB part; Supabase phone sign-in and phone MFA are disabled in config.toml).
select tests.act_as_writer('iam');
select throws_ok(format($$ insert into iam.session_contexts (session_id, user_id, actor_kind, host, auth_method, aal, last_seen_at, idle_expires_at, absolute_expires_at)
                           values (gen_random_uuid(), %L, 'practitioner', 'app', 'sms_code', 'aal1', now(), now(), now()) $$, :'usr_1'),
                 '23514', null, 'iam.phone_not_auth_factor: a session cannot be authenticated by phone');
-- The host decides the actor kind (00 §5.1).
select throws_ok(format($$ insert into iam.session_contexts (session_id, user_id, actor_kind, host, auth_method, aal, last_seen_at, idle_expires_at, absolute_expires_at)
                           values (gen_random_uuid(), %L, 'staff', 'app', 'email_code', 'aal2', now(), now(), now()) $$, :'usr_1'),
                 '23514', null, 'iam.session_contexts.host_decides_actor_kind');
select tests.reset_actor();

-- Custom access token hook (10 §2.2): actor kind from the session context, practitioner id from 11.
select is((iam.custom_access_token_hook(jsonb_build_object('user_id', :'usr_1', 'claims',
            jsonb_build_object('sub', :'usr_1', 'session_id', gen_random_uuid())))
          -> 'claims' ->> 'actor_kind'), 'pending', 'iam.custom_access_token_hook.unknown_session_is_pending');
select tests.ensure_session(tests.practitioner_user(:'prc_2'), 'practitioner') as ses_2 \gset
select is((iam.custom_access_token_hook(jsonb_build_object('user_id', tests.practitioner_user(:'prc_2'), 'claims',
            jsonb_build_object('sub', tests.practitioner_user(:'prc_2'), 'session_id', :'ses_2')))
          -> 'claims' ->> 'practitioner_id'), :'prc_2', 'iam.custom_access_token_hook.adds_practitioner_id');
select is((iam.custom_access_token_hook(jsonb_build_object('user_id', tests.practitioner_user(:'prc_2'), 'claims',
            jsonb_build_object('sub', tests.practitioner_user(:'prc_2'), 'session_id', :'ses_2', 'role', 'authenticated')))
          -> 'claims' ->> 'role'), 'authenticated', 'iam.custom_access_token_hook.keeps_standard_claims');
select ok(has_function_privilege('supabase_auth_admin', 'iam.custom_access_token_hook(jsonb)', 'execute')
          and not has_function_privilege('authenticated', 'iam.custom_access_token_hook(jsonb)', 'execute'),
          'iam.custom_access_token_hook.executable_by_auth_only');

select * from finish();
rollback;
