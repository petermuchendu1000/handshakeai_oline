/** SQL for pay lines, their events and the line-state projection (17 §2.2.3). */
import type { LineStatus, LineType } from '../domain/types';
import { civilReq, q, type Tx } from './db';

export interface NewLine {
  readonly id: string;
  readonly practitionerId: string;
  readonly lineType: LineType;
  readonly direction: 'credit' | 'debit';
  readonly sourceType: string;
  readonly sourceId: string;
  readonly revision: number;
  readonly correctsLineId: string | null;
  readonly cycleId: string;
  readonly workDateOn: string;
  readonly placementId: string | null;
  readonly engagementId: string | null;
  readonly projectId: string | null;
  readonly labOrgId: string | null;
  readonly briefId: string | null;
  readonly fieldId: string | null;
  readonly level: string | null;
  readonly rateSource: 'placement_locked' | 'rate_card' | 'fixed_amount' | 'formula';
  readonly rateCardId: string | null;
  readonly rateMethodVersionId: string;
  readonly rateMinor: bigint | null;
  readonly rateUnit: string | null;
  readonly loggedSeconds: number | null;
  readonly paidSeconds: number | null;
  readonly capSeconds: number | null;
  readonly estimateMinSeconds: number | null;
  readonly estimateMaxSeconds: number | null;
  readonly units: number | null;
  readonly premiumBps: number | null;
  readonly baseLineId: string | null;
  readonly amountMinor: bigint;
  readonly currency: string;
  readonly billableClass: 'billable' | 'non_billable' | 'billed_at_cost' | 'absorbed';
  readonly explanationCode: string | null;
  readonly decisionRecordId: string | null;
  readonly fraudFindingId: string | null;
}

/** Idempotent accrual: unique (source_type, source_id, line_type, revision); returns whether the row is new. */
export async function insertLine(w: Tx, l: NewLine): Promise<{ id: string; created: boolean }> {
  const sql = q(w);
  const inserted = await sql<{ id: string }[]>`
    insert into pay.pay_lines (id, practitioner_id, line_type, direction, source_type, source_id, revision, corrects_line_id, cycle_id,
      work_date_on, placement_id, engagement_id, project_id, lab_org_id, brief_id, field_id, level, rate_source, rate_card_id,
      rate_method_version_id, rate_minor, rate_unit, logged_seconds, paid_seconds, cap_seconds, estimate_min_seconds,
      estimate_max_seconds, units, premium_bps, base_line_id, amount_minor, currency, billable_class, explanation_code,
      decision_record_id, fraud_finding_id)
    values (${l.id}, ${l.practitionerId}, ${l.lineType}, ${l.direction}, ${l.sourceType}, ${l.sourceId}, ${l.revision}, ${l.correctsLineId},
      ${l.cycleId}, ${l.workDateOn}, ${l.placementId}, ${l.engagementId}, ${l.projectId}, ${l.labOrgId}, ${l.briefId}, ${l.fieldId},
      ${l.level}, ${l.rateSource}, ${l.rateCardId}, ${l.rateMethodVersionId}, ${l.rateMinor === null ? null : l.rateMinor.toString()},
      ${l.rateUnit}, ${l.loggedSeconds}, ${l.paidSeconds}, ${l.capSeconds}, ${l.estimateMinSeconds}, ${l.estimateMaxSeconds}, ${l.units},
      ${l.premiumBps}, ${l.baseLineId}, ${l.amountMinor.toString()}, ${l.currency}, ${l.billableClass}, ${l.explanationCode},
      ${l.decisionRecordId}, ${l.fraudFindingId})
    on conflict (source_type, source_id, line_type, revision) do nothing
    returning id`;
  if (inserted[0]) return { id: inserted[0].id, created: true };
  const existing = await sql<{ id: string }[]>`
    select id from pay.pay_lines where source_type = ${l.sourceType} and source_id = ${l.sourceId} and line_type = ${l.lineType} and revision = ${l.revision}`;
  return { id: (existing[0] as { id: string }).id, created: false };
}

export interface LineRow {
  readonly id: string;
  readonly practitionerId: string;
  readonly lineType: LineType;
  readonly direction: 'credit' | 'debit';
  readonly sourceType: string;
  readonly sourceId: string;
  readonly revision: number;
  readonly cycleId: string;
  readonly workDateOn: string;
  readonly placementId: string | null;
  readonly engagementId: string | null;
  readonly projectId: string | null;
  readonly labOrgId: string | null;
  readonly briefId: string | null;
  readonly fieldId: string | null;
  readonly level: string | null;
  readonly rateSource: 'placement_locked' | 'rate_card' | 'fixed_amount' | 'formula';
  readonly rateCardId: string | null;
  readonly rateMethodVersionId: string;
  readonly rateMinor: bigint | null;
  readonly rateUnit: string | null;
  readonly loggedSeconds: number | null;
  readonly paidSeconds: number | null;
  readonly capSeconds: number | null;
  readonly estimateMinSeconds: number | null;
  readonly estimateMaxSeconds: number | null;
  readonly amountMinor: bigint;
  readonly currency: string;
  readonly billableClass: 'billable' | 'non_billable' | 'billed_at_cost' | 'absorbed';
  readonly explanationCode: string | null;
  readonly decisionRecordId: string | null;
  readonly fraudFindingId: string | null;
  readonly status: LineStatus | null;
  readonly isAccepted: boolean;
  readonly holdId: string | null;
  readonly payRunId: string | null;
  readonly lastSeq: number;
}

type RawLine = {
  id: string; practitioner_id: string; line_type: LineType; direction: 'credit' | 'debit'; source_type: string; source_id: string; revision: number;
  cycle_id: string; work_date_on: Date; placement_id: string | null; engagement_id: string | null; project_id: string | null; lab_org_id: string | null;
  brief_id: string | null; field_id: string | null; level: string | null; rate_source: LineRow['rateSource']; rate_card_id: string | null;
  rate_method_version_id: string; rate_minor: string | null; rate_unit: string | null; logged_seconds: number | null; paid_seconds: number | null;
  cap_seconds: number | null; estimate_min_seconds: number | null; estimate_max_seconds: number | null; amount_minor: string; currency: string;
  billable_class: LineRow['billableClass']; explanation_code: string | null; decision_record_id: string | null; fraud_finding_id: string | null;
  status: LineStatus | null; is_accepted: boolean | null; hold_id: string | null; pay_run_id: string | null; last_seq: number | null;
};

function mapLine(r: RawLine): LineRow {
  return {
    id: r.id, practitionerId: r.practitioner_id, lineType: r.line_type, direction: r.direction, sourceType: r.source_type, sourceId: r.source_id,
    revision: r.revision, cycleId: r.cycle_id, workDateOn: civilReq(r.work_date_on), placementId: r.placement_id, engagementId: r.engagement_id,
    projectId: r.project_id, labOrgId: r.lab_org_id, briefId: r.brief_id, fieldId: r.field_id, level: r.level, rateSource: r.rate_source,
    rateCardId: r.rate_card_id, rateMethodVersionId: r.rate_method_version_id, rateMinor: r.rate_minor === null ? null : BigInt(r.rate_minor),
    rateUnit: r.rate_unit, loggedSeconds: r.logged_seconds, paidSeconds: r.paid_seconds, capSeconds: r.cap_seconds,
    estimateMinSeconds: r.estimate_min_seconds, estimateMaxSeconds: r.estimate_max_seconds, amountMinor: BigInt(r.amount_minor),
    currency: r.currency.trim(), billableClass: r.billable_class, explanationCode: r.explanation_code, decisionRecordId: r.decision_record_id,
    fraudFindingId: r.fraud_finding_id, status: r.status, isAccepted: r.is_accepted ?? false, holdId: r.hold_id, payRunId: r.pay_run_id,
    lastSeq: r.last_seq ?? 0,
  };
}

const LINE_SELECT = `select l.id, l.practitioner_id, l.line_type, l.direction, l.source_type, l.source_id, l.revision, l.cycle_id, l.work_date_on,
  l.placement_id, l.engagement_id, l.project_id, l.lab_org_id, l.brief_id, l.field_id, l.level, l.rate_source, l.rate_card_id,
  l.rate_method_version_id, l.rate_minor::text, l.rate_unit, l.logged_seconds, l.paid_seconds, l.cap_seconds, l.estimate_min_seconds,
  l.estimate_max_seconds, l.amount_minor::text, l.currency, l.billable_class, l.explanation_code, l.decision_record_id, l.fraud_finding_id,
  s.status, s.is_accepted, s.hold_id, s.pay_run_id, s.last_seq
  from pay.pay_lines l left join pay.pay_line_states s on s.pay_line_id = l.id`;

export async function getLines(tx: Tx, ids: readonly string[], forUpdate = false): Promise<LineRow[]> {
  if (ids.length === 0) return [];
  const rows = await q(tx).unsafe<RawLine[]>(`${LINE_SELECT} where l.id = any($1::uuid[]) order by l.id${forUpdate ? ' for update of l' : ''}`, [ids as never]);
  return rows.map(mapLine);
}

export async function getLine(tx: Tx, id: string): Promise<LineRow | null> {
  return (await getLines(tx, [id]))[0] ?? null;
}

/** Lines priced from a source (accrual idempotency, acceptance, corrections). */
export async function linesBySource(tx: Tx, sourceType: string, sourceId: string): Promise<LineRow[]> {
  const rows = await q(tx).unsafe<RawLine[]>(`${LINE_SELECT} where l.source_type = $1 and l.source_id = $2 order by l.revision, l.line_type`, [sourceType, sourceId]);
  return rows.map(mapLine);
}

export async function linesByBrief(tx: Tx, briefId: string): Promise<LineRow[]> {
  const rows = await q(tx).unsafe<RawLine[]>(`${LINE_SELECT} where l.brief_id = $1 order by l.recorded_at`, [briefId]);
  return rows.map(mapLine);
}

export async function linesWhere(tx: Tx, where: string, params: readonly unknown[]): Promise<LineRow[]> {
  const rows = await q(tx).unsafe<RawLine[]>(`${LINE_SELECT} where ${where}`, params as never[]);
  return rows.map(mapLine);
}

export async function lineEventExists(tx: Tx, idempotencyKey: string): Promise<boolean> {
  const rows = await q(tx)<{ n: number }[]>`select count(*)::int as n from pay.pay_line_events where idempotency_key = ${idempotencyKey}`;
  return (rows[0]?.n ?? 0) > 0;
}

export interface NewLineEvent {
  readonly id: string;
  readonly payLineId: string;
  readonly seq: number;
  readonly eventType: LineStatus;
  readonly fromStatus: LineStatus | null;
  readonly toStatus: LineStatus;
  readonly holdId: string | null;
  readonly payRunId: string | null;
  readonly payoutAttemptId: string | null;
  readonly supersededByLineId: string | null;
  readonly decisionRecordId: string | null;
  readonly journalEntryId: string | null;
  readonly causeEventId: string | null;
  readonly idempotencyKey: string;
  readonly occurredAt: string;
}

export async function insertLineEvent(w: Tx, e: NewLineEvent): Promise<void> {
  await q(w)`
    insert into pay.pay_line_events (id, pay_line_id, seq, event_type, from_status, to_status, hold_id, pay_run_id, payout_attempt_id,
      superseded_by_line_id, decision_record_id, journal_entry_id, cause_event_id, idempotency_key, occurred_at)
    values (${e.id}, ${e.payLineId}, ${e.seq}, ${e.eventType}, ${e.fromStatus}, ${e.toStatus}, ${e.holdId}, ${e.payRunId}, ${e.payoutAttemptId},
      ${e.supersededByLineId}, ${e.decisionRecordId}, ${e.journalEntryId}, ${e.causeEventId}, ${e.idempotencyKey}, ${e.occurredAt})`;
}

/** Line state locked for the event about to be appended (the transition trigger locks it too). */
export async function lockLineState(w: Tx, payLineId: string): Promise<{ status: LineStatus; isAccepted: boolean; lastSeq: number } | null> {
  const rows = await q(w)<{ status: LineStatus; is_accepted: boolean; last_seq: number }[]>`
    select status, is_accepted, last_seq from pay.pay_line_states where pay_line_id = ${payLineId} for update`;
  const r = rows[0];
  return r ? { status: r.status, isAccepted: r.is_accepted, lastSeq: r.last_seq } : null;
}

export async function lineEvents(tx: Tx, lineIds: readonly string[]): Promise<{ payLineId: string; seq: number; eventType: LineStatus; occurredAt: Date }[]> {
  if (lineIds.length === 0) return [];
  const rows = await q(tx)<{ pay_line_id: string; seq: number; event_type: LineStatus; occurred_at: Date }[]>`
    select pay_line_id, seq, event_type, occurred_at from pay.pay_line_events where pay_line_id = any(${lineIds as never}::uuid[]) order by pay_line_id, seq`;
  return rows.map((r) => ({ payLineId: r.pay_line_id, seq: r.seq, eventType: r.event_type, occurredAt: r.occurred_at }));
}

/** Lines payable in a run (17 §4.3 item 2): accepted/released/carried_forward, not held, not in another live item,
 *  earned in a cycle whose cutoff is on or before the run cycle's cutoff. ageCycles counts closed cycles since. */
export async function payableLinesForCutoff(tx: Tx, cutoffAt: string, practitionerIds: readonly string[] | null): Promise<{ payLineId: string; practitionerId: string; currency: string; direction: 'credit' | 'debit'; amountMinor: bigint; lineType: string; ageCycles: number }[]> {
  const rows = await q(tx).unsafe<{ pay_line_id: string; practitioner_id: string; currency: string; direction: 'credit' | 'debit'; amount_minor: string; line_type: string; age_cycles: number }[]>(
    `select s.pay_line_id, s.practitioner_id, s.currency, l.direction, s.amount_minor::text, s.line_type,
            (select count(*)::int from pay.pay_cycles cc where cc.cutoff_at <= $1::timestamptz and cc.cutoff_at >= c.cutoff_at) as age_cycles
       from pay.pay_line_states s
       join pay.pay_lines l on l.id = s.pay_line_id
       join pay.pay_cycles c on c.id = s.cycle_id
      where s.status in ('accepted','released','carried_forward')
        and c.cutoff_at <= $1::timestamptz
        and ($2::uuid[] is null or s.practitioner_id = any($2::uuid[]))
        and not exists (select 1 from pay.pay_run_item_lines x
                          join pay.pay_run_items i on i.id = x.pay_run_item_id
                         where x.pay_line_id = s.pay_line_id and i.status not in ('failed','returned','excluded'))
      order by s.practitioner_id, s.currency, s.pay_line_id`,
    [cutoffAt, (practitionerIds ?? null) as never],
  );
  return rows.map((r) => ({ payLineId: r.pay_line_id, practitionerId: r.practitioner_id, currency: r.currency.trim(), direction: r.direction, amountMinor: BigInt(r.amount_minor), lineType: r.line_type, ageCycles: r.age_cycles }));
}

/** Trailing median item net for a practitioner (A-17 amount rule): median of prior paid run items. */
export async function trailingMedianNet(tx: Tx, practitionerId: string, currency: string): Promise<bigint | null> {
  const rows = await q(tx)<{ m: string | null }[]>`
    select percentile_cont(0.5) within group (order by net_amount_minor)::bigint::text as m
      from pay.pay_run_items i join pay.pay_runs r on r.id = i.pay_run_id
     where i.practitioner_id = ${practitionerId} and i.currency = ${currency} and i.status in ('paid','in_transit','sending','included')`;
  return rows[0]?.m == null ? null : BigInt(rows[0].m);
}
