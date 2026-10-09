-- module: support
-- class: reference
-- forward-fix: routes are upserted by key and never deleted; a removed route is set `retired` (24 §3.6) by a later reference migration or the release sync (35 R-143).
--
-- The contact-route catalogue (24 §2.3 "Contact route catalogue (seed, MVP)"). In production `support/routes.ts` is the
-- source and support.sync_contact_routes mirrors it; this seed makes the catalogue exist from the first migration.
-- Clock targets are parameters read with getParameter (support.urgent_reply_business_hours, support.human_reply_business_hours,
-- support.lab_p*_…, support.privacy_response_days.<regime>), never stored here. Lab routes carry their default tier
-- (`SLA-SUPPORT-LAB-P3`, default priority p3); the ticket's sla_tier_clock_code follows its priority (24 §2.2).
-- Routes listed for several audiences keep the first one in `audience` and the rest in `also_audiences`.

with rows (key, audience, also_audiences, label_key, sla_clock_code, priority_required, default_priority, default_team,
           breach_escalation_role, context_link_kinds, redirect_kind, ai_answer_allowed, allows_aal1_session,
           visible_on_page_ids, sort_order) as (values
  ('pay', 'practitioner', '{}', 'E-53.topic.pay', 'SLA-SUPPORT-URGENT', false, null, 'finance', 'finance_approver',
   '{statement,pay_line,pay_dispute}', 'pay_query_suggest', true, false, '{E-53}', 10),
  ('good_standing', 'practitioner', '{}', 'E-53.topic.good_standing', 'SLA-SUPPORT-URGENT', false, null, 'advocacy', 'practitioner_advocate',
   '{account_review,appeal,ending_notice,decision_record}', 'standing_pages', false, false, '{E-53,E-39,E-41,E-43}', 20),
  ('briefs_workspace', 'practitioner', '{}', 'E-53.topic.briefs_workspace', 'SLA-SUPPORT-HUMAN', false, null, 'support', 'delivery_lead',
   '{brief,submission,review,challenge}', 'none', true, false, '{E-53}', 30),
  ('qualifications', 'practitioner', '{}', 'E-53.topic.qualifications', 'SLA-SUPPORT-HUMAN', false, null, 'support', 'vetting_reviewer',
   '{application,qualification_attempt}', 'none', true, false, '{E-53}', 40),
  ('account_security', 'practitioner', '{}', 'E-53.topic.account_security', 'SLA-SUPPORT-HUMAN', false, null, 'support', 'security_admin',
   '{message}', 'none', true, false, '{E-53}', 50),
  ('account_access', 'practitioner', '{visitor}', 'S-04.topic.account_access', 'SLA-SUPPORT-URGENT', false, null, 'security', 'security_admin',
   '{}', 'account_recovery', false, true, '{S-04,E-53}', 60),
  ('engagement_question', 'practitioner', '{}', 'E-53.topic.engagement_question', 'SLA-SUPPORT-HUMAN', false, null, 'delivery', 'delivery_lead',
   '{offer,engagement,engagement_notice,ending_notice}', 'none', false, false, '{E-17,E-25}', 70),
  ('something_else', 'practitioner', '{}', 'E-53.topic.something_else', 'SLA-SUPPORT-HUMAN', false, null, 'support', 'support_agent',
   '{error_ref,incident,record_entry,reference_letter}', 'none', true, false, '{E-53,S-07}', 80),
  ('safety_welfare', 'practitioner', '{}', 'E-53.topic.safety_welfare', null, false, null, 'welfare', 'welfare_lead',
   '{brief}', 'welfare_request', false, false, '{E-53}', 5),
  ('privacy', 'practitioner', '{lab,visitor}', 'E-49.topic.privacy', 'SLA-PRIVACY-RESPONSE', false, null, 'privacy', 'data_owner',
   '{data_export,privacy_request}', 'privacy_request', false, false, '{E-49,S-14}', 90),
  ('visitor_general', 'visitor', '{}', 'M-16.topic.visitor_general', 'SLA-SUPPORT-HUMAN', false, null, 'support', 'support_agent',
   '{}', 'none', true, false, '{M-16}', 100),
  ('accessibility', 'visitor', '{practitioner,lab}', 'S-19.topic.accessibility', 'SLA-SUPPORT-HUMAN', false, null, 'support', 'support_agent',
   '{}', 'none', false, false, '{S-19}', 110),
  ('security_report', 'visitor', '{}', 'S-21.topic.security_report', 'SLA-SUPPORT-URGENT', false, null, 'security', 'security_admin',
   '{}', 'none', false, false, '{S-21}', 120),
  ('broken_link', 'visitor', '{practitioner,lab}', 'S-06.topic.broken_link', null, false, null, 'content', 'content_designer',
   '{}', 'none', false, false, '{S-06}', 130),
  ('lab_delivery', 'lab', '{}', 'L-25.category.lab_delivery', 'SLA-SUPPORT-LAB-P3', true, 'p3', 'delivery', 'delivery_lead',
   '{project,delivery_batch,lab_issue,invoice,webhook_endpoint,incident}', 'none', false, false, '{L-25}', 200),
  ('lab_quality', 'lab', '{}', 'L-25.category.lab_quality', 'SLA-SUPPORT-LAB-P3', true, 'p3', 'delivery', 'delivery_lead',
   '{project,delivery_batch,lab_issue,invoice,webhook_endpoint,incident}', 'lab_issue_suggest', false, false, '{L-25}', 210),
  ('lab_standard', 'lab', '{}', 'L-25.category.lab_standard', 'SLA-SUPPORT-LAB-P3', true, 'p3', 'delivery', 'delivery_lead',
   '{project,delivery_batch,lab_issue,invoice,webhook_endpoint,incident}', 'none', false, false, '{L-25}', 220),
  ('lab_security', 'lab', '{}', 'L-25.category.lab_security', 'SLA-SUPPORT-LAB-P3', true, 'p3', 'security', 'security_admin',
   '{project,delivery_batch,lab_issue,invoice,webhook_endpoint,incident}', 'none', false, false, '{L-25}', 230),
  ('lab_billing', 'lab', '{}', 'L-25.category.lab_billing', 'SLA-SUPPORT-LAB-P3', true, 'p3', 'finance', 'finance_approver',
   '{project,delivery_batch,lab_issue,invoice,webhook_endpoint,incident}', 'none', false, false, '{L-25}', 240),
  ('lab_access', 'lab', '{}', 'L-25.category.lab_access', 'SLA-SUPPORT-LAB-P3', true, 'p3', 'delivery', 'delivery_lead',
   '{project,delivery_batch,lab_issue,invoice,webhook_endpoint,incident}', 'none', false, false, '{L-25}', 250),
  ('lab_other', 'lab', '{}', 'L-25.category.lab_other', 'SLA-SUPPORT-LAB-P3', true, 'p3', 'delivery', 'delivery_lead',
   '{project,delivery_batch,lab_issue,invoice,webhook_endpoint,incident}', 'none', false, false, '{L-25}', 260),
  ('system_rights_message_undelivered', 'system', '{}', 'A-31.route.system_rights_message_undelivered', 'SLA-SUPPORT-URGENT', false, null,
   'support', 'support_agent', '{message,account_review,ending_notice}', 'none', false, false, '{}', 300),
  ('system_webhook_disabled', 'system', '{}', 'A-31.route.system_webhook_disabled', 'SLA-SUPPORT-LAB-P3', false, null,
   'delivery', 'delivery_lead', '{webhook_endpoint}', 'none', false, false, '{L-25}', 310)
)
insert into support.contact_routes (key, audience, also_audiences, label_key, sla_clock_code, priority_required, default_priority,
  default_team, breach_escalation_role, context_link_kinds, redirect_kind, ai_answer_allowed, allows_aal1_session,
  visible_on_page_ids, sort_order, catalogue_version, status, synced_at)
select r.key, r.audience, r.also_audiences::text[], r.label_key, r.sla_clock_code, r.priority_required, r.default_priority,
       r.default_team, r.breach_escalation_role, r.context_link_kinds::text[], r.redirect_kind, r.ai_answer_allowed,
       r.allows_aal1_session, r.visible_on_page_ids::text[], r.sort_order, 1, 'active', now()
  from rows r
on conflict (key) do update
  set audience = excluded.audience, also_audiences = excluded.also_audiences, label_key = excluded.label_key,
      sla_clock_code = excluded.sla_clock_code, priority_required = excluded.priority_required,
      default_priority = excluded.default_priority, default_team = excluded.default_team,
      breach_escalation_role = excluded.breach_escalation_role, context_link_kinds = excluded.context_link_kinds,
      redirect_kind = excluded.redirect_kind, ai_answer_allowed = excluded.ai_answer_allowed,
      allows_aal1_session = excluded.allows_aal1_session, visible_on_page_ids = excluded.visible_on_page_ids,
      sort_order = excluded.sort_order, status = excluded.status, synced_at = excluded.synced_at;
