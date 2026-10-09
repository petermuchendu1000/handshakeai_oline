-- Offers, terms revisions, document signatures and their erasable texts (14 §2.2, §3.9, §4.6–§4.7, §6.2, §10.1).
-- Test IDs: staffing.offer_revision_never_lowers_terms (I-8, C3), staffing.offer_pays_less_label_mandatory (I-10),
-- staffing.offer_requires_sector_label (I-9, C13), staffing.offer_monitoring_matches_listing (database part: a
-- monitoring policy is always stated and proctoring needs its disclosure, C9), staffing.signature_binds_document_hash
-- (I-17, C19), staffing.uniqueness_constraints (one open offer per practitioner and engagement), RLS and append-only.
begin;
create extension if not exists pgtap with schema extensions;
select plan(55);

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.make_practitioner() as prc \gset
select tests.make_practitioner() as prc2 \gset
select tests.make_staff(array['delivery_lead'], array[:'lab_a']::uuid[]) as dl_a \gset
select tests.make_staff(array['finance_approver']) as fin \gset
select tests.practitioner_user(:'prc') as prc_user \gset

select tests.stf_offer(:'lab_a', :'prc', 'sent') as ofr \gset
select tests.stf_offer(:'lab_b', :'prc2', 'sent') as ofr_b \gset

-- Revision 2 helper: inserts a revision with the given terms (hash computed) as writer_staffing.
create function pg_temp.revise(p_offer uuid, p_no int, p_terms jsonb, p_wind bigint default 285000, p_pays_less boolean default false,
                               p_compared bigint default null) returns void language plpgsql as $$
begin
  insert into staffing.offer_revisions (lab_org_id, offer_id, revision_no, terms, terms_sha256, change_reason_sha256, pays_less,
                                        pays_less_compared_placement_id, pays_less_compared_rate_minor, wind_down_example_minor)
  select o.lab_org_id, o.id, p_no, p_terms, tests.stf_terms_sha256(p_terms), repeat('b', 64), p_pays_less,
         case when p_compared is not null then gen_random_uuid() end, p_compared, p_wind
    from staffing.offers o where o.id = p_offer;
end $$;

-- ---------------------------------------------------------------------------------------------------------
-- I-8 / C3: revisions never lower terms
-- ---------------------------------------------------------------------------------------------------------
select tests.act_as_writer('staffing');
select throws_like(format('select pg_temp.revise(%L, 2, tests.stf_terms(9000))', :'ofr'), 'STAFFING.REVISION_WORSENS_TERMS%',
                   'staffing.offer_revision_never_lowers_terms: a lower rate is refused');
select throws_like(format('select pg_temp.revise(%L, 2, tests.stf_terms(9500, 7))', :'ofr'), 'STAFFING.REVISION_WORSENS_TERMS%',
                   'staffing.offer_revision_never_lowers_terms: fewer notice days are refused');
select throws_like(format('select pg_temp.revise(%L, 2, tests.stf_terms(9500), 100)', :'ofr'), 'STAFFING.REVISION_WORSENS_TERMS%',
                   'staffing.offer_revision_never_lowers_terms: a lower wind-down example is refused');
select throws_like(format('select pg_temp.revise(%L, 2, tests.stf_terms(9500, 14, repeat(''d'',64), ''Frontier AI lab'', ''output_only_work_log'', ''EUR''))', :'ofr'),
                   'STAFFING.REVISION_WORSENS_TERMS%', 'staffing.offer_revision_never_lowers_terms: the currency never changes');
select throws_like(format('select pg_temp.revise(%L, 2, jsonb_set(tests.stf_terms(9500), ''{documents,0,summaryVersionRef}'', ''null''))', :'ofr'),
                   'STAFFING.REVISION_WORSENS_TERMS%', 'staffing.offer_revision_never_lowers_terms: a plain summary is never removed');
select throws_like(format('select pg_temp.revise(%L, 3, tests.stf_terms(9900))', :'ofr'), 'STAFFING.REVISION_OUT_OF_ORDER%',
                   'staffing.offer_revision_never_lowers_terms: revisions follow each other');
select lives_ok(format('select pg_temp.revise(%L, 2, tests.stf_terms(9900, 21))', :'ofr'),
                'staffing.offer_revision_never_lowers_terms: a better revision is accepted');
select is((select current_revision_no from staffing.offers where id = :'ofr'), 2,
          'staffing.offer_revision_never_lowers_terms: the offer follows its newest revision');
select throws_like(format($f$insert into staffing.offer_revisions (lab_org_id, offer_id, revision_no, terms, terms_sha256, change_reason_sha256,
                                pays_less, wind_down_example_minor) values (%L, %L, 3, tests.stf_terms(9900, 21), repeat('0', 64), repeat('b', 64), false, 285000)$f$,
                          :'lab_a', :'ofr'),
                   'STAFFING.TERMS_HASH_MISMATCH%', 'staffing.signature_binds_document_hash: terms_sha256 is the canonical hash of the terms');
select tests.reset_actor();

-- ---------------------------------------------------------------------------------------------------------
-- I-10 pays less; I-9 sector label and monitoring
-- ---------------------------------------------------------------------------------------------------------
select tests.act_as_writer('staffing');
select throws_like(format('select pg_temp.revise(%L, 3, tests.stf_terms(9900, 21), 285000, false, 12000)', :'ofr'),
                   'STAFFING.PAYS_LESS_LABEL_REQUIRED%', 'staffing.offer_pays_less_label_mandatory: below the compared rate needs the label');
select throws_like(format($f$insert into staffing.offer_revisions (lab_org_id, offer_id, revision_no, terms, terms_sha256, change_reason_sha256,
                                pays_less, wind_down_example_minor) values (%L, %L, 3, tests.stf_terms(9900, 21), tests.stf_terms_sha256(tests.stf_terms(9900, 21)),
                                repeat('b', 64), true, 285000)$f$, :'lab_a', :'ofr'),
                   '%ck_offer_revisions__pays_less%', 'staffing.offer_pays_less_label_mandatory: the label carries its comparison');
select lives_ok(format('select pg_temp.revise(%L, 3, tests.stf_terms(9900, 21), 285000, true, 12000)', :'ofr'),
                'staffing.offer_pays_less_label_mandatory: labelled revision accepted');
select throws_like(format('select pg_temp.revise(%L, 4, tests.stf_terms(9900, 21), 285000, false, null)', :'ofr'),
                   'STAFFING.PAYS_LESS_LABEL_REQUIRED%', 'staffing.offer_pays_less_label_mandatory: the label cannot be cleared while the rate is still lower');
select throws_like(format('select pg_temp.revise(%L, 4, tests.stf_terms(9900, 21, repeat(''d'',64), ''''), 285000, true, 12000)', :'ofr'),
                   '%ck_offer_revisions__sector_label%', 'staffing.offer_requires_sector_label: an empty sector label is refused');
select throws_like(format('select pg_temp.revise(%L, 4, tests.stf_terms(9900, 21, repeat(''d'',64), ''Lab'', ''client_proctoring''), 285000, true, 12000)', :'ofr'),
                   '%ck_offer_revisions__monitoring%', 'staffing.offer_monitoring_matches_listing: proctoring needs its disclosure reference');
select throws_like(format('select pg_temp.revise(%L, 4, tests.stf_terms(9900, 21, repeat(''d'',64), ''Lab'', ''screen_recording''), 285000, true, 12000)', :'ofr'),
                   '%ck_offer_revisions__monitoring%', 'staffing.offer_monitoring_matches_listing: only the published monitoring policies exist');
select tests.reset_actor();

-- ---------------------------------------------------------------------------------------------------------
-- Offer state machine and uniqueness
-- ---------------------------------------------------------------------------------------------------------
select throws_like(format($f$select tests.stf_offer(%L, %L, 'draft', null, (select engagement_id from staffing.offers where id = %L))$f$,
                          :'lab_a', :'prc', :'ofr'),
                   '%uq_offers__open_per_practitioner_engagement%', 'staffing.uniqueness_constraints: one open offer per practitioner and engagement');
select throws_like(format($f$update staffing.offers set status = 'accepted', accepted_at = now(), accepted_revision_no = 2,
                             monitoring_policy_ack_version_ref = 'M-11@1' where id = %L$f$, :'ofr'),
                   '%ck_offers__accepted_revision_no%', 'staffing.offer_revision_never_lowers_terms: acceptance binds the current revision');
select throws_like(format($f$update staffing.offers set status = 'accepted', accepted_at = now(), accepted_revision_no = 3 where id = %L$f$, :'ofr'),
                   '%ck_offers__accepted%', 'staffing.offers: acceptance records the monitoring policy acknowledged (35 R-161)');
update staffing.offers set status = 'accepted', accepted_at = now(), accepted_revision_no = 3, monitoring_policy_ack_version_ref = 'M-11@1'
 where id = :'ofr';
select throws_like(format('select pg_temp.revise(%L, 4, tests.stf_terms(9999, 21), 285000, true, 12000)', :'ofr'), 'STAFFING.OFFER_CLOSED%',
                   'staffing.offer_revision_never_lowers_terms: an accepted offer is not revised');
select throws_like(format($f$update staffing.offers set status = 'declined', declined_at = now() where id = %L$f$, :'ofr'),
                   'STAFFING.INVALID_TRANSITION%', 'staffing.offers: an accepted offer is not declined');

-- ---------------------------------------------------------------------------------------------------------
-- I-17 / C19: signatures bind the document hash of the accepted revision
-- ---------------------------------------------------------------------------------------------------------
insert into staffing.document_signature_texts (sha256, salt, lab_org_id, kind, body)
select encode(sha256(s || convert_to('Canary Practitioner', 'UTF8')), 'hex'), s, :'lab_a', 'typed_name', 'Canary Practitioner'
  from (select '\x00112233445566778899aabbccddeeff'::bytea as s) x;
select encode(sha256('\x00112233445566778899aabbccddeeff'::bytea || convert_to('Canary Practitioner', 'UTF8')), 'hex') as name_sha \gset
select terms_sha256 as rev3_sha from staffing.offer_revisions where offer_id = :'ofr' and revision_no = 3 \gset
select terms_sha256 as rev1_sha from staffing.offer_revisions where offer_id = :'ofr' and revision_no = 1 \gset
create function pg_temp.sign(p_offer uuid, p_doc_sha text, p_terms_sha text, p_name_sha text, p_signer text default 'practitioner',
                             p_lab uuid default null) returns void language plpgsql as $$
begin
  insert into staffing.document_signatures (lab_org_id, offer_id, document_kind, document_version_ref, document_sha256, summary_version_ref,
                                            offer_terms_sha256, signer_kind, signer_user_id, typed_name_sha256, signed_at, ip_region, decision_record_id)
  select coalesce(p_lab, o.lab_org_id), o.id, 'engagement_terms', 'lgv_terms_v1', p_doc_sha, 'sum_terms_v1', p_terms_sha, p_signer,
         (select a.user_id from tests.actors a where a.practitioner_id = o.practitioner_id), p_name_sha, now(), 'GB-ENG', gen_random_uuid()
    from staffing.offers o where o.id = p_offer;
end $$;
select tests.act_as_writer('staffing');
select throws_like(format('select pg_temp.sign(%L, %L, %L, %L)', :'ofr', repeat('e', 64), :'rev3_sha', :'name_sha'), 'STAFFING.DOCUMENT_CHANGED%',
                   'staffing.signature_binds_document_hash: a different document hash is refused');
select throws_like(format('select pg_temp.sign(%L, %L, %L, %L)', :'ofr', repeat('d', 64), :'rev1_sha', :'name_sha'), 'STAFFING.OFFER_CLOSED%',
                   'staffing.signature_binds_document_hash: an earlier revision''s terms are not the accepted terms');
select throws_like(format('select pg_temp.sign(%L, %L, %L, %L)', :'ofr', repeat('d', 64), repeat('9', 64), :'name_sha'), 'STAFFING.DOCUMENT_CHANGED%',
                   'staffing.signature_binds_document_hash: an unknown terms hash is refused');
select throws_like(format('select pg_temp.sign(%L, %L, %L, %L)', :'ofr', repeat('d', 64), :'rev3_sha', repeat('7', 64)), 'STAFFING.SIGNATURE_TEXT_MISSING%',
                   'staffing.signature_binds_document_hash: the typed name is stored first (companion text)');
select throws_like(format('select pg_temp.sign(%L, %L, %L, %L, ''company'')', :'ofr', repeat('d', 64), :'rev3_sha', :'name_sha'),
                   'STAFFING.COUNTERSIGN_BEFORE_SIGNATURE%', 'staffing.signature_binds_document_hash: countersignature follows the practitioner''s');
select lives_ok(format('select pg_temp.sign(%L, %L, %L, %L)', :'ofr', repeat('d', 64), :'rev3_sha', :'name_sha'),
                'staffing.signature_binds_document_hash: the exact hash of the accepted revision is signed');
select throws_like(format('select pg_temp.sign(%L, %L, %L, %L)', :'ofr', repeat('d', 64), :'rev3_sha', :'name_sha'),
                   '%uq_document_signatures__offer_doc_signer%', 'staffing.uniqueness_constraints: one signature per document hash and signer');
select tests.reset_actor();
select throws_like($$ insert into staffing.document_signature_texts (sha256, salt, lab_org_id, kind, body)
                      values (repeat('a', 64), '\x00112233445566778899aabbccddeeff', gen_random_uuid(), 'typed_name', 'Someone') $$,
                   '%ck_document_signature_texts__hash%', 'staffing.document_signature_texts: the hash is the salted hash of the text');

-- ---------------------------------------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------------------------------------
select tests.act_as_practitioner(:'prc');
select is((select count(*)::int from staffing.offers), 1, 'staffing.rls.offers_owner_reads_own');
select is((select count(*)::int from staffing.offer_revisions), 3, 'staffing.rls.offer_revisions_owner_reads_own');
select is((select count(*)::int from staffing.document_signatures), 1, 'staffing.rls.document_signatures_owner_reads_own');
select is((select count(*)::int from staffing.document_signature_texts), 1, 'staffing.rls.document_signature_texts_owner_reads_own');
select tests.act_as_practitioner(:'prc2');
select is((select count(*)::int from staffing.offer_revisions where offer_id = :'ofr'), 0, 'staffing.rls.offer_revisions_other_practitioner_denied');
select tests.act_as_staff(:'dl_a');
select is((select count(*)::int from staffing.document_signature_texts), 0, 'staffing.rls.document_signature_texts_staff_denied (RevealPii only)');
select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select is((select count(*)::int from staffing.offers) + (select count(*)::int from staffing.document_signatures), 0,
          'staffing.lab_read_models_pseudonymous: labs read no offer or signature row');
select tests.reset_actor();
select tests.assert_append_only('staffing.offer_revisions');
select tests.assert_append_only('staffing.document_signatures');
select tests.assert_append_only('staffing.document_signature_texts');
select tests.act_as_retention();
select lives_ok($$ delete from staffing.document_signature_texts $$, 'staffing.document_signature_texts: erased whole by app_retention (35 R-126)');
select tests.reset_actor();
select is((select count(*)::int from staffing.document_signatures), 1, 'staffing.document_signatures: the signature row survives erasure of its text');
select * from tests.assert_cross_tenant_denied('staffing.offers', :'lab_a', :'lab_b');
select * from tests.assert_cross_tenant_denied('staffing.offer_revisions', :'lab_a', :'lab_b');

select * from finish();
rollback;
