-- platform.rate_limit_counters (26 §2.2, 35 R-088): exact fixed-window counters; absolute retry time.
begin;
select plan(8);

select tests.make_practitioner() as prc_1 \gset
select tests.act_as_anon();
select ok((select allowed from platform.check_rate_limit('record.verify_lookup', 'ip:' || repeat('a', 64), 2, 3600)), 'platform.rate_limit_counters.first_hit_allowed');
select ok((select allowed from platform.check_rate_limit('record.verify_lookup', 'ip:' || repeat('a', 64), 2, 3600)), 'platform.rate_limit_counters.second_hit_allowed');
select ok((select not allowed and retry_at > now() from platform.check_rate_limit('record.verify_lookup', 'ip:' || repeat('a', 64), 2, 3600)),
          'platform.rate_limit_counters.over_limit_blocked_with_retry_time');
select is((select count(*)::int from platform.rate_limit_counters), 0, 'platform.rls.rate_limit_counters_anon_denied');
select tests.reset_actor();
select throws_ok($$ insert into platform.rate_limit_counters (policy_key, subject_key, window_started_at) values ('x.y', 'email:someone@example.test', now()) $$,
                 '23514', null, 'platform.rate_limit_counters.subject_never_raw_email');
-- A policy key is `<module>.<policy>`, ONE dot (26 §2.2: `api.requests_per_key`, `record.verify_lookup`). 12 passed
-- `vetting.intent.email` here and the 23514 aborted the whole command transaction, so no engagement application
-- could be started at all (E-01's Apply path, and seed steps 09 and 11). Both halves are pinned: the shape the
-- table refuses, with the exact value that was in production, and the shape it admits.
select throws_ok($$ insert into platform.rate_limit_counters (policy_key, subject_key, window_started_at) values ('vetting.intent.email', 'email:' || repeat('a', 64), now()) $$,
                 '23514', null, 'platform.rate_limit_counters.policy_key_is_one_dot_module_policy');
select lives_ok($$ insert into platform.rate_limit_counters (policy_key, subject_key, window_started_at) values ('vetting.intent_email', 'email:' || repeat('a', 64), now()) $$,
                 'platform.rate_limit_counters.registered_two_segment_policy_key_accepted');
select tests.act_as_system();
select is((select hit_count from platform.rate_limit_counters where policy_key = 'record.verify_lookup'), 3, 'platform.rls.rate_limit_counters_system_reads');

select * from finish();
rollback;
