-- platform.business_calendar_holidays (26 §2.2): GOV.UK England and Wales bank holidays 2026–2028 seeded.
begin;
select plan(5);

select tests.make_practitioner() as prc_1 \gset
select is((select count(*)::int from platform.business_calendar_holidays h join platform.business_calendars c on c.id = h.calendar_id where c.code = 'GB-ENG'), 24,
          'platform.business_calendar_holidays.gb_eng_2026_2028');
select ok(exists (select 1 from platform.business_calendar_holidays where holiday_on = date '2027-03-26'), 'platform.business_calendar_holidays.good_friday_2027');
select throws_ok($$ insert into platform.business_calendar_holidays (calendar_id, holiday_on, name, source) select calendar_id, holiday_on, name, source from platform.business_calendar_holidays limit 1 $$,
                 '23505', null, 'platform.business_calendar_holidays.one_per_date');
select tests.act_as_practitioner(:'prc_1');
select ok((select count(*)::int from platform.business_calendar_holidays) >= 24, 'platform.rls.business_calendar_holidays_authenticated_reads');
select tests.act_as_anon();
select throws_ok($$ select * from platform.business_calendar_holidays $$, '42501', null, 'platform.rls.business_calendar_holidays_anon_denied');

select * from finish();
rollback;
