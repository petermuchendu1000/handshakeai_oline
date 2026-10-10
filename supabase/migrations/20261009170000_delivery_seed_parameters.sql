-- module: delivery
-- class: expand
-- forward-fix: a parameter changes only through a new config_parameter_versions row (SetConfigParameter, 26 §4.8).
--
-- Operational parameters of 21 Delivery & Datasets (21 §2.4). The signed-URL TTLs, batch size and shard limits,
-- acceptance windows, retry budget and retention windows the commands and jobs read. Values are the "[assumption]"
-- defaults the document states; the acceptance window falls back to this default only when the SOW is silent.

do $seed$
declare
  r record;
  v_id uuid;
begin
  for r in
    select * from (values
      ('delivery.max_file_bytes', 'bigint', 'bytes', '45000000'::jsonb, 'Largest shard; under the 50 MB Supabase Free upload limit (21 §2.4).'),
      ('delivery.max_items_per_batch', 'int', 'items', '50000'::jsonb, 'Preparation guard on batch size (21 §2.4).'),
      ('delivery.preparation_lead_business_days', 'int', 'business_days', '2'::jsonb, 'Days before planned_on that preparation starts (21 §2.4).'),
      ('delivery.agreement_wait_minutes', 'int', 'minutes', '120'::jsonb, 'How long preparation waits for 16 batch-scope agreement (21 §2.4).'),
      ('delivery.download_url_ttl_seconds', 'seconds', 'seconds', '300'::jsonb, 'Signed URL TTL for standard-tier downloads (21 §2.4, §2.5).'),
      ('delivery.download_url_ttl_seconds_restricted', 'seconds', 'seconds', '120'::jsonb, 'Signed URL TTL for restricted-tier downloads (21 §2.5).'),
      ('delivery.webhook_url_ttl_seconds', 'seconds', 'seconds', '900'::jsonb, 'Signed URL TTL in the S-30.1 webhook payload (21 §2.4).'),
      ('delivery.restricted_reauth_max_age_seconds', 'seconds', 'seconds', '600'::jsonb, 'MFA recency for restricted downloads, capped at iam.step_up_max_age_seconds (21 §2.4, R-081).'),
      ('delivery.attempt_max_retries', 'int', 'attempts', '6'::jsonb, 'Bucket push retries, exponential 1 min to 4 h (21 §2.4).'),
      ('delivery.acceptance_window_business_days', 'int', 'business_days', '10'::jsonb, 'Auto-accept due date when the SOW is silent (21 §2.4).'),
      ('delivery.acceptance_reminder_business_days', 'int', 'business_days', '2'::jsonb, 'Reminder before the acceptance due date (21 §2.4).'),
      ('delivery.schema_deprecation_min_days', 'int', 'days', '90'::jsonb, 'Minimum export-schema sunset notice (21 §2.4, §3.5).'),
      ('delivery.destination_reverify_days', 'int', 'days', '7'::jsonb, 'Periodic destination re-verification interval (21 §2.4).'),
      ('delivery.metadata_retention_years', 'int', 'years', '7'::jsonb, 'Batch metadata retention (21 §2.4, per D-08).'),
      ('delivery.destination_history_retention_days', 'int', 'days', '400'::jsonb, 'Disabled destinations kept this long (21 §2.4).')
    ) as t(key, value_type, unit, value, description)
  loop
    insert into platform.config_parameters (key, owner_module, value_type, unit, description)
    values (r.key, 'delivery', r.value_type, r.unit, r.description)
    on conflict (key) do update set description = excluded.description, unit = excluded.unit
    returning id into v_id;
    insert into platform.config_parameter_versions (parameter_id, version_no, value, effective_from, reason, set_by_user_id)
    values (v_id, 1, r.value, pg_catalog.now(), 'Default stated in 21 Delivery & Datasets §2.4', '00000000-0000-0000-0000-000000000000')
    on conflict (parameter_id, version_no) do nothing;
  end loop;
end
$seed$;
