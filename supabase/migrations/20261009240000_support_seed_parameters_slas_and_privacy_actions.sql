-- module: support
-- class: reference
-- forward-fix: parameter values change only through new platform.config_parameter_versions rows; SLA definitions get a new version_no; reason codes and actions are insert-or-update by natural key.
--
-- Module 24 build: the operational parameters 24 reads (§2.3, §7), the support and privacy SLA definitions 26 seeds
-- for 24 (31 §9.7, 35 R-136), and the PRIVACY and CLOCK decision actions and reason codes (24 §4.10, 35 R-112).
-- Values the documents state carry their source; the rest are "[decided in build]" and change only by a new version.
-- SLA definitions: calendar_rule 'fixed' with GB-ENG and allows_explicit_due_at true, so re-route keeps the round's
-- original start (I-6), inbound mail starts at the received time (§4.9), and privacy uses the statutory month rule
-- computed in code. commitment_ids '{}' even for privacy [decided in build: a C15 clock would need an A-27 sign-off
-- (ck_sla_definitions__signoff); the honesty of the statutory clock does not depend on the tag].

do $seed$
declare r record; v_id uuid;
begin
  for r in select * from (values
    ('support.human_reply_business_hours', 'int', 'business_hours', '8'::jsonb, false, 'Target first reply for the human SLA (E-53 "1 business day"). Decided in build pending Ops sign-off.'),
    ('support.urgent_reply_business_hours', 'int', 'business_hours', '4'::jsonb, false, 'Target first reply for urgent routes (24 §2.3).'),
    ('support.lab_p1_response_hours', 'int', 'hours', '1'::jsonb, false, 'Lab P1 target in working hours (24 §2.3; the 24x7 promise needs the responder-licence trigger, 35 R-163).'),
    ('support.lab_p2_response_business_hours', 'int', 'business_hours', '4'::jsonb, false, 'Lab P2 target (24 §2.3).'),
    ('support.lab_p3_response_business_hours', 'int', 'business_hours', '8'::jsonb, false, 'Lab P3 target (24 §2.3).'),
    ('support.lab_p4_response_business_hours', 'int', 'business_hours', '16'::jsonb, false, 'Lab P4 target (24 §2.3).'),
    ('support.lab_p1_out_of_hours_target', 'text', null, '"next 8 hours, best effort"'::jsonb, true, 'Out-of-hours P1 target text shown on L-25 before a 24x7 licence (35 R-163).'),
    ('support.privacy_response_days.gdpr', 'int', 'calendar_days', '30'::jsonb, false, 'GDPR response period (one month; D-02, D-08). The month rule runs in code.'),
    ('support.privacy_response_days.uk_gdpr', 'int', 'calendar_days', '30'::jsonb, false, 'UK GDPR response period (one month).'),
    ('support.privacy_response_days.ccpa_cpra', 'int', 'calendar_days', '45'::jsonb, false, 'CCPA/CPRA response period.'),
    ('support.privacy_response_days.other', 'int', 'calendar_days', '30'::jsonb, false, 'Default privacy response period. Decided in build.'),
    ('support.privacy_extension_days.gdpr', 'int', 'calendar_days', '60'::jsonb, false, 'GDPR extension (two further months).'),
    ('support.privacy_extension_days.uk_gdpr', 'int', 'calendar_days', '60'::jsonb, false, 'UK GDPR extension (two further months).'),
    ('support.privacy_extension_days.ccpa_cpra', 'int', 'calendar_days', '45'::jsonb, false, 'CCPA/CPRA extension.'),
    ('support.privacy_extension_days.other', 'int', 'calendar_days', '60'::jsonb, false, 'Default privacy extension. Decided in build.'),
    ('support.privacy_pause_allowed.gdpr', 'bool', null, 'false'::jsonb, false, 'Whether the response clock may pause for identity verification (GDPR: no). Decided in build.'),
    ('support.privacy_pause_allowed.uk_gdpr', 'bool', null, 'false'::jsonb, false, 'UK GDPR identity pause allowed. Decided in build.'),
    ('support.privacy_pause_allowed.ccpa_cpra', 'bool', null, 'true'::jsonb, false, 'CCPA/CPRA identity pause allowed. Decided in build.'),
    ('support.privacy_pause_allowed.other', 'bool', null, 'false'::jsonb, false, 'Default identity pause. Decided in build.'),
    ('support.privacy_identity_days', 'int', 'calendar_days', '10'::jsonb, false, 'Days to verify identity before refusal with identity_not_verified (24 §4.10).'),
    ('support.privacy_digest_days', 'int', 'calendar_days', '5'::jsonb, false, 'Privacy requests due within this window appear on the A-32 digest (24 §7).'),
    ('support.reopen_window_days', 'int', 'calendar_days', '14'::jsonb, false, 'Days a resolved ticket may be reopened (E-54).'),
    ('support.waiting_reminder_days', 'int', 'calendar_days', '3'::jsonb, false, 'Days before the "Waiting on you" reminder (24 §7).'),
    ('support.waiting_auto_resolve_days', 'int', 'calendar_days', '7'::jsonb, false, 'Days of no reply before auto-resolve no_response (24 §7).'),
    ('support.open_tickets_max_per_requester', 'int', null, '10'::jsonb, false, 'Open tickets a requester may have (24 §5.1). Decided in build.'),
    ('support.visitor_tickets_per_email_per_day', 'int', null, '3'::jsonb, false, 'Visitor tickets per email per day (24 §4.2).'),
    ('support.message_max_chars', 'int', null, '10000'::jsonb, false, 'Longest ticket message (24 §2.2).'),
    ('support.account_team_change_notice_days', 'int', 'calendar_days', '3'::jsonb, false, 'Days L-25 shows "Contact changing" with no successor (24 §3.5).'),
    ('support.chip_pay_date_days', 'int', 'calendar_days', '3'::jsonb, false, 'Pay date within this many days shows the pay chip on E-52 (24 §4.1).'),
    ('support.chip_max', 'int', null, '4'::jsonb, false, 'Most "popular for you" chips on E-52 (24 §4.1).'),
    ('support.ai_answer_daily_limit_per_user', 'int', null, '5'::jsonb, false, 'Requester instant-answer draws per day (24 §5.1).'),
    ('support.ai_timeout_ms', 'int', null, '8000'::jsonb, false, 'AI answer timeout (24 §3.7).'),
    ('support.ai_min_source_score', 'int', 'bps', '5000'::jsonb, false, 'Minimum help-article relevance to ground an answer (24 §3.7). Decided in build: 0.5.'),
    ('support.ai_answer_model', 'text', null, '"@cf/meta/llama-3.3-70b-instruct-fp8-fast"'::jsonb, false, 'Model behind SupportAnswerModel (02 row 29; Workers AI used in build).'),
    ('support.ai_monthly_hard_cap_tokens', 'int', null, '5000000'::jsonb, false, 'Monthly AI token cap; the flag switches off above it (24 §7). Decided in build.')
  ) as t(key, value_type, unit, value, is_public, description)
  loop
    insert into platform.config_parameters (key, owner_module, value_type, unit, description, is_public)
    values (r.key, 'support', r.value_type, r.unit, r.description, r.is_public)
    on conflict (key) do update set description = excluded.description, unit = excluded.unit, is_public = excluded.is_public
    returning id into v_id;
    insert into platform.config_parameter_versions (parameter_id, version_no, value, effective_from, reason, set_by_user_id)
    values (v_id, 1, r.value, pg_catalog.now(), 'Build default from 24 and 35 R-166', '00000000-0000-0000-0000-000000000000')
    on conflict (parameter_id, version_no) do nothing;
  end loop;
end
$seed$;

-- SLA definitions (24 §2.3; 31 §9.7; 35 R-136). None carries a C-ID. Privacy allows the identity pause reason.
insert into platform.sla_definitions (clock_code, version_no, status, name, starts_on, stops_on, unit,
    target_parameter_key, calendar_rule, fixed_calendar_id, allows_explicit_due_at, allowed_pause_reasons,
    allowed_extension_reasons, commitment_ids, owner_module, practitioner_page_id, ledger_metric_key, effective_from)
select d.clock_code, 1, 'active', d.name, 'OpenTicket / ReplyToTicket (requester) / ReopenTicket', 'ReplyToTicket (staff public) / ResolveTicket',
    d.unit, d.target_parameter_key, 'fixed', (select id from platform.business_calendars where code = 'GB-ENG' and status = 'active'),
    true, d.pause, d.ext, '{}'::text[], 'support', d.page, d.metric, pg_catalog.now()
from (values
    ('SLA-SUPPORT-HUMAN', 'Support human reply', 'business_hours', 'support.human_reply_business_hours', '{}'::text[], '{}'::text[], 'E-53', 'LG-SUPPORT-SLA'),
    ('SLA-SUPPORT-URGENT', 'Support urgent reply', 'business_hours', 'support.urgent_reply_business_hours', '{}'::text[], '{}'::text[], 'E-53', null),
    ('SLA-SUPPORT-LAB-P1', 'Lab P1 response', 'hours', 'support.lab_p1_response_hours', '{}'::text[], '{}'::text[], 'L-25', null),
    ('SLA-SUPPORT-LAB-P2', 'Lab P2 response', 'business_hours', 'support.lab_p2_response_business_hours', '{}'::text[], '{}'::text[], 'L-25', null),
    ('SLA-SUPPORT-LAB-P3', 'Lab P3 response', 'business_hours', 'support.lab_p3_response_business_hours', '{}'::text[], '{}'::text[], 'L-25', null),
    ('SLA-SUPPORT-LAB-P4', 'Lab P4 response', 'business_hours', 'support.lab_p4_response_business_hours', '{}'::text[], '{}'::text[], 'L-25', null)
  ) as d(clock_code, name, unit, target_parameter_key, pause, ext, page, metric)
on conflict (clock_code, version_no) do nothing;

insert into platform.sla_definitions (clock_code, version_no, status, name, starts_on, stops_on, unit,
    target_parameter_key, calendar_rule, fixed_calendar_id, allows_explicit_due_at, allowed_pause_reasons,
    allowed_extension_reasons, commitment_ids, owner_module, practitioner_page_id, effective_from)
values
  ('SLA-PRIVACY-RESPONSE', 1, 'active', 'Privacy request response', 'OpenPrivacyRequest', 'RecordPrivacyFulfilment / DecidePrivacyRequest',
    'calendar_days', 'support.privacy_response_days.uk_gdpr', 'fixed', (select id from platform.business_calendars where code = 'GB-ENG' and status = 'active'),
    true, '{identity_verification_pending}'::text[], '{}'::text[], '{}'::text[], 'support', 'E-49', pg_catalog.now()),
  ('SLA-PRIVACY-EXTENSION', 1, 'active', 'Privacy request extension', 'ExtendPrivacyRequest', 'RecordPrivacyFulfilment / DecidePrivacyRequest',
    'calendar_days', 'support.privacy_extension_days.uk_gdpr', 'fixed', (select id from platform.business_calendars where code = 'GB-ENG' and status = 'active'),
    true, '{}'::text[], '{}'::text[], '{}'::text[], 'support', 'E-49', pg_catalog.now())
on conflict (clock_code, version_no) do nothing;

-- PRIVACY and CLOCK decision actions (24 §4.10, §3.2; 35 R-112). Refusal and partial are two-person.
insert into standing.decision_action_types
  (action, owning_module, allowed_families, is_c4, is_c10, is_adverse, requires_second_approver,
   requires_field_qualification, requires_snapshot, min_reasoning_chars, default_commitments, allowed_actor_kinds) values
  ('PRIVACY/fulfil',  'support', '{PRIVACY}', false, false, false, false, false, false, 1,  '{C15}', '{staff,system}'),
  ('PRIVACY/partial', 'support', '{PRIVACY}', false, false, true,  true,  false, false, 40, '{C15}', '{staff}'),
  ('PRIVACY/refuse',  'support', '{PRIVACY}', false, false, true,  true,  false, false, 40, '{C15}', '{staff}'),
  ('PRIVACY/extend',  'support', '{PRIVACY}', false, false, false, false, false, false, 40, '{C15}', '{staff}'),
  ('CLOCK/privacy_identity_pause', 'support', '{CLOCK}', false, false, false, false, false, false, 1, '{C15}', '{staff}')
on conflict (action) do update set owning_module = excluded.owning_module, allowed_families = excluded.allowed_families,
  is_adverse = excluded.is_adverse, requires_second_approver = excluded.requires_second_approver,
  min_reasoning_chars = excluded.min_reasoning_chars, default_commitments = excluded.default_commitments, allowed_actor_kinds = excluded.allowed_actor_kinds;

-- PRIVACY reason codes into the draft taxonomy v1 (published is a two-person act after Legal, 18 §3.7).
insert into standing.reason_codes (reason_code_version_id, family, code, practitioner_label_key, description,
                                   required_evidence_types, min_evidence_count, excluded_sole_evidence_sources, standalone_banned, default_commitments)
select v.id, 'PRIVACY', c.code, 'standing.reason.PRIVACY.' || c.code, c.description, '{}'::text[], 0, '{}'::text[], false, '{C15}'::text[]
  from standing.reason_code_versions v
  cross join (values
    ('fulfilled',                 'The request was fulfilled in full.'),
    ('complexity',                'Extended because the request is complex (UK GDPR / GDPR Art. 12(3)).'),
    ('number_of_requests',        'Extended because of the number of requests (UK GDPR / GDPR Art. 12(3)).'),
    ('legal_obligation_to_retain','Refused or limited because a legal obligation requires retention.'),
    ('manifestly_unfounded',      'Refused because the request is manifestly unfounded or excessive.'),
    ('identity_not_verified',     'Refused because identity could not be verified in time.'),
    ('third_party_rights',        'Limited to protect the rights of other people.'),
    ('not_our_data',              'We are not the controller of the data requested.')
  ) as c(code, description)
 where v.version_no = 1 and v.status = 'draft'
on conflict (reason_code_version_id, family, code) do nothing;

select platform.apply_schema_ownership('support');
