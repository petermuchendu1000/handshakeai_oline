-- module: iam
-- class: expand
-- forward-fix: tables are never dropped; a faulty constraint or policy is replaced by a later iam migration.
--
-- iam.conflict_declarations (10 §2.2): a person's own declaration of a relationship that must exclude them
-- from decisions (Ops §0.5). Append-only; ending a declaration is a new row with ends_declaration_id.
-- Source of iam.ListDeclaredConflicts, which 18 (ComputeConflictExclusions), 16 and 19 call (35 R-085, R-070).
--
-- Cross-module references (the subject when subject_type is 'practitioner' or 'lab_org') are plain uuid
-- columns validated by the owner's query at command time (00 §4, 35 R-021).

create table iam.conflict_declarations (
  id uuid not null default app.uuid_v7(),
  user_id uuid not null,
  subject_type text not null,
  subject_id uuid not null,
  kind text not null,
  note text,
  ends_declaration_id uuid,
  recorded_at timestamptz not null default now(),
  recorded_by uuid not null default app.uid(),
  constraint pk_conflict_declarations primary key (id),
  constraint fk_conflict_declarations__user_id foreign key (user_id) references iam.users (id),
  constraint fk_conflict_declarations__ends_declaration_id foreign key (ends_declaration_id) references iam.conflict_declarations (id),
  constraint uq_conflict_declarations__ends_declaration_id unique (ends_declaration_id),
  constraint ck_conflict_declarations__subject_type check (subject_type in ('user','practitioner','lab_org')),
  constraint ck_conflict_declarations__kind check (kind in ('personal','financial','employment','other')),
  constraint ck_conflict_declarations__note check (char_length(note) <= 500)
);
comment on table iam.conflict_declarations is 'Self-declared conflicts of interest (10 §2.2). class:append_only_retention_deletable. Retention: staff_record.';
create index ix_conflict_declarations__user_id on iam.conflict_declarations (user_id);
create index ix_conflict_declarations__subject_type__subject_id on iam.conflict_declarations (subject_type, subject_id);
-- The retention executor may delete a declaration once the `staff_record` policy's period has passed; nothing
-- else may ever update or delete one (00 §8.1 retention-deletable append-only).
create trigger conflict_declarations__append_only before update or delete on iam.conflict_declarations
  for each row execute function platform.forbid_mutation('retention_deletable');
create trigger conflict_declarations__no_truncate before truncate on iam.conflict_declarations
  for each statement execute function platform.forbid_mutation();

-- Row-level security (10 §6.2): owner reads their own declarations; staff with staff_access:read read all
-- (kinds only reach other modules, which call ListDeclaredConflicts). Append-only: insert, never update.
alter table iam.conflict_declarations enable row level security;
alter table iam.conflict_declarations force row level security;
revoke all on iam.conflict_declarations from public, anon, authenticated;

grant select on iam.conflict_declarations to app_system;
create policy conflict_declarations__select__system on iam.conflict_declarations for select to app_system using (true);
grant select, insert on iam.conflict_declarations to writer_iam;
create policy conflict_declarations__select__writer on iam.conflict_declarations for select to writer_iam using (true);
create policy conflict_declarations__insert__writer on iam.conflict_declarations for insert to writer_iam with check (true);
grant select, delete on iam.conflict_declarations to app_retention;
create policy conflict_declarations__select__retention on iam.conflict_declarations for select to app_retention using (true);
create policy conflict_declarations__delete__retention on iam.conflict_declarations for delete to app_retention using (true);

grant select on iam.conflict_declarations to authenticated;
create policy conflict_declarations__select__owner on iam.conflict_declarations for select to authenticated
  using (user_id = (select app.uid()));
create policy conflict_declarations__select__staff on iam.conflict_declarations for select to authenticated
  using ((select app.staff_can('staff_access:read')));

select platform.tag_columns('iam.conflict_declarations', 'internal', '{"note":"pii:indirect"}');
select platform.apply_schema_ownership('iam');
