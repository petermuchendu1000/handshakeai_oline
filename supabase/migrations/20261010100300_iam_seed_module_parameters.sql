-- module: iam
-- class: expand
-- forward-fix: values change only through new config_parameter_versions rows (SetConfigParameter, 26 §4.8).
--
-- The rest of module 10's operational parameters (10 §2.2, §4.1–§4.9, §5.1, §7). 35 R-080/R-081/R-084 and the
-- 10 §11 answers fix the values that are stated; the others are the conservative choice, recorded here as
-- "decided in build" and owned by D-12, D-14, D-23 and D-52 from now on.
do $seed$
declare
  r record;
  v_id uuid;
begin
  for r in
    select * from (values
      -- Sign-in, OTP and MFA (10 §4.1 items 6–7, §4.2 item 4; 35 R-084)
      ('iam.otp_ttl_seconds', 'seconds', 'seconds', '900'::jsonb,
       'Lifetime of a sign-in link and 6-digit code (10 §4.1 item 6, 35 R-084; D-12 owns the value).'),
      ('iam.otp_max_attempts', 'int', null, '5'::jsonb,
       'Wrong 6-digit codes before the code is invalidated and the user is routed to resend (10 §4.1 item 6).'),
      ('iam.mfa_max_attempts', 'int', null, '10'::jsonb,
       'Wrong two-step codes before the lock (10 §4.2 item 4).'),
      ('iam.mfa_lock_minutes', 'int', 'minutes', '15'::jsonb,
       'How long two-step sign-in is locked after too many wrong codes; shown as an absolute time (10 §4.2 item 4).'),
      ('iam.phone_code_ttl_seconds', 'seconds', 'seconds', '600'::jsonb,
       'Lifetime of a phone verification code (E-09, 10 §2.2 contact_point_challenges). Decided in build; D-52 owns the value.'),
      ('iam.step_up_max_age_seconds', 'seconds', 'seconds', '600'::jsonb,
       'How recent a two-step check must be for a sensitive action; other modules may only ask for less (35 R-081).'),
      ('iam.jwt_ttl_seconds', 'seconds', 'seconds', '600'::jsonb,
       'Access-token lifetime, which bounds the window for Realtime subscriptions (10 §4.3 item 2).'),
      ('iam.unconfirmed_auth_user_ttl_hours', 'int', 'hours', '24'::jsonb,
       'How long an unconfirmed provider account is kept before it is deleted (S-01 "no orphan accounts").'),
      ('iam.session_context_retention_days', 'int', 'days', '90'::jsonb,
       'How long an ended session context is kept (10 §2.2 session_contexts retention).'),
      ('iam.lab_session_max_hours', 'int', 'hours', '12'::jsonb,
       'Default absolute lab session length when the organisation sets no policy (35 R-084).'),
      -- Lab memberships, invitations and guests (10 §2.2, §3.5)
      ('iam.lab_invitation_ttl_days', 'int', 'days', '14'::jsonb,
       'How long an invitation link works before it expires (L-21, S-05). Decided in build.'),
      ('iam.lab_invitation_max_sends', 'int', null, '5'::jsonb,
       'How many times one invitation may be sent before the admin must create a new one (L-21). Decided in build.'),
      ('iam.guest_membership_max_days', 'int', 'days', '30'::jsonb,
       'Longest guest membership an organisation may create when it sets no shorter policy (L-03, L-21). Decided in build.'),
      -- Staff access (10 §4.5 item 1, §2.2)
      ('iam.staff_grant_default_days', 'int', 'days', '90'::jsonb,
       'Default length of a staff access grant (10 §4.5 item 1).'),
      ('iam.staff_grant_max_days', 'int', 'days', '90'::jsonb,
       'Longest staff access grant; there is no permanent access (C16, 10 §4.5 item 1).'),
      ('iam.break_glass_max_hours', 'int', 'hours', '4'::jsonb,
       'Longest break-glass grant before it expires on its own (10 §4.5 item 4). Decided in build: the shortest window that still covers an incident shift; the 24-hour post-hoc review clock is separate.'),
      ('iam.break_glass_roles', 'json', null, '["security_admin","ts_lead","delivery_lead","data_owner"]'::jsonb,
       'Roles that may be taken by break-glass (10 §5.1 InvokeBreakGlass). Decided in build: the roles that answer a live incident.'),
      ('iam.access_request_ttl_days', 'int', 'days', '14'::jsonb,
       'How long a staff access request waits for a decision before it lapses (10 §2.2 access_requests). Decided in build.'),
      ('iam.access_review_window_days', 'int', 'days', '30'::jsonb,
       'How long a quarterly access review stays open before unconfirmed grants lapse (A-29, 10 §2.2).'),
      ('iam.access_history_retention_years', 'int', 'years', '7'::jsonb,
       'How long access requests, grants, revocations and reviews are kept as SOC 2 evidence (D-14).'),
      ('iam.staff_record_retention_years', 'int', 'years', '7'::jsonb,
       'How long a staff record and its conflict declarations are kept after the contract ends (10 §2.2).'),
      -- API keys (10 §2.2, §3.10, §4.6)
      ('iam.api_key_default_days', 'int', 'days', '90'::jsonb,
       'Default expiry offered when a lab creates an API key (L-17). Decided in build.'),
      ('iam.api_key_max_days', 'int', 'days', '365'::jsonb,
       'Longest API key expiry (L-17, I-10-12). Decided in build.'),
      ('iam.api_key_rotation_overlap_hours', 'int', 'hours', '24'::jsonb,
       'How long the old key keeps working after a rotation (L-17, 10 §3.10). Decided in build.'),
      ('iam.api_key_touch_seconds', 'seconds', 'seconds', '300'::jsonb,
       'How often last_used_at is written for an API key (10 §2.2). Decided in build.'),
      ('iam.api_auth_failures_per_key_per_hour', 'int', null, '100'::jsonb,
       'Failed API authentications per key per hour above which the lab admin is notified; the key is never revoked automatically (AP4, 10 §4.6 item 1). Decided in build.'),
      -- Account closure and data export (10 §2.2, §3.11, §3.12; C5, C15)
      ('iam.deletion_cooling_off_days', 'int', 'days', '7'::jsonb,
       'How long a scheduled deletion can still be cancelled before it runs (D-23 placeholder, 10 §4.7 item 2).'),
      ('iam.closure_record_retention_years', 'int', 'years', '7'::jsonb,
       'How long a closure record without personal data is kept after completion (10 §2.2).'),
      ('iam.erasure_confirmation_alert_hours', 'int', 'hours', '24'::jsonb,
       'How long a closure may wait for every eraser''s deletion receipt before the data owner is alerted and a C15 incident opens (35 R-123).'),
      ('iam.data_export_due_hours', 'int', 'hours', '48'::jsonb,
       'The E-49 promise: a data export is due this many hours after the request (C15, I-10-16).'),
      ('iam.data_export_link_days', 'int', 'days', '7'::jsonb,
       'How long a ready export stays downloadable (E-49).'),
      ('iam.data_export_min_interval_hours', 'int', 'hours', '24'::jsonb,
       'Shortest interval between two data export requests by the same person (10 §5.1 RequestDataExport). Decided in build.'),
      ('iam.data_export_max_attempts', 'int', null, '3'::jsonb,
       'How many times an exporter is retried before the export is marked failed and the person sees the honest state (10 §3.12).')
    ) as t(key, value_type, unit, value, description)
  loop
    insert into platform.config_parameters (key, owner_module, value_type, unit, description)
    values (r.key, 'iam', r.value_type, r.unit, r.description)
    on conflict (key) do update set description = excluded.description, unit = excluded.unit
    returning id into v_id;
    insert into platform.config_parameter_versions (parameter_id, version_no, value, effective_from, reason, set_by_user_id)
    values (v_id, 1, r.value, pg_catalog.now(), 'Build default from 10 and 35 R-080/R-081/R-084',
            '00000000-0000-0000-0000-000000000000')
    on conflict (parameter_id, version_no) do nothing;
  end loop;
end
$seed$;
