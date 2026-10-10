-- module: platform
-- class: expand
-- forward-fix: the policy is widened only by adding writer roles; never dropped.
--
-- A module's writer role starts and stops its SLA clocks through the security-definer kernel functions, then needs
-- to read back the `due_at` the function computed (to denormalise "Reply by" onto its aggregate). platform.sla_clocks
-- has forced RLS and only writer_platform held a writer select policy, so writer_support got
-- "permission denied for table sla_clocks". This grants each a SELECT scoped to the clocks of its own module
-- (owner_module), so a writer reads only the clocks it owns (24 §3.4; the same pattern other clock-owning modules
-- need — reported so 26 can generalise it). [decided in build: scope the policy to owner_module, not `true`.]

grant select on platform.sla_clocks to writer_support;

create policy sla_clocks__select__writer_support on platform.sla_clocks for select to writer_support using (owner_module = 'support');
