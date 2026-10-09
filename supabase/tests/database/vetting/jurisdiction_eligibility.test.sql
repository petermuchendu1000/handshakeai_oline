-- vetting.jurisdiction_eligibility and vetting.eligibility_check_counts (12 §2.2, §3.7, §4.9): vetting.one_current_eligibility
-- (VET-16), status-only supersede, reason required unless eligible, no waitlist for sanctions (D-15), public reads of
-- current rows, staff history, the definer counter and the S-11 demand view.
begin;
\ir _fixtures.psql
select plan(16);

select tests.make_staff(array['legal_approver']) as legal \gset
select tests.make_staff(array['vetting_reviewer']) as rev \gset

insert into vetting.jurisdiction_eligibility (country_code, version_no, eligibility, waitlist_allowed, set_by, effective_at, decision_record_id)
values ('GB', 1, 'eligible', true, :'legal', now(), gen_random_uuid()) returning id as jel1 \gset
select throws_like(format($$ insert into vetting.jurisdiction_eligibility (country_code, version_no, eligibility, reason_category, waitlist_allowed, set_by,
                               effective_at, decision_record_id) values ('GB', 2, 'not_yet', 'no_entity', true, %L, now(), gen_random_uuid()) $$, :'legal'),
                   '%uq_jurisdiction_eligibility__one_current%', 'vetting.one_current_eligibility');
select throws_like(format($$ insert into vetting.jurisdiction_eligibility (country_code, version_no, eligibility, waitlist_allowed, set_by, effective_at,
                               decision_record_id) values ('FR', 1, 'not_yet', true, %L, now(), gen_random_uuid()) $$, :'legal'),
                   '%ck_jurisdiction_eligibility__reason_required%', 'vetting.jurisdiction_eligibility_reason_required');
select throws_like(format($$ insert into vetting.jurisdiction_eligibility (country_code, version_no, eligibility, reason_category, waitlist_allowed, set_by,
                               effective_at, decision_record_id) values ('IR', 1, 'not_possible', 'sanctions', true, %L, now(), gen_random_uuid()) $$, :'legal'),
                   '%ck_jurisdiction_eligibility__sanctions_no_waitlist%', 'vetting.jurisdiction_eligibility_sanctions_no_waitlist');
select lives_ok(format($$ insert into vetting.jurisdiction_eligibility (country_code, region_code, version_no, eligibility, reason_category, waitlist_allowed,
                           set_by, effective_at, decision_record_id) values ('UA', 'UA-43', 1, 'not_possible', 'sanctions', false, %L, now(), gen_random_uuid()) $$, :'legal'),
                'vetting.jurisdiction_eligibility_sub_national_row');
select tests.act_as_writer('vetting');
update vetting.jurisdiction_eligibility set status = 'superseded' where id = :'jel1';
insert into vetting.jurisdiction_eligibility (country_code, version_no, eligibility, reason_category, waitlist_allowed, set_by, effective_at, decision_record_id)
values ('GB', 2, 'not_yet', 'no_payout_rail', true, :'legal', now(), gen_random_uuid());
select throws_like(format($$ update vetting.jurisdiction_eligibility set eligibility = 'eligible' where id = %L $$, :'jel1'),
                   '%', 'vetting.jurisdiction_eligibility_status_only (writer)');
select tests.reset_actor();
select throws_like(format($$ update vetting.jurisdiction_eligibility set status = 'current' where id = %L $$, :'jel1'),
                   '%APPEND_ONLY_VIOLATION%', 'vetting.jurisdiction_eligibility_status_only (superseded is terminal)');
select throws_like(format($$ delete from vetting.jurisdiction_eligibility where id = %L $$, :'jel1'),
                   '%APPEND_ONLY_VIOLATION%', 'vetting.jurisdiction_eligibility_never_deleted');

select tests.act_as_anon();
select is((select count(*)::int from vetting.jurisdiction_eligibility where country_code = 'GB'), 1, 'vetting.rls.jurisdiction_eligibility_public_reads_current');
select ok(vetting.bump_eligibility_count('FR', null, 'not_yet', 'm13') = 1 and vetting.bump_eligibility_count('FR', null, 'not_yet', 'm13') = 2,
          'vetting.bump_eligibility_count_increments');
select throws_like($$ select count(*) from vetting.eligibility_check_counts $$, '%permission denied%', 'vetting.rls.eligibility_check_counts_anon_denied');
select throws_like($$ insert into vetting.eligibility_check_counts (day, country_code, result, source) values (current_date, 'FR', 'eligible', 'm13') $$,
                   '%permission denied%', 'vetting.eligibility_check_counts_written_only_by_the_counter');
select tests.act_as_staff(:'legal');
select is((select count(*)::int from vetting.jurisdiction_eligibility where country_code = 'GB'), 2, 'vetting.rls.jurisdiction_eligibility_staff_reads_history');
select is((select count from vetting.eligibility_check_counts where country_code = 'FR'), 2, 'vetting.rls.eligibility_check_counts_staff_reads');
select tests.act_as_staff(:'rev');
select is((select count(*)::int from vetting.eligibility_check_counts), 0, 'vetting.rls.eligibility_check_counts_staff_without_configure_denied');
select tests.act_as_system();
select is((select count from vetting.rv_eligibility_requests where country_code = 'FR'), 2, 'vetting.rv_eligibility_requests_system_reads');
select tests.reset_actor();
select ok(exists (select 1 from pg_trigger where tgrelid = 'vetting.jurisdiction_eligibility'::regclass and tgname = 'jurisdiction_eligibility__no_truncate'),
          'vetting.jurisdiction_eligibility_truncate_guard');

select * from finish();
rollback;
