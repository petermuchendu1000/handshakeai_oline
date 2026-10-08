-- platform.get_parameter / platform.get_flag_rules (00 §12.3, 26 §4.8): resolved values for every request role,
-- never the catalogue; versions resolve by effective_from.
begin;
select plan(7);

select tests.act_as_anon();
select is((select value from platform.get_parameter('iam.otp_ttl_seconds')), '900'::jsonb,
          'platform.get_parameter.anon_reads_resolved_value');
select is((select count(*)::int from platform.get_parameter('iam.no_such_parameter')), 0,
          'platform.get_parameter.unknown_key_returns_nothing');
select is((select count(*)::int from platform.config_parameters where key = 'iam.otp_ttl_seconds'), 0,
          'platform.get_parameter.catalogue_still_hidden_from_anon');
select tests.act_as_writer('iam');
select is((select value from platform.get_parameter('iam.otp_requests_per_email_per_10min')), '5'::jsonb,
          'platform.get_parameter.writer_reads_iam_seed');
select tests.reset_actor();

-- A future version is not effective yet; a past instant resolves the old version.
insert into platform.config_parameter_versions (parameter_id, version_no, value, effective_from, reason, set_by_user_id)
select id, 99, '1200'::jsonb, now() + interval '1 day', 'pgTAP future version', '00000000-0000-0000-0000-000000000000'
  from platform.config_parameters where key = 'iam.otp_ttl_seconds';
select is((select value from platform.get_parameter('iam.otp_ttl_seconds')), '900'::jsonb,
          'platform.get_parameter.future_version_not_effective');
select is((select value from platform.get_parameter('iam.otp_ttl_seconds', now() + interval '2 days')), '1200'::jsonb,
          'platform.get_parameter.resolves_at_instant');

select tests.act_as_anon();
select is((select count(*)::int from platform.get_flag_rules(array['iam.no_such_flag'])), 0,
          'platform.get_flag_rules.unknown_flag_returns_nothing');

select * from finish();
rollback;
