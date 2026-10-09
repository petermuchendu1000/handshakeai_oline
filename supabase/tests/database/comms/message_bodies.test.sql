-- comms.message_bodies (22 §2.2): erasable companion; owner and comms:read staff read; insert-only; app_retention
-- deletes whole rows and the message keeps its metadata (22 §5.4 comms.on_account_deleted).
begin;
select no_plan();

select tests.make_practitioner() as prc_1 \gset
select tests.make_practitioner() as prc_2 \gset
select tests.make_staff(array['comms_editor']) as editor \gset
select tests.comms_message('pay.statement_ready', 'email', tests.practitioner_user(:'prc_1')) as msg \gset
select body_id as body from comms.messages where id = :'msg' \gset

select tests.act_as_practitioner(:'prc_1');
select is(tests.visible_count('comms.message_bodies'), 1, 'comms.rls.message_bodies_owner_reads_own');
select tests.act_as_practitioner(:'prc_2');
select is(tests.visible_count('comms.message_bodies'), 0, 'comms.rls.message_bodies_other_practitioner_denied');
select tests.act_as_staff(:'editor');
select ok(tests.visible_count('comms.message_bodies') >= 1, 'comms.rls.message_bodies_staff_with_comms_read');
select tests.act_as_anon();
select throws_ok($$ select * from comms.message_bodies $$, '42501', null, 'comms.rls.message_bodies_anon_denied');
select tests.reset_actor();

select * from tests.assert_append_only('comms.message_bodies');

select tests.act_as_retention();
select lives_ok(format($$ delete from comms.message_bodies where id = %L $$, :'body'),
                'comms.on_account_deleted: app_retention erases the body (00 §8.4)');
select tests.reset_actor();
select ok((select body_id is null and ref is not null from comms.messages where id = :'msg'),
          'comms.on_account_deleted: the message metadata stays with its ref, the body pointer is cleared');

select * from finish();
rollback;
