-- Module 13 build migration (range 20261009130000–20261009139999): the operational parameters, SLA clock
-- definitions, billing draft-line links, deletion-receipt grants and the SOW-version uniqueness fix that module 13's
-- commands, subscribers and jobs need and that the schema migrations (20261008410000–20261008410300) left for the
-- build. Commitment parameters (C2./C3.) live in 25's ops.commitment_parameters and are NOT seeded here.
-- Idempotent (on conflict do nothing) so it co-exists with any later canonical seed by 26/16.

-- ---------------------------------------------------------------------------------------------------------
-- 1. Operational parameters (00 §12.3) module 13 reads and that 20261008420100 did not seed.
--    quality.rework_cap_rounds is owned by 16; 13 reads it at ConvertLead for the default workflow (L-06, D-48).
-- ---------------------------------------------------------------------------------------------------------
create function platform._seed_labs_build_parameter(p_key text, p_unit text, p_value jsonb, p_description text, p_is_public boolean default false)
returns void language plpgsql set search_path = '' as $$
declare v_id uuid;
begin
  insert into platform.config_parameters (key, owner_module, value_type, unit, description, is_public)
  values (p_key, pg_catalog.split_part(p_key, '.', 1), 'int', p_unit, p_description, p_is_public)
  on conflict (key) do nothing
  returning id into v_id;
  if v_id is not null then
    insert into platform.config_parameter_versions (parameter_id, version_no, value, effective_from, reason, set_by_user_id)
    values (v_id, 1, p_value, pg_catalog.now(), 'Build default (13 §10.3)', '00000000-0000-0000-0000-000000000000');
  end if;
end;
$$;

select platform._seed_labs_build_parameter('labs.lead_submissions_per_email_per_day', null, '5', 'Most M-43 lead submissions from one work email per day (anti-abuse, 13 §4.1).');
select platform._seed_labs_build_parameter('labs.lead_submissions_per_ip_per_hour', null, '10', 'Most M-43 lead submissions from one IP per hour; halved while Turnstile is unavailable (13 §8).');
select platform._seed_labs_build_parameter('labs.default_content_retention_days', 'days', '90', 'Default tenant-content retention when a SOW sets none (provisional pending legal review, D-08).', true);
select platform._seed_labs_build_parameter('labs.default_payment_terms_days', 'days', '30', 'Default invoice payment terms when a billing account sets none (13 §4.13).', true);
-- 16's parameter, needed by 13's ConvertLead; on conflict keeps 16's value if it seeds first.
select platform._seed_labs_build_parameter('quality.rework_cap_rounds', null, '2', 'Default rework rounds for the house workflow (L-06, D-48).', true);

drop function platform._seed_labs_build_parameter(text, text, jsonb, text, boolean);

-- ---------------------------------------------------------------------------------------------------------
-- 2. SLA clock definitions (26 §3.8; 13 §7). The lab-facing operational clocks carry no C-ID (35 R-136), so they
--    are seeded active without an A-27 sign-off. SLA-RULE-GRACE (C3) is deliberately NOT seeded: it needs the A-27
--    sign-off, so non-initial PublishStandardRelease fails closed (RULE_GRACE_CLOCK_UNAVAILABLE) until 25/A-27 ship.
--    [decided in build] calendar_rule 'fixed' with the GB-ENG calendar: start_clock/preview_due_at resolve the
--    calendar from fixed_calendar_id when the caller passes none (13 commands pass no calendar id).
-- ---------------------------------------------------------------------------------------------------------
insert into platform.sla_definitions (clock_code, version_no, status, name, starts_on, stops_on, unit,
    target_parameter_key, calendar_rule, fixed_calendar_id, allowed_pause_reasons, commitment_ids, owner_module, effective_from)
select d.clock_code, 1, 'active', d.name, d.starts_on, d.stops_on, 'business_days', d.target_parameter_key, 'fixed',
    (select id from platform.business_calendars where code = 'GB-ENG' and status = 'active'),
    d.allowed_pause_reasons, '{}'::text[], 'labs', pg_catalog.now()
from (values
    ('SLA-LEAD-REPLY', 'Lead first reply', 'SubmitLead', 'RecordLeadContact / QualifyLead / DisqualifyLead', 'labs.lead_response_business_days', '{}'::text[]),
    ('SLA-SOW-DRAFT', 'Scope to SOW draft', 'SubmitScopeForReview', 'SendSow', 'labs.sow_draft_business_days', '{waiting_on_lab}'::text[])
  ) as d(clock_code, name, starts_on, stops_on, target_parameter_key, allowed_pause_reasons)
on conflict (clock_code, version_no) do nothing;

-- ---------------------------------------------------------------------------------------------------------
-- 3. labs.draft_line_usage: which usage rows a *draft* invoice line covers, so re-preparing a draft can rebuild its
--    lines and the aggregation never double-counts (13 §4.13 step 2). Mutable while the invoice is a draft; rows are
--    deleted when the draft is re-prepared (billing-repo.clearDraftLines) and on issue the usage is billed through
--    labs.usage_allocations instead. Staff-only (L16), like usage.
-- ---------------------------------------------------------------------------------------------------------
create table labs.draft_line_usage (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  invoice_line_id uuid not null,
  usage_record_id uuid not null,
  created_at timestamptz not null default now(),
  constraint pk_draft_line_usage primary key (id),
  constraint uq_draft_line_usage__line_usage unique (invoice_line_id, usage_record_id),
  constraint fk_draft_line_usage__line foreign key (lab_org_id, invoice_line_id) references labs.invoice_lines (lab_org_id, id) on delete cascade,
  constraint fk_draft_line_usage__usage foreign key (lab_org_id, usage_record_id) references labs.usage_records (lab_org_id, id)
);
create index ix_draft_line_usage__usage_record_id on labs.draft_line_usage (usage_record_id);
create index ix_draft_line_usage__invoice_line_id on labs.draft_line_usage (invoice_line_id);
comment on table labs.draft_line_usage is 'Usage rows a draft invoice line covers (13 §4.13). class:mutable; scope:staff only; retention:finance_records';

alter table labs.draft_line_usage enable row level security;
alter table labs.draft_line_usage force row level security;
revoke all on labs.draft_line_usage from public, anon, authenticated, app_system, app_retention;
grant select on labs.draft_line_usage to authenticated, app_system, writer_labs;
grant insert, delete on labs.draft_line_usage to writer_labs;
create policy draft_line_usage__select__staff on labs.draft_line_usage for select to authenticated
  using ((select app.staff_can('billing:read', lab_org_id)));
create policy draft_line_usage__select__writer on labs.draft_line_usage for select to writer_labs using (true);
create policy draft_line_usage__insert__writer on labs.draft_line_usage for insert to writer_labs with check (true);
create policy draft_line_usage__delete__writer on labs.draft_line_usage for delete to writer_labs using (true);
create policy draft_line_usage__select__system on labs.draft_line_usage for select to app_system using (true);
select platform.tag_columns('labs.draft_line_usage', 'internal');

-- ---------------------------------------------------------------------------------------------------------
-- 4. Deletion-receipt and legal-hold grants for writer_labs, so RecordAccountDeletion (labs.on_account_deleted)
--    can record 13's part of an account deletion in its own transaction (26 §4.8; 13 §5.4).
-- ---------------------------------------------------------------------------------------------------------
grant execute on function platform.record_deletion_receipt(text, text, text, text, timestamptz, text, uuid, uuid, uuid, uuid, uuid, bigint, bigint, bigint, uuid, boolean, boolean, uuid, uuid) to writer_labs;
grant execute on function platform.scope_digest(uuid[]) to writer_labs;
grant execute on function platform.is_under_legal_hold(text, uuid, text) to writer_labs;

-- ---------------------------------------------------------------------------------------------------------
-- 5. One open SOW *draft* per SOW, not one open version (13 §3.7). [decided in build] The 20261008410000 index
--    `uq_sow_versions__one_open … status in ('draft','sent','changes_requested')` forbids drafting v2 while v1 is
--    still sent or changes_requested, which blocks the normal negotiation loop (DraftSowVersion bases the new draft
--    on the sent/changes_requested version). Only the single-draft rule belongs in the DB; the rest is the state
--    machine, enforced in the command (SOW_VERSION_OPEN).
-- ---------------------------------------------------------------------------------------------------------
drop index if exists labs.uq_sow_versions__one_open;
create unique index uq_sow_versions__one_draft on labs.sow_versions (sow_id) where status = 'draft';

select platform.apply_schema_ownership('labs');
