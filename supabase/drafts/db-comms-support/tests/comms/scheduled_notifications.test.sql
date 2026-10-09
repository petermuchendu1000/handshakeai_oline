-- comms.scheduled_notifications (22 §2.2, §3.6): one pending nudge per type and subject; staff and jobs read.
begin;
select no_plan();

select tests.make_practitioner() as prc \gset
select tests.make_staff(array['support_agent']) as agent \gset
select gen_random_uuid() as offer \gset

insert into comms.scheduled_notifications (notification_type_id, recipient_user_id, subject_type, subject_id, condition_query, due_at,
                                           cancel_on_events)
select id, tests.practitioner_user(:'prc'), 'offer', :'offer', 'staffing.GetOffer', now() + interval '2 days',
       '{staffing.offer.accepted,staffing.offer.declined,staffing.offer.expired}'
  from comms.notification_types where key = 'staffing.offer_reminder';
select throws_ok(format($$ insert into comms.scheduled_notifications (notification_type_id, recipient_user_id, subject_type, subject_id,
                             condition_query, due_at)
                           select id, gen_random_uuid(), 'offer', %L, 'staffing.GetOffer', now() from comms.notification_types
                            where key = 'staffing.offer_reminder' $$, :'offer'),
                 '23505', null, 'comms.nudge_rechecked_before_send: one pending nudge per type and subject (S-24)');
update comms.scheduled_notifications set status = 'cancelled' where subject_id = :'offer';
select lives_ok(format($$ insert into comms.scheduled_notifications (notification_type_id, recipient_user_id, subject_type, subject_id,
                            condition_query, due_at)
                          select id, gen_random_uuid(), 'offer', %L, 'staffing.GetOffer', now() from comms.notification_types
                           where key = 'staffing.offer_reminder' $$, :'offer'),
                'comms.scheduled_notifications.reschedule_after_cancel');
select throws_ok($$ insert into comms.scheduled_notifications (notification_type_id, recipient_user_id, subject_type, subject_id,
                       condition_query, due_at, repeat_every_seconds)
                     select id, gen_random_uuid(), 'application', gen_random_uuid(), 'not a query', now(), 0
                       from comms.notification_types where key = 'vetting.waiting_update' $$,
                 '23514', null, 'comms.scheduled_notifications.condition_is_a_registered_query');

select tests.act_as_staff(:'agent');
select is(tests.visible_count('comms.scheduled_notifications'), 2, 'comms.rls.scheduled_notifications_staff_with_comms_read');
select tests.act_as_practitioner(:'prc');
select is(tests.visible_count('comms.scheduled_notifications'), 0, 'comms.rls.scheduled_notifications_practitioner_denied');
select tests.act_as_system();
select is(tests.visible_count('comms.scheduled_notifications'), 2, 'comms.rls.scheduled_notifications_system_reads');
select tests.reset_actor();

select * from finish();
rollback;
