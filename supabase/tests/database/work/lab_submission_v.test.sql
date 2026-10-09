-- The lab-scoped definer view work.lab_submission_v (00 §6 "Lab-scoped definer view", 30 §4.4 item 8, 15 §6.2 and Q-C9) and the
-- reporting views of 15 (34 §6.3). Test IDs: work.lab_submission_v_denies_other_tenants (condition 5: another tenant and the same
-- tenant without content:read read zero rows), work.c20_lab_views_no_time (no practitioner_id, per-person time or pii:direct column),
-- and the four other conditions of the exception (owner, grants, predicate, allowlist).
begin;
create extension if not exists pgtap with schema extensions;
select plan(21);

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.make_practitioner() as prc \gset
select tests.make_practitioner() as prc2 \gset
select tests.wrk_type_version('pairwise') as btv \gset
select tests.wrk_config(:'lab_a', :'btv') as bcv \gset
select tests.wrk_config(:'lab_b', :'btv') as bcv_b \gset
select tests.wrk_brief(tests.wrk_item(:'bcv'), :'prc') as brf \gset
select tests.wrk_brief(tests.wrk_item(:'bcv_b'), :'prc2') as brf_b \gset
select tests.wrk_open(:'brf') as wss \gset
select tests.wrk_submit(:'brf', :'wss') as sub \gset
select tests.wrk_open(:'brf_b', '0192f2a0-0000-7000-8000-0000000000bb') as wss_b \gset
select tests.wrk_submit(:'brf_b', :'wss_b') as sub_b \gset

-- Condition 5: denial for another tenant and for the same tenant without content:read.
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_researcher'), :'lab_a');
select is((select count(*)::int from work.lab_submission_v), 1, 'work.lab_submission_v: a member with content:read reads the tenant''s submissions');
select ok((select brief_ref ~ '^BR-' from work.lab_submission_v), 'work.lab_submission_v: rows carry the brief reference, not the practitioner');
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_finance'), :'lab_a');
select is((select count(*)::int from work.lab_submission_v), 0, 'work.lab_submission_v_denies_other_tenants: same tenant without content:read reads nothing');
select tests.act_as_lab(tests.lab_admin(:'lab_b'), :'lab_b');
select is((select count(*)::int from work.lab_submission_v where lab_org_id = :'lab_a'), 0,
          'work.lab_submission_v_denies_other_tenants: another tenant reads nothing of this tenant');
select is((select count(*)::int from work.lab_submission_v), 1, 'work.lab_submission_v_denies_other_tenants: it reads only its own');
select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a', 'aal1');
select is((select count(*)::int from work.lab_submission_v), 0, 'work.lab_submission_v_denies_other_tenants: content:read needs MFA (35 R-080)');
select tests.act_as_practitioner(:'prc');
select is((select count(*)::int from work.lab_submission_v), 0, 'work.lab_submission_v: practitioner sessions read nothing through it');
select tests.act_as_anon();
select throws_ok($$ select * from work.lab_submission_v $$, '42501', null, 'work.lab_submission_v: anon has no grant (condition 3)');
select tests.act_as_system();
select throws_ok($$ select * from work.lab_submission_v $$, '42501', null, 'work.lab_submission_v: granted to authenticated only (condition 3)');
select tests.reset_actor();

-- Contract: no practitioner identifier, no per-person time, no direct personal data (X10, D-07, C20).
select is_empty($$ select a.attname from pg_attribute a
                    where a.attrelid = 'work.lab_submission_v'::regclass and a.attnum > 0 and not a.attisdropped
                      and (a.attname in ('practitioner_id','user_id','email','professional_name') or a.attname like '%\_seconds'
                           or a.attname like '%\_at' and a.attname not in ('submitted_at')) $$,
                'work.c20_lab_views_no_time: no practitioner_id, per-person time or personal column');
select columns_are('work', 'lab_submission_v', array['submission_id','lab_org_id','item_id','brief_ref','revision_no','submitted_at',
                   'standard_version_id','clause_citation_ids','attested','pseudonym'], 'work.c20_lab_views_no_time: the read-model columns');

-- Conditions 1, 2, 4: predicate inside, dedicated non-login owner owning nothing else, allowlisted as the only definer view.
select is((select pg_get_userbyid(c.relowner) from pg_class c where c.oid = 'work.lab_submission_v'::regclass), 'work_lab_reader',
          'work.lab_submission_v: owned by work_lab_reader (condition 2)');
select ok((select not rolcanlogin and not rolbypassrls and not rolsuper from pg_roles where rolname = 'work_lab_reader'),
          'work.lab_submission_v: the owner is a non-login role without RLS bypass');
select is((select count(*)::int from pg_class c where c.relowner = 'work_lab_reader'::regrole), 1,
          'work.lab_submission_v: work_lab_reader owns nothing else');
select ok(pg_get_viewdef('work.lab_submission_v'::regclass) ~ 'has_lab_permission\(s\.lab_org_id, ''content:read''',
          'work.lab_submission_v: explicit lab-scoping predicate inside the view (condition 1)');
select ok((select c.reloptions @> array['security_barrier=true','security_invoker=false'] from pg_class c where c.oid = 'work.lab_submission_v'::regclass),
          'work.lab_submission_v: security_barrier, definer (the documented exception)');
select is_empty($$ select c.oid::regclass::text from pg_class c
                    where c.relnamespace = 'work'::regnamespace and c.relkind = 'v' and c.oid <> 'work.lab_submission_v'::regclass
                      and not (c.reloptions @> array['security_invoker=true'] and c.reloptions @> array['security_barrier=true']) $$,
                'work.lab_submission_v: every other work view is security_invoker and security_barrier (condition 4)');
select is_empty($$ select c.relname from pg_class c where c.relnamespace = 'work'::regnamespace and c.relkind = 'v' and c.relname like 'rv\_%'
                      and (has_table_privilege('authenticated', c.oid, 'select') or not has_table_privilege('app_system', c.oid, 'select')) $$,
                'work.rv_views: reporting views are granted to app_system only');
select columns_are('work', 'rv_work_sessions', array['work_session_id','practitioner_id','subject_type','review_kind','engagement_id','lab_org_id',
                   'purpose','logged_seconds','added_seconds','outage_credit_seconds','estimate_min_seconds','estimate_max_seconds','close_reason',
                   'opened_at','closed_at'], 'work.rv_work_sessions: catalogue columns (34 §6.3)');
select columns_are('work', 'rv_brief_reservations', array['brief_id','practitioner_id','engagement_id','lab_org_id','purpose','reserved_at',
                   'first_opened_at','returned_at','return_cause','status'], 'work.rv_brief_reservations: catalogue columns (34 §6.3)');
select tests.act_as_system();
select is((select count(*)::int from work.rv_work_sessions where close_reason = 'submitted'), 2, 'work.rv_work_sessions: system reads closed sessions');
select tests.reset_actor();

select * from finish();
rollback;
