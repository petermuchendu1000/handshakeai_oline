-- comms.message_deliveries (22 §2.2, §4.3): append-only provider events, deduped on provider_event_id.
begin;
select no_plan();

select tests.make_practitioner() as prc_1 \gset
select tests.make_practitioner() as prc_2 \gset
select tests.make_staff(array['support_agent']) as agent \gset
select tests.comms_message('pay.statement_ready', 'email', tests.practitioner_user(:'prc_1')) as msg \gset

insert into comms.message_deliveries (message_id, event, provider, provider_event_id, occurred_at)
values (:'msg', 'queued', 'resend', 'svix-1', now());
select throws_ok(format($$ insert into comms.message_deliveries (message_id, event, provider, provider_event_id, occurred_at)
                           values (%L, 'delivered', 'resend', 'svix-1', now()) $$, :'msg'),
                 '23505', null, 'comms.apply_provider_status: a duplicate provider webhook is deduped (22 §10.2)');
select throws_ok(format($$ insert into comms.message_deliveries (message_id, event, provider, occurred_at) values (%L, 'opened', 'resend', now()) $$, :'msg'),
                 '23514', null, 'comms.no_tracking_pixels: there is no opened event (first-party clicks only)');
select throws_ok(format($$ insert into comms.message_deliveries (message_id, event, bounce_type, provider, occurred_at) values (%L, 'delivered', 'hard', 'resend', now()) $$, :'msg'),
                 '23514', null, 'comms.message_deliveries.bounce_type_only_on_bounce');

select tests.act_as_practitioner(:'prc_1');
select is(tests.visible_count('comms.message_deliveries'), 1, 'comms.rls.message_deliveries_owner_reads_own');
select tests.act_as_practitioner(:'prc_2');
select is(tests.visible_count('comms.message_deliveries'), 0, 'comms.rls.message_deliveries_other_practitioner_denied');
select tests.act_as_staff(:'agent');
select is(tests.visible_count('comms.message_deliveries'), 1, 'comms.rls.message_deliveries_staff_with_comms_read');
select tests.act_as_writer('comms');
select throws_like(format($$ update comms.message_deliveries set event = 'delivered' where message_id = %L $$, :'msg'), '%permission denied%',
                   'comms.message_deliveries.writer_insert_only');
select tests.reset_actor();
select * from tests.assert_append_only('comms.message_deliveries');

select * from finish();
rollback;
