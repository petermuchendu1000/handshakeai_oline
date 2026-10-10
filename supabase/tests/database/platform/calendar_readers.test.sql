-- platform.business_calendar readers (26 §1.1, §4.5 step 2): the gap 17 Pay reported. A module writing in
-- `writer_<schema>` could not read `platform.business_calendars`, so it could not turn a calendar code into the
-- id `platform.add_business_time` needs, and computed business days as weekdays-only in its own domain.
begin;
select plan(14);

select id as gb from platform.business_calendars where code = 'GB-ENG' \gset
-- Fixtures before any role switch: tests.make_practitioner() writes auth.users as the suite's own role.
select tests.make_practitioner() as prc_1 \gset

-- 1. Every writer role can resolve a calendar by code and do holiday-aware arithmetic.
select tests.act_as_writer('pay');
select is((select code from platform.business_calendar('GB-ENG')), 'GB-ENG', 'platform.calendar_readers.writer_pay_resolves_code');
select is((select time_zone from platform.business_calendar('GB-ENG')), 'Europe/London', 'platform.calendar_readers.writer_pay_reads_time_zone');
select ok((select count(*)::int from platform.list_business_calendars()) >= 1, 'platform.calendar_readers.writer_pay_lists_calendars');
-- Thu 24 Dec 2026 + 2 business days skips Christmas Day and the Boxing Day substitute: Tue 29, Wed 30.
select is(platform.add_business_days_by_code('GB-ENG', timestamptz '2026-12-24 10:00 Europe/London', 2),
          timestamptz '2026-12-31 00:00 Europe/London', 'platform.calendar_readers.writer_pay_adds_business_days_by_code');
-- 23 Dec → 31 Dec crosses 24, 29, 30 and 31 as business days (25, 26, 27 and 28 are not).
select is(platform.business_days_between(:'gb', timestamptz '2026-12-23 09:00+00', timestamptz '2026-12-31 09:00+00'), 4,
          'platform.calendar_readers.writer_pay_counts_business_days');
select ok(platform.calendar_has_year(:'gb', 2026), 'platform.calendar_readers.writer_pay_checks_year_coverage');
select ok((select count(*)::int from platform.business_calendar_holidays(:'gb', 2026)) > 0, 'platform.calendar_readers.writer_pay_lists_holidays');
select ok(platform.business_seconds_between(:'gb', 'business_hours', timestamptz '2026-10-16 09:00 Europe/London', timestamptz '2026-10-16 12:00 Europe/London') > 0,
          'platform.calendar_readers.writer_pay_measures_business_seconds');

-- 2. The reader still never exposes the table itself to a writer role (the isolation it protects).
select throws_ok($$ select * from platform.business_calendars $$, '42501', null, 'platform.calendar_readers.writer_still_denied_table');

-- 3. A request role and the system role can read it too (pages show "closed on" dates; jobs compute deadlines).
select tests.act_as_practitioner(:'prc_1');
select is((select code from platform.business_calendar('GB-ENG')), 'GB-ENG', 'platform.calendar_readers.practitioner_resolves_code');
select tests.act_as_system();
select is((select code from platform.business_calendar('GB-ENG')), 'GB-ENG', 'platform.calendar_readers.system_resolves_code');

-- 4. An unknown or retired calendar fails closed rather than silently returning a weekday-only answer.
select tests.act_as_writer('pay');
select is_empty($$ select * from platform.business_calendar('XX-NONE') $$, 'platform.calendar_readers.unknown_code_is_empty');
select throws_ok($$ select platform.add_business_days_by_code('XX-NONE', now(), 3) $$, 'P0001', null,
                 'platform.calendar_readers.unknown_code_fails_closed');
select throws_ok($$ select platform.business_days_between('00000000-0000-7000-8000-000000000000'::uuid, now(), now()) $$, 'P0001', null,
                 'platform.calendar_readers.unknown_calendar_id_fails_closed');

select * from finish();
rollback;
