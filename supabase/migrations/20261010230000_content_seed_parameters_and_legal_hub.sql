-- module: content
-- class: expand
-- forward-fix: parameter values change only through new platform.config_parameter_versions rows
-- (SetConfigParameter, 26 §4.8); the legal-hub registry rows change only through the content sync. This migration
-- is never edited.
--
-- 23 Content & Benchmarks, module build: the operational parameters 23 reads (00 §12.3; 23 §2.2, §3, §4, §7) and the
-- legal-hub registry rows (content.legal_documents) for S-13–S-21, M-11 and M-12, whose text is MDX in the
-- repository (23 §4.1) and whose versions are inserted by content.PublishLegalDocumentVersion.
--
-- Decided in build (reported):
--   * Values no document states are the conservative choice, marked "Decided in build" in the description; the
--     published ones (C19.terms_change_notice_days, content.consent_withdrawal_days) are commitment-facing, so they
--     are seeded at the values the pages state (S-13 "at least 30 days before"; M-14 "no questions asked").
--   * C19.terms_change_notice_days belongs to 25's ops.commitment_parameters by 00 §12.3, but 23's domain guard must
--     read a value before 25 publishes one; it is seeded here as the platform parameter
--     `content.terms_change_notice_days` and 23 reads that key. Reported for 25 to take over.
--   * legal_documents.owner_staff_id is required and non-null, so a row is seeded only when a staff member holds
--     legal_approver; with none, the loop seeds nothing and the first SyncContentRelease creates the rows.

do $params$
declare
  r record;
  v_id uuid;
begin
  for r in
    select * from (values
      ('content.consent_withdrawal_days', 'int', 'days', '14'::jsonb,
       'Days after a revocation in which every copy outside the site is removed (23 §4.6; M-14 "remove within N days, no questions"). The site stops serving immediately.'),
      ('content.consent_expiry_warning_days', 'int', 'days', '14'::jsonb,
       'Warning sent to the content owner this many days before a consent expires (23 §3.4). Decided in build.'),
      ('content.terms_change_notice_days', 'int', 'days', '30'::jsonb,
       'Least notice before a material legal change takes effect (C19.terms_change_notice_days; S-13 "at least 30 days before"; 23 §4.4). 25 owns the commitment parameter; this is the value 23 guards on until then.'),
      ('content.cookie_consent_months', 'int', 'months', '12'::jsonb,
       'Months an analytics choice lasts before the banner returns (23 §4.9; recorded in platform.analytics_consents per 35 R-127).'),
      ('content.benchmark_min_items', 'int', null, '100'::jsonb,
       'Default minimum items for a benchmark version; results below it are not published (23 §2.2 benchmark_versions.min_n_items). Decided in build.'),
      ('content.benchmark_min_raters', 'int', null, '5'::jsonb,
       'Least raters for an expert_panel or expert_ceiling row; below it the row is suppressed (00 §4; 23 CNT-7).'),
      ('content.document_request_business_days', 'int', 'business_days', '5'::jsonb,
       'Business days to answer a diligence document request (23 §2.2 document_requests.due_at; L-26). Decided in build.'),
      ('content.press_ack_business_days', 'int', 'business_days', '1'::jsonb,
       'Business days to acknowledge a press or Open Door request (23 §2.2 press_requests.ack_due_at; M-23).'),
      ('content.subscription_confirm_days', 'int', 'days', '7'::jsonb,
       'Days a double-opt-in subscription token stays valid (23 §3.8 "token valid within 7 days").'),
      ('content.unsubscribed_retention_days', 'int', 'days', '30'::jsonb,
       'Days after unsubscribing before the subscription row is deleted by retention (23 §2.2, §7).'),
      ('content.article_feedback_min_votes', 'int', null, '5'::jsonb,
       'Votes an article needs before its unhelpful share appears in GetContentHealth (23 §5.2). Decided in build.'),
      ('content.figure_stale_days', 'int', 'days', '120'::jsonb,
       'A Ledger figure older than this gets the "Older than one quarter" notice tag (23 §4.3).'),
      ('content.help_search_min_rank_bps', 'bps', 'bps', '100'::jsonb,
       'Full-text rank below which the help search falls back to the trigram match on titles (23 §4.5). Decided in build.'),
      ('content.help_search_trigram_similarity_bps', 'bps', 'bps', '3000'::jsonb,
       'Trigram similarity a title needs to be offered as a typo-tolerant match (23 §4.5). Decided in build.'),
      ('content.lint_rule_version', 'int', null, '1'::jsonb,
       'Version of the content:lint rule set recorded on every document version (23 §2.2 lint_rule_version).'),
      ('content.frontmatter_schema_version', 'int', null, '1'::jsonb,
       'Version of the frontmatter zod schemas recorded on every document version (23 §2.2).'),
      ('content.sync_batch_size', 'int', null, '200'::jsonb,
       'Manifest entries one SyncContentRelease call applies (23 §4.1, §7). Decided in build.')
    ) as t(key, value_type, unit, value, description)
  loop
    insert into platform.config_parameters (key, owner_module, value_type, unit, description)
    values (r.key, 'content', r.value_type, r.unit, r.description)
    on conflict (key) do update set description = excluded.description, unit = excluded.unit
    returning id into v_id;
    insert into platform.config_parameter_versions (parameter_id, version_no, value, effective_from, reason, set_by_user_id)
    values (v_id, 1, r.value, pg_catalog.now(), 'Build default from 23 and the module build report',
            '00000000-0000-0000-0000-000000000000')
    on conflict (parameter_id, version_no) do nothing;
  end loop;
end
$params$;

-- ---------------------------------------------------------------------------------------------------------
-- Legal-hub registry (23 §2.2 content.legal_documents; S-13–S-21, M-11, M-12). Text and versions arrive through
-- the MDX sync; these rows reserve the route and the hub group so GetLegalDocument answers before the first
-- version exists ("not published yet" rather than a 404 on an unknown key).
-- ---------------------------------------------------------------------------------------------------------
do $legal$
declare
  r record;
  v_owner uuid;
begin
  select sm.id into v_owner
    from iam.staff_members sm
    join iam.access_grants g on g.staff_member_id = sm.id
    join iam.roles ro on ro.id = g.role_id
   where ro.code = 'legal_approver' and sm.status = 'active' and g.expires_at > pg_catalog.now()
   order by sm.created_at
   limit 1;
  if v_owner is null then
    -- No legal approver exists yet: the first SyncContentRelease creates these rows with the approver of record.
    return;
  end if;
  for r in
    select * from (values
      ('terms',                  'S-13', '/legal/terms',                   'everyone',      'everyone'),
      ('privacy',                'S-14', '/legal/privacy',                 'everyone',      'everyone'),
      ('privacy_practitioners',  'S-14', '/legal/privacy/practitioners',   'practitioners', 'practitioners'),
      ('privacy_requests_form',  'S-14', '/legal/privacy/requests',        'everyone',      'everyone'),
      ('practitioner_agreement', 'S-15', '/legal/practitioner-agreement',  'practitioners', 'practitioners'),
      ('client_terms',           'S-16', '/legal/client-terms',            'labs',          'labs'),
      ('dpa',                    'S-16', '/legal/dpa',                     'labs',          'labs'),
      ('cookies',                'S-17', '/legal/cookies',                 'everyone',      'everyone'),
      ('subprocessors',          'S-18', '/legal/subprocessors',           'everyone',      'security'),
      ('accessibility',          'S-19', '/legal/accessibility',           'everyone',      'everyone'),
      ('referral_terms',         'S-20', '/legal/referral-terms',          'practitioners', 'practitioners'),
      ('responsible_disclosure', 'S-21', '/security/disclosure',           'everyone',      'security'),
      ('work_log_policy',        'M-11', '/work-log-policy',               'practitioners', 'practitioners')
    ) as t(key, page_id, route, audience, hub_group)
  loop
    insert into content.legal_documents (key, page_id, route, audience, hub_group, owner_staff_id)
    values (r.key, r.page_id, r.route, r.audience, r.hub_group, v_owner)
    on conflict (key) do update set page_id = excluded.page_id, audience = excluded.audience, hub_group = excluded.hub_group;
  end loop;
end
$legal$;

select platform.apply_schema_ownership('content');
