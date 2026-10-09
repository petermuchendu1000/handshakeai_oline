-- support.ticket_ratings (24 §2.2, E-54): one rating per resolution by the requester; only the comment is erasable.
begin;
select no_plan();

select tests.make_practitioner() as prc_1 \gset
select tests.make_practitioner() as prc_2 \gset
select tests.practitioner_user(:'prc_1') as u1 \gset
select tests.make_staff(array['support_agent']) as agent \gset
select tests.support_ticket('something_else', :'u1', :'prc_1') as t1 \gset

select throws_like(format($$ insert into support.ticket_ratings (ticket_id, resolution_no, score, rated_by_user_id) values (%L, 1, 5, %L) $$, :'t1', :'u1'),
                   'SUPPORT.INVALID_STATE%', 'support.ticket_ratings.only_after_resolution');
update support.tickets set status = 'resolved', resolution_code = 'answered', resolved_at = now(), reopen_until = now() + interval '14 days',
       resolution_no = 1 where id = :'t1';
select throws_like(format($$ insert into support.ticket_ratings (ticket_id, resolution_no, score, rated_by_user_id) values (%L, 1, 5, gen_random_uuid()) $$, :'t1'),
                   'SUPPORT.RATING_NOT_REQUESTER%', 'support.ticket_ratings.requester_only');
select throws_ok(format($$ insert into support.ticket_ratings (ticket_id, resolution_no, score, rated_by_user_id) values (%L, 1, 6, %L) $$, :'t1', :'u1'),
                 '23514', null, 'support.ticket_ratings.score_1_to_5');
insert into support.ticket_ratings (ticket_id, resolution_no, score, comment, rated_by_user_id) values (:'t1', 1, 4, 'CANARY comment', :'u1');
select throws_ok(format($$ insert into support.ticket_ratings (ticket_id, resolution_no, score, rated_by_user_id) values (%L, 1, 2, %L) $$, :'t1', :'u1'),
                 '23505', null, 'support.ticket_ratings.one_per_resolution (SUPPORT.ALREADY_RATED)');

select throws_like($$ update support.ticket_ratings set score = 1 $$, 'APPEND_ONLY_VIOLATION%', 'support.ticket_ratings.never_edited');
select throws_like($$ delete from support.ticket_ratings $$, 'APPEND_ONLY_VIOLATION%', 'support.ticket_ratings.never_deleted');
select tests.act_as_writer('support');
select throws_like($$ update support.ticket_ratings set comment = null $$, '%permission denied%', 'support.ticket_ratings.writer_insert_only');
select tests.act_as_retention();
select lives_ok($$ update support.ticket_ratings set comment = null $$, 'support.erase_on_account_deletion: app_retention nulls the rating comment');
select throws_like($$ update support.ticket_ratings set comment = 'back' $$, 'APPEND_ONLY_VIOLATION%', 'support.erase_on_account_deletion: comments are only erased');
select tests.reset_actor();

select tests.act_as_practitioner(:'prc_1');
select is(tests.visible_count('support.ticket_ratings'), 1, 'support.rls.ticket_ratings_owner_reads_own');
select tests.act_as_practitioner(:'prc_2');
select is(tests.visible_count('support.ticket_ratings'), 0, 'support.rls.ticket_ratings_other_practitioner_denied');
select tests.act_as_staff(:'agent');
select is(tests.visible_count('support.ticket_ratings'), 1, 'support.rls.ticket_ratings_staff_with_support_read');
select tests.reset_actor();

select * from finish();
rollback;
