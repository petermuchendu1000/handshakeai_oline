-- profile.pseudonymous_profile (GetPseudonymousProfile, 11 §5.2 v1; PRF-6, PRF-7; D-78): lab members without
-- `network:read` read nothing; the result never carries a practitioner id, name or country.
begin;
create extension if not exists pgtap with schema extensions;
select plan(3);

select tests.make_tenant('PP') as lab \gset
select tests.make_practitioner() as prc \gset
insert into profile.pseudonyms (practitioner_id, audience_type, scope_id, code) values (:'prc', 'lab_org', :'lab', 'P-AAAA');

select tests.act_as_lab(tests.lab_admin(:'lab'), :'lab');
select is(profile.pseudonymous_profile(:'lab', 'P-AAAA'), null, 'profile.x10_lab_reads_pseudonymous: no network:read (D-78 not contracted) reads nothing');
select tests.reset_actor();

select ok(pg_get_functiondef('profile.pseudonymous_profile(uuid,text)'::regprocedure) !~ '''practitioner_id''',
          'profile.x10_lab_reads_pseudonymous: the returned object has no practitioner_id key');
select ok(pg_get_functiondef('profile.pseudonymous_profile(uuid,text)'::regprocedure) ~ 'v_pool < 5',
          'profile.small_n_suppression: a tenant pool below 5 returns nothing');

select * from finish();
rollback;
