-- vetting.ai_assist_summaries and vetting.case_notes (12 §2.2, §3.7, §4.8, §6.2): vetting.c8_ai_summary_cannot_decide
-- (VET-1: no path from an AI summary to a decision or result; the outcome hint is never readable through the request
-- role), staff ai_assist:read in field only, never practitioner- or lab-facing; case notes staff-only, soft-deleted
-- notes hidden, app_retention erases.
begin;
\ir _fixtures.psql
select plan(15);

select gen_random_uuid() as field \gset
select tests.make_practitioner() as prc \gset
select tests.make_staff(array['vetting_reviewer'], null, array[:'field']::uuid[]) as rev \gset
select tests.make_staff(array['vetting_reviewer'], null, array[gen_random_uuid()]) as rev_other \gset
select tests.make_staff(array['qa_lead']) as qa \gset
select tests.make_tenant('A') as lab_a \gset
select tests.vetting_application(:'prc', :'field') as apn \gset

insert into vetting.ai_assist_summaries (application_id, status, model, prompt_version, input_digest_sha256, claims, outcome_hint, generated_at)
values (:'apn', 'ready', 'claude-opus-5-5', 'assist_v1', repeat('9', 64), '[{"text": "Credential verified.", "evidence_refs": ["crd_x"]}]', 'admit', now());
select throws_like(format($$ insert into vetting.ai_assist_summaries (application_id, status) values (%L, 'ready') $$, :'apn'),
                   '%ck_ai_assist_summaries__ready%', 'vetting.ai_assist_summaries_ready_has_sourced_claims');

-- C8: no decision or result column can point at an AI summary, and both tables require a human decider and a DR.
select is_empty($$
  select table_name || '.' || column_name from information_schema.columns
   where table_schema = 'vetting' and table_name in ('vetting_decisions','qualification_results','vetting_decision_drafts')
     and column_name ~ '(^ai_|assist|summary_id|^model)'
$$, 'vetting.c8_ai_summary_cannot_decide');
select ok((select bool_and(not is_nullable::boolean) from (select case is_nullable when 'YES' then 'true' else 'false' end as is_nullable
            from information_schema.columns where table_schema = 'vetting'
             and ((table_name = 'vetting_decisions' and column_name in ('decided_by','decision_record_id'))
               or (table_name = 'qualification_results' and column_name in ('decided_by','decided_by_kind','decision_record_id')))) c),
          'vetting.c8_ai_summary_cannot_decide (decider and DR not null)');

select tests.act_as_staff(:'rev');
select is(tests.visible_count('vetting.ai_assist_summaries'), 1, 'vetting.rls.ai_assist_summaries_staff_in_field_reads');
select throws_like($$ select outcome_hint from vetting.ai_assist_summaries $$, '%permission denied%', 'vetting.c8_ai_summary_cannot_decide (outcome hint hidden)');
select tests.act_as_staff(:'rev_other');
select is(tests.visible_count('vetting.ai_assist_summaries'), 0, 'vetting.rls.ai_assist_summaries_staff_out_of_field_denied');
select tests.act_as_staff(:'qa');
select is(tests.visible_count('vetting.ai_assist_summaries'), 0, 'vetting.rls.ai_assist_summaries_staff_without_ai_assist_read_denied');
select tests.act_as_practitioner(:'prc');
select is(tests.visible_count('vetting.ai_assist_summaries'), 0, 'vetting.rls.ai_assist_summaries_never_practitioner_facing');
select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select is(tests.visible_count('vetting.ai_assist_summaries'), 0, 'vetting.rls.ai_assist_summaries_never_lab_facing');
select tests.reset_actor();

-- Case notes.
insert into vetting.case_notes (application_id, author_id, body) values (:'apn', :'rev', 'Credential call booked.'), (:'apn', :'rev', 'Removed note.');
update vetting.case_notes set deleted_at = now() where body = 'Removed note.';
select tests.act_as_staff(:'rev');
select is(tests.visible_count('vetting.case_notes'), 1, 'vetting.rls.case_notes_staff_reads_undeleted');
select tests.act_as_staff(:'rev_other');
select is(tests.visible_count('vetting.case_notes'), 0, 'vetting.rls.case_notes_staff_out_of_field_denied');
select tests.act_as_practitioner(:'prc');
select is(tests.visible_count('vetting.case_notes'), 0, 'vetting.rls.case_notes_practitioner_denied');
select tests.act_as_retention();
select lives_ok(format($$ delete from vetting.case_notes where application_id = %L $$, :'apn'), 'vetting.rls.case_notes_retention_erases');
select lives_ok(format($$ delete from vetting.ai_assist_summaries where application_id = %L $$, :'apn'), 'vetting.rls.ai_assist_summaries_retention_erases');
select tests.reset_actor();
select is((select count(*)::int from vetting.case_notes where application_id = :'apn') + (select count(*)::int from vetting.ai_assist_summaries where application_id = :'apn'),
          0, 'vetting.retention_erases_case_notes_and_summaries');

select * from finish();
rollback;
