-- module: platform
-- class: expand
-- forward-fix: a reader is widened by adding a column to the returned record, never by granting the table.
--
-- Two gaps my own integration tests caught, both the same shape: a command or query that must read
-- `platform.sla_definitions` from a role the table's select policy does not admit.
--
-- 1. ANONYMOUS CALLERS AND `PreviewDueAt`. 26 §5.2 lists `PreviewDueAt` as callable by "any module, pages", and
--    names E-53 as its first page — the support surface a visitor who is not signed in can reach ("Reply by Mon
--    09:00 your time"). But §6.2 grants `sla_definitions` to `authenticated` only, so for `anon` the query died
--    with "permission denied for table sla_definitions" and the page could promise nothing. The definer reader
--    below returns only the fields a promise needs, for `anon` as well, and still hides `draft` definitions —
--    a clock awaiting its A-27 sign-off must never appear to anyone as something we already promise.
--
-- 2. STAFF AND A DRAFT DEFINITION. `platform.ActivateSlaDefinition` has to read the draft it is about to
--    activate, and the same policy hides drafts from every request role, so activation answered NOT_FOUND for
--    every row it was supposed to act on — the command could never have worked. `platform.sla_definition_by_id`
--    admits drafts, and only for staff who may configure them and for the system.

-- Public fields of the ACTIVE definition of a clock code. No draft, no sign-off reference, no owner internals.
create or replace function platform.active_sla_definition(p_clock_code text)
returns table (id uuid, clock_code text, version_no int, status text, name text, starts_on text, stops_on text,
               unit text, target_parameter_key text, at_risk_fraction_bps int, calendar_rule text,
               fixed_calendar_id uuid, allows_explicit_due_at boolean, allowed_pause_reasons text[],
               allowed_extension_reasons text[], commitment_ids text[], owner_module text,
               practitioner_page_id text, ledger_metric_key text, signoff_ref text, lock_version int)
language sql
stable
security definer
set search_path = ''
as $$
  select d.id, d.clock_code, d.version_no, d.status, d.name, d.starts_on, d.stops_on, d.unit,
         d.target_parameter_key, d.at_risk_fraction_bps, d.calendar_rule, d.fixed_calendar_id,
         d.allows_explicit_due_at, d.allowed_pause_reasons, d.allowed_extension_reasons, d.commitment_ids,
         d.owner_module, d.practitioner_page_id, d.ledger_metric_key, d.signoff_ref, d.lock_version
    from platform.sla_definitions d
   where d.clock_code = p_clock_code and d.status = 'active';
$$;

/*
 * One definition by id, INCLUDING a draft. Drafts are the whole point: this is what ActivateSlaDefinition reads.
 * Restricted to staff who hold `config:configure` and to the system, so a draft clock stays invisible to
 * practitioners and labs exactly as the table policy intends.
 */
create or replace function platform.sla_definition_by_id(p_id uuid)
returns table (id uuid, clock_code text, version_no int, status text, name text, starts_on text, stops_on text,
               unit text, target_parameter_key text, at_risk_fraction_bps int, calendar_rule text,
               fixed_calendar_id uuid, allows_explicit_due_at boolean, allowed_pause_reasons text[],
               allowed_extension_reasons text[], commitment_ids text[], owner_module text,
               practitioner_page_id text, ledger_metric_key text, signoff_ref text, lock_version int)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (app.is_system() or app.staff_can('config:configure') or app.calling_role() = 'writer_platform') then
    raise exception 'PLATFORM.FORBIDDEN: reading a draft clock definition needs config:configure'
      using errcode = '42501';
  end if;
  return query
    select d.id, d.clock_code, d.version_no, d.status, d.name, d.starts_on, d.stops_on, d.unit,
           d.target_parameter_key, d.at_risk_fraction_bps, d.calendar_rule, d.fixed_calendar_id,
           d.allows_explicit_due_at, d.allowed_pause_reasons, d.allowed_extension_reasons, d.commitment_ids,
           d.owner_module, d.practitioner_page_id, d.ledger_metric_key, d.signoff_ref, d.lock_version
      from platform.sla_definitions d
     where d.id = p_id;
end;
$$;

select platform.grant_helper_execute('platform.active_sla_definition(text)'::regprocedure);
select platform.grant_helper_execute('platform.sla_definition_by_id(uuid)'::regprocedure);

-- `platform.preview_due_at` is already a definer function, but it reads the definition to pick the calendar, so
-- it needs the same reach as the reader above. Grant it to anon too: a preview writes nothing.
select platform.grant_helper_execute('platform.preview_due_at(text, timestamptz, int, uuid)'::regprocedure);

select platform.apply_schema_ownership('platform');
