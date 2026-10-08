-- platform.business_calendars (26 §2.2, §4.5): seeded GB-ENG calendar; business-day arithmetic (00 §7.2).
begin;
select plan(8);

select tests.make_practitioner() as prc_1 \gset
select id as gb from platform.business_calendars where code = 'GB-ENG' \gset
select is((select time_zone from platform.business_calendars where code = 'GB-ENG'), 'Europe/London', 'platform.business_calendars.gb_eng_seeded');
-- Friday 18 Dec 2026 17:00 London + 3 business days: Mon 21, Tue 22, Wed 23 → due at the end of Wed 23 Dec.
select is(platform.add_business_time(:'gb', timestamptz '2026-12-18 17:00 Europe/London', 3, 'business_days'),
          timestamptz '2026-12-24 00:00 Europe/London', 'platform.business_calendars.business_days_start_next_business_day');
-- Thu 24 Dec 2026 + 2 business days skips Christmas Day and the Boxing Day substitute (28 Dec): Tue 29, Wed 30.
select is(platform.add_business_time(:'gb', timestamptz '2026-12-24 10:00 Europe/London', 2, 'business_days'),
          timestamptz '2026-12-31 00:00 Europe/London', 'platform.business_calendars.holidays_skipped');
-- 4 business hours from Friday 16:00 (09:00–17:00): 1 h Friday, 3 h Monday → Monday 12:00.
select is(platform.add_business_time(:'gb', timestamptz '2026-10-16 16:00 Europe/London', 4, 'business_hours'),
          timestamptz '2026-10-19 12:00 Europe/London', 'platform.business_calendars.business_hours');
select ok(not platform.is_business_day(:'gb', date '2026-12-25'), 'platform.business_calendars.holiday_not_business_day');
select tests.act_as_practitioner(:'prc_1');
select ok((select count(*)::int from platform.business_calendars) >= 1, 'platform.rls.business_calendars_authenticated_reads');
select tests.act_as_anon();
select throws_ok($$ select * from platform.business_calendars $$, '42501', null, 'platform.rls.business_calendars_anon_denied');
select tests.act_as_system();
select ok((select count(*)::int from platform.business_calendars) >= 1, 'platform.rls.business_calendars_system_reads');

select * from finish();
rollback;
