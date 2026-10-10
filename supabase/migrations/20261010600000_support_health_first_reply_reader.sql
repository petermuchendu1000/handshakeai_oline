-- module: support
-- class: expand
-- forward-fix: the helper only ever narrows. Its `where` clause is a permission check and a group-by; widening it
-- to another permission, or dropping the check, is not a forward fix.
--
-- `support.GetSupportHealth` (A-31) is authorised for staff, gated on `app.staff_can('support:read')`, and reads
-- `support.rv_ticket_first_reply` on `ctx.tx` -- the actor's base role, `authenticated`. That reporting view is
-- granted to `app_system` alone (the Open Ledger's LG-SUPPORT-SLA reads it as a job), and
-- `supabase/tests/database/support/tickets.test.sql` asserts that a request role gets 42501 from it. So the panel
-- raised `permission denied for view rv_ticket_first_reply` and A-31 answered 500: the query's authorisation and
-- the object's grant named different roles, and nothing but running the page could say so.
--
-- The view stays `app_system` only -- 37 §3 is explicit that a system-only object is never widened for a query, and
-- a narrow `security definer` read helper is added instead. This is that helper: it answers only the five numbers
-- the A-31 panel draws, per route, for a caller who holds `support:read`, and nothing at all for anyone else. It
-- returns no ticket, no requester, no subject and no free text, so it cannot become a way around the masking that
-- `support:read_masked` governs on the tables themselves.

create function support.ticket_first_reply_by_route()
returns table (route_key text, first_replies int, met int, missed int)
language sql
stable
security definer
set search_path = ''
as $$
  select v.route_key,
         pg_catalog.count(*) filter (where v.clock_round = 1)::int,
         pg_catalog.count(*) filter (where v.outcome = 'met')::int,
         pg_catalog.count(*) filter (where v.outcome = 'missed')::int
    from support.rv_ticket_first_reply v
   where (select app.staff_can('support:read'))
   group by v.route_key
$$;
comment on function support.ticket_first_reply_by_route() is 'First-reply counts per contact route for the A-31 support health panel (support.GetSupportHealth). Security definer because support.rv_ticket_first_reply is app_system only (37 §3: add a narrow definer reader, never widen a system-only object); answers nothing without app.staff_can(''support:read'') and returns counts only -- no ticket, requester or text.';

select platform.apply_schema_ownership('support');
select platform.grant_helper_execute('support.ticket_first_reply_by_route()'::regprocedure);
