-- vetting.vetting_texts (12 §2.2, 00 §8.4): erasable companion of append-only rows: hash bound to salt and body,
-- never updated, whole-row delete by app_retention only; owner and staff read through texts_owner_v / texts_staff_v.
begin;
\ir _fixtures.psql
select plan(12);

select tests.make_practitioner() as prc \gset
select tests.make_practitioner() as other_prc \gset
select tests.make_staff(array['vetting_reviewer']) as rev \gset
select tests.make_staff(array['legal_approver']) as legal \gset
select tests.make_tenant('A') as lab_a \gset
select tests.vetting_text(:'prc', 'what_would_change', 'A verified licence in the field.') as h1 \gset

select throws_like(format($$ insert into vetting.vetting_texts (sha256, salt, kind, body) values (repeat('a', 64), %L, 'decision_reasoning', 'x') $$,
                          extensions.gen_random_bytes(16)), '%ck_vetting_texts__hash%', 'vetting.vetting_texts_hash_bound_to_body');
select tests.act_as_practitioner(:'prc');
select is((select body from vetting.texts_owner_v where sha256 = :'h1'), 'A verified licence in the field.', 'vetting.rls.vetting_texts_owner_reads_through_view');
select tests.act_as_practitioner(:'other_prc');
select is((select count(*)::int from vetting.texts_owner_v), 0, 'vetting.rls.vetting_texts_other_practitioner_denied');
select tests.act_as_staff(:'rev');
select is((select count(*)::int from vetting.texts_staff_v where sha256 = :'h1'), 1, 'vetting.rls.vetting_texts_staff_reads_through_view');
select tests.act_as_staff(:'legal');
select is((select count(*)::int from vetting.texts_staff_v), 0, 'vetting.rls.vetting_texts_staff_without_grant_denied');
select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select is(tests.visible_count('vetting.vetting_texts'), 0, 'vetting.rls.vetting_texts_lab_denied');
select tests.reset_actor();
select tests.assert_append_only('vetting.vetting_texts');
select tests.act_as_retention();
select lives_ok(format($$ delete from vetting.vetting_texts where sha256 = %L $$, :'h1'), 'vetting.rls.vetting_texts_retention_erases');
select tests.reset_actor();
select is((select count(*)::int from vetting.vetting_texts where sha256 = :'h1'), 0, 'vetting.vetting_texts_erased');
select throws_like($$ truncate vetting.vetting_texts $$, '%APPEND_ONLY_VIOLATION%', 'vetting.vetting_texts_truncate_rejected');

select * from finish();
rollback;
