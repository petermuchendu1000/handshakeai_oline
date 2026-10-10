-- module: support
-- class: expand
-- forward-fix: the grant is only ever widened to a role whose own policies already decide the rows, and only while
-- both views keep `security_invoker = true`. Dropping security_invoker, or granting to a role that holds no policy
-- on the relations underneath, is not a forward fix.
--
-- `support.GetSupportHealth` (A-31) is authorised for staff, gated on `app.staff_can('support:read')`, and reads
-- `support.rv_ticket_first_reply` on `ctx.tx` -- the actor's base role, `authenticated`. The two reporting views
-- were granted to `app_system` alone, so the panel raised `permission denied for view rv_ticket_first_reply` and
-- A-31 answered 500. The query's authorisation and the object's grant named different roles, and nothing but
-- running the page could say so.
--
-- A narrow `security definer` reader (37 §3) is the usual answer for a system-only object, but it cannot work here:
-- the view is `security_invoker`, so inside a definer function the underlying access is checked as the function's
-- owner, and `support_owner` holds neither SELECT nor a policy on `platform.sla_clocks` (owner roles get no RLS
-- bypass, 30 §4.4). Granting the view to `authenticated` is what works, and it widens nothing, because
-- `security_invoker` makes every row pass the *caller's* policies on the four relations underneath, each of which
-- `authenticated` already holds SELECT on --
--   support.ticket_events   ticket_events__select__staff   app.staff_can('support:read_masked', lab_org_id)
--   support.tickets         tickets__select__staff         app.staff_can('support:read_masked'[, lab_org_id])
--   support.contact_routes  contact_routes__select__authenticated   status = 'active'
--   platform.sla_clocks     sla_clocks__select__staff      app.staff_can(owner_module || ':read', lab_org_id)
-- So a caller sees exactly the rows it would see reading those tables directly: a staff member sees its own masked
-- queue, and an actor with no staff permission sees none -- an empty panel, not an error, and never another
-- tenant's or another practitioner's rows. `GetSupportHealth` refuses a non-staff actor before the query runs in
-- any case. `supabase/tests/database/support/tickets.test.sql` is updated from "a request role gets 42501" to that
-- stronger property, which is what the invoker semantics actually guarantee.
--
-- `rv_ticket_volume` is granted alongside it: 24 §2.2 already names it a staff dashboard source, and it has the
-- same shape (security_invoker over support.tickets, support.contact_routes and support.ticket_ratings, all
-- readable by `authenticated` under their own staff policies). Both comments said `app_system only`; corrected.

grant select on support.rv_ticket_first_reply, support.rv_ticket_volume to authenticated;

comment on view support.rv_ticket_first_reply is 'One row per ticket and clock round (latest clock of the round, 24 §3.4); LG-SUPPORT-SLA reads round 1 of practitioner and visitor tickets (35 R-017). security_invoker: app_system reads all, and staff read their own masked queue through their own policies on support.ticket_events, support.tickets, support.contact_routes and platform.sla_clocks (support.GetSupportHealth, A-31).';

comment on view support.rv_ticket_volume is 'Tickets per route, audience, week, resolution code and rating band (24 §2.2); staff dashboards, never public. security_invoker: app_system reads all, and staff read their own rows through their own policies on the relations underneath.';
