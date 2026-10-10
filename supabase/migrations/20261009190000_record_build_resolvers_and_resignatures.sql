-- module: record
-- class: expand
-- forward-fix: new definer functions are replaced with `create or replace`; verify_code_signatures is append-only and is
-- never edited by a migration.
--
-- 19 module build (modules/record): the pieces the commands and pages need beyond 20261008710000.
--   1. record.verify_code_signatures: re-signatures appended by `record.resign_codes` after a `record` signing key is
--      compromised (19 §4.11). verify_codes__terminal keeps a code's own signature columns immutable, so the new
--      signature under the new active key is appended here beside the old one (the old one stays as history).
--   2. Public read helpers (security definer, anon): record.public_masthead(handle), record.resolve_share_link(token)
--      (the 20261008710000 record.share_link() plus the holder's pseudonymous ids, so the masthead can render),
--      record.verify_code_signature(code) (the JSON variant and "re-signed on [date]"; counts nothing),
--      record.record_summary(practitioner_id, lab_org_id) (GetRecordSummary for L-08/L-09: counts only, pseudonymous, X10).
--   3. The operational parameters of 19 §7 (`record.*`), proposed defaults; C11/C18 values belong to 25.
-- Decided in build (reported): no `record.is_signer_for` / `is_decider_for` (the 710000 migration follows 35 R-086).

create table record.verify_code_signatures (
  id uuid not null default app.uuid_v7(),
  verify_code_id uuid not null,
  signing_key_ref text not null,
  signature bytea not null,
  fingerprint text not null,
  reason text not null,
  replaced_key_ref text not null,
  resigned_at timestamptz not null default now(),
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_verify_code_signatures primary key (id),
  constraint fk_verify_code_signatures__verify_code_id foreign key (verify_code_id) references record.verify_codes (id),
  constraint fk_verify_code_signatures__signing_key_ref foreign key (signing_key_ref) references platform.signing_keys (key_ref),
  constraint fk_verify_code_signatures__replaced_key_ref foreign key (replaced_key_ref) references platform.signing_keys (key_ref),
  constraint uq_verify_code_signatures__code_key unique (verify_code_id, signing_key_ref),
  constraint ck_verify_code_signatures__signature check (octet_length(signature) = 64),
  constraint ck_verify_code_signatures__fingerprint check (fingerprint ~ '^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){7}$'),
  constraint ck_verify_code_signatures__reason check (reason in ('key_compromised')),
  constraint ck_verify_code_signatures__keys check (signing_key_ref <> replaced_key_ref)
);
create index ix_verify_code_signatures__verify_code_id on record.verify_code_signatures (verify_code_id, resigned_at desc);
comment on table record.verify_code_signatures is 'Re-signatures of valid verify codes after a record signing-key compromise (19 §4.11, 35 R-079). class:append_only; scope:owner+staff, public through record.verify_code_signature(); retention:record_core';
create trigger verify_code_signatures__append_only before update or delete on record.verify_code_signatures
  for each row execute function platform.forbid_mutation();
create trigger verify_code_signatures__no_truncate before truncate on record.verify_code_signatures
  for each statement execute function platform.forbid_mutation();

alter table record.verify_code_signatures enable row level security;
alter table record.verify_code_signatures force row level security;
revoke all on record.verify_code_signatures from public, anon, authenticated, app_system, app_retention;
create policy verify_code_signatures__select__system on record.verify_code_signatures for select to app_system using (true);
create policy verify_code_signatures__select__writer on record.verify_code_signatures for select to writer_record using (true);
create policy verify_code_signatures__insert__writer on record.verify_code_signatures for insert to writer_record with check (true);
create policy verify_code_signatures__select__kernel on record.verify_code_signatures for select to record_owner using (true);
create policy verify_code_signatures__select__owner on record.verify_code_signatures for select to authenticated
  using (exists (select 1 from record.verify_codes c where c.id = verify_code_id and c.practitioner_id = (select app.practitioner_id())));
create policy verify_code_signatures__select__staff on record.verify_code_signatures for select to authenticated
  using ((select app.staff_can('record:read')));
grant select on record.verify_code_signatures to app_system, writer_record, authenticated;
grant insert on record.verify_code_signatures to writer_record;
select platform.tag_columns('record.verify_code_signatures', 'internal');

-- The sharing pause applies to entries finalised after it began (19 §4.3 item 5); record_settings kept only the flag.
alter table record.record_settings add column pause_started_at timestamptz;
alter table record.record_settings add constraint ck_record_settings__pause_started check (pause_new_public_sharing = (pause_started_at is not null));
comment on column record.record_settings.pause_started_at is 'internal';

-- WithdrawLetterRequest deletes the unsigned draft (19 §3.7 "Draft deleted"); signed letters are never deleted
-- (reference_letters__freeze). The 710000 migration gave writer_record no delete policy here.
create policy reference_letters__delete__writer on record.reference_letters for delete to writer_record using (status = 'draft');
grant delete on record.reference_letters to writer_record;

-- ---------------------------------------------------------------------------------------------------------
-- Public masthead of an enabled handle (19 §4.3 item 2): pseudonymous ids for the server to resolve the verified name
-- and credentials through 11; the headline level is the highest current level across fields (§11 Q-1).
-- ---------------------------------------------------------------------------------------------------------
create function record.public_masthead(p_handle text)
returns table (practitioner_id uuid, record_ref text, headline_level_code text, headline_level_rank int,
               levels jsonb, practitioner_since timestamptz, hidden_credential_ids uuid[], show_hours boolean, updated_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select h.practitioner_id, s.record_ref,
         (select c.level_code from record.current_levels c where c.practitioner_id = h.practitioner_id
           order by c.level_rank desc, c.since limit 1),
         (select max(c.level_rank) from record.current_levels c where c.practitioner_id = h.practitioner_id),
         coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('field_id', c.field_id, 'level_code', c.level_code, 'since', c.since)
                                     order by c.level_rank desc, c.field_id)
                     from record.current_levels c where c.practitioner_id = h.practitioner_id), '[]'::jsonb),
         (select min(a.effective_at) from record.level_assignments a where a.practitioner_id = h.practitioner_id),
         coalesce(s.hidden_credential_ids, '{}'::uuid[]), coalesce(s.show_hours, false),
         greatest(s.updated_at, h.updated_at)
    from record.public_handles h
    left join record.record_settings s on s.practitioner_id = h.practitioner_id
   where lower(h.handle) = lower(coalesce(p_handle, '')) and h.status = 'enabled'
$$;
comment on function record.public_masthead(text) is 'GetPublicRecord masthead (19 §4.3): pseudonymous ids of an enabled handle only; nothing for disabled or released handles.';

-- Valid verify codes of the public entries of an enabled handle (E-36 "Each entry can be verified at …").
create function record.public_entry_codes(p_handle text)
returns table (lineage_id uuid, code text)
language sql
stable
security definer
set search_path = ''
as $$
  select e.lineage_id, c.code::text
    from record.public_handles h
    join record.record_entries e on e.practitioner_id = h.practitioner_id and e.status = 'final'
    join record.entry_visibilities v on v.lineage_id = e.lineage_id and v.visibility = 'public'
    join record.verify_codes c on c.target_type = 'record_entry' and c.target_id = e.id and c.status = 'valid'
   where lower(h.handle) = lower(coalesce(p_handle, '')) and h.status = 'enabled'
$$;

-- ResolveShareLink with the holder's pseudonymous ids (19 §5.2). Same states as record.share_link(): an active link
-- counts the view and shows its fixed items at current versions; revoked or expired links leak nothing (REC-7).
create function record.resolve_share_link(p_token text)
returns table (state text, kind text, sections text[], items jsonb, practitioner_id uuid, record_ref text,
               record_snapshot_id uuid, expires_at timestamptz)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  l record.share_links;
  v_items jsonb;
  v_ref text;
begin
  select * into l from record.share_links s
   where s.token_sha256 = pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(coalesce(p_token, ''), 'UTF8')), 'hex');
  if not found then
    return query select 'not_found'::text, null::text, null::text[], null::jsonb, null::uuid, null::text, null::uuid, null::timestamptz;
    return;
  end if;
  if l.status = 'active' and l.expires_at is not null and l.expires_at <= pg_catalog.now() then
    update record.share_links set status = 'expired' where id = l.id;
    l.status := 'expired';
  end if;
  if l.status <> 'active' then
    return query select case when l.status = 'revoked' then 'withdrawn' else 'expired' end, null::text, null::text[], null::jsonb,
                        null::uuid, null::text, null::uuid, null::timestamptz;
    return;
  end if;
  update record.share_links
     set view_count = view_count + 1, last_viewed_at = pg_catalog.now(),
         status = case when max_views is not null and view_count + 1 >= max_views then 'expired' else status end
   where id = l.id;
  select coalesce(pg_catalog.jsonb_agg(x order by x ->> 'started_on' desc nulls last, x ->> 'item_id'), '[]'::jsonb) into v_items from (
    select pg_catalog.jsonb_build_object('item_type', i.item_type, 'item_id', i.item_id, 'entry_id', e.id, 'entry_type', e.entry_type,
             'version_no', e.version_no, 'started_on', e.started_on, 'ended_on', e.ended_on, 'role', e.role, 'field_id', e.field_id,
             'facts', case when coalesce(st.show_hours, false) and v.show_hours then e.facts else e.facts - 'hours_logged' end,
             'client_display_name', case when i.show_client_name and d.named_credit_allowed and v.show_client_name then d.client_display_name end,
             'title', d.title, 'sector_label', d.sector_label,
             'verify_code', (select c.code from record.verify_codes c where c.target_type = 'record_entry' and c.target_id = e.id and c.status = 'valid')) as x
      from record.share_link_items i
      join record.record_entries e on e.lineage_id = i.item_id and e.status = 'final'
      left join record.record_descriptions d on d.id = e.record_description_id
      left join record.entry_visibilities v on v.lineage_id = e.lineage_id
      left join record.record_settings st on st.practitioner_id = e.practitioner_id
     where i.share_link_id = l.id and i.item_type = 'record_entry_lineage'
    union all
    select pg_catalog.jsonb_build_object('item_type', i.item_type, 'item_id', i.item_id, 'signer_role_label', lt.signer_role_label,
             'signed_on', (lt.signed_at at time zone 'UTC')::date,
             'verify_code', (select c.code from record.verify_codes c where c.target_type = 'reference_letter' and c.target_id = lt.id and c.status = 'valid'))
      from record.share_link_items i
      join record.reference_letters lt on lt.id = i.item_id and lt.status = 'signed'
     where i.share_link_id = l.id and i.item_type = 'reference_letter') q;
  select s.record_ref into v_ref from record.record_settings s where s.practitioner_id = l.practitioner_id;
  return query select 'active'::text, l.kind, l.sections, v_items, l.practitioner_id, v_ref, l.record_snapshot_id, l.expires_at;
end;
$$;
comment on function record.resolve_share_link(text) is 'ResolveShareLink (19 §5.2) with the holder''s pseudonymous ids; revoked or expired links leak nothing (REC-7).';

-- The signature a third party checks offline (19 §4.4 item 5): the latest signature of the code (a re-signature after a
-- key compromise, else the original) over the stored canonical payload. Revoked codes and deleted Records return no
-- payload. Counts nothing (record.verify_code() counts the lookup).
create function record.verify_code_signature(p_code text)
returns table (code text, state text, signing_key_ref text, signature text, payload_text text, payload_sha256 text,
               original_key_ref text, resigned_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_norm text := pg_catalog.translate(pg_catalog.upper(pg_catalog.replace(pg_catalog.replace(coalesce(p_code, ''), '-', ''), ' ', '')), 'ILO', '110');
  c record.verify_codes;
  r record.verify_code_signatures;
  v_text text;
begin
  if v_norm !~ '^[0-9A-HJKMNP-TV-Z]{9}$' then
    return;
  end if;
  select * into c from record.verify_codes v where v.code = v_norm;
  if not found or c.status = 'revoked' or c.valid_at_issue_only then
    return;
  end if;
  select * into r from record.verify_code_signatures s where s.verify_code_id = c.id order by s.resigned_at desc, s.id desc limit 1;
  select t.body into v_text from record.record_texts t where t.text_sha256 = c.payload_text_sha256;
  if v_text is null then
    return;
  end if;
  return query select c.code::text, c.status, coalesce(r.signing_key_ref, c.signing_key_ref),
                      pg_catalog.encode(coalesce(r.signature, c.signature), 'base64'), v_text, c.payload_sha256::text,
                      c.signing_key_ref, r.resigned_at;
end;
$$;
comment on function record.verify_code_signature(text) is 'Signature and canonical payload of a verify code for the offline check (19 §4.4 item 5); the latest re-signature wins.';

-- GetRecordSummary (19 §5.2; L-08, L-09): by pseudonym, counts only. Callers: the system (14 GetDirectory), staff with
-- record:read, or a lab member whose session tenant holds network:read. No client names, titles or other tenants'
-- sector detail (X10, D-19, REC-18 record.lab_summary_pseudonymous).
create function record.record_summary(p_practitioner_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_lab uuid := app.session_lab_org_id();
begin
  if not (app.is_system() or app.staff_can('record:read')
          or (app.actor_kind() = 'lab_member' and v_lab is not null and app.has_lab_permission(v_lab, 'network:read'))) then
    return null;
  end if;
  return pg_catalog.jsonb_build_object(
    'levels', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('field_id', c.field_id, 'level_code', c.level_code,
                                                                       'level_rank', c.level_rank, 'since', c.since) order by c.level_rank desc)
                          from record.current_levels c where c.practitioner_id = p_practitioner_id), '[]'::jsonb),
    'engagements', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('field_id', g.field_id, 'completed', g.n))
                               from (select e.field_id, count(*)::int as n from record.record_entries e
                                      where e.practitioner_id = p_practitioner_id and e.entry_type = 'engagement' and e.status = 'final'
                                      group by e.field_id) g), '[]'::jsonb),
    'review', (select pg_catalog.jsonb_build_object(
                 'review_n', coalesce(sum((e.facts ->> 'review_n')::int), 0),
                 'agreement_weighted_bps', case when coalesce(sum((e.facts ->> 'review_n')::int), 0) = 0 then null
                   else (sum((e.facts ->> 'review_agreement_bps')::bigint * (e.facts ->> 'review_n')::int)
                         / sum((e.facts ->> 'review_n')::int))::int end,
                 'challenges_upheld', coalesce(sum((e.facts ->> 'challenges_upheld')::int), 0),
                 'challenges_reversed', coalesce(sum((e.facts ->> 'challenges_reversed')::int), 0))
                 from record.record_entries e
                where e.practitioner_id = p_practitioner_id and e.entry_type = 'engagement' and e.status = 'final'
                  and e.facts ? 'review_n'),
    'qualifications', (select count(*)::int from record.record_entries e
                        where e.practitioner_id = p_practitioner_id and e.entry_type = 'qualification' and e.status = 'final'));
end;
$$;
comment on function record.record_summary(uuid) is 'GetRecordSummary (19 §5.2): pseudonymous counts for system, staff record:read and lab network:read (REC-18).';

-- ---------------------------------------------------------------------------------------------------------
-- Operational parameters (19 §7; proposed defaults, changed only by a new parameter version).
-- C11.* and C18.* are commitment parameters held by 25 (ops.commitment_parameters), not seeded here.
-- ---------------------------------------------------------------------------------------------------------
do $seed$
declare
  r record;
  v_id uuid;
begin
  for r in
    select * from (values
      ('record.letter_min_active_days', 'int', 'days', '90'::jsonb, 'Letter eligibility without a completed engagement (19 §3.7, E-37 "or 3 months active").'),
      ('record.letter_open_requests_max', 'int', null, '3'::jsonb, 'Open reference-letter requests per practitioner (19 §3.7).'),
      ('record.letter_signer_max_open', 'int', null, '10'::jsonb, 'Open letter requests per signer (19 §3.7).'),
      ('record.letter_reassign_grace_business_days', 'int', 'business_days', '2'::jsonb, 'Grace after sign_by_on before a signer is reassigned (19 §3.7).'),
      ('record.letter_unassigned_alert_hours', 'int', 'hours', '24'::jsonb, 'Alert qa_lead when a request has had no eligible signer this long (19 §7).'),
      ('record.description_reminder_business_days', 'int', 'business_days', '2'::jsonb, 'Approver reminder before approval_due_on (19 §7).'),
      ('record.handle_redirect_days', 'int', 'days', '180'::jsonb, 'Old public handles 301-redirect this long (19 §3.4).'),
      ('record.verify_rate_limit_per_minute', 'int', null, '20'::jsonb, 'Verify lookups per IP per minute (19 §4.4 item 4).'),
      ('record.verify_turnstile_after_misses', 'int', null, '5'::jsonb, 'Consecutive not-found lookups before Turnstile (19 §4.4 item 4).'),
      ('record.public_cache_seconds', 'seconds', 'seconds', '300'::jsonb, 'Public Record page max-age (19 §8).'),
      ('record.fact_refresh_debounce_minutes', 'int', 'minutes', '15'::jsonb, 'Debounce of record.refresh_entry_facts per entry (19 §4.1 item 3).'),
      ('record.criteria_debounce_minutes', 'int', 'minutes', '60'::jsonb, 'Debounce of event-triggered level evaluation (19 §4.7 item 4).'),
      ('record.pdf_render_max_attempts', 'int', null, '5'::jsonb, 'PDF render attempts before a snapshot fails (19 §3.10).'),
      ('record.signature_sample_size', 'int', null, '200'::jsonb, 'Valid codes re-verified by the weekly sample job (19 §7).'),
      ('record.resign_batch_size', 'int', null, '500'::jsonb, 'Codes re-signed per batch after a key compromise (19 §4.11).'),
      ('record.ephemeral_link_retention_days', 'int', 'days', '90'::jsonb, 'Revoked or expired share links are deleted after this long (35 R-121).')
    ) as t(key, value_type, unit, value, description)
  loop
    insert into platform.config_parameters (key, owner_module, value_type, unit, description)
    values (r.key, 'record', r.value_type, r.unit, r.description)
    on conflict (key) do update set description = excluded.description, unit = excluded.unit
    returning id into v_id;
    insert into platform.config_parameter_versions (parameter_id, version_no, value, effective_from, reason, set_by_user_id)
    values (v_id, 1, r.value, pg_catalog.now(), 'Proposed default from 19 §7', '00000000-0000-0000-0000-000000000000')
    on conflict (parameter_id, version_no) do nothing;
  end loop;
end
$seed$;

select platform.apply_schema_ownership('record');

revoke all on function record.public_masthead(text), record.public_entry_codes(text), record.resolve_share_link(text),
  record.verify_code_signature(text), record.record_summary(uuid) from public;
grant execute on function record.public_masthead(text), record.public_entry_codes(text), record.resolve_share_link(text),
  record.verify_code_signature(text) to anon, authenticated, app_system;
grant execute on function record.record_summary(uuid) to authenticated, app_system;
