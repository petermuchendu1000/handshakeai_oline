/**
 * SLA definitions and clocks as Platform itself reads and writes them (26 §2.2, §3.7, §3.8, §4.5). The clock
 * transitions live in the kernel functions (`platform.start_clock`, `pause_clock`, `resume_clock`, `extend_clock`,
 * `stop_clock`, `explain_breach`, `sweep_clocks`), which owner modules call in their own transactions; this file
 * holds Platform's own reads and the two writes Platform owns: activating a definition and adding holidays.
 */
import { fail, ok, type DbTransaction, type Instant, type Result } from '@pantheons/kernel';
import { at, atReq, guarded, num, sql, uuidOf } from './db';

export interface SlaDefinitionRow {
  definitionId: string;
  clockCode: string;
  versionNo: number;
  status: 'draft' | 'active' | 'superseded';
  name: string;
  startsOn: string;
  stopsOn: string;
  unit: 'business_days' | 'business_hours' | 'hours' | 'calendar_days' | 'same_day';
  targetParameterKey: string;
  atRiskFractionBps: number;
  calendarRule: 'contracting_entity' | 'practitioner_residence' | 'lab_org' | 'fixed';
  fixedCalendarId: string | null;
  allowsExplicitDueAt: boolean;
  allowedPauseReasons: string[];
  allowedExtensionReasons: string[];
  commitmentIds: string[];
  ownerModule: string;
  practitionerPageId: string | null;
  ledgerMetricKey: string | null;
  signoffRef: string | null;
  lockVersion: number;
}

interface DefRaw {
  id: string;
  clock_code: string;
  version_no: number;
  status: 'draft' | 'active' | 'superseded';
  name: string;
  starts_on: string;
  stops_on: string;
  unit: SlaDefinitionRow['unit'];
  target_parameter_key: string;
  at_risk_fraction_bps: number;
  calendar_rule: SlaDefinitionRow['calendarRule'];
  fixed_calendar_id: string | null;
  allows_explicit_due_at: boolean;
  allowed_pause_reasons: string[];
  allowed_extension_reasons: string[];
  commitment_ids: string[];
  owner_module: string;
  practitioner_page_id: string | null;
  ledger_metric_key: string | null;
  signoff_ref: string | null;
  lock_version: number;
}

function toDefinition(r: DefRaw): SlaDefinitionRow {
  return {
    definitionId: r.id,
    clockCode: r.clock_code,
    versionNo: r.version_no,
    status: r.status,
    name: r.name,
    startsOn: r.starts_on,
    stopsOn: r.stops_on,
    unit: r.unit,
    targetParameterKey: r.target_parameter_key,
    atRiskFractionBps: r.at_risk_fraction_bps,
    calendarRule: r.calendar_rule,
    fixedCalendarId: r.fixed_calendar_id,
    allowsExplicitDueAt: r.allows_explicit_due_at,
    allowedPauseReasons: r.allowed_pause_reasons,
    allowedExtensionReasons: r.allowed_extension_reasons,
    commitmentIds: r.commitment_ids,
    ownerModule: r.owner_module,
    practitionerPageId: r.practitioner_page_id,
    ledgerMetricKey: r.ledger_metric_key,
    signoffRef: r.signoff_ref,
    lockVersion: r.lock_version,
  };
}

/**
 * Through the definer reader, not the table: `sla_definitions` is granted to `authenticated` only, and
 * `PreviewDueAt` is reachable by an anonymous visitor on E-53 (26 §5.2). Reading the table directly made the
 * query die with "permission denied" for exactly the caller the document names first.
 */
export async function activeDefinition(tx: DbTransaction, clockCode: string): Promise<SlaDefinitionRow | null> {
  const rows = await sql(tx)<DefRaw[]>`select * from platform.active_sla_definition(${clockCode})`;
  const row = rows[0];
  return row ? toDefinition(row) : null;
}

/**
 * Includes drafts, which is the point: this is what `ActivateSlaDefinition` reads before it activates one. The
 * table policy hides drafts from every request role, so reading the table directly made activation answer
 * NOT_FOUND for every row it existed to act on.
 */
export async function definitionById(tx: DbTransaction, definitionId: string): Promise<SlaDefinitionRow | null> {
  const rows = await sql(tx)<DefRaw[]>`select * from platform.sla_definition_by_id(${definitionId})`;
  const row = rows[0];
  return row ? toDefinition(row) : null;
}

export async function listDefinitions(tx: DbTransaction, status: string | null): Promise<SlaDefinitionRow[]> {
  const rows = status === null
    ? await sql(tx)<DefRaw[]>`select * from platform.sla_definitions order by clock_code, version_no desc`
    : await sql(tx)<DefRaw[]>`select * from platform.sla_definitions where status = ${status} order by clock_code, version_no desc`;
  return rows.map(toDefinition);
}

/**
 * §3.7: activating a version supersedes the previous `active` one. A definition whose `commitment_ids` is not
 * empty needs a `signoff_ref` naming an approved 25 sign-off (A-27); the database check enforces it too, so this
 * is the readable refusal rather than the only one.
 */
export async function activateDefinition(
  writer: DbTransaction,
  input: { definitionId: string; signoffRef: string | null },
): Promise<Result<{ clockCode: string; versionNo: number; supersededVersionNo: number | null }>> {
  const definition = await definitionById(writer, input.definitionId);
  if (definition === null) return fail({ code: 'PLATFORM.NOT_FOUND', category: 'not_found', details: { definitionId: input.definitionId } });
  if (definition.status !== 'draft') return fail({ code: 'PLATFORM.CONFLICT', category: 'conflict', details: { status: definition.status } });
  if (definition.commitmentIds.length > 0 && (input.signoffRef ?? definition.signoffRef) === null) {
    return fail({ code: 'PLATFORM.SIGNOFF_REQUIRED', category: 'precondition', details: { clockCode: definition.clockCode, commitmentIds: definition.commitmentIds } });
  }
  return guarded(writer, async (s) => {
    const previous = await s<{ version_no: number }[]>`
      update platform.sla_definitions set status = 'superseded'
       where clock_code = ${definition.clockCode} and status = 'active'
      returning version_no`;
    await s`
      update platform.sla_definitions
         set status = 'active',
             signoff_ref = coalesce(${input.signoffRef}, signoff_ref),
             effective_from = coalesce(effective_from, now())
       where id = ${input.definitionId}`;
    return {
      clockCode: definition.clockCode,
      versionNo: definition.versionNo,
      supersededVersionNo: previous[0]?.version_no ?? null,
    };
  });
}

export interface ClockRow {
  clockId: string;
  clockCode: string;
  ownerModule: string;
  subjectType: string;
  subjectId: string;
  labOrgId: string | null;
  subjectPractitionerId: string | null;
  status: 'running' | 'paused' | 'breached' | 'stopped';
  targetValue: number;
  targetUnit: SlaDefinitionRow['unit'];
  startedAt: Instant;
  dueAt: Instant;
  pausedAt: Instant | null;
  pausedReason: string | null;
  isAtRisk: boolean;
  breachedAt: Instant | null;
  stoppedAt: Instant | null;
  outcome: 'met' | 'missed' | null;
  stopReason: string | null;
  breachExplanationCode: string | null;
}

interface ClockRaw {
  id: string;
  clock_code: string;
  owner_module: string;
  subject_type: string;
  subject_id: string;
  lab_org_id: string | null;
  subject_practitioner_id: string | null;
  status: ClockRow['status'];
  target_value: number;
  target_unit: SlaDefinitionRow['unit'];
  started_at: Date;
  due_at: Date;
  paused_at: Date | null;
  paused_reason: string | null;
  is_at_risk: boolean;
  breached_at: Date | null;
  stopped_at: Date | null;
  outcome: 'met' | 'missed' | null;
  stop_reason: string | null;
  breach_explanation_code: string | null;
}

function toClock(r: ClockRaw): ClockRow {
  return {
    clockId: r.id,
    clockCode: r.clock_code,
    ownerModule: r.owner_module,
    subjectType: r.subject_type,
    subjectId: r.subject_id,
    labOrgId: r.lab_org_id,
    subjectPractitionerId: r.subject_practitioner_id,
    status: r.status,
    targetValue: r.target_value,
    targetUnit: r.target_unit,
    startedAt: atReq(r.started_at),
    dueAt: atReq(r.due_at),
    pausedAt: at(r.paused_at),
    pausedReason: r.paused_reason,
    isAtRisk: r.is_at_risk,
    breachedAt: at(r.breached_at),
    stoppedAt: at(r.stopped_at),
    outcome: r.outcome,
    stopReason: r.stop_reason,
    breachExplanationCode: r.breach_explanation_code,
  };
}

/** Read as the actor: `sla_clocks` RLS decides which clocks are visible (26 §6.2). */
export async function clockById(tx: DbTransaction, clockId: string): Promise<ClockRow | null> {
  const rows = await sql(tx)<ClockRaw[]>`select * from platform.sla_clocks where id = ${clockId}`;
  const row = rows[0];
  return row ? toClock(row) : null;
}

export async function clockHistory(tx: DbTransaction, clockId: string): Promise<{ eventType: string; reasonCode: string | null; dueAtAfter: Instant | null; recordedAt: Instant }[]> {
  const rows = await sql(tx)<{ event_type: string; reason_code: string | null; due_at_after: Date | null; recorded_at: Date }[]>`
    select event_type, reason_code, due_at_after, recorded_at
      from platform.sla_clock_events where clock_id = ${clockId} order by recorded_at, id`;
  return rows.map((r) => ({ eventType: r.event_type, reasonCode: r.reason_code, dueAtAfter: at(r.due_at_after), recordedAt: atReq(r.recorded_at) }));
}

export async function clocksForSubject(tx: DbTransaction, input: { subjectType: string; subjectId: string; clockCode?: string }): Promise<ClockRow[]> {
  const rows = input.clockCode === undefined
    ? await sql(tx)<ClockRaw[]>`select * from platform.sla_clocks where subject_type = ${input.subjectType} and subject_id = ${input.subjectId} order by started_at desc`
    : await sql(tx)<ClockRaw[]>`select * from platform.sla_clocks where subject_type = ${input.subjectType} and subject_id = ${input.subjectId} and clock_code = ${input.clockCode} order by started_at desc`;
  return rows.map(toClock);
}

export async function atRiskClocks(tx: DbTransaction, input: { ownerModule: string | null; limit: number }): Promise<(ClockRow & { commitmentIds: string[] })[]> {
  const rows = input.ownerModule === null
    ? await sql(tx)<(ClockRaw & { commitment_ids: string[] })[]>`
        select c.*, d.commitment_ids from platform.sla_clocks c join platform.sla_definitions d on d.id = c.definition_id
         where c.status in ('running', 'breached') and (c.is_at_risk or c.status = 'breached')
         order by c.due_at limit ${input.limit}`
    : await sql(tx)<(ClockRaw & { commitment_ids: string[] })[]>`
        select c.*, d.commitment_ids from platform.sla_clocks c join platform.sla_definitions d on d.id = c.definition_id
         where c.status in ('running', 'breached') and (c.is_at_risk or c.status = 'breached') and c.owner_module = ${input.ownerModule}
         order by c.due_at limit ${input.limit}`;
  return rows.map((r) => ({ ...toClock(r), commitmentIds: r.commitment_ids }));
}

/** The sweep (26 §4.5 step 4): one kernel call that flags at-risk clocks and breaches overdue ones. */
export async function sweepClocks(writer: DbTransaction, correlationId: string): Promise<Result<number>> {
  const r = await guarded(writer, (s) => s<{ n: number }[]>`select platform.sweep_clocks(${correlationId}::uuid) as n`);
  if (!r.ok) return r;
  return ok(num(r.value[0]?.n));
}

/** ExplainBreach (26 §4.5 step 6): the outcome stays `missed`; only a reason code and a short note are added. */
export async function explainBreach(
  writer: DbTransaction,
  input: { clockId: string; reasonCode: string; note: string | null; actorKind: string; actorId: string | null; correlationId: string },
): Promise<Result<void>> {
  const r = await guarded(writer, (s) => s`
    select platform.explain_breach(${input.clockId}::uuid, ${input.reasonCode}, ${input.note},
      ${input.actorKind}, ${uuidOf(input.actorId)}::uuid, ${input.correlationId}::uuid)`);
  if (!r.ok) return r;
  return ok(undefined);
}

/** PreviewDueAt (26 §5.2, pure): the same arithmetic without a clock row. */
export async function previewDueAt(
  tx: DbTransaction,
  input: { clockCode: string; at: Instant; targetValue: number; calendarId: string | null },
): Promise<Result<Instant>> {
  const r = await guarded(tx, (s) => s<{ due_at: Date | null }[]>`
    select platform.preview_due_at(${input.clockCode}, ${input.at}::timestamptz, ${input.targetValue}::int, ${input.calendarId}::uuid) as due_at`);
  if (!r.ok) return r;
  const due = r.value[0]?.due_at;
  if (!due) return fail({ code: 'PLATFORM.CALENDAR_INCOMPLETE', category: 'precondition', details: { clockCode: input.clockCode } });
  return ok(atReq(due));
}
