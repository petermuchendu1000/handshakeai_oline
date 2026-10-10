-- module: quality
-- class: expand
-- forward-fix: a later quality migration alters the table or redefines the index; nothing here is destructive of data.
--
-- Two fixes the module build needs on top of 20261008600000:
--   1. `uq_reviews__one_active_decisive` must not collide an escalation review with the standard review it escalated.
--      The standard review stays `is_decisive` and `decided` with `decision = 'escalated'` (16 §3.1, §4.2); the live
--      decisive review is then the escalation. Excluding `decision = 'escalated'` keeps "one live decisive review per
--      assessment" true without blocking the escalation insert.
--   2. `quality.calibration_needs`: the D-45 record that an engagement's placement asked for calibration (16 §5.4
--      `onPlacementStarted`, 35 R-099). `onTrainingCompleted` reads it to start the onboarding round; `onPlacementEnded`
--      closes it. Mutable aggregate, tenant, never deleted.

-- 1. Escalation-aware uniqueness ----------------------------------------------------------------------------------
drop index if exists quality.uq_reviews__one_active_decisive;
create unique index uq_reviews__one_active_decisive on quality.reviews (assessment_id)
  where is_decisive and status in ('in_progress','decided') and review_kind in ('standard','escalation')
    and decision is distinct from 'escalated';

-- 2. quality.calibration_needs ------------------------------------------------------------------------------------
create table quality.calibration_needs (
  id uuid not null default app.uuid_v7(),
  lab_org_id uuid not null,
  placement_id uuid not null,
  engagement_id uuid not null,
  practitioner_id uuid not null,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid default app.uid(),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_calibration_needs primary key (id),
  constraint uq_calibration_needs__placement unique (placement_id)
);
create index ix_calibration_needs__open on quality.calibration_needs (engagement_id, practitioner_id) where closed_at is null;
comment on table quality.calibration_needs is 'An engagement placement that asked for a calibration round (16 §5.4 onPlacementStarted; D-45, 35 R-099). class:mutable; retention:quality_tenant';

create trigger calibration_needs__set_audit_columns before insert or update on quality.calibration_needs
  for each row execute function platform.set_audit_columns();
create trigger calibration_needs__no_delete before delete on quality.calibration_needs
  for each row execute function quality.forbid_delete();
create trigger calibration_needs__no_truncate before truncate on quality.calibration_needs
  for each statement execute function platform.forbid_mutation();

alter table quality.calibration_needs enable row level security;
alter table quality.calibration_needs force row level security;

create policy calibration_needs__select__system on quality.calibration_needs for select to app_system using (true);
create policy calibration_needs__select__staff on quality.calibration_needs for select to authenticated
  using ((select app.staff_can('quality:read', lab_org_id)));
create policy calibration_needs__select__own on quality.calibration_needs for select to authenticated
  using (practitioner_id = (select app.practitioner_id()));
create policy calibration_needs__insert__writer on quality.calibration_needs for insert to writer_quality with check (true);
create policy calibration_needs__update__writer on quality.calibration_needs for update to writer_quality using (true) with check (true);

grant select on quality.calibration_needs to authenticated, app_system, writer_quality;
grant insert, update on quality.calibration_needs to writer_quality;
