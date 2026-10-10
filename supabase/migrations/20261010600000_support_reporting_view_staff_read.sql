-- module: support
-- class: expand
-- forward-fix: the grant is only ever widened to roles whose own RLS already decides the rows; the view keeps
-- `security_invoker = true`, so nothing here can hand a caller a row its policies would refuse.
--
-- `support.GetSupportHealth` (A-31) is authorised for staff and gated on `app.staff_can('support:read')`, and it
-- reads `support.rv_ticket_first_reply` on `ctx.tx` — the actor's base role, `authenticated`. The view was granted
-- to `app_system` only, so the panel raised `permission denied for view rv_ticket_first_reply` and A-31 answered
-- 500. The query's own authorisation and the view's grant named different roles, and nothing but running the page
-- could say so.
--
-- Granting SELECT to `authenticated` is the whole fix and widens nothing, because the view is `security_invoker`:
-- every row still has to pass the caller's own policies on the four relations underneath, each of which
-- `authenticated` already holds SELECT on with a staff policy of its own --
--   support.ticket_events   ticket_events__select__staff  app.staff_can('support:read_masked', lab_org_id)
--   support.tickets         tickets__select__staff        app.staff_can('support:read_masked'[, lab_org_id])
--   support.contact_routes  contact_routes__select__authenticated   status = 'active'
--   platform.sla_clocks     sla_clocks__select__staff     app.staff_can(owner_module || ':read', lab_org_id)
-- So the panel's figures are the caller's own masked queue view, never a wider one: a staff member without
-- `support:read_masked` in scope sees no rows and the panel reads empty rather than erroring, and a practitioner or
-- lab member reaching the view would see only their own tickets' rows -- `GetSupportHealth` refuses them before the
-- query runs in any case. Retired routes drop out, as they do when the tables are read directly.
--
-- `rv_ticket_volume` is granted alongside it: 24 §2.2 names it a staff dashboard source and it has the same shape
-- (security_invoker over support.tickets, support.contact_routes and support.ticket_ratings, all already readable
-- by `authenticated` under their staff policies). Both comments are corrected: neither is `app_system only`.

grant select on support.rv_ticket_first_reply, support.rv_ticket_volume to authenticated;

comment on view support.rv_ticket_first_reply is 'One row per ticket and clock round (latest clock of the round, 24 §3.4); LG-SUPPORT-SLA reads round 1 of practitioner and visitor tickets (35 R-017). security_invoker: readable by app_system and by staff through their own policies on the relations underneath (support.GetSupportHealth, A-31).';

comment on view support.rv_ticket_volume is 'Tickets per route, audience, week, resolution code and rating band (24 §2.2); staff dashboards, never public. security_invoker: readable by app_system and by staff through their own policies on the relations underneath.';
