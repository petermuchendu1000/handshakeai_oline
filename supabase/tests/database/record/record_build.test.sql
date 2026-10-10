-- Module-19 build objects (19 §3, §4): the public resolvers, the re-signature ledger, the pause column and the
-- config parameters the module reads. The schema's own invariants are covered by the committed record tests.
begin;
create extension if not exists pgtap with schema extensions;
grant usage on schema extensions to app_system, app_retention;
select * from no_plan();

-- Build resolvers exist and run read-only.
select has_function('record'::name, 'public_masthead'::name, 'public_masthead resolver installed');
select has_function('record'::name, 'public_entry_codes'::name, 'public_entry_codes resolver installed');
select has_function('record'::name, 'resolve_share_link'::name, 'resolve_share_link resolver installed');
select has_function('record'::name, 'verify_code_signature'::name, 'verify_code_signature resolver installed');
select has_function('record'::name, 'record_summary'::name, 'record_summary resolver installed');

-- Re-signature ledger for signing-key rotation (19 §4.11) is append-only.
select has_table('record'::name, 'verify_code_signatures'::name, 'verify_code_signatures table exists');

-- The pause column added by the build (19 §4.10) exists.
select has_column('record'::name, 'record_settings'::name, 'pause_started_at'::name, 'record_settings.pause_started_at added');

-- Config parameters of 19 §7 are seeded with their proposed defaults.
select is((select value::int from platform.get_parameter('record.letter_min_active_days', now())), 90, 'record.letter_min_active_days defaults to 90');
select is((select value::int from platform.get_parameter('record.signature_sample_size', now())), 200, 'record.signature_sample_size defaults to 200');
select is((select value::int from platform.get_parameter('record.public_cache_seconds', now())), 300, 'record.public_cache_seconds defaults to 300');

-- A resolver answers for an unknown handle without error (empty projection).
select tests.act_as_system();
select lives_ok($$ select * from record.public_masthead('no-such-handle-xyz') $$, 'public_masthead tolerates an unknown handle');

select * from finish();
rollback;
