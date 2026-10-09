-- Export schemas, delivery destinations and the delivery schedule (21 §2.2, §3.1, §3.2, §3.5, §6.2, §10.1):
-- delivery.export_schema_has_no_pii_fields, delivery.schema_never_switched_silently,
-- delivery.destination_credentials_unreadable (ADR-0017 envelope under KEK_SECRETS),
-- delivery.restricted_destination_requires_security_approval, delivery.late_schedule_requires_reason (database
-- part), RLS and cross-tenant denial.
begin;
create extension if not exists pgtap with schema extensions;
grant usage on schema extensions to app_system, app_retention;
select plan(48);

\set xsc1 '01920000-0000-7000-8000-0000000b0001'
\set xsc2 '01920000-0000-7000-8000-0000000b0002'
\set xscbad '01920000-0000-7000-8000-0000000b0003'
\set prj '01920000-0000-7000-8000-00000000d001'

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.make_staff(array['delivery_lead']) as dl \gset
select tests.make_staff(array['security_admin']) as sec \gset
select tests.make_staff(array['support_agent']) as support \gset

\set clean_rows '{"pairwise":{"type":"object","properties":{"item_id":{"type":"string"},"pantheons_item_id":{"type":"string"},"row_kind":{"type":"string"},"verdict_version":{"type":"integer"},"brief_type":{"type":"string"},"standard":{"type":"object","properties":{"id":{},"version":{},"sha256":{}}},"verdict":{"type":"object"},"contributors":{"type":"array","items":{"type":"object","properties":{"rater":{"type":"string"},"role":{"type":"string"},"level":{"type":"string"},"attested":{"type":"boolean"}}}},"review_path":{"type":"string"},"provenance":{"type":"object","properties":{"content_source":{},"licence_id":{}}},"finalised_on":{"type":"string","format":"date"}}}}'

-- ---------------------------------------------------------------------------------------------------------
-- C15/C20: no direct identifier, country, IP, timestamp finer than a date, Work log time or pay in a schema
-- ---------------------------------------------------------------------------------------------------------
insert into delivery.export_schemas (id, version, major, row_schemas, datasheet_schema_version, datasheet_field_definitions, changelog_md)
values (:'xsc1', '1.0.0', 1, :'clean_rows', 1, '{"items":{"label":"Items","unit":"count","method":"count of rows","n_rule":"none"}}', 'First version.'),
       (:'xsc2', '1.1.0', 1, :'clean_rows', 1, '{}', 'Adds nothing.'),
       (:'xscbad', '2.0.0', 2, '{"pairwise":{"type":"object","properties":{"item_id":{},"contributors":{"items":{"properties":{"rater":{},"email":{},"country":{},"time_on_task_seconds":{},"pay_minor":{}}}},"submitted_at":{"type":"string","format":"date-time"}}}}', 1, '{}', 'Bad draft.');
select is(delivery.export_schema_pii_fields(:'clean_rows'), '{}'::text[], 'delivery.export_schema_has_no_pii_fields: the v1 row contract passes the lint');
select is(cardinality(delivery.export_schema_pii_fields((select row_schemas from delivery.export_schemas where id = :'xscbad'))), 6,
          'delivery.export_schema_has_no_pii_fields: email, country, time on task, pay, a timestamp field and a date-time format are found');
select throws_like(format($$ update delivery.export_schemas set pii_lint_passed = true where id = %L $$, :'xscbad'),
                   '%ck_export_schemas__lint_truthful%', 'delivery.export_schema_has_no_pii_fields: a schema with PII fields never passes the lint');
select throws_like(format($$ update delivery.export_schemas set status = 'published', published_at = now(), published_by = %L, second_approver_id = %L where id = %L $$,
                          :'dl', :'sec', :'xsc1'),
                   '%ck_export_schemas__published%', 'delivery.export_schema_has_no_pii_fields: publication requires the passed lint');
select throws_like(format($$ update delivery.export_schemas set status = 'published', pii_lint_passed = true, published_at = now(), published_by = %L, second_approver_id = %L where id = %L $$,
                          :'dl', :'dl', :'xsc1'),
                   '%ck_export_schemas__two_person%', 'delivery.export_schemas.publish_two_person (delivery_lead + security_admin)');
update delivery.export_schemas set status = 'published', pii_lint_passed = true, published_at = now(), published_by = :'dl', second_approver_id = :'sec' where id in (:'xsc1', :'xsc2');
select throws_like(format($$ update delivery.export_schemas set row_schemas = '{"pairwise":{}}' where id = %L $$, :'xsc1'),
                   'DELIVERY.SCHEMA_FROZEN%', 'delivery.schema_never_switched_silently: a published schema is immutable');
select throws_like($$ insert into delivery.export_schemas (version, major, row_schemas, datasheet_schema_version, datasheet_field_definitions, changelog_md)
                      values ('3.0.0', 3, '{"chat":{}}', 1, '{}', 'x') $$, '%ck_export_schemas__row_schemas%', 'delivery.export_schemas.row_schemas_keyed_by_brief_type');
select tests.act_as_anon();
select is((select count(*)::int from delivery.export_schemas), 2, 'delivery.rls.export_schemas_public_reads_published_only');
select tests.reset_actor();

-- ---------------------------------------------------------------------------------------------------------
-- Destinations
-- ---------------------------------------------------------------------------------------------------------
create function pg_temp.destination(p_extra jsonb default '{}') returns uuid language plpgsql as $$
declare v jsonb;
begin
  v := jsonb_build_object('id', gen_random_uuid(), 'lab_org_id', current_setting('t.lab_a'), 'name', 'Downloads', 'kind', 'download',
         'status', 'pending_verification', 'format', 'jsonl', 'export_schema_id', current_setting('t.xsc1'),
         'encryption_mode', 'platform_managed', 'configured_by', current_setting('t.configurer'), 'is_default', false, 'notify_email', true,
         'requires_security_approval', false, 'consecutive_failures', 0, 'created_at', now(), 'updated_at', now(), 'lock_version', 0) || p_extra;
  insert into delivery.delivery_destinations select * from jsonb_populate_record(null::delivery.delivery_destinations, v);
  return (v ->> 'id')::uuid;
end $$;
-- An ADR-0017 envelope v1 under a KEK id: format byte, KEK id, 40-byte wrapped DEK, 12-byte IV, ciphertext and tag.
create function pg_temp.envelope(p_kek text) returns bytea language sql as $$
  select '\x01'::bytea || convert_to(p_kek, 'UTF8') || extensions.gen_random_bytes(40 + 12 + 48);
$$;
grant execute on all functions in schema pg_temp to public;
select set_config('t.lab_a', :'lab_a', true), set_config('t.xsc1', :'xsc1', true),
       set_config('t.configurer', tests.lab_member(:'lab_a', 'lab_engineer')::text, true);

select throws_like(format($$ select pg_temp.destination('{"export_schema_id":"%s"}') $$, :'xscbad'), 'DELIVERY.SCHEMA_NOT_PUBLISHED%',
                   'delivery.schema_never_switched_silently: destinations pin a published schema');
select throws_like($$ select pg_temp.destination('{"kind":"s3","bucket_name":"lab-bucket"}') $$, '%ck_delivery_destinations__s3%',
                   'delivery.delivery_destinations.s3_needs_role_and_external_id (no long-lived lab secret)');
select throws_like($$ select pg_temp.destination('{"encryption_mode":"lab_key","recipient_public_keys":["not-an-age-key"],"recipient_fingerprints":["x"]}') $$,
                   '%ck_delivery_destinations__lab_key%', 'delivery.delivery_destinations.lab_key_needs_age_recipients');
select throws_like($$ select pg_temp.destination(jsonb_build_object('encryption_mode', 'lab_key', 'recipient_public_keys', array['age1' || repeat('q', 58)])) $$,
                   '%ck_delivery_destinations__lab_key%', 'delivery.delivery_destinations.lab_key_records_fingerprints (L-15)');
select throws_like($$ select pg_temp.destination(jsonb_build_object('kind', 'gcs', 'bucket_name', 'lab-bucket', 'credential_ciphertext', convert_to('plain-hmac-secret', 'UTF8'), 'credential_key_id', 'kek_secrets_v1')) $$,
                   '%ck_delivery_destinations__credential%', 'delivery.destination_credentials_unreadable: only an ADR-0017 envelope is stored, never a plaintext secret');
select throws_like($$ select pg_temp.destination(jsonb_build_object('kind', 'gcs', 'bucket_name', 'lab-bucket', 'credential_ciphertext', pg_temp.envelope('kek_pii_v1'), 'credential_key_id', 'kek_pii_v1')) $$,
                   '%ck_delivery_destinations__credential%', 'delivery.destination_credentials_unreadable: destination credentials use the KEK_SECRETS family (R-077)');
select pg_temp.destination(jsonb_build_object('kind', 'gcs', 'bucket_name', 'lab-bucket', 'credential_ciphertext', pg_temp.envelope('kek_secrets_v1'),
                                              'credential_key_id', 'kek_secrets_v1')) as dst_gcs \gset
select pg_temp.destination() as dst \gset
update delivery.delivery_destinations set status = 'verified', verified_at = now() where id = :'dst';

-- DLV-12: the credential envelope is unreadable by every request role; only jobs (app_system) read it.
select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select is((select count(*)::int from delivery.delivery_destinations), 2, 'delivery.rls.delivery_destinations_tenant_reads');
select throws_ok($$ select credential_ciphertext from delivery.delivery_destinations $$, '42501', null,
                 'delivery.destination_credentials_unreadable: a lab admin cannot read the envelope');
select throws_ok($$ select credential_key_id from delivery.delivery_destinations $$, '42501', null,
                 'delivery.destination_credentials_unreadable: a lab admin cannot read the KEK id');
select tests.act_as_staff(:'sec');
select throws_ok($$ select credential_ciphertext from delivery.delivery_destinations $$, '42501', null,
                 'delivery.destination_credentials_unreadable: staff cannot read the envelope');
select tests.act_as_writer('delivery');
select throws_ok($$ select credential_ciphertext from delivery.delivery_destinations $$, '42501', null,
                 'delivery.destination_credentials_unreadable: the writer never reads the envelope back');
select tests.act_as_anon();
select throws_ok($$ select credential_ciphertext from delivery.delivery_destinations $$, '42501', null,
                 'delivery.destination_credentials_unreadable: anon cannot read it');
select tests.act_as_system();
select is((select count(*)::int from delivery.delivery_destinations where credential_ciphertext is not null), 1,
          'delivery.destination_credentials_unreadable: the push job (app_system) reads it to decrypt in the Worker');
select tests.reset_actor();
select throws_like(format($$ update delivery.delivery_destinations set status = 'disabled' where id = %L $$, :'dst_gcs'),
                   '%ck_delivery_destinations__disabled_erased%', 'delivery.destination_credentials_unreadable: credentials are erased on disable');
select lives_ok(format($$ update delivery.delivery_destinations set status = 'disabled', credential_ciphertext = null, credential_key_id = null where id = %L $$, :'dst_gcs'),
                'delivery.destination_credentials_unreadable: disable erases the envelope');
select throws_like(format($$ update delivery.delivery_destinations set status = 'verified' where id = %L $$, :'dst_gcs'),
                   'DELIVERY.INVALID_TRANSITION%', 'delivery.delivery_destinations.state_machine: disabled is terminal');

-- C16 Restricted: a destination needing approval verifies only after a different lab security reviewer approves.
select pg_temp.destination('{"requires_security_approval":true,"name":"Restricted downloads"}') as dst_r \gset
select throws_like(format($$ update delivery.delivery_destinations set status = 'verified', verified_at = now() where id = %L $$, :'dst_r'),
                   '%ck_delivery_destinations__restricted_verified%', 'delivery.restricted_destination_requires_security_approval: no verification before approval');
select throws_like(format($$ update delivery.delivery_destinations set security_approved_by = %L, security_approved_at = now() where id = %L $$,
                          tests.lab_member(:'lab_a', 'lab_engineer'), :'dst_r'),
                   '%ck_delivery_destinations__security_approval%', 'delivery.restricted_destination_requires_security_approval: the approver is not the configurer');
update delivery.delivery_destinations set security_approved_by = tests.lab_member(:'lab_a', 'lab_security_reviewer'), security_approved_at = now() where id = :'dst_r';
select lives_ok(format($$ update delivery.delivery_destinations set status = 'verified', verified_at = now() where id = %L $$, :'dst_r'),
                'delivery.restricted_destination_requires_security_approval: approved by a lab security reviewer, then verified');

-- DLV-13: no system command switches a lab's pinned schema; a lab user's change re-verifies the destination.
select tests.act_as_system();
select tests.act_as_writer('delivery');
select throws_like(format($$ update delivery.delivery_destinations set export_schema_id = %L, status = 'pending_verification' where id = %L $$, :'xsc2', :'dst'),
                   'DELIVERY.SCHEMA_SWITCH_REQUIRES_LAB_ACTION%', 'delivery.schema_never_switched_silently: a job never changes the pinned schema');
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_engineer'), :'lab_a');
select tests.act_as_writer('delivery');
select throws_like(format($$ update delivery.delivery_destinations set export_schema_id = %L where id = %L $$, :'xsc2', :'dst'),
                   'DELIVERY.REVERIFICATION_REQUIRED%', 'delivery.schema_never_switched_silently: a schema change of a verified destination re-verifies it');
select lives_ok(format($$ update delivery.delivery_destinations set export_schema_id = %L, status = 'pending_verification' where id = %L $$, :'xsc2', :'dst'),
                'delivery.schema_never_switched_silently: the lab engineer''s own ConfigureDestination moves the schema');
select tests.reset_actor();
update delivery.delivery_destinations set status = 'verified', verified_at = now() where id = :'dst';
update delivery.export_schemas set status = 'deprecated', deprecated_at = now(), sunset_on = current_date + 120 where id = :'xsc2';
select throws_like(format($$ update delivery.export_schemas set status = 'retired' where id = %L $$, :'xsc2'),
                   'DELIVERY.SCHEMA_STILL_PINNED%', 'delivery.schema_never_switched_silently: a schema still pinned by a verified destination is not retired');
select throws_like(format($$ update delivery.export_schemas set status = 'deprecated', deprecated_at = now() where id = %L $$, :'xsc1'),
                   '%ck_export_schemas__deprecated%', 'delivery.export_schemas.deprecation_sets_a_sunset_date');

select tests.act_as_staff(:'support');
select is((select count(*)::int from delivery.delivery_destinations), 3, 'delivery.rls.delivery_destinations_staff_scoped_reads');
select tests.act_as_lab(tests.lab_admin(:'lab_b'), :'lab_b');
select is((select count(*)::int from delivery.delivery_destinations), 0, 'delivery.rls.delivery_destinations_other_tenant_denied');
select tests.reset_actor();
select * from tests.assert_cross_tenant_denied('delivery.delivery_destinations', :'lab_a', :'lab_b');

-- ---------------------------------------------------------------------------------------------------------
-- Schedule (L-04): planned facts come from the signed SOW; a revision states its reason and new date (C6)
-- ---------------------------------------------------------------------------------------------------------
insert into delivery.delivery_schedules (id, lab_org_id, project_id, sow_version_id, sequence_no, planned_on, planned_item_count, brief_types)
values ('01920000-0000-7000-8000-0000000b0101', :'lab_a', :'prj', gen_random_uuid(), 1, current_date - 3, 500, array['pairwise']);
select throws_like($$ update delivery.delivery_schedules set revised_on = current_date + 7, revised_by = gen_random_uuid() where id = '01920000-0000-7000-8000-0000000b0101' $$,
                   '%ck_delivery_schedules__revised%', 'delivery.late_schedule_requires_reason: a new date always comes with its reason');
select throws_like($$ update delivery.delivery_schedules set revised_on = current_date - 5, revision_reason = 'Pilot extended by the lab.', revised_by = gen_random_uuid() where id = '01920000-0000-7000-8000-0000000b0101' $$,
                   '%ck_delivery_schedules__revised%', 'delivery.late_schedule_requires_reason: a revised date is later than the planned date');
select lives_ok($$ update delivery.delivery_schedules set revised_on = current_date + 7, revision_reason = 'Pilot extended by the lab; SOW change recorded.', revised_by = gen_random_uuid()
                   where id = '01920000-0000-7000-8000-0000000b0101' $$,
                'delivery.late_schedule_requires_reason: the delivery lead revises with reason and date (ReviseScheduledDelivery)');
select throws_like($$ update delivery.delivery_schedules set planned_on = current_date + 30 where id = '01920000-0000-7000-8000-0000000b0101' $$,
                   'DELIVERY.SCHEDULE_FROM_SOW%', 'delivery.late_schedule_requires_reason: the planned date is never moved (only revised with a reason)');
select throws_like($$ update delivery.delivery_schedules set status = 'delivered' where id = '01920000-0000-7000-8000-0000000b0101' $$,
                   'DELIVERY.INVALID_TRANSITION%', 'delivery.delivery_schedules.state_machine');
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_finance'), :'lab_a');
select is((select count(*)::int from delivery.delivery_schedules), 1, 'delivery.rls.delivery_schedules_tenant_projects_read');
select tests.reset_actor();
select * from tests.assert_cross_tenant_denied('delivery.delivery_schedules', :'lab_a', :'lab_b');

select * from finish();
rollback;
