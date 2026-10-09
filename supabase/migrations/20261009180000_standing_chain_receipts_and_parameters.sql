-- module: standing
-- class: expand
-- forward-fix: receipts are append-only (a retry or OTS upgrade is a new row); parameter values change only through new
-- config_parameter_versions rows (SetConfigParameter, 26 §4.8).
--
-- Module 18 build, part 1:
--   1. standing.decision_chain_receipts: the bytes of each external anchor receipt (FreeTSA `.tsr` token, OpenTimestamps
--      `.ots` proof), one row per standing.decision_chain_anchors row that produced a receipt. 31 §6.4 stores receipts as
--      files in bucket `evidence` under `s/standing/chain/<day>/…`, but platform.register_upload accepts only the
--      `practitioner` and `tenant` scopes for that bucket, so a staff-scope (`s/…`) file cannot be registered today.
--      [decided in build] Until 26 accepts the staff scope for `evidence`, the receipt bytes are kept here (they hold no
--      personal data: a TSA-signed hash and a hash path); `decision_chain_anchors.receipt_file_id` stays null and
--      `receipt_sha256` equals sha256(receipt). Reported to 26.
--   2. Operational parameters 18 names (§2.2, §2.2 appeal_* notes, §4.7, §7). Values the documents state are used as
--      written; values marked "decided in build" are not stated by any document and are the conservative choice.

create table standing.decision_chain_receipts (
  id uuid not null default app.uuid_v7(),
  anchor_id uuid not null,
  receipt bytea not null,
  receipt_sha256 char(64) not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_decision_chain_receipts primary key (id),
  constraint uq_decision_chain_receipts__anchor_id unique (anchor_id),
  constraint fk_decision_chain_receipts__anchor_id foreign key (anchor_id) references standing.decision_chain_anchors (id),
  constraint ck_decision_chain_receipts__receipt check (octet_length(receipt) between 1 and 65536),
  constraint ck_decision_chain_receipts__receipt_sha256 check (receipt_sha256 = encode(sha256(receipt), 'hex'))
);
comment on table standing.decision_chain_receipts is 'class:append_only; anchor receipts (31 §6.4) until platform accepts staff-scope evidence files; retention:standing_ledger';

create trigger decision_chain_receipts__append_only
  before update or delete on standing.decision_chain_receipts
  for each row execute function platform.forbid_mutation();
create trigger decision_chain_receipts__no_truncate
  before truncate on standing.decision_chain_receipts
  for each statement execute function platform.forbid_mutation();

alter table standing.decision_chain_receipts enable row level security;
alter table standing.decision_chain_receipts force row level security;
create policy decision_chain_receipts__select__auditor on standing.decision_chain_receipts
  for select to authenticated using ((select app.staff_can('chain:read')));
create policy decision_chain_receipts__select__system on standing.decision_chain_receipts
  for select to app_system using (true);
create policy decision_chain_receipts__select__writer on standing.decision_chain_receipts
  for select to writer_standing using (true);
create policy decision_chain_receipts__insert__writer on standing.decision_chain_receipts
  for insert to writer_standing with check (true);

revoke all on standing.decision_chain_receipts from public, anon, authenticated, app_system, app_retention;
grant select on standing.decision_chain_receipts to authenticated, app_system, writer_standing;
grant insert on standing.decision_chain_receipts to writer_standing;

do $seed$
declare
  r record;
  v_id uuid;
begin
  for r in
    select * from (values
      ('standing.chain_seal_grace_minutes', 'int', 'minutes', '10'::jsonb,
       'Minutes after midnight UTC before a chain day may be sealed, so straddling transactions commit (18 §4.7). Decided in build: below the 00:15 seal run.'),
      ('standing.anchor_max_attempts', 'int', null, '5'::jsonb,
       'Anchor attempts per provider per chain day before the day stays anchor_failed and alerts (18 §3.6, §7). Decided in build.'),
      ('standing.chain_verify_sample_days', 'int', 'days', '3'::jsonb,
       'Random earlier sealed days the daily chain verification re-checks besides yesterday (18 §7, 31 §6.5). Decided in build.'),
      ('standing.appeal_statement_max_chars', 'int', null, '5000'::jsonb,
       'Maximum characters of an appeal statement or per-reason response (18 §2.2 appeal_reason_responses, E-42).'),
      ('standing.appeal_max_attachments', 'int', null, '10'::jsonb,
       'Maximum files attached to one review request (18 §2.2 appeal_attachments, E-42).'),
      ('standing.appeal_max_file_bytes', 'bigint', 'bytes', '20971520'::jsonb,
       'Maximum size of one file attached to a review request: 20 MB (18 §2.2 appeal_attachments, E-42).'),
      ('standing.appeal_draft_retention_days', 'int', 'days', '30'::jsonb,
       'Days an unsent review-request draft is kept after its last save (18 §2.2 appeal_drafts, retention ephemeral_draft).'),
      ('standing.reviewer_max_open_appeals', 'int', null, '10'::jsonb,
       'Open appeals one reviewer may hold before "take next" refuses (18 §3.3). Decided in build; appeals lead owns the value.'),
      ('standing.appeal_unassigned_escalation_hours', 'int', 'hours', '24'::jsonb,
       'Hours an appeal may stay unassigned before it escalates to the appeals lead (18 §3.3, §7). Decided in build.'),
      ('standing.response_reminder_days_before', 'int', 'days', '2'::jsonb,
       'Days before respond_by_at the practitioner is reminded of an open account review (18 §7). Decided in build.')
    ) as t(key, value_type, unit, value, description)
  loop
    insert into platform.config_parameters (key, owner_module, value_type, unit, description)
    values (r.key, 'standing', r.value_type, r.unit, r.description)
    on conflict (key) do update set description = excluded.description, unit = excluded.unit
    returning id into v_id;
    insert into platform.config_parameter_versions (parameter_id, version_no, value, effective_from, reason, set_by_user_id)
    values (v_id, 1, r.value, pg_catalog.now(), 'Build default from 18 (module build)', '00000000-0000-0000-0000-000000000000')
    on conflict (parameter_id, version_no) do nothing;
  end loop;
end
$seed$;

select platform.apply_schema_ownership('standing');
