-- module: iam
-- class: expand
-- forward-fix: tables are never dropped; a faulty constraint or policy is replaced by a later iam migration.
--
-- iam.account_closures and iam.data_export_requests (10 §2.2, §3.11, §3.12; E-49, E-51; C5, C15).
-- Also replaces iam.users__derive_status with the closure-driven version the document specifies (the M1
-- version kept a `deletion_scheduled` value a command had set; now it is derived from the open closure).
--
-- Cross-module references (practitioner_id, platform.files, platform.deletion_receipts) are plain uuid
-- columns validated by the owner's query at command time (00 §4, 35 R-021).

-- iam.account_closures ------------------------------------------------------------------------------------
create table iam.account_closures (
  id uuid not null default app.uuid_v7(),
  user_id uuid not null,
  practitioner_id uuid,
  status text not null,
  requested_at timestamptz not null default now(),
  cooling_off_ends_at timestamptz not null,
  blockers jsonb not null default '[]'::jsonb,
  blockers_schema_version int not null default 1,
  last_checked_at timestamptz not null default now(),
  reason_choice text,
  reason_text text,
  executed_at timestamptz,
  erasing_at timestamptz,
  closed_at timestamptz,
  erasure_alerted_at timestamptz,
  deletion_receipt_id uuid,
  cancelled_at timestamptz,
  cancelled_by text,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_account_closures primary key (id),
  constraint fk_account_closures__user_id foreign key (user_id) references iam.users (id),
  constraint ck_account_closures__status check (status in ('blocked','scheduled','executing','erasing','closed','cancelled')),
  constraint ck_account_closures__blockers check (jsonb_typeof(blockers) = 'array'),
  constraint ck_account_closures__reason_choice check (reason_choice in ('not_enough_work','pay','found_other_work','privacy','experience','other')),
  constraint ck_account_closures__reason_text check (char_length(reason_text) <= 2000),
  constraint ck_account_closures__cancelled_by check (cancelled_by in ('user','staff')),
  constraint ck_account_closures__cancelled check ((status = 'cancelled') = (cancelled_at is not null)),
  -- I-10-18: `closed` only once the eraser fan-out is confirmed, which is the only writer of closed_at.
  constraint ck_account_closures__closed check ((status = 'closed') = (closed_at is not null)),
  constraint ck_account_closures__erasing check (status not in ('erasing','closed') or erasing_at is not null)
);
comment on table iam.account_closures is 'Scheduled account deletions with cooling-off and C5 blockers (10 §2.2, E-51). class:mutable. Retention: closure_record.';
create unique index uq_account_closures__user_id__open on iam.account_closures (user_id)
  where status in ('blocked','scheduled','executing');
create index ix_account_closures__status__cooling_off_ends_at on iam.account_closures (status, cooling_off_ends_at);
create index ix_account_closures__erasing on iam.account_closures (erasing_at) where status = 'erasing';
create trigger account_closures__set_audit_columns before insert or update on iam.account_closures
  for each row execute function platform.set_audit_columns();

-- iam.data_export_requests --------------------------------------------------------------------------------
create table iam.data_export_requests (
  id uuid not null default app.uuid_v7(),
  user_id uuid not null,
  practitioner_id uuid,
  status text not null,
  requested_at timestamptz not null default now(),
  due_at timestamptz not null,
  ready_at timestamptz,
  file_id uuid,
  file_sha256 char(64),
  link_expires_at timestamptz,
  download_count int not null default 0,
  last_downloaded_at timestamptz,
  attempt_count int not null default 0,
  failure_code text,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_data_export_requests primary key (id),
  constraint fk_data_export_requests__user_id foreign key (user_id) references iam.users (id),
  constraint ck_data_export_requests__status check (status in ('requested','preparing','ready','expired','failed')),
  constraint ck_data_export_requests__download_count check (download_count >= 0),
  constraint ck_data_export_requests__attempt_count check (attempt_count >= 0),
  -- I-10-16: the 48-hour promise is a stored due_at, never a derived display value.
  constraint ck_data_export_requests__due_after_request check (due_at > requested_at),
  constraint ck_data_export_requests__ready check (status not in ('ready','expired') or (ready_at is not null and file_id is not null and link_expires_at is not null))
);
comment on table iam.data_export_requests is 'E-49 "Download my data" requests and their 48-hour promise (10 §2.2). class:mutable. Retention: data_export_request.';
create unique index uq_data_export_requests__user_id__open on iam.data_export_requests (user_id)
  where status in ('requested','preparing');
create index ix_data_export_requests__due_at on iam.data_export_requests (due_at)
  where status in ('requested','preparing');
create index ix_data_export_requests__link_expires_at on iam.data_export_requests (link_expires_at) where status = 'ready';
create trigger data_export_requests__set_audit_columns before insert or update on iam.data_export_requests
  for each row execute function platform.set_audit_columns();

-- Row-level security (10 §6.2): owner reads their own; staff read closures with accounts:read_masked.
do $rls$
declare
  v_table text;
begin
  foreach v_table in array array['account_closures','data_export_requests'] loop
    execute format('alter table iam.%I enable row level security', v_table);
    execute format('alter table iam.%I force row level security', v_table);
    execute format('revoke all on iam.%I from public, anon, authenticated', v_table);
    execute format('grant select on iam.%I to app_system', v_table);
    execute format('create policy %I on iam.%I for select to app_system using (true)', v_table || '__select__system', v_table);
    execute format('grant select, insert, update on iam.%I to writer_iam', v_table);
    execute format('create policy %I on iam.%I for select to writer_iam using (true)', v_table || '__select__writer', v_table);
    execute format('create policy %I on iam.%I for insert to writer_iam with check (true)', v_table || '__insert__writer', v_table);
    execute format('create policy %I on iam.%I for update to writer_iam using (true) with check (true)', v_table || '__update__writer', v_table);
    execute format('grant select, delete on iam.%I to app_retention', v_table);
    execute format('create policy %I on iam.%I for select to app_retention using (true)', v_table || '__select__retention', v_table);
    execute format('create policy %I on iam.%I for delete to app_retention using (true)', v_table || '__delete__retention', v_table);
    execute format('grant select on iam.%I to authenticated', v_table);
    execute format('create policy %I on iam.%I for select to authenticated using (user_id = (select app.uid()))', v_table || '__select__owner', v_table);
  end loop;
end
$rls$;

create policy account_closures__select__staff on iam.account_closures for select to authenticated
  using ((select app.staff_can('accounts:read_masked')));

-- iam.users.status is derived from the open closure (10 §2.2, §3.1): the trigger is the only writer, so no
-- command can leave the status inconsistent with the closure.
create or replace function iam.users__derive_status()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.deleted_at is not null then
    new.status := 'deleted';
  elsif exists (select 1 from iam.account_closures c
                 where c.user_id = new.id and c.status in ('scheduled','executing','erasing')) then
    new.status := 'deletion_scheduled';
  elsif new.access_limited_at is not null then
    new.status := 'limited';
  else
    new.status := 'active';
  end if;
  return new;
end;
$$;

-- The closure drives the user's status, so every closure write re-derives it (10 §3.1 "Derived by trigger").
create or replace function iam.account_closures__derive_user_status()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  update iam.users set lock_version = lock_version where id = new.user_id;
  return null;
end;
$$;
create trigger account_closures__derive_user_status after insert or update of status on iam.account_closures
  for each row execute function iam.account_closures__derive_user_status();

select platform.tag_columns('iam.account_closures', 'internal', '{"reason_text":"pii:indirect","blockers":"pii:indirect"}');
select platform.tag_columns('iam.data_export_requests', 'internal', '{"file_sha256":"pii:indirect"}');
select platform.apply_schema_ownership('iam');
revoke all on function iam.account_closures__derive_user_status() from public;
grant execute on function iam.account_closures__derive_user_status() to writer_iam;
