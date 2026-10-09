-- support.ticket_messages (24 §2.2; I-2, I-4; C8; erasure 24 §4.11): insert-only erasable thread.
begin;
select no_plan();

select tests.support_lab_permissions();
select tests.make_tenant('A') as lab_a \gset
select tests.make_tenant('B') as lab_b \gset
select tests.make_practitioner() as prc_1 \gset
select tests.make_practitioner() as prc_2 \gset
select tests.practitioner_user(:'prc_1') as u1 \gset
select tests.make_staff(array['support_agent']) as agent \gset
select tests.make_staff(array['practitioner_advocate']) as advocate \gset
select tests.make_staff(array['practitioner_advocate']) as other_advocate \gset

select tests.support_ticket('pay', :'u1', :'prc_1') as t1 \gset
select tests.support_ticket('briefs_workspace', :'u1', :'prc_1') as t2 \gset
select tests.support_ticket('lab_delivery', tests.lab_admin(:'lab_a'), null, :'lab_a', 'p2') as t_lab \gset

select tests.support_message(:'t1') as m1 \gset
select tests.support_message(:'t1', 'staff', 'internal_note') as m2 \gset
select tests.support_message(:'t1', 'staff', 'public', true) as m3 \gset
select tests.support_message(:'t_lab') as m_lab \gset
select results_eq(format($$ select seq from support.ticket_messages where ticket_id = %L order by seq $$, :'t1'),
                  $$ values (1), (2), (3) $$, 'support.ticket_messages.seq_gap_free (assigned under the ticket lock)');
select is((select lab_org_id from support.ticket_messages where id = :'m_lab'), :'lab_a'::uuid, 'support.ticket_messages.tenant_from_ticket');

-- I-2 (C8): only a public human staff reply stops a clock.
select throws_ok(format($$ select tests.support_message(%L, 'requester', 'public', true) $$, :'t1'), '23514', null,
                 'support.ai_message_cannot_stop_clock: a requester message cannot stop the clock');
select throws_ok(format($$ select tests.support_message(%L, 'staff', 'internal_note', true) $$, :'t1'), '23514', null,
                 'support.ai_message_cannot_stop_clock: an internal note cannot stop the clock');
insert into support.ai_answers (purpose, requester_user_id, contact_route_id, question_sha256, answer_text, source_document_version_ids,
                                status, model, prompt_version, scrub_rule_version)
select 'requester_instant', :'u1', id, repeat('a', 64), 'Answer drafted by AI.', array[gen_random_uuid()], 'generated', 'claude-opus-5-5', 1, 1
  from support.contact_routes where key = 'pay' returning id as instant \gset
select throws_ok(format($$ insert into support.ticket_messages (ticket_id, seq, author_kind, visibility, body, body_sha256, ai_answer_id, stops_clock, source)
                           values (%L, 0, 'ai', 'public', 'Answer drafted by AI.', repeat('b', 64), %L, true, 'app') $$, :'t1', :'instant'),
                 '23514', null, 'support.ai_message_cannot_stop_clock: an AI message never stops the clock (I-2)');
select lives_ok(format($$ insert into support.ticket_messages (ticket_id, seq, author_kind, visibility, body, body_sha256, ai_answer_id, source)
                          values (%L, 0, 'ai', 'public', 'Answer drafted by AI.', repeat('b', 64), %L, 'app') $$, :'t1', :'instant'),
                'support.ai_answer_never_blocks_send: the instant answer is kept in the thread, labelled ai, when the person sends');
select throws_ok(format($$ insert into support.ticket_messages (ticket_id, seq, author_kind, visibility, body, body_sha256, source)
                           values (%L, 0, 'ai', 'public', 'Unlabelled.', repeat('b', 64), 'app') $$, :'t1'),
                 '23514', null, 'support.ai_assisted_reply_labelled: an ai message cites its answer');

-- I-4: an AI-assisted staff reply cites the staff draft of the same ticket.
insert into support.ai_answers (purpose, ticket_id, contact_route_id, question_sha256, answer_text, source_document_version_ids,
                                status, model, prompt_version, scrub_rule_version)
select 'staff_draft', :'t2', id, repeat('c', 64), 'Draft.', array[gen_random_uuid()], 'generated', 'claude-opus-5-5', 1, 1
  from support.contact_routes where key = 'briefs_workspace' returning id as draft_t2 \gset
select throws_ok(format($$ insert into support.ticket_messages (ticket_id, seq, author_kind, author_staff_id, visibility, body, body_sha256, ai_assisted, source)
                           values (%L, 0, 'staff', gen_random_uuid(), 'public', 'Reply.', repeat('d', 64), true, 'app') $$, :'t1'),
                 '23514', null, 'support.ai_assisted_reply_labelled: ai_assisted needs the draft it came from');
select throws_like(format($$ insert into support.ticket_messages (ticket_id, seq, author_kind, author_staff_id, visibility, body, body_sha256, ai_assisted, ai_answer_id, source)
                             values (%L, 0, 'staff', gen_random_uuid(), 'public', 'Reply.', repeat('d', 64), true, %L, 'app') $$, :'t1', :'draft_t2'),
                   'SUPPORT.AI_DRAFT_MISMATCH%', 'support.ai_assisted_reply_labelled: the draft belongs to this ticket');
select lives_ok(format($$ insert into support.ticket_messages (ticket_id, seq, author_kind, author_staff_id, visibility, body, body_sha256, ai_assisted, ai_answer_id, stops_clock, source)
                          values (%L, 0, 'staff', gen_random_uuid(), 'public', 'Reply.', repeat('d', 64), true, %L, true, 'app') $$, :'t2', :'draft_t2'),
                'support.ai_assisted_reply_labelled: a reviewed AI-assisted reply is stored labelled');
select throws_ok(format($$ insert into support.ticket_messages (ticket_id, seq, author_kind, visibility, body, body_sha256, source)
                           values (%L, 0, 'requester', 'internal_note', 'x', repeat('e', 64), 'app') $$, :'t1'),
                 '23514', null, 'support.ticket_messages.requesters_write_public_only');

-- Insert-only: no edits or deletes; app_retention redacts the body on account deletion (24 §4.11).
select tests.act_as_writer('support');
select throws_like(format($$ update support.ticket_messages set body = 'edited' where id = %L $$, :'m1'), '%permission denied%',
                   'support.ticket_messages.writer_insert_only');
select tests.reset_actor();
select throws_like(format($$ update support.ticket_messages set body = 'edited' where id = %L $$, :'m1'),
                   'APPEND_ONLY_VIOLATION%', 'support.ticket_messages.no_edit_for_any_role');
select throws_like(format($$ delete from support.ticket_messages where id = %L $$, :'m1'),
                   'APPEND_ONLY_VIOLATION%', 'support.ticket_messages.no_delete');
select ok(tests.raises('truncate support.ticket_messages'), 'support.ticket_messages.no_truncate');
select tests.act_as_retention();
select throws_like(format($$ update support.ticket_messages set body = null, redacted_at = now(), redaction_receipt_id = gen_random_uuid(),
                               visibility = 'internal_note' where id = %L $$, :'m1'), '%permission denied%',
                   'support.erase_on_account_deletion: retention may touch only the body columns');
select lives_ok(format($$ update support.ticket_messages set body = null, redacted_at = now(), redaction_receipt_id = gen_random_uuid() where id = %L $$, :'m1'),
                'support.erase_on_account_deletion: app_retention redacts the body, the row and its hash stay');
select throws_like(format($$ update support.ticket_messages set body = 'restored', redacted_at = null, redaction_receipt_id = null where id = %L $$, :'m1'),
                   'APPEND_ONLY_VIOLATION%', 'support.erase_on_account_deletion: a redaction is never undone');
select tests.reset_actor();

-- RLS (24 §6.2): requesters read public messages; staff read bodies with support:read; Advocates only assigned.
select tests.act_as_practitioner(:'prc_1');
select is(tests.visible_count('support.ticket_messages', format('ticket_id = %L', :'t1')), 3,
          'support.rls.ticket_messages_requester_reads_public (internal notes hidden)');
select tests.act_as_practitioner(:'prc_2');
select is(tests.visible_count('support.ticket_messages'), 0, 'support.rls.ticket_messages_other_practitioner_denied');
select tests.act_as_staff(:'agent');
select is(tests.visible_count('support.ticket_messages', format('ticket_id = %L', :'t1')), 4, 'support.rls.ticket_messages_staff_reads_all');
select tests.reset_actor();
insert into support.advocate_assignments (scope_kind, practitioner_id, advocate_staff_member_id, action, reason_code, effective_at)
values ('practitioner', :'prc_1', tests.staff_member_id(:'advocate'), 'assign', 'first_contact', now());
select tests.act_as_staff(:'advocate');
select is(tests.visible_count('support.ticket_messages', format('ticket_id = %L', :'t1')), 4,
          'support.rls.ticket_messages_advocate_reads_assigned');
select tests.act_as_staff(:'other_advocate');
select is(tests.visible_count('support.ticket_messages'), 0,
          'support.rls.ticket_messages_advocate_denied_for_unassigned (24 §6.2 CI test)');
select tests.act_as_lab(tests.lab_member(:'lab_a', 'lab_engineer'), :'lab_a');
select is(tests.visible_count('support.ticket_messages'), 1, 'support.rls.ticket_messages_lab_reads_tenant_thread');
select tests.reset_actor();
select * from tests.assert_cross_tenant_denied('support.ticket_messages', :'lab_a', :'lab_b');

select * from finish();
rollback;
