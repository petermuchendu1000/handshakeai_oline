-- record.record_descriptions, record_entries, entry_visibilities, record_settings, public_handles, share_links,
-- share_link_items, record_snapshots, verify_codes, record_texts, verify_lookup_counts, reference_letter_requests and
-- reference_letters (19 §2.2, §3.1–§3.8, §4.4, §6.2, §10.1 REC-1–REC-7, REC-13, REC-16, REC-17; C11, C13, C15; 35 R-079).
begin;
create extension if not exists pgtap with schema extensions;
grant usage on schema extensions to app_system, app_retention;
select * from no_plan();

select tests.make_practitioner() as prc_1 \gset
select tests.make_practitioner() as prc_2 \gset
select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.make_staff(array['delivery_lead']) as stf_delivery \gset
select tests.make_staff(array['support_agent']) as stf_support \gset
select tests.make_staff(array['comms_editor']) as stf_comms \gset
select tests.practitioner_user(:'prc_2') as prc2_user \gset
-- A retired key (no contention with the one-active-per-purpose index in parallel test runs); verify codes reference it by key_ref.
insert into platform.signing_keys (key_ref, purpose, public_key, fingerprint_sha256, status, activated_at, retired_at)
values ('rec-2026-10-cnrecordtest', 'record', 'cnrecordtestAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', encode(sha256('cnrecordtest'::bytea), 'hex'), 'retired', now(), now());
\set eng '''0192f2a0-0000-7000-8000-00000000e501'''

-- ---------------------------------------------------------------------------------------------------------
-- Record descriptions (tenant; C11, C13; REC-13 one effective description)
-- ---------------------------------------------------------------------------------------------------------
select tests.act_as_writer('record');
insert into record.record_descriptions (id, lab_org_id, engagement_id, version_no, kind, status, title, sector_label)
values ('0192f2a0-0000-7000-8000-00000000e601', :'lab_a', :eng, 1, 'sector_default', 'approved',
        'Expert evaluation engagement, cardiology', 'Frontier AI lab');
select throws_like(format($$ insert into record.record_descriptions (lab_org_id, engagement_id, version_no, kind, status, title, sector_label)
                             values (%L, %L, 2, 'sector_default', 'approved', 'Another default description', 'Frontier AI lab') $$, :'lab_a', :eng),
                   '%uq_record_descriptions__one_effective%', 'record.one_effective_description: one approved description per engagement');
select throws_like(format($$ insert into record.record_descriptions (lab_org_id, engagement_id, version_no, kind, status, title, sector_label,
                             named_credit_allowed, approval_due_on) values (%L, %L, 2, 'client_description', 'proposed', 'Clinical reasoning evaluation', 'Frontier AI lab', true, current_date + 5) $$, :'lab_a', :eng),
                   '%ck_record_descriptions__named_credit%', 'record.client_name_requires_permission_and_opt_in: named credit names the client');
insert into record.record_descriptions (id, lab_org_id, engagement_id, version_no, kind, status, title, sector_label, named_credit_allowed,
  client_display_name, approval_due_on, proposed_by_user_id)
values ('0192f2a0-0000-7000-8000-00000000e602', :'lab_a', :eng, 2, 'client_description', 'proposed', 'Clinical reasoning evaluation, cardiology',
        'Frontier AI lab', true, 'Canary Lab', current_date + 5, gen_random_uuid());
select tests.reset_actor();
select * from tests.assert_cross_tenant_denied('record.record_descriptions', :'lab_a', :'lab_b');
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_signer'), :'lab_a');
select is(tests.visible_count('record.record_descriptions'), 2, 'record.rls.record_descriptions_tenant_approver_reads');
select tests.act_as_staff(:'stf_delivery');
select is(tests.visible_count('record.record_descriptions'), 2, 'record.rls.record_descriptions_staff_proposer_reads');
select tests.act_as_staff(:'stf_comms');
select is(tests.visible_count('record.record_descriptions'), 0, 'record.rls.record_descriptions_staff_without_grant_denied');
select tests.act_as_writer('record');
select throws_like($$ update record.record_descriptions set title = 'Edited after approval, never' where id = '0192f2a0-0000-7000-8000-00000000e601' $$,
                   'RECORD.DESCRIPTION_FROZEN%', 'record.one_effective_description: an approved description is immutable');
update record.record_descriptions set status = 'superseded' where id = '0192f2a0-0000-7000-8000-00000000e601';
update record.record_descriptions set status = 'approved', decided_by_user_id = gen_random_uuid(), decided_at = now(), decision_dr_id = gen_random_uuid()
 where id = '0192f2a0-0000-7000-8000-00000000e602';
select throws_like($$ update record.record_descriptions set status = 'proposed' where id = '0192f2a0-0000-7000-8000-00000000e601' $$,
                   'RECORD.DESCRIPTION_FROZEN%', 'record.one_effective_description: a superseded description never returns');

-- ---------------------------------------------------------------------------------------------------------
-- Entries (REC-1, REC-2, REC-3, REC-16) and visibility (REC-5, REC-6)
-- ---------------------------------------------------------------------------------------------------------
insert into record.record_entries (id, lineage_id, practitioner_id, entry_type, status, source_type, source_id, engagement_id,
  record_description_id, description_state, role, started_on, facts)
values ('0192f2a0-0000-7000-8000-00000000e701', '0192f2a0-0000-7000-8000-00000000e701', :'prc_1', 'engagement', 'in_progress', 'placement',
        gen_random_uuid(), :eng, '0192f2a0-0000-7000-8000-00000000e602', 'pending_client', 'practitioner', '2026-01-05',
        '{"sector_label":"Frontier AI lab","briefs_accepted":12,"hours_logged":40}');
select throws_like(format($$ insert into record.record_entries (lineage_id, practitioner_id, entry_type, status, source_type, source_id, facts, finalised_at)
                             values (gen_random_uuid(), %L, 'qualification', 'final', 'qualification_result', gen_random_uuid(), '{"qualification_label":"Q","rate_minor":100}', now()) $$, :'prc_1'),
                   '%ck_record_entries__%', 'record.no_pay_on_record: facts with a pay key are refused');
select throws_like(format($$ insert into record.record_entries (id, lineage_id, practitioner_id, entry_type, status, source_type, source_id, facts, finalised_at)
                             select x, x, %L, 'level', 'final', 'level_assignment', gen_random_uuid(), '{"criteria_summary":[{"what":"x","hourly_earnings":1}]}', now()
                               from gen_random_uuid() x $$, :'prc_1'),
                   '%ck_record_entries__facts_no_pay%', 'record.no_pay_on_record: pay keys are refused at any depth');
select is(record.facts_have_no_pay_keys('{"briefs_accepted":3,"review_agreement_bps":7000,"standard_version_labels":["v1"]}'), true,
          'record.no_pay_on_record: Record facts without pay pass');
select is_empty($$ select c.relname || '.' || a.attname from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
                    where n.nspname = 'record' and c.relkind in ('r','v') and a.attnum > 0 and not a.attisdropped
                      and a.attname ~ '(_minor$|^amount|currency|earn|^pay_(?!rate_method_version_id|step_key))' $$,
                'record.no_pay_on_record: no pay, amount or currency column exists in the record schema (REC-3, P4)');

-- REC-16: no code for an in-progress entry or an unresolved description.
select throws_like($$ insert into record.verify_codes (code, practitioner_id, target_type, target_id, lineage_id, signing_key_ref, payload_sha256, signature, fingerprint)
                      select 'R7K2QM9XD', practitioner_id, 'record_entry', id, lineage_id, 'rec-2026-10-cnrecordtest', repeat('a', 64), decode(repeat('ab', 64), 'hex'),
                             '0000-0000-0000-0000-0000-0000-0000-0000' from record.record_entries where id = '0192f2a0-0000-7000-8000-00000000e701' $$,
                   'RECORD.CODE_TARGET_NOT_ELIGIBLE%', 'record.in_progress_not_shareable: an in-progress entry gets no verify code');
update record.record_entries set facts = facts || '{"briefs_accepted":14}' where id = '0192f2a0-0000-7000-8000-00000000e701';
update record.record_entries set status = 'final', finalised_at = now(), ended_on = '2026-06-30' where id = '0192f2a0-0000-7000-8000-00000000e701';
select throws_like($$ insert into record.verify_codes (code, practitioner_id, target_type, target_id, lineage_id, signing_key_ref, payload_sha256, signature, fingerprint)
                      select 'R7K2QM9XD', practitioner_id, 'record_entry', id, lineage_id, 'rec-2026-10-cnrecordtest', repeat('a', 64), decode(repeat('ab', 64), 'hex'),
                             '0000-0000-0000-0000-0000-0000-0000-0000' from record.record_entries where id = '0192f2a0-0000-7000-8000-00000000e701' $$,
                   'RECORD.CODE_TARGET_NOT_ELIGIBLE%', 'record.in_progress_not_shareable: a final entry awaiting the client description gets no code');
select throws_like($$ update record.record_entries set facts = '{"briefs_accepted":99}' where id = '0192f2a0-0000-7000-8000-00000000e701' $$,
                   'RECORD.ENTRY_FROZEN%', 'record.final_entry_immutable: a final entry never changes');
select throws_like($$ update record.record_entries set status = 'in_progress' where id = '0192f2a0-0000-7000-8000-00000000e701' $$,
                   'RECORD.ENTRY_FROZEN%', 'record.final_entry_immutable: a final entry never reopens');
select throws_like($$ delete from record.record_entries where id = '0192f2a0-0000-7000-8000-00000000e701' $$,
                   '%', 'record.final_entry_immutable: entries are never deleted');
-- Correction by supersession: a new version in the same lineage with a DR.
insert into record.record_entries (id, lineage_id, version_no, practitioner_id, entry_type, status, source_type, source_id, engagement_id,
  record_description_id, description_state, role, started_on, ended_on, facts, supersedes_id, supersede_reason, supersede_dr_id, finalised_at)
select '0192f2a0-0000-7000-8000-00000000e702', lineage_id, 2, practitioner_id, entry_type, 'final', source_type, source_id, engagement_id,
       record_description_id, 'resolved', role, started_on, ended_on, facts, id, 'description_approved', gen_random_uuid(), now()
  from record.record_entries where id = '0192f2a0-0000-7000-8000-00000000e701';
update record.record_entries set status = 'superseded', superseded_by_id = '0192f2a0-0000-7000-8000-00000000e702'
 where id = '0192f2a0-0000-7000-8000-00000000e701';
select is((select status from record.record_entries where id = '0192f2a0-0000-7000-8000-00000000e701'), 'superseded',
          'record.final_entry_immutable: a correction supersedes the final version');
select throws_like($$ update record.record_entries set superseded_by_id = null, status = 'final' where id = '0192f2a0-0000-7000-8000-00000000e701' $$,
                   'RECORD.ENTRY_FROZEN%', 'record.final_entry_immutable: a superseded version is terminal');

-- Verify code with its signed payload text (00 §8.4) and a letter-free snapshot.
insert into record.record_texts (text_sha256, salt, kind, body, practitioner_id)
select encode(sha256(s || convert_to(b, 'UTF8')), 'hex'), s, 'verify_payload', b, :'prc_1'
  from (select decode(repeat('01', 16), 'hex') s, '{"v":1,"holder_name":"Canary Name","facts":{"title":"Clinical reasoning evaluation"}}'::text b) x;
insert into record.verify_codes (id, code, practitioner_id, target_type, target_id, lineage_id, signing_key_ref, payload_sha256, payload_text_sha256,
  signature, fingerprint)
select '0192f2a0-0000-7000-8000-00000000e801', 'R7K2QM9XD', :'prc_1', 'record_entry', '0192f2a0-0000-7000-8000-00000000e702',
       '0192f2a0-0000-7000-8000-00000000e701', 'rec-2026-10-cnrecordtest', repeat('a', 64), t.text_sha256, decode(repeat('ab', 64), 'hex'),
       '0000-0000-0000-0000-0000-0000-0000-0000'
  from record.record_texts t where t.kind = 'verify_payload';
select throws_like($$ update record.verify_codes set signature = decode(repeat('cd', 64), 'hex') where id = '0192f2a0-0000-7000-8000-00000000e801' $$,
                   'RECORD.CODE_TERMINAL%', 'record.verify_code_signature_valid: signature columns never change');
select throws_like($$ insert into record.verify_codes (code, practitioner_id, target_type, target_id, lineage_id, signing_key_ref, payload_sha256, signature, fingerprint)
                      values ('ABCDEFGH1', gen_random_uuid(), 'record_entry', gen_random_uuid(), gen_random_uuid(), 'rec-unknown', repeat('a', 64),
                              decode(repeat('ab', 64), 'hex'), '0000-0000-0000-0000-0000-0000-0000-0000') $$,
                   '%', 'record.verify_code_signature_valid: a code names a registered signing key (platform.signing_keys, R-079)');

-- REC-5 (C13): the client name opt-in needs a description that allows named credit.
insert into record.entry_visibilities (practitioner_id, lineage_id) values (:'prc_1', '0192f2a0-0000-7000-8000-00000000e701');
select is((select visibility from record.entry_visibilities), 'private', 'record.default_private: a new entry is private (C15, D-18)');
select lives_ok($$ update record.entry_visibilities set show_client_name = true, visibility = 'public' where lineage_id = '0192f2a0-0000-7000-8000-00000000e701' $$,
                'record.client_name_requires_permission_and_opt_in: the owner may opt in when the client allowed named credit');
insert into record.record_descriptions (id, lab_org_id, engagement_id, version_no, kind, status, title, sector_label)
values ('0192f2a0-0000-7000-8000-00000000e603', :'lab_a', gen_random_uuid(), 1, 'sector_default', 'approved', 'Expert evaluation engagement, law', 'Frontier AI lab');
insert into record.record_entries (id, lineage_id, practitioner_id, entry_type, status, source_type, source_id, engagement_id,
  record_description_id, description_state, facts, finalised_at)
values ('0192f2a0-0000-7000-8000-00000000e703', '0192f2a0-0000-7000-8000-00000000e703', :'prc_1', 'engagement', 'final', 'placement',
        gen_random_uuid(), gen_random_uuid(), '0192f2a0-0000-7000-8000-00000000e603', 'resolved', '{}', now());
select throws_like(format($$ insert into record.entry_visibilities (practitioner_id, lineage_id, show_client_name) values (%L, '0192f2a0-0000-7000-8000-00000000e703', true) $$, :'prc_1'),
                   'RECORD.NAMED_CREDIT_NOT_ALLOWED%', 'record.client_name_requires_permission_and_opt_in: no client name without the client''s permission');

-- Settings and public handle defaults (REC-6).
insert into record.record_settings (practitioner_id, record_ref) values (:'prc_1', 'RC-7K2QMA');
insert into record.public_handles (id, practitioner_id, handle) values ('0192f2a0-0000-7000-8000-00000000e901', :'prc_1', 'canary-handle');
select is((select default_visibility from record.record_settings), 'private', 'record.default_private: Record defaults are private');
select is((select is_indexable from record.public_handles), false, 'record.public_page_noindex_default: a public handle is not indexable by default');
select throws_like(format($$ insert into record.public_handles (practitioner_id, handle) values (%L, 'Bad_Handle') $$, :'prc_2'),
                   '%ck_public_handles__handle%', 'record.public_handles.handle_mirrors_profile_check (35 R-014)');
select tests.reset_actor();

-- Public resolver: disabled pages show nothing; enabled pages show public final entries with the robots flag.
select tests.act_as_anon();
select is((select state from record.public_record('canary-handle')), 'not_shared', 'record.public_page_noindex_default: a disabled handle shows nothing');
select tests.act_as_writer('record');
update record.public_handles set status = 'enabled', enabled_at = now() where id = '0192f2a0-0000-7000-8000-00000000e901';
update record.record_settings set public_sections = '{masthead,engagements}' where practitioner_id = :'prc_1';
select tests.act_as_anon();
select results_eq($$ select state, is_indexable, jsonb_array_length(entries) from record.public_record('CANARY-HANDLE') $$,
                  $$ values ('enabled'::text, false, 1) $$, 'record.public_page_noindex_default: an enabled page is noindex unless the owner opts in');
select is((select entries -> 0 -> 'facts' ? 'hours_logged' from record.public_record('canary-handle')), false,
          'record.public_record.hours_hidden_unless_shown (Q-2.1, D-18)');
select is((select entries -> 0 ->> 'client_display_name' from record.public_record('canary-handle')), 'Canary Lab',
          'record.client_name_requires_permission_and_opt_in: the public page shows the client only with permission and opt-in');
select throws_ok($$ select * from record.public_handles $$, '42501', null, 'record.rls.public_handles_anon_no_table_access');

-- VerifyCode (19 §4.4): normalised, counted, never storing IP or referrer.
select results_eq($$ select state, code from record.verify_code('r7k-2qm-9xd') $$, $$ values ('valid'::text, 'R7K2QM9XD'::text) $$,
                  'record.verify_code.case_insensitive_normalised (35 R-015)');
select is((select payload ->> 'holder_name' from record.verify_code('R7K-2QM-9XD')), 'Canary Name', 'record.verify_code.valid_returns_signed_facts');
select is((select state from record.verify_code('ZZZ-ZZZ-ZZZ')), 'not_found', 'record.verify_code.not_found');
select is((select state from record.verify_code('<script>')), 'not_found', 'record.verify_code.malformed_is_not_found');
select tests.reset_actor();
select is((select sum(lookup_count)::int from record.verify_lookup_counts), 3, 'record.verify_lookup_stores_no_personal_data: lookups are counted by day and result (a malformed code never reaches the table)');
select is_empty($$ select a.attname from pg_attribute a where a.attrelid = 'record.verify_lookup_counts'::regclass and a.attnum > 0 and not a.attisdropped
                     and a.attname not in ('id','verify_code_id','lookup_on','result','lookup_count') $$,
                'record.verify_lookup_stores_no_personal_data: no IP, referrer or user-agent column');
select is((select array_agg(format_type(t, null)) from unnest((select proargtypes::oid[] from pg_proc where oid = 'record.verify_code(text)'::regprocedure)) t),
          array['text'], 'record.verify_lookup_stores_no_personal_data: the resolver takes the code only');
select tests.act_as_writer('record');
update record.verify_codes set status = 'revoked', revoked_reason = 'account_deleted', status_changed_at = now() where id = '0192f2a0-0000-7000-8000-00000000e801';
select tests.act_as_anon();
select results_eq($$ select state, payload from record.verify_code('R7K2QM9XD') $$, $$ values ('unavailable'::text, null::jsonb) $$,
                  'record.deletion_revokes_entry_codes: a revoked entry code after deletion shows no facts');
select tests.act_as_writer('record');
select throws_like($$ update record.verify_codes set status = 'valid', revoked_reason = null where id = '0192f2a0-0000-7000-8000-00000000e801' $$,
                   'RECORD.CODE_TERMINAL%', 'record.verify_codes.terminal_states');
select tests.reset_actor();
-- R-079: one active key per purpose (26's registry index, exercised from the Record side).
select is((select indexdef from pg_indexes where schemaname = 'platform' and indexname = 'uq_signing_keys__active_per_purpose'),
          'CREATE UNIQUE INDEX uq_signing_keys__active_per_purpose ON platform.signing_keys USING btree (purpose) WHERE (status = ''active''::text)',
          'record.one_active_signing_key: one active key per purpose, record included (26 registry index, R-079)');

-- ---------------------------------------------------------------------------------------------------------
-- Share links (REC-7): revoked and expired links leak nothing
-- ---------------------------------------------------------------------------------------------------------
select tests.act_as_writer('record');
insert into record.share_links (id, practitioner_id, kind, token_sha256, token_ciphertext, sections, max_views)
values ('0192f2a0-0000-7000-8000-00000000ea01', :'prc_1', 'private_link', encode(sha256(convert_to('canary-token-1', 'UTF8')), 'hex'), '\x01'::bytea,
        '{engagements}', 2);
insert into record.share_link_items (share_link_id, item_type, item_id, show_client_name)
values ('0192f2a0-0000-7000-8000-00000000ea01', 'record_entry_lineage', '0192f2a0-0000-7000-8000-00000000e701', false);
select tests.act_as_anon();
select results_eq($$ select state, jsonb_array_length(items) from record.share_link('canary-token-1') $$, $$ values ('active'::text, 1) $$,
                  'record.share_link.active_shows_current_versions');
select is((select items -> 0 ->> 'client_display_name' from record.share_link('canary-token-1')), null,
          'record.client_name_requires_permission_and_opt_in: a link item without the opt-in shows no client name');
select results_eq($$ select state, kind, items from record.share_link('canary-token-1') $$, $$ values ('expired'::text, null::text, null::jsonb) $$,
                  'record.revoked_link_leaks_nothing: a link past its view cap shows nothing');
select results_eq($$ select state, items from record.share_link('no-such-token') $$, $$ values ('not_found'::text, null::jsonb) $$,
                  'record.revoked_link_leaks_nothing: an unknown token shows nothing');
select tests.act_as_writer('record');
insert into record.share_links (id, practitioner_id, kind, token_sha256, token_ciphertext, sections)
values ('0192f2a0-0000-7000-8000-00000000ea02', :'prc_1', 'private_link', encode(sha256(convert_to('canary-token-2', 'UTF8')), 'hex'), '\x02'::bytea, '{engagements}');
update record.share_links set status = 'revoked', revoked_at = now() where id = '0192f2a0-0000-7000-8000-00000000ea02';
select throws_like($$ update record.share_links set status = 'active', revoked_at = null where id = '0192f2a0-0000-7000-8000-00000000ea02' $$,
                   'RECORD.LINK_TERMINAL%', 'record.revoked_link_leaks_nothing: a revoked link never reactivates');
select tests.act_as_anon();
select results_eq($$ select state, sections, items from record.share_link('canary-token-2') $$, $$ values ('withdrawn'::text, null::text[], null::jsonb) $$,
                  'record.revoked_link_leaks_nothing: a revoked link returns the withdrawn pattern with no details');
select tests.reset_actor();
select * from tests.assert_append_only('record.share_link_items');
select * from tests.assert_append_only('record.record_texts');
select tests.act_as_retention();
select lives_ok($$ delete from record.share_link_items where share_link_id = '0192f2a0-0000-7000-8000-00000000ea01' $$, 'record.share_link_items.retention_purges_with_link');
select lives_ok($$ delete from record.share_links where id = '0192f2a0-0000-7000-8000-00000000ea02' $$, 'record.share_links.retention_purges_revoked_links');
select is((select count(*)::int from record.share_links where status = 'active'), 0, 'record.share_links.retention_sees_terminal_links_only');
select tests.reset_actor();

-- Snapshots: queued -> rendered only; codes only for rendered non-MVP PDFs.
select tests.make_file('practitioner', null, :'prc_1') as pdf_file \gset
select tests.act_as_writer('record');
insert into record.record_snapshots (id, practitioner_id, sections, is_mvp_basic) values ('0192f2a0-0000-7000-8000-00000000eb01', :'prc_1', '{masthead}', true);
select throws_like($$ insert into record.verify_codes (code, practitioner_id, target_type, target_id, signing_key_ref, payload_sha256, signature, fingerprint)
                      select 'SNAP00001', practitioner_id, 'record_snapshot', id, 'rec-2026-10-cnrecordtest', repeat('a', 64), decode(repeat('ab', 64), 'hex'),
                             '0000-0000-0000-0000-0000-0000-0000-0000' from record.record_snapshots $$,
                   'RECORD.CODE_TARGET_NOT_ELIGIBLE%', 'record.in_progress_not_shareable: a queued or MVP-basic snapshot gets no code');
update record.record_snapshots set render_status = 'rendered', file_id = :'pdf_file' where id = '0192f2a0-0000-7000-8000-00000000eb01';
select throws_like($$ update record.record_snapshots set render_status = 'failed' where id = '0192f2a0-0000-7000-8000-00000000eb01' $$,
                   'APPEND_ONLY_VIOLATION%', 'record.record_snapshots.render_status_moves_once');
select throws_like($$ update record.record_snapshots set sections = '{levels}' where id = '0192f2a0-0000-7000-8000-00000000eb01' $$,
                   'APPEND_ONLY_VIOLATION%', 'record.record_snapshots.insert_only');

-- Letters: decline needs a reason and an alternative; a signed letter is frozen.
insert into record.reference_letter_requests (id, practitioner_id, field_id, purpose, covered_lineage_ids, signer_user_id, signer_assigned_at, status)
values ('0192f2a0-0000-7000-8000-00000000ec01', :'prc_1', gen_random_uuid(), 'general', array['0192f2a0-0000-7000-8000-00000000e701'::uuid],
        :'prc2_user', now(), 'drafting');
select throws_like($$ update record.reference_letter_requests set status = 'declined', decided_dr_id = gen_random_uuid() where id = '0192f2a0-0000-7000-8000-00000000ec01' $$,
                   '%ck_reference_letter_requests__declined%', 'record.letter_signer_same_field: a decline carries a reason, text and alternative (E-37)');
insert into record.reference_letters (id, request_id, template_version, draft_body, claims)
values ('0192f2a0-0000-7000-8000-00000000ed01', '0192f2a0-0000-7000-8000-00000000ec01', 'letter-v1', 'Draft body',
        '[{"claim_key":"engagement","entry_lineage_id":"0192f2a0-0000-7000-8000-00000000e701"}]');
select throws_like($$ update record.reference_letters set status = 'signed' where id = '0192f2a0-0000-7000-8000-00000000ed01' $$,
                   '%ck_reference_letters__signed%', 'record.letter_claims_trace_to_entries: a signed letter has its body hash, signer, DR and claims');
update record.reference_letters set status = 'signed', draft_body = null, body_sha256 = repeat('b', 64), signer_user_id = :'prc2_user', signed_at = now(),
       signed_dr_id = gen_random_uuid(), signer_role_label = 'Referee, Cardiology' where id = '0192f2a0-0000-7000-8000-00000000ed01';
select throws_like($$ update record.reference_letters set signer_role_label = 'Panel Lead' where id = '0192f2a0-0000-7000-8000-00000000ed01' $$,
                   'RECORD.LETTER_FROZEN%', 'record.reference_letters.signed_letter_frozen');
select tests.reset_actor();

-- ---------------------------------------------------------------------------------------------------------
-- RLS (19 §6.2): owner, signer, staff; labs and other practitioners denied; no self-service writes (REC-1)
-- ---------------------------------------------------------------------------------------------------------
select tests.act_as_practitioner(:'prc_1');
select is(tests.visible_count('record.record_entries'), 3, 'record.rls.record_entries_owner_reads_own');
select is(tests.visible_count('record.record_descriptions'), 2, 'record.rls.record_descriptions_owner_reads_bound_effective_only');
select is(tests.visible_count('record.verify_codes') + tests.visible_count('record.share_links') + tests.visible_count('record.record_snapshots'), 3,
          'record.rls.sharing_owner_reads_own');
select throws_ok(format($$ insert into record.record_entries (lineage_id, practitioner_id, entry_type, status, source_type, source_id, facts)
                           values (gen_random_uuid(), %L, 'engagement', 'in_progress', 'placement', gen_random_uuid(), '{}') $$, :'prc_1'),
                 '42501', null, 'record.entries_created_only_from_events: no practitioner can write a Record entry');
select throws_ok($$ update record.entry_visibilities set visibility = 'public' $$, '42501', null, 'record.rls.entry_visibilities_only_through_commands');
select tests.act_as_practitioner(:'prc_2');
select is(tests.visible_count('record.reference_letter_requests'), 1, 'record.rls.reference_letter_requests_signer_reads_assigned');
select is(tests.visible_count('record.reference_letters'), 1, 'record.rls.reference_letters_signer_reads_assigned');
select is(tests.visible_count('record.record_entries') + tests.visible_count('record.verify_codes'), 0, 'record.rls.record_entries_other_practitioner_denied');
select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select is(tests.visible_count('record.record_entries') + tests.visible_count('record.entry_visibilities') + tests.visible_count('record.verify_codes')
          + tests.visible_count('record.record_texts') + tests.visible_count('record.share_links'), 0, 'record.lab_summary_pseudonymous: labs read no Record table directly');
select tests.act_as_staff(:'stf_support');
select ok(tests.visible_count('record.record_entries') >= 3, 'record.rls.record_entries_staff_with_grant_reads');
select is(tests.visible_count('record.record_texts'), 0, 'record.rls.record_texts_staff_no_policy');
select tests.act_as_staff(:'stf_comms');
select is(tests.visible_count('record.record_entries'), 0, 'record.rls.record_entries_staff_without_grant_denied');
select tests.act_as_staff(:'stf_delivery');
select throws_ok($$ insert into record.record_entries (lineage_id, practitioner_id, entry_type, status, source_type, source_id, facts)
                    values (gen_random_uuid(), gen_random_uuid(), 'engagement', 'in_progress', 'placement', gen_random_uuid(), '{}') $$,
                 '42501', null, 'record.entries_created_only_from_events: no staff member can type a Record entry');
select tests.act_as_system();
select ok((select count(*) from record.rv_descriptions) >= 1 and (select count(*) from record.rv_sharing) >= 1
          and (select count(*) from record.rv_verifications) >= 1 and (select count(*) from record.rv_letters) >= 1,
          'record.rls.reporting_views_system_reads');
select tests.reset_actor();
select is_empty($$ select c.relname || ' ' || r.rolname from pg_class c join pg_namespace n on n.oid = c.relnamespace
                    cross join (values ('anon'),('authenticated')) r(rolname)
                   where n.nspname = 'record' and c.relname like 'rv\_%' and has_table_privilege(r.rolname, c.oid, 'select') $$,
                'record.rls.reporting_views_system_only (35 R-008)');

select * from finish();
rollback;
