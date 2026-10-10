-- 23's operational parameters and legal-hub registry (23 §2.2, §3.3, §4.4, §7; 00 §12.3).
-- Every N value 23 reads is a parameter with a value, so no command falls back to a literal
-- (content.material_change_needs_notice reads content.terms_change_notice_days).
begin;
create extension if not exists pgtap with schema extensions;
grant usage on schema extensions to app_system, app_retention;
select plan(10);

-- Parameters -------------------------------------------------------------------------------------------------
select is(
  (select count(*)::int from platform.config_parameters where owner_module = 'content'), 17,
  'content.parameters_seeded: every parameter 23 reads exists with owner_module content');

select is(
  (select count(*)::int from platform.config_parameters p
    where p.owner_module = 'content'
      and not exists (select 1 from platform.config_parameter_versions v where v.parameter_id = p.id)),
  0, 'content.parameters_seeded: every 23 parameter has at least one version (no fail-closed reads at MVP)');

select is((platform.get_parameter('content.consent_withdrawal_days', now())).value, '14'::jsonb,
          'content.consent_withdrawal_days: the published withdrawal window (M-14, 23 §4.6)');
select is((platform.get_parameter('content.terms_change_notice_days', now())).value, '30'::jsonb,
          'content.material_change_needs_notice: the notice period is 30 days (C19, S-13)');
select is((platform.get_parameter('content.benchmark_min_raters', now())).value, '5'::jsonb,
          'content.no_individual_human_rows: expert rows need at least 5 raters (00 §4, CNT-7)');
select is((platform.get_parameter('content.press_ack_business_days', now())).value, '1'::jsonb,
          'content.press_ack: acknowledgement within one business day (M-23)');

-- Legal-hub registry ------------------------------------------------------------------------------------------
-- Every registry row is one of the 13 keys of the check constraint, carries a unique route and names its S-page.
-- (The rows themselves are seeded unconditionally by the B5 forward fix, 20261010230300.)
select ok(
  (select count(*) = 0 from content.legal_documents d
    where d.key not in ('terms','privacy','privacy_practitioners','privacy_requests_form','practitioner_agreement',
                        'client_terms','dpa','cookies','subprocessors','accessibility','referral_terms',
                        'responsible_disclosure','work_log_policy')),
  'content.legal_hub_keys: every registry row is one of the 13 legal document keys (23 §2.2)');

select ok(
  (select count(*) = count(distinct route) from content.legal_documents),
  'content.legal_hub_routes: every legal document has its own route');

select ok(
  (select count(*) = 0 from content.legal_documents where page_id !~ '^[MS]-[0-9]{2}$'),
  'content.legal_hub_pages: every legal document names its S- or M- page (S-13 to S-21, M-11)');

-- A registry row with no version in force reads as "not published yet", never as a broken page.
select ok(
  (select count(*) = 0 from content.legal_documents d
    where d.current_version_id is not null
      and not exists (select 1 from content.legal_document_versions v
                       where v.id = d.current_version_id and v.status = 'in_force')),
  'content.legal_hub_pointer: current_version_id always points at the version in force (23 §3.3)');

select * from finish();
rollback;
