-- module: iam
-- class: expand
-- forward-fix: values change only through new config_parameter_versions rows (SetConfigParameter, 26 §4.8).
--
-- Operational parameters 10 names for sign-in throttles and session policy that the M1 seed did not install
-- (10 §2.2, §4.1 step 1, §4.3 item 3, §4.10; 35 R-084 build defaults; D-12 owns the values). Values marked
-- "decided in build" are not stated by any document; they are the conservative choice recorded in the
-- reference-vertical report and change only by a new parameter version.
do $seed$
declare
  r record;
  v_id uuid;
begin
  for r in
    select * from (values
      ('iam.otp_requests_per_email_per_10min', 'int', null, '5'::jsonb,
       'Sign-in emails one address may request in 10 minutes before the absolute retry time is shown (S-01). Decided in build; D-12 owns the value.'),
      ('iam.otp_requests_per_ip_per_hour', 'int', null, '30'::jsonb,
       'Sign-in emails one network address (keyed hash) may request in one hour (S-01). Decided in build; D-12 owns the value.'),
      ('iam.practitioner_session_idle_hours', 'int', 'hours', '12'::jsonb,
       'Practitioner sessions end after this long without activity (sliding; 35 R-084).'),
      ('iam.practitioner_session_max_days', 'int', 'days', '30'::jsonb,
       'Absolute practitioner session length (35 R-084).'),
      ('iam.ops_session_max_hours', 'int', 'hours', '8'::jsonb,
       'Absolute ops console session length (35 R-084, ADR-0011).'),
      ('iam.session_touch_seconds', 'seconds', 'seconds', '300'::jsonb,
       'Session last_seen_at is written at most this often (10 §4.3 item 3). Decided in build.'),
      ('iam.session_warning_minutes', 'int', 'minutes', '5'::jsonb,
       'Pre-expiry warning before a scheduled session expiry (S-10, 10 §4.10).')
    ) as t(key, value_type, unit, value, description)
  loop
    insert into platform.config_parameters (key, owner_module, value_type, unit, description)
    values (r.key, 'iam', r.value_type, r.unit, r.description)
    on conflict (key) do update set description = excluded.description, unit = excluded.unit
    returning id into v_id;
    insert into platform.config_parameter_versions (parameter_id, version_no, value, effective_from, reason, set_by_user_id)
    values (v_id, 1, r.value, pg_catalog.now(), 'Build default from 10 and 35 R-084',
            '00000000-0000-0000-0000-000000000000')
    on conflict (parameter_id, version_no) do nothing;
  end loop;
end
$seed$;
