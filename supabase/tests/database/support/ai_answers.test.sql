-- support.ai_answers (24 §2.2, §3.7, §4.3; C8, I-3, I-4): labelled, sourced, never a gate; feedback set once.
begin;
select no_plan();

select tests.make_practitioner() as prc_1 \gset
select tests.make_practitioner() as prc_2 \gset
select tests.practitioner_user(:'prc_1') as u1 \gset
select tests.make_staff(array['support_agent']) as agent \gset
select tests.make_staff(array['qa_lead']) as no_support \gset

create function pg_temp.answer(p_route text, p_status text, p_sources int, p_block text default null) returns uuid language sql as $$
  insert into support.ai_answers (purpose, requester_user_id, contact_route_id, question_text, question_sha256, answer_text,
    source_document_version_ids, status, block_reason, model, prompt_version, scrub_rule_version)
  select 'requester_instant', current_setting('test.u1')::uuid, r.id, 'When am I paid?', repeat('a', 64),
         case when p_status = 'generated' then 'Pay is sent on the pay date shown on E-29.' end,
         array(select gen_random_uuid() from generate_series(1, p_sources)), p_status, p_block, 'claude-opus-5-5', 1, 1
    from support.contact_routes r where r.key = p_route
  returning id;
$$;
grant execute on all functions in schema pg_temp to public;
select set_config('test.u1', :'u1', true) as ignored \gset

select pg_temp.answer('pay', 'generated', 2) as a1 \gset
select throws_like($$ select pg_temp.answer('good_standing', 'generated', 1) $$, 'SUPPORT.AI_NOT_ALLOWED_FOR_ROUTE%',
                   'support.llm_payload_minimised: no AI answer on the Good Standing route');
select throws_like($$ select pg_temp.answer('safety_welfare', 'generated', 1) $$, 'SUPPORT.AI_NOT_ALLOWED_FOR_ROUTE%',
                   'support.welfare_route_bypasses_ai_and_queue: no AI answer on the safety route');
select throws_ok($$ select pg_temp.answer('pay', 'generated', 0) $$, '23514', null,
                 'support.ai_answer_unsourced_number_blocked: a generated answer cites at least one source');
select throws_ok($$ select pg_temp.answer('pay', 'blocked', 1) $$, '23514', null,
                 'support.ai_answer_unsourced_number_blocked: a blocked answer records why (unsourced_number, banned_words, …)');
select lives_ok($$ select pg_temp.answer('pay', 'blocked', 1, 'unsourced_number') $$,
                'support.ai_answer_unsourced_number_blocked: blocked with reason unsourced_number, nothing shown');
select throws_ok($$ insert into support.ai_answers (purpose, contact_route_id, question_sha256, status, model, prompt_version, scrub_rule_version)
                    select 'staff_draft', id, repeat('a', 64), 'failed', 'claude-opus-5-5', 1, 1 from support.contact_routes where key = 'pay' $$,
                 '23514', null, 'support.ai_answers.staff_draft_belongs_to_a_ticket');

-- Feedback once (E-53), status never changes, retention erases texts.
select tests.act_as_writer('support');
select lives_ok(format($$ update support.ai_answers set was_helpful = true, sent_anyway = false where id = %L $$, :'a1'),
                'support.ai_answer_never_blocks_send: feedback records helpful without sending');
select throws_like(format($$ update support.ai_answers set was_helpful = false where id = %L $$, :'a1'),
                   'SUPPORT.ALREADY_RECORDED%', 'support.ai_answers.feedback_set_once');
select throws_like(format($$ update support.ai_answers set status = 'blocked', block_reason = 'policy' where id = %L $$, :'a1'),
                   'SUPPORT.ALREADY_RECORDED%', 'support.ai_answers.status_set_once (24 §3.7)');
select tests.act_as_retention();
select lives_ok(format($$ update support.ai_answers set question_text = null, answer_text = null where id = %L $$, :'a1'),
                'support.erase_on_account_deletion: AI answer texts are erased');
select throws_like(format($$ update support.ai_answers set answer_text = 'rewritten' where id = %L $$, :'a1'),
                   'APPEND_ONLY_VIOLATION%', 'support.erase_on_account_deletion: retention only erases');
select lives_ok(format($$ delete from support.ai_answers where id = %L $$, :'a1'), 'support.ai_answers.unattached_deleted_after_90_days');
select tests.reset_actor();

select tests.act_as_practitioner(:'prc_1');
select is(tests.visible_count('support.ai_answers'), 1, 'support.rls.ai_answers_owner_reads_own_instant_answers');
select tests.act_as_practitioner(:'prc_2');
select is(tests.visible_count('support.ai_answers'), 0, 'support.rls.ai_answers_other_practitioner_denied');
select tests.act_as_staff(:'agent');
select is(tests.visible_count('support.ai_answers'), 1, 'support.rls.ai_answers_staff_with_support_read');
select tests.act_as_staff(:'no_support');
select is(tests.visible_count('support.ai_answers'), 0, 'support.rls.ai_answers_staff_without_grant_denied');
select tests.reset_actor();

select * from finish();
rollback;
