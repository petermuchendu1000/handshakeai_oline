-- comms.messages (22 §2.2, §3.2; COM-1, COM-2, COM-6, COM-11) and the reporting view comms.rv_rights_notice_delivery.
begin;
select no_plan();

select tests.make_tenant('A') as lab_a \gset
select tests.make_practitioner() as prc_1 \gset
select tests.make_practitioner() as prc_2 \gset
select tests.practitioner_user(:'prc_1') as u1 \gset
select tests.make_staff(array['support_agent']) as agent \gset
select tests.make_staff(array['finance_preparer']) as no_comms \gset

select tests.comms_message('pay.statement_ready', 'email', :'u1', 'practitioner', 'evt-1:pay.statement_ready') as m_email \gset
select tests.comms_message('pay.statement_ready', 'in_app', :'u1', 'practitioner', 'evt-1:pay.statement_ready') as m_in_app \gset

-- COM-6: Notify is idempotent per recipient, channel and dedupe key.
select throws_ok(format($$ select tests.comms_message('pay.statement_ready', 'email', %L, 'practitioner', 'evt-1:pay.statement_ready') $$, :'u1'),
                 '23505', null, 'comms.notify_idempotent: the same event, type, recipient and channel is stored once');

-- COM-1: no ad-hoc text path; the version must be published (a self-test may use a draft).
create function pg_temp.draft_version() returns uuid language sql as $$
  insert into comms.template_versions (template_id, version_no, body_source, facts_query, lint_rule_version, lint_status, change_note, created_by)
  select t.id, 50, 'Draft.', 'pay.GetStatement', 1, 'pass', 'draft', gen_random_uuid()
    from comms.templates t join comms.notification_types n on n.id = t.notification_type_id
   where n.key = 'pay.statement_ready' and t.channel = 'email'
  returning id;
$$;
grant execute on all functions in schema pg_temp to public;
select pg_temp.draft_version() as draft \gset
create function pg_temp.insert_with(p_version uuid, p_reason text) returns void language sql as $$
  insert into comms.messages (notification_type_id, template_version_id, channel, priority_class, recipient_user_id, recipient_kind,
    locale, time_zone, dedupe_key, body_id, status, status_reason)
  select n.id, p_version, 'email', case when p_reason = 'test' then 'p4_bulk' else n.priority_class end, gen_random_uuid(), 'staff',
         'en', 'UTC', gen_random_uuid()::text, tests.comms_body(), 'queued', p_reason
    from comms.notification_types n where n.key = 'pay.statement_ready';
$$;
grant execute on all functions in schema pg_temp to public;
select throws_like(format($$ select pg_temp.insert_with(%L, null) $$, :'draft'), 'COMMS.TEMPLATE_MISSING%',
                   'comms.no_adhoc_messages: a message renders only from a published version');
select lives_ok(format($$ select pg_temp.insert_with(%L, 'test') $$, :'draft'),
                'comms.no_adhoc_messages: SendTestMessage may preview a draft to the editor (status_reason test)');
select throws_like(format($$ insert into comms.messages (notification_type_id, template_version_id, channel, priority_class, recipient_user_id,
                        recipient_kind, locale, time_zone, dedupe_key, body_id, status)
                      select m.notification_type_id, m.template_version_id, 'email', m.priority_class, gen_random_uuid(), 'staff', 'en', 'UTC', 'x',
                             m.body_id, 'sent'
                        from comms.messages m where m.id = %L $$, :'m_email'),
                   'COMMS.MESSAGE_TRANSITION_INVALID%', 'comms.messages.initial_status: only Notify''s states (or a recorded sign-in email)');
select throws_like(format($$ insert into comms.messages (notification_type_id, template_version_id, channel, priority_class, recipient_user_id,
                        recipient_kind, locale, time_zone, dedupe_key, body_id, status)
                      select (select id from comms.notification_types where key = 'pay.paid'), m.template_version_id, 'email',
                             'p2_transactional', gen_random_uuid(), 'staff', 'en', 'UTC', 'y', m.body_id, 'queued'
                        from comms.messages m where m.id = %L $$, :'m_email'),
                   'COMMS.TEMPLATE_MISMATCH%', 'comms.no_adhoc_messages: the version belongs to the message''s type and channel');

-- COM-11: content immutable from sending; status follows 22 §3.2.
select tests.act_as_writer('comms');
update comms.messages set status = 'sending', attempt_count = 1 where id = :'m_email';
select throws_like(format($$ update comms.messages set body_id = tests.comms_body() where id = %L $$, :'m_email'),
                   'APPEND_ONLY_VIOLATION%', 'comms.message_content_immutable: the body is never replaced');
select throws_like(format($$ update comms.messages set target_route = '/elsewhere' where id = %L $$, :'m_email'),
                   'APPEND_ONLY_VIOLATION%', 'comms.message_content_immutable: content frozen from sending');
select throws_like(format($$ update comms.messages set dedupe_key = 'other' where id = %L $$, :'m_email'),
                   'APPEND_ONLY_VIOLATION%', 'comms.message_content_immutable: identity columns never change');
select throws_like(format($$ update comms.messages set status = 'delivered' where id = %L $$, :'m_email'),
                   'COMMS.MESSAGE_TRANSITION_INVALID%', 'comms.messages.transitions: sending cannot jump to delivered');
select lives_ok(format($$ update comms.messages set status = 'sent', sent_at = now(), provider = 'resend', provider_message_id = 'rs-1' where id = %L $$, :'m_email'),
                'comms.messages.transitions: sending -> sent');
select throws_like(format($$ update comms.messages set status = 'queued' where id = %L $$, :'m_email'),
                   'COMMS.MESSAGE_TRANSITION_INVALID%', 'comms.messages.transitions: sent never goes back to queued');
select throws_like(format($$ delete from comms.messages where id = %L $$, :'m_email'), '%permission denied%',
                   'comms.messages.no_delete_by_writer');
select tests.reset_actor();

-- COM-2 / S-29: a rights message on any channel needs its in-app copy by commit.
select tests.comms_message('standing.account_review_opened', 'email', :'u1', 'practitioner', 'account_review:x') as r_email \gset
select throws_like($$ set constraints comms.messages__rights_in_app_copy immediate $$, 'COMMS.RIGHTS_IN_APP_REQUIRED%',
                   'comms.rights_message_always_in_app: an account-review email without its in-app copy is refused');
select tests.comms_message('standing.account_review_opened', 'in_app', :'u1', 'practitioner', 'account_review:x') as r_in_app \gset
select lives_ok($$ set constraints comms.messages__rights_in_app_copy immediate $$,
                'comms.rights_message_always_in_app: with the in-app copy the rights email stands');
set constraints all deferred;

-- RLS (22 §6.2).
select tests.act_as_practitioner(:'prc_1');
select ok(tests.visible_count('comms.messages') >= 4, 'comms.rls.messages_owner_reads_own');
select tests.act_as_practitioner(:'prc_2');
select is(tests.visible_count('comms.messages'), 0, 'comms.rls.messages_other_practitioner_denied');
select tests.act_as_lab(tests.lab_admin(:'lab_a'), :'lab_a');
select is(tests.visible_count('comms.messages'), 0, 'comms.rls.messages_lab_member_never_reads_practitioner_messages (22 §6.2)');
select tests.act_as_staff(:'agent');
select ok(tests.visible_count('comms.messages') >= 4, 'comms.rls.messages_staff_with_comms_read');
select tests.act_as_staff(:'no_comms');
select is(tests.visible_count('comms.messages'), 0, 'comms.rls.messages_staff_without_grant_denied');
select tests.act_as_anon();
select throws_ok($$ select * from comms.messages $$, '42501', null, 'comms.rls.messages_anon_denied');
select tests.act_as_system();
select ok(tests.visible_count('comms.messages') >= 4, 'comms.rls.messages_system_reads');
-- Reporting view (34 §6.3): rights messages only, app_system only.
select ok((select count(*) from comms.rv_rights_notice_delivery where type_key = 'standing.account_review_opened') = 2,
          'comms.rv_rights_notice_delivery: one row per rights message and channel');
select is((select count(*)::int from comms.rv_rights_notice_delivery where type_key = 'pay.statement_ready'), 0,
          'comms.rv_rights_notice_delivery: non-rights messages are not listed');
select tests.act_as_staff(:'agent');
select throws_ok($$ select * from comms.rv_rights_notice_delivery $$, '42501', null, 'comms.rv_rights_notice_delivery: app_system only');
select tests.reset_actor();

select * from finish();
rollback;
