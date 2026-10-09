-- platform.feature_flags catalogue (ADR-0029, 26 §2.2, §4.8 item 4): the flags the module documents name are seeded with
-- version 1 holding their documented default (20261009000200). platform.feature_flag_catalogue_seeded,
-- platform.feature_flag_defaults_documented.
begin;
select plan(5);

select ok((select array_agg(key) from platform.feature_flags) @> array[
            'iam.lab_sso','iam.lab_api','iam.phone_verification','profile.background_checks',
            'vetting.ai_assist','vetting.ai_screening','vetting.screening_conversations',
            'labs.workflow_designer','labs.proctored_engagements','labs.scope_price_band','staffing.auto_offers',
            'work.paste_event_logging','work.outage_auto_credit','work.code_critic','work.code_runner',
            'pay.payouts_enabled','support.ai_answers']::text[],
          'platform.feature_flag_catalogue_seeded: every documented module flag exists');
select is_empty($$ select f.key from platform.feature_flags f
                    where not exists (select 1 from platform.feature_flag_versions v
                                       where v.flag_id = f.id and v.version_no = f.current_version_no) $$,
                'platform.feature_flag_catalogue_seeded: every flag has its current version');
select is((select array_agg(f.key order by f.key) from platform.feature_flags f
             join platform.feature_flag_versions v on v.flag_id = f.id and v.version_no = f.current_version_no
            where v.rules -> 'default' = 'true'::jsonb
              and f.key in ('iam.lab_sso','iam.lab_api','iam.phone_verification','profile.background_checks',
                            'vetting.ai_assist','vetting.ai_screening','vetting.screening_conversations',
                            'labs.workflow_designer','labs.proctored_engagements','labs.scope_price_band','staffing.auto_offers',
                            'work.paste_event_logging','work.outage_auto_credit','work.code_critic','work.code_runner',
                            'pay.payouts_enabled','support.ai_answers')),
          array['work.outage_auto_credit'], 'platform.feature_flag_defaults_documented: only work.outage_auto_credit (15 §10) defaults on');
select is((select v.rules from platform.get_flag_rules(array['labs.proctored_engagements']) v),
          '{"default": false}'::jsonb, 'platform.feature_flag_defaults_documented: get_flag_rules returns the seeded rules (D-72 default no)');
select is((select kind from platform.feature_flags where key = 'pay.payouts_enabled'), 'kill_switch',
          'platform.feature_flag_catalogue_seeded: pay.payouts_enabled is a kill switch (35 R-119)');

select * from finish();
rollback;
