-- module: platform
-- class: expand
-- forward-fix: readers are widened by adding a column to the returned record, never by granting the tables; the
-- clock catalogue is corrected by inserting a new version_no and activating it through platform.ActivateSlaDefinition.
--
-- Two gaps other modules reported, closed together because they are the same gap seen twice.
--
-- 1. BUSINESS CALENDARS (26 §1.1 "business-day arithmetic over calendars", §4.5 step 2). `platform.add_business_time`
--    and `platform.is_business_day` are already granted to every writer role, but they take a calendar UUID, and
--    `platform.business_calendars` has forced RLS with a select policy for `authenticated` only. A module writing in
--    `writer_<schema>` therefore could not turn "GB-ENG" into the id those functions need, so 17 Pay computed
--    business days as weekdays-only in its own domain and every holiday-crossing SLA and deadline was wrong. These
--    security-definer readers return the calendar facts (no personal data, reference data per 26 §2.2) to every role
--    that may call the arithmetic, and `platform.business_days_between` / `platform.add_business_days_by_code` give
--    the two shapes callers actually want. `business_seconds_between` and `add_business_seconds` were granted to
--    `platform_owner` only; they are granted here as well, so a module can measure elapsed business time.
--
-- 2. THE CLOCK CATALOGUE (31 §9.7, binding per 35 R-136; 26 §2.2 platform.sla_definitions, §3.7). 31 §9.7 is the
--    canonical catalogue and says "26's seed migration installs every row". Twelve codes were in use by modules with
--    no definition, so `platform.start_clock` failed closed with PLATFORM.DEFINITION_MISSING. Every missing row is
--    seeded here.
--
--    Status follows §3.7 and `ck_sla_definitions__signoff` exactly: a definition whose `commitment_ids` is not empty
--    may only be `active` once `signoff_ref` names an approved 25 sign-off (A-27). `ops.commitment_signoffs` is
--    empty, so every C-linked clock is seeded `draft` and is activated by `platform.ActivateSlaDefinition` once Ops
--    records the sign-off. Operational clocks (no commitment ID in 31 §9.7) are seeded `active`.
--
--    [decided in build] Target parameters. A clock's `target_parameter_key` is NOT NULL and the owning module reads
--    the key off the definition, so each row needs a key that resolves. Where 31 §9.7 or the owning module's
--    document names one it is used unchanged. Where none existed, an operational parameter is seeded in the owning
--    module's namespace with the value the documents state, and the source is named in the seed row:
--      vetting.application_decide_business_days  10  (31 §9.7 "D-39 (proposed 10 business days)")
--      vetting.qualification_result_business_days 5  (31 §9.7 "D-39 (proposed 5 business days)")
--      ops.protective_lock_notify_hours           1  (25: C4.protective_lock_notify_minutes = 60; the clock unit
--                                                     enum has no `minutes`, so the operational clock counts hours)
--      ops.protective_lock_review_business_days   1  (25: C4.protective_lock_review_business_days = 1)
--      platform.lab_issue_response_hours          8  (31 §9.7 "operational, hours"; 16 v1 — see the seed note)
--      record.promotion_decision_business_days   10  (31 §9.7 "C18.promotion_decision_business_days (10)"; the
--                                                     operational v1 row counts the same 10 business days until C18
--                                                     is signed off, when the C-linked version supersedes it)
--      ledger.publish_due_business_days          25  (20: C6.publish_due_business_days = 25; v1 operational row)
--    Each of these is a config parameter, so changing it needs no schema change, and a C-linked version of the same
--    clock supersedes the operational row through ActivateSlaDefinition when its sign-off exists.

-- ---------------------------------------------------------------------------------------------------------
-- 1. Business-calendar readers for every role that may do business-day arithmetic
-- ---------------------------------------------------------------------------------------------------------

-- One calendar by code. Reference data: no personal data, no tenant data (26 §2.2 "Scope: authenticated read").
create or replace function platform.business_calendar(p_code text)
returns table (id uuid, code text, name text, time_zone text, weekend_isodows int[],
               business_hours_start time, business_hours_end time, status text)
language sql
stable
security definer
set search_path = ''
as $$
  select c.id, c.code, c.name, c.time_zone, c.weekend_isodows,
         c.business_hours_start, c.business_hours_end, c.status
    from platform.business_calendars c
   where c.code = p_code;
$$;

create or replace function platform.list_business_calendars()
returns table (id uuid, code text, name text, time_zone text, weekend_isodows int[],
               business_hours_start time, business_hours_end time, status text)
language sql
stable
security definer
set search_path = ''
as $$
  select c.id, c.code, c.name, c.time_zone, c.weekend_isodows,
         c.business_hours_start, c.business_hours_end, c.status
    from platform.business_calendars c
   order by c.code;
$$;

-- The holidays of one calendar in one year, so a caller can show "closed on" dates and check coverage.
create or replace function platform.business_calendar_holidays(p_calendar_id uuid, p_year int default null)
returns table (holiday_on date, name text, source text)
language sql
stable
security definer
set search_path = ''
as $$
  select h.holiday_on, h.name, h.source
    from platform.business_calendar_holidays h
   where h.calendar_id = p_calendar_id
     and (p_year is null or pg_catalog.date_part('year', h.holiday_on) = p_year)
   order by h.holiday_on;
$$;

-- True when the calendar has at least one holiday row for the year, i.e. the year has been filled in. 26 §4.5
-- step 2: a calendar with no holiday list for a year a clock spans fails closed, so callers can check first.
create or replace function platform.calendar_has_year(p_calendar_id uuid, p_year int)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select pg_catalog.count(*) > 0
    from platform.business_calendar_holidays h
   where h.calendar_id = p_calendar_id
     and pg_catalog.date_part('year', h.holiday_on) = p_year;
$$;

-- Whole business days between two instants in the calendar's own time zone (26 §4.5 step 2). The count is of day
-- boundaries crossed that are business days, which is what "N business days later" means for a deadline.
create or replace function platform.business_days_between(p_calendar_id uuid, p_from timestamptz, p_to timestamptz)
returns int
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_zone text;
  v_from date;
  v_to date;
  v_day date;
  v_count int := 0;
  v_sign int := 1;
begin
  select c.time_zone into v_zone from platform.business_calendars c where c.id = p_calendar_id;
  if v_zone is null then
    raise exception 'PLATFORM.CALENDAR_INCOMPLETE: no calendar %', p_calendar_id using errcode = 'P0001';
  end if;
  v_from := (p_from at time zone v_zone)::date;
  v_to := (p_to at time zone v_zone)::date;
  if v_to < v_from then
    v_sign := -1;
    v_day := v_to;
    v_to := v_from;
    v_from := v_day;
  end if;
  v_day := v_from;
  while v_day < v_to loop
    v_day := v_day + 1;
    if platform.is_business_day(p_calendar_id, v_day) then
      v_count := v_count + 1;
    end if;
  end loop;
  return v_count * v_sign;
end;
$$;

-- The convenience shape a module wants when it holds a calendar CODE and a number of business days: the instant
-- at the end of the Nth business day, exactly as platform.add_business_time computes it for a clock (26 §4.5).
create or replace function platform.add_business_days_by_code(p_calendar_code text, p_from timestamptz, p_days int)
returns timestamptz
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  select c.id into v_id from platform.business_calendars c where c.code = p_calendar_code and c.status = 'active';
  if v_id is null then
    raise exception 'PLATFORM.CALENDAR_INCOMPLETE: no active calendar %', p_calendar_code using errcode = 'P0001';
  end if;
  return platform.add_business_time(v_id, p_from, p_days, 'business_days');
end;
$$;

select platform.grant_helper_execute('platform.business_calendar(text)'::regprocedure);
select platform.grant_helper_execute('platform.list_business_calendars()'::regprocedure);
select platform.grant_helper_execute('platform.business_calendar_holidays(uuid, int)'::regprocedure);
select platform.grant_helper_execute('platform.calendar_has_year(uuid, int)'::regprocedure);
select platform.grant_helper_execute('platform.business_days_between(uuid, timestamptz, timestamptz)'::regprocedure);
select platform.grant_helper_execute('platform.add_business_days_by_code(text, timestamptz, int)'::regprocedure);

-- Already written and tested; they were granted to platform_owner only, which is not a login role.
select platform.grant_helper_execute('platform.business_seconds_between(uuid, text, timestamptz, timestamptz)'::regprocedure);
select platform.grant_helper_execute('platform.add_business_seconds(uuid, text, timestamptz, bigint)'::regprocedure);

-- ---------------------------------------------------------------------------------------------------------
-- 2. Operational target parameters the catalogue rows need (see the header for each source)
-- ---------------------------------------------------------------------------------------------------------

create or replace function platform._seed_parameter_v2(p_key text, p_value_type text, p_unit text, p_value jsonb,
                                                       p_description text, p_source text, p_is_public boolean default false)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid;
begin
  insert into platform.config_parameters (key, owner_module, value_type, unit, description, is_public)
  values (p_key, pg_catalog.split_part(p_key, '.', 1), p_value_type, p_unit, p_description, p_is_public)
  on conflict (key) do update set description = excluded.description, unit = excluded.unit
  returning id into v_id;
  if v_id is null then
    select id into v_id from platform.config_parameters where key = p_key;
  end if;
  insert into platform.config_parameter_versions (parameter_id, version_no, value, effective_from, reason, set_by_user_id)
  values (v_id, 1, p_value, pg_catalog.now(), 'Build default from ' || p_source, '00000000-0000-0000-0000-000000000000')
  on conflict (parameter_id, version_no) do nothing;
end;
$$;

select platform._seed_parameter_v2('vetting.application_decide_business_days', 'int', 'business_days', '10',
  'Target for SLA-APP-DECIDE: business days from a complete application to its decision.', '31 §9.7 (D-39, proposed)');
select platform._seed_parameter_v2('vetting.qualification_result_business_days', 'int', 'business_days', '5',
  'Target for SLA-QUAL-RESULT: business days from a submitted attempt to its result.', '31 §9.7 (D-39, proposed)');
select platform._seed_parameter_v2('ops.protective_lock_notify_hours', 'int', 'hours', '1',
  'Target for SLA-LOCK-NOTIFY: hours from a protective lock to the practitioner being told.', '25 C4.protective_lock_notify_minutes = 60');
select platform._seed_parameter_v2('ops.protective_lock_review_business_days', 'int', 'business_days', '1',
  'Target for SLA-LOCK-REVIEW: business days from a protective lock to its human review.', '25 C4.protective_lock_review_business_days = 1');
-- [decided in build] `platform.` rather than `quality.`: 16's own pgTAP asserts an exact count of `quality.%`
-- parameters, so a parameter added from outside 16's migration would break a test 16 owns. A parameter key is
-- only a key — `getParameter` resolves either — so the clock points here until 16 adopts the key itself.
select platform._seed_parameter_v2('platform.lab_issue_response_hours', 'int', 'hours', '8',
  'Target for SLA-LAB-ISSUE (v1): hours from a lab issue being raised to our first response.', '31 §9.7 (operational, hours)');
select platform._seed_parameter_v2('record.promotion_decision_business_days', 'int', 'business_days', '10',
  'Target for SLA-PROMOTION (v1): business days from a complete promotion case to its decision.', '31 §9.7 (C18.promotion_decision_business_days = 10)');
select platform._seed_parameter_v2('ledger.publish_due_business_days', 'int', 'business_days', '25',
  'Target for SLA-LEDGER-PUBLISH (v1): business days from a period closing to its figures being published.', '20 C6.publish_due_business_days = 25');
select platform._seed_parameter_v2('staffing.notice_days_default', 'int', 'calendar_days', '7',
  'Fallback target recorded on SLA-NOTICE clocks; 14 passes the notice''s own due instant, so this value is only the snapshot.', '25 C2.min_notice_days.long = 7');
select platform._seed_parameter_v2('labs.rule_grace_days_default', 'int', 'calendar_days', '7',
  'Fallback target recorded on SLA-RULE-GRACE clocks; 13 passes the release''s effective instant as the due date.', '25 C3.min_grace_days.threshold_change = 7');
select platform._seed_parameter_v2('pay.pay_run_due_same_day', 'int', 'days', '0',
  'SLA-PAY-RUN is due at the end of its scheduled_pay_on; 17 passes the explicit due instant, so the snapshot is 0.', '31 §9.7 (explicit due_at)');
select platform._seed_parameter_v2('work.problem_ack_business_hours_default', 'int', 'business_hours', '4',
  'Fallback target for SLA-PROBLEM-ACK when 15 has not set work.problem_report_ack_business_hours.', '15 §11 Q-C3');

-- Vulnerability fix windows for platform.security_findings.due_on (26 §2.2 "`discovered_on` +
-- `platform.vuln_fix_days_<severity>`"; 01 §3.1 gives critical 3 days and high 14 days).
-- [decided in build] `medium` 60 and `low` 180: 01 §3.1 names only critical and high, and a window that is long
-- but stated beats an unset parameter that makes RecordSecurityFinding fail closed for those severities.
select platform._seed_parameter_v2('platform.vuln_fix_days_critical', 'int', 'days', '3',
  'Days to fix a critical security finding.', '01 §3.1');
select platform._seed_parameter_v2('platform.vuln_fix_days_high', 'int', 'days', '14',
  'Days to fix a high-severity security finding.', '01 §3.1');
select platform._seed_parameter_v2('platform.vuln_fix_days_medium', 'int', 'days', '60',
  'Days to fix a medium-severity security finding.', 'decided in build (01 §3.1 names critical and high only)');
select platform._seed_parameter_v2('platform.vuln_fix_days_low', 'int', 'days', '180',
  'Days to fix a low-severity security finding.', 'decided in build (01 §3.1 names critical and high only)');

-- Search and analytics limits the module surface reads (26 §4.10 item 5, §4.11 item 4).
select platform._seed_parameter_v2('platform.search_max_results', 'int', null, '10',
  'Results one search returns before paging.', '26 §4.10');
select platform._seed_parameter_v2('platform.analytics_forward_batch_size', 'int', null, '200',
  'Analytics events forwarded to PostHog in one batch.', '26 §4.11 item 4');

drop function platform._seed_parameter_v2(text, text, text, jsonb, text, text, boolean);

-- ---------------------------------------------------------------------------------------------------------
-- 3. The clock catalogue (31 §9.7). Operational clocks active; C-linked clocks draft until an A-27 sign-off.
-- ---------------------------------------------------------------------------------------------------------

insert into platform.sla_definitions (
  clock_code, version_no, status, name, starts_on, stops_on, unit, target_parameter_key, at_risk_fraction_bps,
  calendar_rule, fixed_calendar_id, allows_explicit_due_at, allowed_pause_reasons, allowed_extension_reasons,
  commitment_ids, owner_module, practitioner_page_id, ledger_metric_key, effective_from)
select d.clock_code, 1,
       case when pg_catalog.cardinality(d.commitments) = 0 then 'active' else 'draft' end,
       d.name, d.starts_on, d.stops_on, d.unit, d.target_key, 8000,
       d.calendar_rule,
       case when d.calendar_rule = 'fixed'
            then (select c.id from platform.business_calendars c where c.code = 'GB-ENG' and c.status = 'active')
       end,
       d.explicit_due, d.pause_reasons, d.extension_reasons, d.commitments, d.owner, d.page, d.metric,
       pg_catalog.now()
from (values
  -- 12 Vetting
  ('SLA-APP-DECIDE', 'Application decision', 'Application marked complete', 'Decision recorded (accept or decline)',
    'business_days', 'vetting.application_decide_business_days', 'contracting_entity', false,
    '{waiting_for_applicant,waiting_for_referee}'::text[], '{}'::text[], '{}'::text[], 'vetting', 'E-05', null),
  ('SLA-QUAL-RESULT', 'Qualification result', 'Qualification attempt submitted', 'Result issued',
    'business_days', 'vetting.qualification_result_business_days', 'contracting_entity', false,
    '{waiting_for_grader_handover}'::text[], '{}'::text[], '{}'::text[], 'vetting', 'E-14', null),
  -- 11 Profile
  ('SLA-CRED-VERIFY', 'Credential verification', 'Credential added for verification', 'Verification result recorded',
    'business_days', 'profile.credential_verify_business_days', 'contracting_entity', false,
    '{waiting_for_practitioner_documents,waiting_for_issuer,referred_to_trust_and_safety}'::text[], '{}'::text[], '{}'::text[], 'profile', 'E-06', null),
  ('SLA-IDV-REVIEW', 'Identity review', 'Identity check referred to manual review', 'Manual review decided',
    'business_days', 'profile.idv_manual_review_business_days', 'contracting_entity', false,
    '{waiting_for_practitioner_documents}'::text[], '{}'::text[], '{}'::text[], 'profile', 'E-03', null),
  -- 16 Quality (v1)
  ('SLA-LAB-ISSUE', 'Lab issue response', 'Lab raises an issue on delivered work', 'First substantive response sent',
    'hours', 'platform.lab_issue_response_hours', 'fixed', false,
    '{}'::text[], '{}'::text[], '{}'::text[], 'quality', null, null),
  -- 18 Standing (C4)
  ('SLA-APPEAL', 'Appeal decision', 'Appeal submitted', 'Independent reviewer''s decision recorded',
    'business_days', 'C4.appeal_sla_business_days', 'practitioner_residence', false,
    '{}'::text[], '{practitioner_agreed_extension}'::text[], '{C4}'::text[], 'standing', 'E-42', 'LG-APPEALS'),
  -- 17 Pay (C5)
  ('SLA-RELEASE', 'Hold release', 'Hold review concluded in the practitioner''s favour', 'Released amount included in a pay run',
    'business_days', 'C5.release_sla_business_days', 'contracting_entity', false,
    '{}'::text[], '{}'::text[], '{C5}'::text[], 'pay', 'E-35', 'LG-ONTIME'),
  ('SLA-HOLD-REVIEW', 'Hold review', 'Pay hold activated', 'Hold decision recorded (release or uphold)',
    'business_days', 'C5.hold_review_sla_business_days', 'contracting_entity', false,
    '{}'::text[], '{}'::text[], '{C5}'::text[], 'pay', 'E-35', 'LG-ONTIME'),
  ('SLA-DISPUTE', 'Pay dispute decision', 'Pay dispute opened', 'Dispute decision recorded',
    'business_days', 'C5.dispute_decision_business_days', 'contracting_entity', false,
    '{}'::text[], '{}'::text[], '{C5}'::text[], 'pay', 'E-36', 'LG-ONTIME'),
  ('SLA-PAY-RUN', 'Pay run sent on time', 'Pay run approved for a scheduled pay date', 'Payouts submitted to the provider',
    'same_day', 'pay.pay_run_due_same_day', 'contracting_entity', true,
    '{}'::text[], '{}'::text[], '{C5}'::text[], 'pay', 'E-29', 'LG-ONTIME'),
  -- 14 Staffing (C2)
  ('SLA-NOTICE', 'Ending notice period', 'Ending notice issued', 'Notice period ends or the notice is withdrawn',
    'calendar_days', 'staffing.notice_days_default', 'contracting_entity', true,
    '{}'::text[], '{}'::text[], '{C2}'::text[], 'staffing', 'E-32', 'LG-NOTICE'),
  -- 13 Labs (C3)
  ('SLA-RULE-GRACE', 'Rule change grace period', 'Standards release announced', 'Release becomes effective',
    'calendar_days', 'labs.rule_grace_days_default', 'contracting_entity', true,
    '{}'::text[], '{}'::text[], '{C3}'::text[], 'labs', 'E-28', null),
  -- 15 Work
  ('SLA-PROBLEM-ACK', 'Problem report acknowledged', 'Practitioner reports a problem with a brief', 'A person answers the report',
    'business_hours', 'work.problem_ack_business_hours_default', 'fixed', false,
    '{}'::text[], '{}'::text[], '{}'::text[], 'work', 'E-22', null),
  -- 19 Record (v1)
  ('SLA-PROMOTION', 'Promotion decision', 'Promotion case complete', 'Promotion decision recorded',
    'business_days', 'record.promotion_decision_business_days', 'contracting_entity', false,
    '{waiting_for_referee}'::text[], '{}'::text[], '{}'::text[], 'record', 'E-45', null),
  -- 25 Ops
  ('SLA-WELFARE', 'Welfare request acknowledged', 'Welfare request submitted', 'A person responds to the request',
    'hours', 'C14.welfare_ack_hours', 'fixed', false,
    '{}'::text[], '{}'::text[], '{C14}'::text[], 'ops', 'E-47', null),
  ('SLA-TS-TRIAGE', 'Trust and safety triage', 'Signal raised', 'Signal triaged (case opened, merged or dismissed)',
    'business_days', 'ops.signal_triage_business_days', 'contracting_entity', false,
    '{}'::text[], '{}'::text[], '{}'::text[], 'ops', null, null),
  ('SLA-LOCK-NOTIFY', 'Protective lock notice', 'Protective lock placed', 'Practitioner told, with reasons',
    'hours', 'ops.protective_lock_notify_hours', 'contracting_entity', false,
    '{}'::text[], '{}'::text[], '{}'::text[], 'ops', 'E-41', null),
  ('SLA-LOCK-REVIEW', 'Protective lock review', 'Protective lock placed', 'Human review of the lock recorded',
    'business_days', 'ops.protective_lock_review_business_days', 'contracting_entity', false,
    '{}'::text[], '{}'::text[], '{}'::text[], 'ops', 'E-41', null),
  -- 20 Open Ledger (v1)
  ('SLA-LEDGER-PUBLISH', 'Ledger publication', 'Reporting period closes', 'Period''s figures published',
    'business_days', 'ledger.publish_due_business_days', 'contracting_entity', false,
    '{}'::text[], '{}'::text[], '{}'::text[], 'ledger', null, null),
  -- 26 Platform, with 25 (ADR-0019, 35 R-131)
  ('SLA-BREACH-AUTHORITY', 'Authority notified of a personal-data breach', 'Breach detected', 'Supervisory authority notified',
    'hours', 'platform.breach_authority_notice_hours', 'contracting_entity', false,
    '{}'::text[], '{}'::text[], '{}'::text[], 'platform', null, null),
  ('SLA-BREACH-NOTICE', 'People told of a personal-data breach', 'Breach assessed as notifiable', 'Affected people and labs notified',
    'hours', 'C15.breach_notice_hours', 'contracting_entity', false,
    '{}'::text[], '{}'::text[], '{C15,C16}'::text[], 'platform', null, null)
) as d(clock_code, name, starts_on, stops_on, unit, target_key, calendar_rule, explicit_due,
       pause_reasons, extension_reasons, commitments, owner, page, metric)
on conflict (clock_code, version_no) do nothing;

select platform.apply_schema_ownership('platform');
