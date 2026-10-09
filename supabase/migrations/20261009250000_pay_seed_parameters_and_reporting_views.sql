-- module: pay
-- class: expand
-- forward-fix: parameter values change only through new platform.config_parameter_versions rows (SetConfigParameter, 26 §4.8); a faulty view is replaced by `rv_<name>_v2` (20 §8.2 rule 1); helper functions are replaced with create or replace.
--
-- Module 17 build, part 1: the operational parameters 17 §7 reads that no earlier migration installed, the six
-- reporting views 20 reads (17 §8 "Reporting views for 20", 34 §6.3, 35 R-008) and one SQL helper the commands use:
--   pay.publish_statement(header, lines)  inserts a statement and its lines with document_sha256 computed by the very
--                                         function the deferred hash check re-derives (no serialisation drift, C6)
--
-- Parameter values: those the documents state carry their source; the rest are "[decided in build]" conservative
-- choices (reported) and change only by a new parameter version.

-- ---------------------------------------------------------------------------------------
-- 1. Operational parameters (17 §7 "Parameters read by this module")
-- ---------------------------------------------------------------------------------------
do $seed$
declare
  r record;
  v_id uuid;
begin
  for r in
    select * from (values
      ('pay.cycle_cadence', 'text', null, '"biweekly"'::jsonb, true,
       'Pay cycle cadence (D-25; 17 Q-PAY-02 default adopted per 35 R-166: bi-weekly).'),
      ('pay.cycle_cutoff_weekday', 'int', 'iso_weekday', '5'::jsonb, true,
       'ISO weekday of the cycle cutoff (D-25; 17 Q-PAY-02: Friday).'),
      ('pay.cycle_cutoff_time_utc', 'text', 'hh:mm', '"17:00"'::jsonb, true,
       'Cutoff time of day in UTC (D-25; 17 Q-PAY-02: 17:00 UTC).'),
      ('pay.cycle_anchor_cutoff_at', 'text', 'instant', '"2026-10-16T17:00:00Z"'::jsonb, false,
       'A cutoff instant that fixes the phase of the bi-weekly schedule. Decided in build (the first Friday 17:00 UTC after the build); D-25 owns it.'),
      ('pay.pay_day_offset_business_days', 'int', 'business_days', '3'::jsonb, true,
       'Business days from cutoff to pay day (D-25; 17 Q-PAY-02: Friday cutoff, paid the following Wednesday).'),
      ('pay.reference_time_zone', 'text', null, '"UTC"'::jsonb, true,
       'Zone that defines the civil pay date (D-25; 17 Q-PAY-02: UTC).'),
      ('pay.send_time_local', 'text', 'hh:mm', '"00:00"'::jsonb, false,
       'Time on the pay day, in the reference zone, from which a run may send. Decided in build: the start of the pay day, which leaves the whole day to stay on time (C5).'),
      ('pay.cycle_horizon_count', 'int', null, '6'::jsonb, false,
       'Future cycles kept open ahead on the schedule (17 §7 pay.open_cycles: 6).'),
      ('pay.submitted_time_payable_policy', 'text', null, '"on_submission"'::jsonb, false,
       'When submitted brief time becomes payable (35 R-101 build default on_submission; D-26 confirms).'),
      ('pay.submitted_time_max_pending_days', 'int', 'days', '14'::jsonb, false,
       'Under on_acceptance, a submitted line is accepted after this many days (17 §10.2). Decided in build: one cycle.'),
      ('pay.minimum_payout_minor', 'bigint', 'minor_units', '0'::jsonb, false,
       'Minimum payout per item (D-29). Decided in build: 0, so no money waits for a threshold.'),
      ('pay.minimum_payout_max_carry_cycles', 'int', 'cycles', '2'::jsonb, false,
       'Cycles a below-minimum item may be carried before it is paid regardless (D-29). Decided in build.'),
      ('pay.method_change_hold_hours', 'int', 'hours', '48'::jsonb, true,
       'A changed payout destination waits this long before it may receive money (D-29: 48 h).'),
      ('pay.payout_max_attempts', 'int', null, '3'::jsonb, false,
       'Payout attempts per run item before it fails and its lines carry forward. Decided in build.'),
      ('pay.payout_retry_base_minutes', 'int', 'minutes', '30'::jsonb, false,
       'Base of the exponential retry delay between payout attempts. Decided in build.'),
      ('pay.unknown_lookup_delay_minutes', 'int', 'minutes', '10'::jsonb, false,
       'Age after which a submitting or unknown attempt is looked up at the provider. Decided in build.'),
      ('pay.unknown_max_lookups', 'int', null, '12'::jsonb, false,
       'Lookups of an unknown attempt before an alert. Decided in build.'),
      ('pay.payout_max_transit_business_days', 'int', 'business_days', '5'::jsonb, false,
       'Business days an attempt may stay non-final before an alert. Decided in build.'),
      ('pay.prepare_deadline_hours', 'int', 'hours', '24'::jsonb, false,
       'A run not approved this long before send_not_before_at pages finance. Decided in build.'),
      ('pay.funding_lead_business_days', 'int', 'business_days', '2'::jsonb, false,
       'Runs due within this many business days are checked for funding. Decided in build.'),
      ('pay.exception_time_edit_threshold_seconds', 'seconds', 'seconds', '1800'::jsonb, false,
       'A practitioner time edit above this raises a time_edit_over_threshold exception (A-17). Decided in build.'),
      ('pay.exception_amount_median_multiple_bps', 'bps', 'bps', '30000'::jsonb, false,
       'An item net above this multiple of the practitioner''s trailing median raises an exception (A-17: 3x).'),
      ('pay.adjustment_two_person_threshold_minor', 'bigint', 'minor_units', '0'::jsonb, false,
       'Staff adjustment credits above this need a second person. Decided in build: 0, every staff adjustment has two people.'),
      ('pay.recon_match_window_hours', 'int', 'hours', '72'::jsonb, false,
       'An in_transit or paid attempt must match a provider report line within this window. Decided in build.'),
      ('pay.recon_tolerance_minor', 'bigint', 'minor_units', '0'::jsonb, false,
       'Provider balance difference tolerated by reconciliation (17 §4.12: default 0).'),
      ('pay.statement_sample_bps', 'bps', 'bps', '200'::jsonb, false,
       'Weekly re-derivation sample of older statements (17 §7: 2%).'),
      ('pay.statement_rederive_days', 'int', 'days', '2'::jsonb, false,
       'Nightly re-derivation covers statements published in the last N days (17 §4.12: 2).'),
      ('pay.dispute_attachment_max_bytes', 'bigint', 'bytes', '10485760'::jsonb, false,
       'Largest pay query attachment (E-32: 10 MB).'),
      ('pay.dispute_attachment_max_count', 'int', null, '5'::jsonb, false,
       'Attachments per pay query message (E-32: 5).')
    ) as t(key, value_type, unit, value, is_public, description)
  loop
    insert into platform.config_parameters (key, owner_module, value_type, unit, description, is_public)
    values (r.key, 'pay', r.value_type, r.unit, r.description, r.is_public)
    on conflict (key) do update set description = excluded.description, unit = excluded.unit, is_public = excluded.is_public
    returning id into v_id;
    insert into platform.config_parameter_versions (parameter_id, version_no, value, effective_from, reason, set_by_user_id)
    values (v_id, 1, r.value, pg_catalog.now(), 'Build default from 17 and 35 R-166',
            '00000000-0000-0000-0000-000000000000')
    on conflict (parameter_id, version_no) do nothing;
  end loop;
end
$seed$;

-- ---------------------------------------------------------------------------------------
-- 2. Helpers
-- ---------------------------------------------------------------------------------------

-- PublishStatements (17 §4.4): header and lines inserted together; document_sha256 is the hash the deferred
-- check (pay.statements_hash_check) and the nightly re-derivation compute, taken from the same row shapes.
create function pay.publish_statement(p_header jsonb, p_lines jsonb)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid := coalesce(nullif(p_header ->> 'id', '')::uuid, app.uuid_v7());
  v_header pay.statements;
  v_hash text;
  v_canonical jsonb;
begin
  v_header := pg_catalog.jsonb_populate_record(null::pay.statements,
    p_header || pg_catalog.jsonb_build_object('id', v_id, 'published_at', pg_catalog.now(),
                                               'document_sha256', pg_catalog.repeat('0', 64)));
  v_canonical := pg_catalog.jsonb_build_object(
    'statement', pg_catalog.to_jsonb(v_header) - array['id','document_sha256','published_at','payout_display_hint','fx_rate_id','recorded_by'],
    'lines', coalesce((select pg_catalog.jsonb_agg(
                         pg_catalog.to_jsonb(pg_catalog.jsonb_populate_record(null::pay.statement_lines,
                           x || pg_catalog.jsonb_build_object('statement_id', v_id))) - array['id','statement_id']
                         order by (x ->> 'line_no')::int)
                         from pg_catalog.jsonb_array_elements(p_lines) x), '[]'::jsonb));
  v_hash := pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(v_canonical::text, 'UTF8')), 'hex');
  v_header.document_sha256 := v_hash;
  insert into pay.statements select v_header.*;
  insert into pay.statement_lines
  select (pg_catalog.jsonb_populate_record(null::pay.statement_lines,
           x || pg_catalog.jsonb_build_object('statement_id', v_id, 'id', app.uuid_v7()))).*
    from pg_catalog.jsonb_array_elements(p_lines) x;
  return v_id;
end;
$$;
comment on function pay.publish_statement(jsonb, jsonb) is 'PublishStatements (17 §4.4): one statement with its lines; document_sha256 re-derives by construction (C6).';

-- ---------------------------------------------------------------------------------------
-- 3. Reporting views for 20 (17 §8; 34 §6.3; 35 R-008). Row-grain, pseudonymous, app_system only.
-- ---------------------------------------------------------------------------------------
create view pay.rv_pay_lines with (security_invoker = true, security_barrier = true) as
select l.id as pay_line_id,
       l.practitioner_id,
       l.line_type,
       l.source_type,
       l.revision,
       (select min(e.occurred_at) from pay.pay_line_events e where e.pay_line_id = l.id and e.event_type = 'superseded') as superseded_at,
       l.paid_seconds,
       l.logged_seconds,
       l.cap_seconds,
       l.estimate_max_seconds,
       l.amount_minor,
       l.currency,
       case when l.currency = 'USD' then l.amount_minor
            else (select (l.amount_minor * f.rate)::bigint from pay.fx_rates f
                   where f.pay_run_id = s.pay_run_id and f.base_currency = l.currency and f.quote_currency = 'USD'
                   order by f.fetched_at desc limit 1) end as reporting_amount_minor,
       (select min(e.occurred_at) from pay.pay_line_events e where e.pay_line_id = l.id and e.event_type = 'accepted') as accepted_at,
       (select max(e.occurred_at) from pay.pay_line_events e where e.pay_line_id = l.id and e.event_type = 'included') as included_at,
       (select max(e.occurred_at) from pay.pay_line_events e where e.pay_line_id = l.id and e.event_type = 'paid') as paid_at,
       (select min(e.occurred_at) from pay.pay_line_events e where e.pay_line_id = l.id and e.event_type = 'held') as held_at,
       (select max(e.occurred_at) from pay.pay_line_events e where e.pay_line_id = l.id and e.event_type = 'released') as released_at,
       l.cycle_id,
       s.pay_run_id,
       l.placement_id,
       l.project_id,
       l.lab_org_id,
       l.field_id,
       l.level,
       l.billable_class,
       s.status,
       l.recorded_at
  from pay.pay_lines l
  left join pay.pay_line_states s on s.pay_line_id = l.id;
comment on view pay.rv_pay_lines is 'LG-PAY-MED, LG-PAY-RANGE, LG-QUAL-PAID, LG-EST-ACT, LG-PAY-SHARE, LG-LATE-COMP source: one row per line revision (17 §8, 34 §6.3).';

create view pay.rv_pay_runs with (security_invoker = true, security_barrier = true) as
select r.id as pay_run_id,
       r.cycle_id,
       r.kind,
       r.scheduled_pay_on,
       i.id as pay_run_item_id,
       i.status as item_status,
       a.in_transit_at,
       a.paid_at,
       r.was_late,
       coalesce(li.business_days_late, 0) as business_days_late,
       i.net_amount_minor,
       i.currency,
       case when i.currency = 'USD' then i.net_amount_minor
            else (select (i.net_amount_minor * f.rate)::bigint from pay.fx_rates f
                   where f.pay_run_id = r.id and f.base_currency = i.currency and f.quote_currency = 'USD'
                   order by f.fetched_at desc limit 1) end as reporting_amount_minor,
       i.updated_at as recorded_at
  from pay.pay_runs r
  join pay.pay_run_items i on i.pay_run_id = r.id
  left join lateral (select x.* from pay.payout_attempts x where x.pay_run_item_id = i.id
                      order by x.attempt_no desc limit 1) a on true
  left join pay.late_pay_incidents li on li.pay_run_item_id = i.id
 where i.status <> 'excluded';
comment on view pay.rv_pay_runs is 'LG-ONTIME source: one row per run item (17 §8; 20 adopts these names, 35 R-008).';

create view pay.rv_pay_cycles with (security_invoker = true, security_barrier = true) as
select c.id as cycle_id,
       c.period_start_at,
       c.cutoff_at,
       c.scheduled_pay_on,
       c.status,
       coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('currency', t.currency, 'line_count', t.n,
                                                                           'amount_minor', t.amount::text) order by t.currency)
                   from (select l.currency, count(*) as n, sum(l.amount_minor) as amount
                           from pay.pay_lines l where l.cycle_id = c.id and l.direction = 'credit'
                          group by l.currency) t), '[]'::jsonb) as control_totals,
       c.updated_at as recorded_at
  from pay.pay_cycles c;
comment on view pay.rv_pay_cycles is 'DQ period_closed source: one row per cycle with control totals per currency (17 §8).';

create view pay.rv_late_incidents with (security_invoker = true, security_barrier = true) as
select i.id as incident_id,
       i.subject_type,
       i.cause,
       i.compensable,
       i.business_days_late,
       i.affected_amount_minor,
       i.currency,
       l.amount_minor as credit_minor,
       case when i.status = 'credited' then i.updated_at end as credited_at,
       i.status,
       i.created_at as recorded_at
  from pay.late_pay_incidents i
  left join pay.pay_lines l on l.id = i.credit_line_id;
comment on view pay.rv_late_incidents is 'LG-LATE-COMP source: one row per late incident (17 §8).';

create view pay.rv_holds with (security_invoker = true, security_barrier = true) as
select h.id as hold_id,
       h.basis_type,
       h.status,
       h.created_at as opened_at,
       h.activated_at,
       h.resolved_at,
       h.resolution,
       h.held_amount_minor,
       h.currency,
       h.hold_sla_clock_id,
       h.release_sla_clock_id,
       h.updated_at as recorded_at
  from pay.holds h;
comment on view pay.rv_holds is 'Proposed C5 metric (hold age) source: one row per hold; SLA outcome from the clock ids (17 §8).';

create view pay.rv_pay_disputes with (security_invoker = true, security_barrier = true) as
select d.id as pay_dispute_id,
       d.category,
       d.opened_by_kind,
       d.status,
       d.outcome,
       d.decision_level,
       d.created_at as opened_at,
       d.decide_by_on,
       case when d.status = 'resolved' then d.updated_at end as resolved_at,
       d.sla_clock_id,
       d.updated_at as recorded_at
  from pay.pay_disputes d;
comment on view pay.rv_pay_disputes is 'Proposed C5 metric (query decision SLA) source: one row per pay query (17 §8).';

revoke all on pay.rv_pay_lines, pay.rv_pay_runs, pay.rv_pay_cycles, pay.rv_late_incidents, pay.rv_holds, pay.rv_pay_disputes
  from public, anon, authenticated;
grant select on pay.rv_pay_lines, pay.rv_pay_runs, pay.rv_pay_cycles, pay.rv_late_incidents, pay.rv_holds, pay.rv_pay_disputes
  to app_system;

select platform.apply_schema_ownership('pay');

revoke all on function pay.publish_statement(jsonb, jsonb) from public;
grant execute on function pay.publish_statement(jsonb, jsonb) to writer_pay;
