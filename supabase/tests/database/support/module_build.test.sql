-- 24 module build: parameters, support and privacy SLA definitions, PRIVACY/CLOCK decision actions and reason codes.
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

-- Parameters (24 §2.3, §7)
select is((select count(*)::int from platform.config_parameters where owner_module = 'support'
            and key in ('support.human_reply_business_hours','support.urgent_reply_business_hours','support.lab_p1_response_hours',
                        'support.reopen_window_days','support.open_tickets_max_per_requester','support.visitor_tickets_per_email_per_day',
                        'support.ai_answer_daily_limit_per_user','support.privacy_response_days.uk_gdpr','support.privacy_extension_days.uk_gdpr','support.chip_max')),
          10, 'support.parameters_seeded: SLA targets, limits, privacy periods and AI limits resolve');
select is((select value from platform.get_parameter('support.privacy_response_days.uk_gdpr')), '30'::jsonb, 'support.privacy_request_starts_statutory_clock: UK GDPR 30 calendar days');
select is((select value from platform.get_parameter('support.lab_p1_out_of_hours_target')), '"next 8 hours, best effort"'::jsonb, 'support.lab_p1_out_of_hours: honest out-of-hours text (35 R-163)');

-- SLA definitions (31 §9.7, 35 R-136)
select is((select count(*)::int from platform.sla_definitions where owner_module = 'support' and status = 'active'
            and clock_code in ('SLA-SUPPORT-HUMAN','SLA-SUPPORT-URGENT','SLA-SUPPORT-LAB-P1','SLA-SUPPORT-LAB-P2','SLA-SUPPORT-LAB-P3','SLA-SUPPORT-LAB-P4','SLA-PRIVACY-RESPONSE','SLA-PRIVACY-EXTENSION')),
          8, 'support.sla_definitions_seeded: six support tiers plus two privacy clocks');
select is((select unit from platform.sla_definitions where clock_code = 'SLA-SUPPORT-LAB-P1' and status = 'active'), 'hours', 'support.lab_p1_hours: P1 runs in clock hours, not business hours');
select is((select unit from platform.sla_definitions where clock_code = 'SLA-PRIVACY-RESPONSE' and status = 'active'), 'calendar_days', 'support.privacy_calendar_days: statutory periods run in calendar time');
select ok((select allows_explicit_due_at from platform.sla_definitions where clock_code = 'SLA-SUPPORT-HUMAN' and status = 'active'), 'support.explicit_due_at: re-route keeps the round start (I-6)');
select ok((select allowed_pause_reasons from platform.sla_definitions where clock_code = 'SLA-PRIVACY-RESPONSE' and status = 'active') @> '{identity_verification_pending}', 'support.privacy_pause: the response clock may pause for identity');
select is((select cardinality(commitment_ids) from platform.sla_definitions where clock_code = 'SLA-PRIVACY-RESPONSE' and status = 'active'), 0, 'support.privacy_clock_untagged: no C-ID so no A-27 sign-off is required to activate');

-- PRIVACY decision actions and reason codes (24 §4.10, 35 R-112)
select is((select count(*)::int from standing.decision_action_types where owning_module = 'support' and action like 'PRIVACY/%'), 4, 'support.privacy_outcome_requires_dr: fulfil, partial, refuse, extend are registered');
select ok((select requires_second_approver from standing.decision_action_types where action = 'PRIVACY/refuse'), 'support.privacy_refuse_two_person: refusal needs a second approver');
select ok((select count(*) >= 8 from standing.reason_codes c join standing.reason_code_versions v on v.id = c.reason_code_version_id where c.family = 'PRIVACY'), 'support.privacy_reason_codes: the PRIVACY taxonomy is seeded');

select * from finish();
rollback;
