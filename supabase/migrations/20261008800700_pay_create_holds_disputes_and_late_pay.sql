-- module: pay
-- class: expand
-- forward-fix: hold lines, conditions and dispute messages are append-only; a faulty guard is replaced with create or replace in a later pay migration.
--
-- Module 17, holds and pay queries: holds (C5, X4: a named basis and two people), hold lines, the hold conditions
-- 17 records from 18's and 25's events, pay queries ("PQ-…") with their lines, messages and erasable message
-- texts, late pay incidents (C5, D-28), and the forfeiture guard (35 R-097) on `pay.pay_line_events`
-- (17 §2.2.3 late_pay_incidents, §2.2.4, §3.3, §3.4, §3.12, §4.8, §4.9, §5.4; 35 R-095, R-097, R-106, R-107).
--
-- Build decision (reported): `pay.hold_conditions` is the pay-owned, append-only record of the facts 17's
-- subscribers receive and that gate holds and forfeiture: `ops.case.fraud_finding_recorded` / `_reversed`
-- (with the lines they name), `standing.appeal.decided` (outcome and the held lines its findings cover), and the
-- closing of a hold's basis (`standing.account_review.decided`, `ops.case.closed`, `pay.dispute.decided`). 17 §5.4
-- says these events "record the finding condition" and "the appeal condition" without naming a table; keeping them
-- in pay's own schema lets the database refuse a forfeiture (PAY.FORFEIT_REQUIRES_FRAUD_FINDING,
-- PAY.FORFEIT_APPEAL_PENDING) and an activation on a closed basis without reading another module's tables.

-- ---------------------------------------------------------------------------------------
-- pay.holds and pay.hold_lines
-- ---------------------------------------------------------------------------------------
create table pay.holds (
  id uuid not null default app.uuid_v7(),
  practitioner_id uuid not null,
  reason_code text not null,
  basis_type text not null,
  basis_id uuid not null,
  status text not null default 'proposed',
  resolution text,
  proposed_by uuid not null,
  proposed_dr_id uuid not null,
  approved_by uuid,
  approved_dr_id uuid,
  held_amount_minor bigint not null default 0,
  currency char(3) not null,
  hold_sla_clock_id uuid,
  release_sla_clock_id uuid,
  activated_at timestamptz,
  resolved_at timestamptz,
  resolved_dr_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_holds primary key (id),
  constraint ck_holds__reason_code check (reason_code ~ '^PAY-HOLD/[a-z][a-z0-9_]+$'),
  -- X4: every hold names its basis; never "the whole balance".
  constraint ck_holds__basis_type check (basis_type in ('account_review','ts_case','pay_dispute','review')),
  constraint ck_holds__status check (status in ('proposed','active','resolved','rejected')),
  constraint ck_holds__resolution check (resolution is null or resolution in ('released_in_full','partly_forfeited','forfeited_in_full')),
  constraint ck_holds__resolved check ((status = 'resolved') = (resolution is not null)
    and (status <> 'resolved' or (resolved_at is not null and resolved_dr_id is not null))),
  -- Two people (A §0.5): the approver is never the proposer.
  constraint ck_holds__two_person check (approved_by is null or approved_by <> proposed_by),
  constraint ck_holds__active check (status not in ('active','resolved') or (approved_by is not null and approved_dr_id is not null
    and activated_at is not null and hold_sla_clock_id is not null)),
  constraint ck_holds__rejected check (status <> 'rejected' or (approved_by is not null and approved_dr_id is not null)),
  constraint ck_holds__held_amount_minor check (held_amount_minor >= 0),
  constraint ck_holds__currency check (currency ~ '^[A-Z]{3}$')
);
create index ix_holds__practitioner_status on pay.holds (practitioner_id, status);
create index ix_holds__basis on pay.holds (basis_type, basis_id);
comment on table pay.holds is 'class:mutable; scope:practitioner-private; retention:pay_tax_records. basis_id names an 18 account review, a 25 case, a 17 pay query or a 16 review (no cross-module FK, 35 R-021)';
create trigger holds__set_audit_columns before insert or update on pay.holds
  for each row execute function platform.set_audit_columns();

create table pay.hold_lines (
  id uuid not null default app.uuid_v7(),
  hold_id uuid not null,
  pay_line_id uuid not null,
  amount_minor bigint not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_hold_lines primary key (id),
  constraint fk_hold_lines__hold_id foreign key (hold_id) references pay.holds (id),
  constraint fk_hold_lines__pay_line_id foreign key (pay_line_id) references pay.pay_lines (id),
  constraint uq_hold_lines__hold_line unique (hold_id, pay_line_id),
  constraint ck_hold_lines__amount_minor check (amount_minor > 0)
);
create index ix_hold_lines__pay_line_id on pay.hold_lines (pay_line_id);
comment on table pay.hold_lines is 'class:append_only; scope:practitioner-private; retention:pay_tax_records';
create trigger hold_lines__append_only before update or delete on pay.hold_lines
  for each row execute function platform.forbid_mutation();
create trigger hold_lines__no_truncate before truncate on pay.hold_lines
  for each statement execute function platform.forbid_mutation();

create table pay.hold_conditions (
  id uuid not null default app.uuid_v7(),
  kind text not null,
  practitioner_id uuid not null,
  basis_type text,
  basis_id uuid,
  with_fraud_finding boolean not null default false,
  fraud_finding_id uuid,
  fraud_finding_dr_id uuid,
  appeal_id uuid,
  appeal_outcome text,
  appeal_dr_id uuid,
  covered_pay_line_ids uuid[] not null default '{}',
  source_event_id uuid not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_hold_conditions primary key (id),
  constraint uq_hold_conditions__source_event_id unique (source_event_id),
  constraint ck_hold_conditions__kind check (kind in ('fraud_finding_recorded','fraud_finding_reversed','appeal_decided','basis_closed')),
  constraint ck_hold_conditions__fraud check (kind not in ('fraud_finding_recorded','fraud_finding_reversed') or fraud_finding_id is not null),
  constraint ck_hold_conditions__fraud_recorded check (kind <> 'fraud_finding_recorded'
    or (fraud_finding_dr_id is not null and cardinality(covered_pay_line_ids) >= 1)),
  constraint ck_hold_conditions__appeal check (kind <> 'appeal_decided'
    or (appeal_id is not null and appeal_dr_id is not null and appeal_outcome in ('upheld','partly_upheld','overturned'))),
  constraint ck_hold_conditions__appeal_outcome check (appeal_outcome is null or appeal_outcome in ('upheld','partly_upheld','overturned')),
  constraint ck_hold_conditions__basis check (kind <> 'basis_closed' or (basis_type is not null and basis_id is not null)),
  constraint ck_hold_conditions__basis_type check (basis_type is null or basis_type in ('account_review','ts_case','pay_dispute','review'))
);
create index ix_hold_conditions__practitioner on pay.hold_conditions (practitioner_id, kind);
create index ix_hold_conditions__basis on pay.hold_conditions (basis_type, basis_id) where kind = 'basis_closed';
comment on table pay.hold_conditions is 'class:append_only; facts 17 received from 18 and 25 that gate hold activation, release and forfeiture (35 R-097); scope:practitioner-private; retention:pay_tax_records';
create trigger hold_conditions__append_only before update or delete on pay.hold_conditions
  for each row execute function platform.forbid_mutation();
create trigger hold_conditions__no_truncate before truncate on pay.hold_conditions
  for each statement execute function platform.forbid_mutation();

-- True when the hold's basis has closed without a fraud finding (X4: the hold must be released).
create function pay.hold_basis_closed(p_basis_type text, p_basis_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from pay.hold_conditions c
                  where c.kind = 'basis_closed' and c.basis_type = p_basis_type and c.basis_id = p_basis_id and not c.with_fraud_finding)
$$;

-- 17 §3.3 and X4: proposed holds only on an open basis; activation by a second person who is not the proposer, not a
-- system actor and not in 18's conflict exclusions for the basis; a closed basis never activates or re-links a hold.
create function pay.holds_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'PAY.HOLD_IMMUTABLE: holds are never deleted' using errcode = 'restrict_violation';
  end if;
  if tg_op = 'INSERT' then
    if new.status <> 'proposed' then
      raise exception 'PAY.HOLD_TRANSITION_INVALID: a hold starts proposed' using errcode = 'P0001';
    end if;
    if pay.hold_basis_closed(new.basis_type, new.basis_id) then
      raise exception 'PAY.HOLD_REQUIRES_CASE: the basis is closed' using errcode = 'P0001';
    end if;
    return new;
  end if;
  if (new.id, new.practitioner_id, new.reason_code, new.proposed_by, new.proposed_dr_id, new.currency)
     is distinct from (old.id, old.practitioner_id, old.reason_code, old.proposed_by, old.proposed_dr_id, old.currency) then
    raise exception 'PAY.HOLD_IMMUTABLE: the facts of a hold never change' using errcode = 'restrict_violation';
  end if;
  -- R-095: the only basis change is the re-link of a T&S-case hold to the account review it opened.
  if (new.basis_type, new.basis_id) is distinct from (old.basis_type, old.basis_id)
     and not (old.basis_type = 'ts_case' and new.basis_type = 'account_review' and old.status in ('proposed','active')) then
    raise exception 'PAY.HOLD_IMMUTABLE: a hold''s basis changes only from its T&S case to the account review' using errcode = 'restrict_violation';
  end if;
  if new.status <> old.status and (old.status, new.status) not in (('proposed','active'), ('proposed','rejected'), ('active','resolved')) then
    raise exception 'PAY.HOLD_TRANSITION_INVALID: % -> %', old.status, new.status using errcode = 'P0001';
  end if;
  if old.status in ('resolved','rejected') and new is distinct from old then
    raise exception 'PAY.HOLD_TRANSITION_INVALID: a % hold never changes', old.status using errcode = 'P0001';
  end if;
  if (new.status = 'active' and old.status = 'proposed') or (new.status = 'active' and new.basis_id <> old.basis_id) then
    if new.approved_by is null or new.approved_by = new.proposed_by then
      raise exception 'PAY.SECOND_APPROVER_REQUIRED: a hold is approved by a second person' using errcode = 'P0001';
    end if;
    if coalesce(app.claims() ->> 'actor_kind', '') = 'system' or app.calling_role() = 'app_system' then
      raise exception 'PAY.SECOND_APPROVER_REQUIRED: a system actor never approves a hold' using errcode = 'P0001';
    end if;
    if app.user_excluded_from_case(new.basis_type, new.basis_id, new.approved_by)
       or app.user_excluded_from_case(new.basis_type, new.basis_id, new.proposed_by) then
      raise exception 'PAY.SECOND_APPROVER_EXCLUDED: an approver in the basis''s conflict exclusions' using errcode = 'P0001';
    end if;
    if pay.hold_basis_closed(new.basis_type, new.basis_id) then
      raise exception 'PAY.HOLD_REQUIRES_CASE: the basis is closed; no hold outlives its basis' using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;
create trigger holds__guard before insert or update or delete on pay.holds
  for each row execute function pay.holds_guard();
create trigger holds__no_truncate before truncate on pay.holds
  for each statement execute function platform.forbid_mutation();

-- Specific lines of the practitioner, unpaid, named while the hold is proposed; at most one live hold per line
-- (PAY-I5, pay.line.one_active_hold).
create function pay.hold_lines_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  h pay.holds;
  l pay.pay_lines;
  v_status text;
begin
  select * into h from pay.holds x where x.id = new.hold_id;
  select * into l from pay.pay_lines x where x.id = new.pay_line_id;
  if h.status <> 'proposed' then
    raise exception 'PAY.HOLD_IMMUTABLE: lines are named while the hold is proposed' using errcode = 'restrict_violation';
  end if;
  if l.practitioner_id <> h.practitioner_id or l.currency <> h.currency or l.direction <> 'credit' then
    raise exception 'PAY.HOLD_LINES_INVALID: a hold names credit lines of its practitioner in its currency' using errcode = 'P0001';
  end if;
  select s.status into v_status from pay.pay_line_states s where s.pay_line_id = new.pay_line_id;
  if v_status in ('included','paid','forfeited','superseded') then
    raise exception 'PAY.LINE_IN_APPROVED_RUN: line % is %', new.pay_line_id, v_status using errcode = 'P0001';
  end if;
  if exists (select 1 from pay.hold_lines hl join pay.holds o on o.id = hl.hold_id
              where hl.pay_line_id = new.pay_line_id and o.id <> new.hold_id and o.status in ('proposed','active')) then
    raise exception 'PAY.LINE_ALREADY_HELD: line % is in another live hold', new.pay_line_id using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger hold_lines__guard before insert on pay.hold_lines
  for each row execute function pay.hold_lines_guard();

-- Holds whose basis closed without a fraud finding more than p_grace ago and are still active (PAY-I11: none may
-- exist after one pay.enforce_hold_limits interval). The job releases them; the invariant check reads this.
create function pay.holds_outliving_basis(p_grace interval default interval '15 minutes')
returns table (hold_id uuid, practitioner_id uuid, basis_type text, basis_id uuid, basis_closed_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select h.id, h.practitioner_id, h.basis_type, h.basis_id, min(c.recorded_at)
    from pay.holds h
    join pay.hold_conditions c on c.kind = 'basis_closed' and c.basis_type = h.basis_type and c.basis_id = h.basis_id
                              and not c.with_fraud_finding
   where h.status = 'active'
   group by h.id, h.practitioner_id, h.basis_type, h.basis_id
  having min(c.recorded_at) <= pg_catalog.now() - p_grace
$$;
comment on function pay.holds_outliving_basis(interval) is 'PAY-I11 (pay.c5.no_hold_outlives_basis): active holds whose basis closed without a fraud finding.';

-- Line events that touch a hold: `held` names an active hold that lists the line; `released` and `forfeited` name
-- the hold the line is in. Forfeiture (35 R-097, C5) also needs a recorded, unreversed fraud finding naming the line
-- and an `upheld` or `partly_upheld` appeal decision covering it. Runs before the M2 transition check.
create function pay.pay_line_events_hold_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_line uuid := new.pay_line_id;
begin
  if new.hold_id is null or new.event_type not in ('held','released','forfeited') then
    return new;
  end if;
  if not exists (select 1 from pay.hold_lines hl join pay.holds h on h.id = hl.hold_id
                  where hl.hold_id = new.hold_id and hl.pay_line_id = v_line and h.status = 'active') then
    raise exception 'PAY.HOLD_NOT_ACTIVE: the line is not in this active hold' using errcode = 'P0001';
  end if;
  if new.event_type = 'forfeited' then
    if not exists (select 1 from pay.hold_conditions f
                    where f.kind = 'fraud_finding_recorded' and v_line = any (f.covered_pay_line_ids)
                      and not exists (select 1 from pay.hold_conditions r
                                       where r.kind = 'fraud_finding_reversed' and r.fraud_finding_id = f.fraud_finding_id)) then
      raise exception 'PAY.FORFEIT_REQUIRES_FRAUD_FINDING: no recorded fraud finding names line %', v_line using errcode = 'P0001';
    end if;
    if not exists (select 1 from pay.hold_conditions a
                    where a.kind = 'appeal_decided' and a.appeal_outcome in ('upheld','partly_upheld')
                      and v_line = any (a.covered_pay_line_ids)) then
      raise exception 'PAY.FORFEIT_APPEAL_PENDING: no upheld appeal decision covers line %', v_line using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;
create trigger pay_line_events__hold_guard before insert on pay.pay_line_events
  for each row execute function pay.pay_line_events_hold_guard();

-- ---------------------------------------------------------------------------------------
-- Pay queries ("PQ-…", E-32, A-19)
-- ---------------------------------------------------------------------------------------
create table pay.pay_disputes (
  id uuid not null default app.uuid_v7(),
  ref text not null,
  practitioner_id uuid not null,
  opened_by_kind text not null,
  category text not null,
  statement_id uuid,
  amount_in_question_minor bigint,
  expected_amount_minor bigint,
  currency char(3) not null,
  status text not null default 'received',
  decision_level int not null default 0,
  outcome text,
  assigned_to uuid,
  decided_by uuid,
  decision_dr_id uuid,
  second_reviewer_id uuid,
  appeal_id uuid,
  sla_clock_id uuid,
  acknowledge_by_at timestamptz,
  decide_by_on date,
  second_review_window_ends_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_pay_disputes primary key (id),
  constraint uq_pay_disputes__ref unique (ref),
  constraint ck_pay_disputes__ref check (ref ~ '^PQ-[0-9A-HJKMNP-TV-Z]{6}$'),
  constraint ck_pay_disputes__opened_by_kind check (opened_by_kind in ('practitioner','staff')),
  constraint ck_pay_disputes__category check (category in ('time_wrong','rate_wrong','work_missing','held_amount','other')),
  constraint ck_pay_disputes__amounts check ((amount_in_question_minor is null or amount_in_question_minor >= 0)
    and (expected_amount_minor is null or expected_amount_minor >= 0)),
  constraint ck_pay_disputes__currency check (currency ~ '^[A-Z]{3}$'),
  constraint ck_pay_disputes__status check (status in ('received','with_finance','needs_input','resolved','in_second_review','escalated','withdrawn')),
  constraint ck_pay_disputes__decision_level check (decision_level between 0 and 3),
  constraint ck_pay_disputes__outcome check (outcome is null or outcome in ('paid_in_full','paid_in_part','no_change')),
  constraint ck_pay_disputes__resolved check (status <> 'resolved' or (outcome is not null and decided_by is not null
    and decision_dr_id is not null and decision_level >= 1)),
  constraint ck_pay_disputes__second_reviewer check (second_reviewer_id is null or second_reviewer_id <> decided_by),
  constraint ck_pay_disputes__escalated check (status <> 'escalated' or appeal_id is not null)
);
create index ix_pay_disputes__practitioner_status on pay.pay_disputes (practitioner_id, status);
create index ix_pay_disputes__queue on pay.pay_disputes (status, decide_by_on);
comment on table pay.pay_disputes is 'class:mutable; scope:practitioner-private; UI "pay query"; retention:pay_tax_records. A query never holds the queried lines (17 §4.9)';
create trigger pay_disputes__set_audit_columns before insert or update on pay.pay_disputes
  for each row execute function platform.set_audit_columns();

-- 17 §3.4; the level-2 decider differs from the level-1 decider (PAY.SECOND_REVIEWER_REQUIRED).
create function pay.pay_disputes_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'PAY.DISPUTE_IMMUTABLE: pay queries are never deleted' using errcode = 'restrict_violation';
  end if;
  if (new.id, new.ref, new.practitioner_id, new.opened_by_kind, new.category, new.currency)
     is distinct from (old.id, old.ref, old.practitioner_id, old.opened_by_kind, old.category, old.currency) then
    raise exception 'PAY.DISPUTE_IMMUTABLE: the facts of a pay query never change' using errcode = 'restrict_violation';
  end if;
  if new.status <> old.status and (old.status, new.status) not in (('received','with_finance'), ('with_finance','needs_input'),
       ('needs_input','with_finance'), ('with_finance','resolved'), ('resolved','in_second_review'), ('in_second_review','resolved'),
       ('resolved','escalated'), ('escalated','resolved'), ('received','withdrawn'), ('with_finance','withdrawn'),
       ('needs_input','withdrawn')) then
    raise exception 'PAY.DISPUTE_TRANSITION_INVALID: % -> %', old.status, new.status using errcode = 'P0001';
  end if;
  if old.status = 'in_second_review' and new.status = 'resolved' and new.decided_by is not distinct from old.decided_by then
    raise exception 'PAY.SECOND_REVIEWER_REQUIRED: the level-2 decision is a different person''s' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger pay_disputes__guard before update or delete on pay.pay_disputes
  for each row execute function pay.pay_disputes_guard();
create trigger pay_disputes__no_truncate before truncate on pay.pay_disputes
  for each statement execute function platform.forbid_mutation();

create table pay.pay_dispute_lines (
  id uuid not null default app.uuid_v7(),
  pay_dispute_id uuid not null,
  pay_line_id uuid not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_pay_dispute_lines primary key (id),
  constraint fk_pay_dispute_lines__pay_dispute_id foreign key (pay_dispute_id) references pay.pay_disputes (id),
  constraint fk_pay_dispute_lines__pay_line_id foreign key (pay_line_id) references pay.pay_lines (id),
  constraint uq_pay_dispute_lines__dispute_line unique (pay_dispute_id, pay_line_id)
);
comment on table pay.pay_dispute_lines is 'class:append_only; scope:practitioner-private; retention:pay_tax_records';
create trigger pay_dispute_lines__append_only before update or delete on pay.pay_dispute_lines
  for each row execute function platform.forbid_mutation();
create trigger pay_dispute_lines__no_truncate before truncate on pay.pay_dispute_lines
  for each statement execute function platform.forbid_mutation();

create function pay.pay_dispute_lines_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from pay.pay_disputes d join pay.pay_lines l on l.id = new.pay_line_id
                  where d.id = new.pay_dispute_id and l.practitioner_id = d.practitioner_id) then
    raise exception 'PAY.DISPUTE_LINES_INVALID: a query names lines of its own practitioner' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger pay_dispute_lines__guard before insert on pay.pay_dispute_lines
  for each row execute function pay.pay_dispute_lines_guard();

create table pay.pay_dispute_message_texts (
  id uuid not null default app.uuid_v7(),
  body_sha256 char(64) not null,
  body text not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_pay_dispute_message_texts primary key (id),
  constraint uq_pay_dispute_message_texts__body_sha256 unique (body_sha256),
  constraint ck_pay_dispute_message_texts__body_sha256 check (body_sha256 = encode(sha256(convert_to(body, 'UTF8')), 'hex')),
  constraint ck_pay_dispute_message_texts__body check (char_length(body) between 1 and 5000)
);
comment on table pay.pay_dispute_message_texts is 'class:append_only_erasable (update forbidden; delete by app_retention only, with a receipt; the hash stays on the message); scope:practitioner-private; retention:pay_dispute_text';
create trigger pay_dispute_message_texts__append_only before update or delete on pay.pay_dispute_message_texts
  for each row execute function platform.forbid_mutation('retention_deletable');
create trigger pay_dispute_message_texts__no_truncate before truncate on pay.pay_dispute_message_texts
  for each statement execute function platform.forbid_mutation();

create table pay.pay_dispute_messages (
  id uuid not null default app.uuid_v7(),
  pay_dispute_id uuid not null,
  author_kind text not null,
  author_user_id uuid,
  kind text not null,
  body_sha256 char(64) not null,
  attachment_file_ids uuid[] not null default '{}',
  recorded_at timestamptz not null default now(),
  recorded_by uuid,
  constraint pk_pay_dispute_messages primary key (id),
  constraint fk_pay_dispute_messages__pay_dispute_id foreign key (pay_dispute_id) references pay.pay_disputes (id),
  constraint ck_pay_dispute_messages__author_kind check (author_kind in ('practitioner','staff','system')),
  constraint ck_pay_dispute_messages__author_user_id check (author_user_id is not null or author_kind = 'system'),
  constraint ck_pay_dispute_messages__kind check (kind in ('message','information_request','decision_notice')),
  constraint ck_pay_dispute_messages__body_sha256 check (body_sha256 ~ '^[0-9a-f]{64}$'),
  constraint ck_pay_dispute_messages__attachments check (cardinality(attachment_file_ids) <= 5)
);
create index ix_pay_dispute_messages__dispute on pay.pay_dispute_messages (pay_dispute_id, recorded_at);
comment on table pay.pay_dispute_messages is 'class:append_only; scope:practitioner-private (masked readers see metadata only); retention:pay_tax_records. body_sha256 keys pay_dispute_message_texts (checked at insert; the text is erasable, the hash stays)';
create trigger pay_dispute_messages__append_only before update or delete on pay.pay_dispute_messages
  for each row execute function platform.forbid_mutation();
create trigger pay_dispute_messages__no_truncate before truncate on pay.pay_dispute_messages
  for each statement execute function platform.forbid_mutation();

create function pay.pay_dispute_messages_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from pay.pay_dispute_message_texts t where t.body_sha256 = new.body_sha256) then
    raise exception 'PAY.DISPUTE_TEXT_MISSING: store the message text before the message' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger pay_dispute_messages__text_exists before insert on pay.pay_dispute_messages
  for each row execute function pay.pay_dispute_messages_guard();

-- The owner of a pay query (17 §6.2 pay.dispute_owner), for the message policies.
create function app.pay_dispute_owner(p_pay_dispute_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select d.practitioner_id from pay.pay_disputes d where d.id = p_pay_dispute_id
$$;
comment on function app.pay_dispute_owner(uuid) is 'Practitioner a pay query belongs to (17 §6.2).';

-- ---------------------------------------------------------------------------------------
-- pay.late_pay_incidents (C5, D-28)
-- ---------------------------------------------------------------------------------------
create table pay.late_pay_incidents (
  id uuid not null default app.uuid_v7(),
  practitioner_id uuid not null,
  subject_type text not null,
  pay_run_item_id uuid,
  hold_id uuid,
  scheduled_pay_on date not null,
  paid_on date,
  business_days_late int not null default 0,
  affected_amount_minor bigint not null,
  currency char(3) not null,
  cause text not null,
  compensable boolean not null,
  parameter_snapshot jsonb not null,
  accrued_credit_minor bigint not null default 0,
  credit_line_id uuid,
  classification_dr_id uuid,
  status text not null default 'open',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  lock_version int not null default 0,
  constraint pk_late_pay_incidents primary key (id),
  constraint fk_late_pay_incidents__hold_id foreign key (hold_id) references pay.holds (id),
  constraint fk_late_pay_incidents__credit_line_id foreign key (credit_line_id) references pay.pay_lines (id),
  constraint ck_late_pay_incidents__subject_type check (subject_type in ('pay_run_item','hold_release')),
  constraint ck_late_pay_incidents__subject check ((subject_type = 'pay_run_item') = (pay_run_item_id is not null)
    and (subject_type = 'hold_release') = (hold_id is not null)),
  constraint ck_late_pay_incidents__business_days_late check (business_days_late >= 0),
  constraint ck_late_pay_incidents__affected_amount_minor check (affected_amount_minor > 0),
  constraint ck_late_pay_incidents__currency check (currency ~ '^[A-Z]{3}$'),
  constraint ck_late_pay_incidents__cause check (cause in ('our_processing','funding_shortfall','provider_outage','rail_delay',
    'practitioner_details','fraud_hold_with_finding','released_hold')),
  -- PAY-I17 (pay.c5.not_compensable_requires_dr): only practitioner_details and fraud holds with a finding are not
  -- compensable, and each such classification is a Decision Record.
  constraint ck_late_pay_incidents__not_compensable check (compensable
    or (cause in ('practitioner_details','fraud_hold_with_finding') and classification_dr_id is not null)),
  constraint ck_late_pay_incidents__parameter_snapshot check (jsonb_typeof(parameter_snapshot) in ('object','array')),
  constraint ck_late_pay_incidents__accrued_credit_minor check (accrued_credit_minor >= 0),
  constraint ck_late_pay_incidents__status check (status in ('open','credited','not_compensable')),
  constraint ck_late_pay_incidents__credited check ((status = 'credited') = (credit_line_id is not null)),
  constraint ck_late_pay_incidents__status_compensable check ((status = 'not_compensable') = (not compensable))
);
create unique index uq_late_pay_incidents__pay_run_item_id on pay.late_pay_incidents (pay_run_item_id) where pay_run_item_id is not null;
create unique index uq_late_pay_incidents__hold_id on pay.late_pay_incidents (hold_id) where hold_id is not null;
create index ix_late_pay_incidents__practitioner_id on pay.late_pay_incidents (practitioner_id);
comment on table pay.late_pay_incidents is 'class:mutable; scope:practitioner-private; retention:pay_tax_records';
create trigger late_pay_incidents__set_audit_columns before insert or update on pay.late_pay_incidents
  for each row execute function platform.set_audit_columns();

create function pay.late_pay_incidents_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'PAY.LATE_INCIDENT_IMMUTABLE: late incidents are never deleted' using errcode = 'restrict_violation';
  end if;
  if (new.id, new.practitioner_id, new.subject_type, new.pay_run_item_id, new.hold_id, new.scheduled_pay_on, new.currency)
     is distinct from (old.id, old.practitioner_id, old.subject_type, old.pay_run_item_id, old.hold_id, old.scheduled_pay_on, old.currency) then
    raise exception 'PAY.LATE_INCIDENT_IMMUTABLE: the facts of a late incident never change' using errcode = 'restrict_violation';
  end if;
  if new.status <> old.status and (old.status, new.status) not in (('open','credited'), ('open','not_compensable'), ('not_compensable','credited')) then
    raise exception 'PAY.LATE_INCIDENT_TRANSITION_INVALID: % -> %', old.status, new.status using errcode = 'P0001';
  end if;
  if old.status = 'credited' and new is distinct from old then
    raise exception 'PAY.LATE_INCIDENT_TRANSITION_INVALID: a credited incident never changes' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger late_pay_incidents__guard before update or delete on pay.late_pay_incidents
  for each row execute function pay.late_pay_incidents_guard();
create trigger late_pay_incidents__no_truncate before truncate on pay.late_pay_incidents
  for each statement execute function platform.forbid_mutation();

-- ---------------------------------------------------------------------------------------
-- PII classification
-- ---------------------------------------------------------------------------------------
select platform.tag_columns('pay.holds', 'internal', '{"practitioner_id":"pii:indirect","proposed_by":"pii:indirect","approved_by":"pii:indirect"}');
select platform.tag_columns('pay.hold_lines', 'internal');
select platform.tag_columns('pay.hold_conditions', 'internal', '{"practitioner_id":"pii:indirect"}');
select platform.tag_columns('pay.pay_disputes', 'internal', '{"practitioner_id":"pii:indirect","assigned_to":"pii:indirect","decided_by":"pii:indirect","second_reviewer_id":"pii:indirect"}');
select platform.tag_columns('pay.pay_dispute_lines', 'internal');
select platform.tag_columns('pay.pay_dispute_message_texts', 'internal', '{"body":"pii:direct"}');
select platform.tag_columns('pay.pay_dispute_messages', 'internal', '{"author_user_id":"pii:indirect"}');
select platform.tag_columns('pay.late_pay_incidents', 'internal', '{"practitioner_id":"pii:indirect"}');

-- ---------------------------------------------------------------------------------------
-- RLS (17 §6.2)
-- ---------------------------------------------------------------------------------------
do $rls$
declare t text;
begin
  foreach t in array array['holds','hold_lines','hold_conditions','pay_disputes','pay_dispute_lines','pay_dispute_message_texts',
    'pay_dispute_messages','late_pay_incidents'] loop
    execute format('alter table pay.%I enable row level security', t);
    execute format('alter table pay.%I force row level security', t);
    execute format('create policy %I on pay.%I for select to app_system using (true)', t || '__select__system', t);
    execute format('create policy %I on pay.%I for select to writer_pay using (true)', t || '__select__writer', t);
    execute format('create policy %I on pay.%I for select to pay_owner using (true)', t || '__select__kernel', t);
  end loop;
end
$rls$;

create policy holds__select__owner on pay.holds
  for select to authenticated using (practitioner_id = (select app.practitioner_id()));
create policy holds__select__staff on pay.holds
  for select to authenticated
  using ((select app.pay_staff_full(practitioner_id)) or (select app.staff_can('pay_holds:write'))
         or (select app.pay_staff_case(practitioner_id)));
create policy holds__insert__writer on pay.holds for insert to writer_pay with check (true);
create policy holds__update__writer on pay.holds for update to writer_pay using (true) with check (true);

create policy hold_lines__select__owner on pay.hold_lines
  for select to authenticated
  using (exists (select 1 from pay.holds h where h.id = hold_id and h.practitioner_id = (select app.practitioner_id())));
create policy hold_lines__select__staff on pay.hold_lines
  for select to authenticated
  using (exists (select 1 from pay.holds h where h.id = hold_id
                  and ((select app.pay_staff_full(h.practitioner_id)) or (select app.staff_can('pay_holds:write'))
                       or (select app.pay_staff_case(h.practitioner_id)))));
create policy hold_lines__insert__writer on pay.hold_lines for insert to writer_pay with check (true);

create policy hold_conditions__select__staff on pay.hold_conditions
  for select to authenticated using ((select app.pay_staff_full(practitioner_id)) or (select app.staff_can('pay_holds:write')));
create policy hold_conditions__insert__writer on pay.hold_conditions for insert to writer_pay with check (true);

create policy pay_disputes__select__owner on pay.pay_disputes
  for select to authenticated using (practitioner_id = (select app.practitioner_id()));
create policy pay_disputes__select__staff on pay.pay_disputes
  for select to authenticated using ((select app.pay_staff_full(practitioner_id)) or (select app.pay_staff_case(practitioner_id)));
create policy pay_disputes__insert__writer on pay.pay_disputes for insert to writer_pay with check (true);
create policy pay_disputes__update__writer on pay.pay_disputes for update to writer_pay using (true) with check (true);

create policy pay_dispute_lines__select__owner on pay.pay_dispute_lines
  for select to authenticated using ((select app.pay_dispute_owner(pay_dispute_id)) = (select app.practitioner_id()));
create policy pay_dispute_lines__select__staff on pay.pay_dispute_lines
  for select to authenticated
  using ((select app.pay_staff_full((select app.pay_dispute_owner(pay_dispute_id))))
         or (select app.pay_staff_case((select app.pay_dispute_owner(pay_dispute_id)))));
create policy pay_dispute_lines__insert__writer on pay.pay_dispute_lines for insert to writer_pay with check (true);

create policy pay_dispute_messages__select__owner on pay.pay_dispute_messages
  for select to authenticated using ((select app.pay_dispute_owner(pay_dispute_id)) = (select app.practitioner_id()));
create policy pay_dispute_messages__select__staff on pay.pay_dispute_messages
  for select to authenticated using ((select app.pay_staff_full((select app.pay_dispute_owner(pay_dispute_id)))));
create policy pay_dispute_messages__insert__writer on pay.pay_dispute_messages for insert to writer_pay with check (true);

create policy pay_dispute_message_texts__select__owner_or_staff on pay.pay_dispute_message_texts
  for select to authenticated
  using (exists (select 1 from pay.pay_dispute_messages m
                  where m.body_sha256 = pay_dispute_message_texts.body_sha256
                    and ((select app.pay_dispute_owner(m.pay_dispute_id)) = (select app.practitioner_id())
                         or (select app.pay_staff_full((select app.pay_dispute_owner(m.pay_dispute_id)))))));
create policy pay_dispute_message_texts__insert__writer on pay.pay_dispute_message_texts for insert to writer_pay with check (true);
create policy pay_dispute_message_texts__select__retention on pay.pay_dispute_message_texts for select to app_retention using (true);
create policy pay_dispute_message_texts__delete__retention on pay.pay_dispute_message_texts for delete to app_retention using (true);

create policy late_pay_incidents__select__owner on pay.late_pay_incidents
  for select to authenticated using (practitioner_id = (select app.practitioner_id()));
create policy late_pay_incidents__select__staff on pay.late_pay_incidents
  for select to authenticated using ((select app.pay_staff_full(practitioner_id)) or (select app.pay_staff_case(practitioner_id)));
create policy late_pay_incidents__insert__writer on pay.late_pay_incidents for insert to writer_pay with check (true);
create policy late_pay_incidents__update__writer on pay.late_pay_incidents for update to writer_pay using (true) with check (true);

-- ---------------------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------------------
revoke all on pay.holds, pay.hold_lines, pay.hold_conditions, pay.pay_disputes, pay.pay_dispute_lines,
  pay.pay_dispute_message_texts, pay.pay_dispute_messages, pay.late_pay_incidents
  from public, anon, authenticated, app_system, app_retention;
grant select on pay.holds, pay.hold_lines, pay.hold_conditions, pay.pay_disputes, pay.pay_dispute_lines,
  pay.pay_dispute_message_texts, pay.pay_dispute_messages, pay.late_pay_incidents
  to authenticated, app_system, writer_pay;
grant insert, update on pay.holds, pay.pay_disputes, pay.late_pay_incidents to writer_pay;
grant insert on pay.hold_lines, pay.hold_conditions, pay.pay_dispute_lines, pay.pay_dispute_message_texts,
  pay.pay_dispute_messages to writer_pay;
grant select, delete on pay.pay_dispute_message_texts to app_retention;

select platform.apply_schema_ownership('pay');

alter function app.pay_dispute_owner(uuid) owner to platform_owner;
select platform.grant_helper_execute('app.pay_dispute_owner(uuid)'::regprocedure);
grant select on pay.pay_disputes to platform_owner;
create policy pay_disputes__select__helper on pay.pay_disputes for select to platform_owner using (true);

revoke all on function pay.hold_basis_closed(text, uuid) from public;
revoke all on function pay.holds_guard() from public;
revoke all on function pay.hold_lines_guard() from public;
revoke all on function pay.holds_outliving_basis(interval) from public;
revoke all on function pay.pay_line_events_hold_guard() from public;
revoke all on function pay.pay_disputes_guard() from public;
revoke all on function pay.pay_dispute_lines_guard() from public;
revoke all on function pay.pay_dispute_messages_guard() from public;
revoke all on function pay.late_pay_incidents_guard() from public;
grant execute on function pay.holds_outliving_basis(interval), pay.hold_basis_closed(text, uuid) to app_system, writer_pay;
