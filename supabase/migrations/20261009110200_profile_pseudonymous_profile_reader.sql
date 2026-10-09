-- module: profile
-- class: expand
-- forward-fix: the function is replaced with `create or replace` in a later profile migration.
--
-- GetPseudonymousProfile (11 §5.2, v1; L-09; D-78, 35 R-165): a lab member with `network:read` on the tenant reads one
-- practitioner by the tenant's pseudonym code. Returned: the code, fields with a years band, languages, verified
-- credentials (type, category, method, date, status). Never returned: practitioner_id, names, country, contact data
-- or availability (PRF-6, X10, C20). Small-n (PRF-7): nothing when the tenant's pseudonymous pool is below 5.

do $kernel$
declare
  v_table text;
begin
  foreach v_table in array array['practitioner_fields','practitioner_languages','credential_verifications','fields','credential_types'] loop
    execute format('create policy %I on profile.%I for select to profile_owner using (true)', v_table || '__select__kernel', v_table);
    execute format('grant select on profile.%I to profile_owner', v_table);
  end loop;
end
$kernel$;

create function profile.pseudonymous_profile(p_lab_org_id uuid, p_code text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_pid uuid;
  v_pool int;
begin
  if not (select app.has_lab_permission(p_lab_org_id, 'network:read')) then
    return null;
  end if;
  select count(*) into v_pool from profile.pseudonyms p
   where p.audience_type = 'lab_org' and p.scope_id = p_lab_org_id and p.retired_at is null;
  if v_pool < 5 then
    return null;
  end if;
  select p.practitioner_id into v_pid from profile.pseudonyms p
   where p.audience_type = 'lab_org' and p.scope_id = p_lab_org_id and p.code = p_code and p.retired_at is null;
  if v_pid is null then
    return null;
  end if;
  return pg_catalog.jsonb_build_object(
    'code', p_code,
    'fields', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('label', f.label, 'yearsBand',
               case when pf.years_in_practice is null then null when pf.years_in_practice < 5 then '0_4'
                    when pf.years_in_practice < 10 then '5_9' when pf.years_in_practice < 20 then '10_19' else '20_plus' end)
             order by pf.is_primary desc, f.label)
        from profile.practitioner_fields pf join profile.fields f on f.id = pf.field_id
       where pf.practitioner_id = v_pid and pf.removed_at is null and pf.is_current_practice), '[]'::jsonb),
    'languages', coalesce((
      select pg_catalog.jsonb_agg(l.language_code order by l.language_code)
        from profile.practitioner_languages l where l.practitioner_id = v_pid and l.confirmed_at is not null), '[]'::jsonb),
    'verifiedCredentials', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('typeLabel', t.label, 'category', t.category, 'method', v.method,
               'verifiedOn', pg_catalog.to_char(c.verified_at at time zone 'UTC', 'YYYY-MM-DD'), 'status', c.status) order by t.label)
        from profile.credentials c join profile.credential_types t on t.id = c.credential_type_id
        join profile.credential_verifications v on v.id = c.current_verification_id
       where c.practitioner_id = v_pid and c.status in ('verified','expired') and v.result like 'verified%'), '[]'::jsonb));
end;
$$;
comment on function profile.pseudonymous_profile(uuid, text) is 'GetPseudonymousProfile (11 §5.2, v1): one pseudonymous practitioner for a lab member with network:read; never a practitioner id, name, country or contact (PRF-6).';

select platform.apply_schema_ownership('profile');
revoke all on function profile.pseudonymous_profile(uuid, text) from public;
grant execute on function profile.pseudonymous_profile(uuid, text) to authenticated;
