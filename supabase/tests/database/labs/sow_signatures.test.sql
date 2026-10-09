-- labs.sow_signatures and labs.sow_signature_texts (13 §2.2, §4.3): labs.sow_signature_binds_to_hash,
-- labs.sow_signed_requires_all_parties (L11), countersignature last, append-only ledger, erasable companion,
-- cross-tenant denial.
begin;
\ir _fixtures.psql
select plan(26);

select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.labs_org(:'lab_a');
select tests.labs_org(:'lab_b');
select tests.labs_project(:'lab_a') as prj \gset
select tests.labs_sow_draft(:'lab_a', :'prj') as ver \gset

select throws_like(format($$ select tests.labs_sign(%L, %L, 'lab', repeat('a', 64)) $$, :'lab_a', :'ver'),
                   '%LABS.SOW_NOT_SENT%', 'labs.sow_signature_binds_to_hash (draft cannot be signed)');
select tests.labs_sow_send(:'ver') as hash \gset
select throws_like(format($$ select tests.labs_sign(%L, %L, 'lab', repeat('f', 64)) $$, :'lab_a', :'ver'),
                   '%LABS.SIGNATURE_HASH_MISMATCH%', 'labs.sow_signature_binds_to_hash');
select throws_like(format($$ select tests.labs_sign(%L, %L, 'pantheons', %L) $$, :'lab_a', :'ver', :'hash'),
                   '%LABS.COUNTERSIGN_BEFORE_LAB%', 'labs.sow_signatures_countersign_last');
select throws_like(format($$ update labs.sow_versions set status = 'signed', signed_at = now() where id = %L $$, :'ver'),
                   '%LABS.SOW_SIGNATURES_INCOMPLETE%', 'labs.sow_signed_requires_all_parties (no signatures)');
select tests.labs_sign(:'lab_a', :'ver', 'lab', :'hash') as sig_lab \gset
select throws_like(format($$ update labs.sow_versions set status = 'signed', signed_at = now() where id = %L $$, :'ver'),
                   '%LABS.SOW_SIGNATURES_INCOMPLETE%', 'labs.sow_signed_requires_all_parties (countersignature missing)');
select tests.labs_sign(:'lab_a', :'ver', 'pantheons', :'hash');
select lives_ok(format($$ update labs.sow_versions set status = 'signed', signed_at = now() where id = %L $$, :'ver'),
                'labs.sow_signed_requires_all_parties (all parties signed)');
select throws_like(format($$ insert into labs.sow_signatures (lab_org_id, sow_version_id, party, signer_role, typed_name_sha256, method,
                               signed_content_sha256) values (%L, %L, 'lab', 'company_signatory', repeat('1', 64), 'documenso', %L) $$,
                          :'lab_a', :'ver', :'hash'),
                   '%LABS.SOW_NOT_SENT%', 'labs.sow_signatures_closed_once_signed');

select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_signer'), :'lab_a');
select is(tests.visible_count('labs.sow_signatures'), 2, 'labs.rls.sow_signatures_tenant_reads');
select is(tests.visible_count('labs.sow_signature_texts'), 2, 'labs.rls.sow_signature_texts_tenant_reads');
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_engineer'), :'lab_a');
select is(tests.visible_count('labs.sow_signature_texts'), 0, 'labs.rls.sow_signature_texts_tenant_without_sow_read_denied');
select tests.reset_actor();

select tests.assert_append_only('labs.sow_signatures');
select tests.assert_append_only('labs.sow_signature_texts');
select tests.act_as_retention();
select lives_ok($$ delete from labs.sow_signature_texts $$, 'labs.rls.sow_signature_texts_retention_erases');
select tests.reset_actor();
select is((select count(*)::int from labs.sow_signatures where sow_version_id = :'ver'), 2, 'labs.sow_signatures_survive_erasure_of_names');
select tests.assert_cross_tenant_denied('labs.sow_signatures', :'lab_a', :'lab_b');
select tests.labs_project(:'lab_a') as prj2 \gset
select tests.labs_signed_sow(:'lab_a', :'prj2');
select tests.assert_cross_tenant_denied('labs.sow_signature_texts', :'lab_a', :'lab_b');

select * from finish();
rollback;
