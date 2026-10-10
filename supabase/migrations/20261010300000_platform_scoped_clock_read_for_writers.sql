-- module: platform
-- class: expand
-- forward-fix: the general policy is widened only by adding predicates to `app.writer_module()`; it is never dropped
-- and never relaxed to `using (true)`.
--
-- Generalises the ad-hoc grant of 20261009220200 (24 Support only) into the mechanism every clock-owning module
-- needs (26 §3.4, reported by the comms/support build).
--
-- A module starts and stops its SLA clocks through the security-definer kernel functions, then has to read back the
-- `due_at` the function computed, to denormalise "Reply by" onto its own aggregate. `platform.sla_clocks` has forced
-- RLS and no writer role held a select policy, so a clock-owning module's writer got "permission denied for table
-- sla_clocks" and 20261009220200 answered that for `writer_support` alone. Rather than repeat that grant per
-- module, SELECT is granted to every `writer_<schema>` role under ONE policy scoped by `app.writer_module()`: a
-- writer sees only the rows whose `owner_module` is its own schema. The isolation the catalogue test exists to
-- protect is unchanged — no writer gains a row of another module's clocks, and no writer gains INSERT, UPDATE,
-- DELETE or TRUNCATE on a platform table (clocks still move only through the kernel functions).
--
-- `app.writer_module()` is deliberately NOT security definer: it reports the role the caller is currently running
-- as, which is exactly the fact the policy needs. For `authenticated`, `anon`, `app_system` and `app_retention` it
-- returns null, so the policy adds nothing to those actors (they keep their own §6 policies).

create or replace function app.writer_module()
returns text
language sql
stable
set search_path = ''
as $$
  -- `current_user` is a keyword, not a schema-qualifiable function; `like` and `substr` resolve in pg_catalog.
  select case when current_user::text like 'writer\_%' then pg_catalog.substr(current_user::text, 8) end;
$$;
comment on function app.writer_module() is 'The module schema of the writer role the caller runs as (`writer_<schema>` -> `<schema>`), else null. Scopes platform.sla_clocks reads to a writer''s own module (26 §3.4, 00 §5.2).';
select platform.apply_schema_ownership('app');
select platform.grant_helper_execute('app.writer_module()'::regprocedure);

-- The per-module grant and policy, replaced by the general one below.
drop policy if exists sla_clocks__select__writer_support on platform.sla_clocks;

-- One grant and one policy for every writer role (writer_platform included: the kernel's own clocks carry
-- owner_module 'platform', so the same rule describes them).
grant select on platform.sla_clocks to
  writer_iam, writer_profile, writer_vetting, writer_labs, writer_staffing,
  writer_work, writer_quality, writer_pay, writer_standing, writer_record,
  writer_ledger, writer_delivery, writer_comms, writer_content, writer_support,
  writer_ops, writer_platform;

drop policy if exists sla_clocks__select__writer on platform.sla_clocks;
create policy sla_clocks__select__writer on platform.sla_clocks for select to
  writer_iam, writer_profile, writer_vetting, writer_labs, writer_staffing,
  writer_work, writer_quality, writer_pay, writer_standing, writer_record,
  writer_ledger, writer_delivery, writer_comms, writer_content, writer_support,
  writer_ops, writer_platform
  using (owner_module = (select app.writer_module()));

comment on policy sla_clocks__select__writer on platform.sla_clocks is
  'Every writer role reads back only the clocks its own module owns (owner_module = app.writer_module()); no writer sees another module''s clocks and none may write (26 §3.4, 00 §5.2).';
