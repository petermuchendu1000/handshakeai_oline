-- module: platform
-- class: expand
-- forward-fix: the helper is replaced with `create or replace` in a later platform migration.
--
-- app.is_advocate_for (00 §5.3; 24 §2.2 "Functions and views"; 35 R-085, R-086): replaces the fail-closed stub of the
-- foundation migration now that support.advocate_current exists. True when the caller is staff with an active grant
-- holding advocacy:read (the practitioner_advocate role, aal2) and is the current practitioner-scope Advocate of the
-- practitioner. Field and default rows are routing rules and never grant read access (24 §4.8 item 1). Used by 24's
-- ticket policies and by 18's account_reviews__select__advocate policy and conflict rule practitioner_advocate_for_subject.

create or replace function app.is_advocate_for(p_practitioner_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_practitioner_id is not null
     and (select app.staff_can('advocacy:read'))
     and exists (select 1 from support.advocate_current c
                  where c.scope_kind = 'practitioner'
                    and c.practitioner_id = p_practitioner_id
                    and c.advocate_staff_member_id = (select app.staff_member_id()));
$$;
comment on function app.is_advocate_for(uuid) is 'Caller is the practitioner''s assigned Practitioner Advocate (24 §2.2, 35 R-086); reads support.advocate_current.';
select platform.apply_schema_ownership('app');
select platform.grant_helper_execute('app.is_advocate_for(uuid)'::regprocedure);
