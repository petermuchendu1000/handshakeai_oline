-- Module-20 build objects (20 §4.1, §4.2, §5.1): the MVP metric functions and their input companions, the hash
-- helper (LED-3), the public definition resolver (X11), the artefact re-signature ledger (ResignArtifacts, RB-14),
-- the two-person pending-approval ledger, and the operational parameters of 20 §2.4.
begin;
create extension if not exists pgtap with schema extensions;
grant usage on schema extensions to app_system, app_retention;
select * from no_plan();

-- Metric functions are installed as `ledger.fn_<key>_v<N>(text,date,date,timestamptz)` with an `_inputs` companion.
select has_function('ledger'::name, 'fn_lg_app_sla_v1'::name, 'LG-APP-SLA v1 function installed');
select has_function('ledger'::name, 'fn_lg_app_sla_v1_inputs'::name, 'LG-APP-SLA inputs companion installed');
select has_function('ledger'::name, 'fn_lg_chal_sla_v1'::name, 'LG-CHAL-SLA v1 installed');
select has_function('ledger'::name, 'fn_lg_hold_aged_v1'::name, 'LG-HOLD-AGED v1 installed');
select has_function('ledger'::name, 'fn_lg_levels_v1'::name, 'LG-LEVELS v1 installed');

-- LED-3: function_sha256 returns a 64-hex digest for an installed function, null for an absent one.
select matches(ledger.function_sha256('ledger.fn_lg_app_sla_v1'), '^[0-9a-f]{64}$', 'function_sha256 is a sha256 hex digest');
select is(ledger.function_sha256('ledger.fn_lg_missing_v9'), null, 'function_sha256 is null for an absent function');
select is(ledger.function_sha256('record.public_masthead'), null, 'function_sha256 rejects a non-metric function name');

-- Each metric function returns the ledger.metric_result shape and runs read-only over its reporting views.
select lives_ok($$ select * from ledger.fn_lg_app_sla_v1('quarter', '2026-07-01', '2026-09-30', now()) $$, 'LG-APP-SLA computes over vetting.rv_applications');
select lives_ok($$ select * from ledger.fn_lg_levels_v1('quarter', '2026-07-01', '2026-09-30', now()) $$, 'LG-LEVELS computes over record.rv_levels');

-- The parameters of 20 §2.4 are seeded as config parameters with a v1 value.
select is((select value::int from platform.get_parameter('ledger.project_min_n', now())), 5, 'ledger.project_min_n defaults to 5');
select is((select value::int from platform.get_parameter('ledger.dominance_max_share_bps', now())), 5000, 'ledger.dominance_max_share_bps defaults to 5000');
select is((select value #>> '{}' from platform.get_parameter('ledger.reporting_currency', now())), 'USD', 'ledger.reporting_currency defaults to USD');

-- artifact_resignatures: append-only, raw rows staff/writer only, published-artifact rows public.
select has_table('ledger'::name, 'artifact_resignatures'::name, 'artifact_resignatures table exists');
select has_table('ledger'::name, 'pending_approvals'::name, 'pending_approvals table exists');
insert into platform.signing_keys (key_ref, purpose, public_key, fingerprint_sha256, status, activated_at, retired_at)
values ('art-2026-01-cnbuildold', 'artifact', 'cnbuildoldAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', encode(sha256('cnbuildold'::bytea), 'hex'), 'compromised', now(), now()),
       ('art-2026-10-cnbuildnew', 'artifact', 'cnbuildnewAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', encode(sha256('cnbuildnew'::bytea), 'hex'), 'active', now(), null);
select tests.act_as_writer('ledger');
insert into ledger.artifact_resignatures (target_kind, target_id, signing_key_ref, replaced_key_ref, sha256, signature)
values ('publication_artifact', gen_random_uuid(), 'art-2026-10-cnbuildnew', 'art-2026-01-cnbuildold', repeat('a', 64), repeat('Z', 48));
select throws_like($$ update ledger.artifact_resignatures set signature = repeat('Y', 48) $$, '%', 'artifact_resignatures is append-only');

select * from finish();
rollback;
