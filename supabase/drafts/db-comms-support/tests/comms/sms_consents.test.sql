-- comms.sms_consents (v1, S-29, D-52): informational and promotional consents separate, STOP honoured.
begin;
select no_plan();

select tests.make_practitioner() as prc_1 \gset
select tests.make_practitioner() as prc_2 \gset
select tests.practitioner_user(:'prc_1') as u1 \gset
select gen_random_uuid() as cp \gset
insert into comms.sms_consents (user_id, contact_point_id, category, consent_kind, status, granted_at, country_code)
values (:'u1', :'cp', 'pay', 'informational', 'granted', now(), 'GB');
select lives_ok(format($$ insert into comms.sms_consents (user_id, contact_point_id, category, consent_kind, status, granted_at, country_code)
                          values (%L, %L, 'pay', 'promotional', 'granted', now(), 'GB') $$, :'u1', :'cp'),
                'comms.sms_consents.kinds_kept_separate');
select throws_ok(format($$ insert into comms.sms_consents (user_id, contact_point_id, category, consent_kind, status, granted_at, country_code)
                           values (%L, %L, 'pay', 'informational', 'granted', now(), 'GB') $$, :'u1', :'cp'),
                 '23505', null, 'comms.sms_consents.one_active_per_kind');
select throws_ok(format($$ update comms.sms_consents set status = 'withdrawn' where user_id = %L $$, :'u1'), '23514', null,
                 'comms.sms_consents.withdrawal_records_how (STOP)');
select lives_ok(format($$ update comms.sms_consents set status = 'withdrawn', withdrawn_at = now(), withdrawn_via = 'stop_reply'
                          where user_id = %L and consent_kind = 'promotional' $$, :'u1'),
                'comms.sms_consents.stop_reply_withdraws');

select tests.act_as_practitioner(:'prc_1');
select is(tests.visible_count('comms.sms_consents'), 2, 'comms.rls.sms_consents_owner_reads_own');
select tests.act_as_practitioner(:'prc_2');
select is(tests.visible_count('comms.sms_consents'), 0, 'comms.rls.sms_consents_other_practitioner_denied');
select tests.reset_actor();

select * from finish();
rollback;
