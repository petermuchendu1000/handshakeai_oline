-- platform.config_parameters (00 §12.3, 26 §2.2): operational N values; C-prefixed keys rejected (PLT-21);
-- public parameters readable by pages; staff config:read for the rest.
begin;
select plan(8);

select tests.make_practitioner() as prc_1 \gset
select tests.make_staff(array['security_admin']) as stf_sec \gset
select tests.make_staff(array['qa_lead']) as stf_qa \gset
select tests.act_as_writer('platform');
select throws_ok($$ insert into platform.config_parameters (key, owner_module, value_type, description) values ('C4.appeal_sla_business_days', 'ops', 'int', 'x') $$,
                 '23514', null, 'platform.c_prefixed_key_rejected');
select throws_ok($$ insert into platform.config_parameters (key, owner_module, value_type, description) values ('work.idle_hold_minutes', 'pay', 'int', 'x') $$,
                 '23514', null, 'platform.config_parameters.key_prefixed_by_owner_module');
select tests.reset_actor();
select ok((select count(*)::int from platform.config_parameters) >= 30, 'platform.config_parameters.stated_defaults_seeded');
select is((select value from platform.config_parameter_versions v join platform.config_parameters p on p.id = v.parameter_id where p.key = 'iam.step_up_max_age_seconds'),
          '600'::jsonb, 'platform.config_parameters.step_up_default (35 R-081)');

select tests.act_as_anon();
select is((select count(*)::int from platform.config_parameters where not is_public), 0, 'platform.rls.config_parameters_public_only_for_anon');
select ok((select count(*)::int from platform.config_parameters where key = 'iam.data_export_due_hours') = 1, 'platform.rls.config_parameters_public_readable');
select tests.act_as_staff(:'stf_sec');
select ok((select count(*)::int from platform.config_parameters where not is_public) > 0, 'platform.rls.config_parameters_staff_reads_all');
select tests.act_as_staff(:'stf_qa');
select is((select count(*)::int from platform.config_parameters where not is_public), 0, 'platform.rls.config_parameters_staff_without_grant_reads_public_only');

select * from finish();
rollback;
