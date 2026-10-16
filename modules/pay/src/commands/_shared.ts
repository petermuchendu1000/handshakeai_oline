/**
 * Shared command plumbing for pay (37 §2): parameter reads (commitment keys through 25's query, operational keys
 * through getParameter), the database's `PAY.*` refusals as Result errors, the open cycle and published method, line
 * accrual and line events with their journal entries and outbox events.
 */
import { GetCommitmentParameter } from '@pantheons/contracts/ops';
import { PayPayLineAccepted, PayPayLineAccrued } from '@pantheons/contracts/pay';
import { fail, formatTypedId, isCommitmentParameterKey, ok, type AppError, type CommandContext, type Result } from '@pantheons/kernel';
import { PAY_ERRORS, type PayErrorName } from '../domain/errors';
import { nextStatus } from '../domain/line-machine';
import { moneyJson } from '../domain/money';
import { postingFor } from '../domain/posting-rules';
import type { LineStatus } from '../domain/types';
import { newId, q, type Tx } from '../infra/db';
import { ensureOpenPeriod, postEntry } from '../infra/journal';
import { insertLine, insertLineEvent, lineEventExists, lockLineState, type LineRow, type NewLine } from '../infra/lines';

export function payFail(name: PayErrorName, details?: Record<string, unknown>): Result<never> {
  const e = PAY_ERRORS[name];
  return fail({ code: e.code, category: e.category, ...(details ? { details } : {}) });
}

const DB_CODE = /\b(PAY\.[A-Z][A-Z0-9_]+)\b/;

/** The `PAY.*` exceptions the guards and the posting function raise, as typed errors (the transaction rolls back). */
export async function guarded<T>(fn: () => Promise<Result<T>>): Promise<Result<T>> {
  try {
    return await fn();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const m = DB_CODE.exec(message);
    if (!m) throw error;
    const code = m[1] as AppError['code'];
    const known = Object.values(PAY_ERRORS).find((e) => e.code === code);
    const category = known?.category ?? (/INVALID|MISMATCH|IMMUTABLE|ALREADY|CHANGED/.test(code) ? 'conflict' : /NEGATIVE|UNBALANCED|INCONSISTENT/.test(code) ? 'internal' : 'precondition');
    return fail({ code, category, details: { reason: message.slice(0, 300) } });
  }
}

// ---- Parameters (00 §12.3) --------------------------------------------------------------------------------------

export async function readParameter(ctx: Pick<CommandContext, 'query' | 'tx' | 'getParameter' | 'now'>, key: string): Promise<Result<{ value: unknown; versionNo: number; ref: string }>> {
  if (isCommitmentParameterKey(key)) {
    const r = await ctx.query(GetCommitmentParameter, ctx.tx, { key });
    if (!r.ok) return r;
    return ok({ value: r.value.value, versionNo: r.value.versionNo, ref: `${key}@v${r.value.versionNo}` });
  }
  const r = await ctx.getParameter<unknown>(key, ctx.now);
  if (!r.ok) return r;
  return ok({ value: r.value.value, versionNo: r.value.versionNo, ref: `${key}@v${r.value.versionNo}` });
}

export async function numberParam(ctx: Pick<CommandContext, 'query' | 'tx' | 'getParameter' | 'now'>, key: string): Promise<Result<number>> {
  const r = await readParameter(ctx, key);
  if (!r.ok) return r;
  const v = typeof r.value.value === 'string' ? Number(r.value.value) : r.value.value;
  if (typeof v !== 'number' || !Number.isFinite(v)) return fail({ code: 'PLATFORM.PARAMETER_MISSING', category: 'precondition', details: { key, reason: 'not_a_number' } });
  return ok(v);
}

export async function textParam(ctx: Pick<CommandContext, 'query' | 'tx' | 'getParameter' | 'now'>, key: string): Promise<Result<string>> {
  const r = await readParameter(ctx, key);
  if (!r.ok) return r;
  if (typeof r.value.value !== 'string') return fail({ code: 'PLATFORM.PARAMETER_MISSING', category: 'precondition', details: { key, reason: 'not_text' } });
  return ok(r.value.value);
}

export async function boolParam(ctx: Pick<CommandContext, 'query' | 'tx' | 'getParameter' | 'now'>, key: string): Promise<Result<boolean>> {
  const r = await readParameter(ctx, key);
  if (!r.ok) return r;
  const v = r.value.value;
  if (typeof v === 'boolean') return ok(v);
  if (v === 'true' || v === 'false') return ok(v === 'true');
  return fail({ code: 'PLATFORM.PARAMETER_MISSING', category: 'precondition', details: { key, reason: 'not_boolean' } });
}

/** Reads several numeric parameters; the first missing one fails the command closed. */
export async function numberParams<K extends string>(ctx: Pick<CommandContext, 'query' | 'tx' | 'getParameter' | 'now'>, keys: readonly K[]): Promise<Result<Record<K, number>>> {
  const out = {} as Record<K, number>;
  for (const k of keys) {
    const r = await numberParam(ctx, k);
    if (!r.ok) return r;
    out[k] = r.value;
  }
  return ok(out);
}

// ---- Reference rows ---------------------------------------------------------------------------------------------

export async function openCycle(tx: Tx): Promise<{ id: string; cutoffAt: Date; scheduledPayOn: Date } | null> {
  const rows = await q(tx)<{ id: string; cutoff_at: Date; scheduled_pay_on: Date }[]>`select id, cutoff_at, scheduled_pay_on from pay.pay_cycles where status = 'open'`;
  const r = rows[0];
  return r ? { id: r.id, cutoffAt: r.cutoff_at, scheduledPayOn: r.scheduled_pay_on } : null;
}

/** The method of record at `now` (the caller passes `ctx.now`; never the database clock, 00 §7.2). */
export async function publishedVersion(tx: Tx, now: string): Promise<{ id: string; versionNo: number; protectedPremiumBps: number } | null> {
  const rows = await q(tx)<{ id: string; version_no: number; protected_premium_bps: number }[]>`
    select v.id, v.version_no, v.protected_premium_bps from pay.rate_method_versions v join pay.rate_methods m on m.id = v.rate_method_id
     where v.status = 'published' and m.status = 'active' and v.effective_from_at <= ${now}::timestamptz order by v.effective_from_at desc limit 1`;
  const r = rows[0];
  return r ? { id: r.id, versionNo: r.version_no, protectedPremiumBps: r.protected_premium_bps } : null;
}

/**
 * A hold as the hold steps read it (17 §2.2.4). It lives here, not next to `getHold` in `_holds.ts`, because
 * `_late.ts` describes a hold too and `_holds.ts` calls into `_late.ts`: a row shape shared by two steps belongs in
 * the module both already depend on.
 */
export interface HoldRow {
  readonly id: string;
  readonly practitionerId: string;
  readonly reasonCode: string;
  readonly basisType: 'account_review' | 'ts_case' | 'pay_dispute' | 'review';
  readonly basisId: string;
  readonly status: 'proposed' | 'active' | 'resolved' | 'rejected';
  readonly proposedBy: string;
  readonly proposedDrId: string;
  readonly approvedBy: string | null;
  readonly heldAmountMinor: bigint;
  readonly currency: string;
  readonly holdSlaClockId: string | null;
  readonly activatedAt: string | null;
  readonly lineIds: string[];
}

// ---- Lines ------------------------------------------------------------------------------------------------------

export interface LineEventSpec {
  readonly event: LineStatus;
  readonly idempotencyKey: string;
  readonly holdId?: string | null;
  readonly payRunId?: string | null;
  readonly payoutAttemptId?: string | null;
  readonly providerAccountId?: string;
  readonly supersededByLineId?: string | null;
  readonly decisionRecordId?: string | null;
  readonly causeEventId?: string | null;
  readonly occurredAt?: string;
}

export interface LineForEvent {
  readonly id: string;
  readonly practitionerId: string;
  readonly lineType: LineRow['lineType'];
  readonly direction: 'credit' | 'debit';
  readonly amountMinor: bigint;
  readonly currency: string;
  readonly decisionRecordId: string | null;
}

/**
 * Appends one line event (17 §4.2): the domain checks the transition, posting rules pick the accounts, the
 * posting function validates the entry, and the event row (with its entry id) updates the projection. Idempotent by
 * the event's key: a replay returns `skipped`.
 */
export async function appendLineEvent(ctx: CommandContext, w: Tx, line: LineForEvent, spec: LineEventSpec): Promise<Result<{ from: LineStatus | null; to: LineStatus; skipped: boolean; eventId: string | null }>> {
  if (await lineEventExists(w, spec.idempotencyKey)) return ok({ from: null, to: spec.event, skipped: true, eventId: null });
  const state = await lockLineState(w, line.id);
  const from = state?.status ?? null;
  const isAccepted = state?.isAccepted ?? false;
  const to = nextStatus(from, spec.event, isAccepted || spec.event === 'accepted');
  if (to === null) return payFail('transitionInvalid', { line: line.id, from, event: spec.event });
  const eventId = newId(ctx.now);
  const plan = postingFor({ lineType: line.lineType, direction: line.direction, practitionerId: line.practitionerId }, {
    event: spec.event, from, isAccepted, ...(spec.providerAccountId ? { providerAccountId: spec.providerAccountId } : {}),
  });
  let entryId: string | null = null;
  if (plan && line.amountMinor > 0n) {
    await ensureOpenPeriod(w, ctx.now.slice(0, 7));
    entryId = await postEntry(w, plan, line.amountMinor, line.currency, {
      sourceType: 'pay_line_event', sourceId: eventId, idempotencyKey: `ple:${eventId}`,
      decisionRecordId: plan.needsDecisionRecord || plan.debit.code === '5900' || plan.credit.code === '5900' ? (spec.decisionRecordId ?? line.decisionRecordId) : (spec.decisionRecordId ?? null),
      payLineId: line.id, payoutAttemptId: spec.payoutAttemptId ?? null,
    });
  } else if (plan === null && !(spec.event === 'accepted' && from === 'held')) {
    return payFail('transitionInvalid', { line: line.id, reason: 'no_posting' });
  } else if (plan !== null && line.amountMinor === 0n) {
    // A zero line (fully superseded to zero) moves without money; the database still requires an entry, which a
    // zero amount cannot carry, so zero lines never receive money-moving events.
    return payFail('transitionInvalid', { line: line.id, reason: 'zero_amount' });
  }
  await insertLineEvent(w, {
    id: eventId, payLineId: line.id, seq: (state?.lastSeq ?? 0) + 1, eventType: spec.event, fromStatus: from, toStatus: to,
    holdId: spec.holdId ?? null, payRunId: spec.payRunId ?? null, payoutAttemptId: spec.payoutAttemptId ?? null,
    supersededByLineId: spec.supersededByLineId ?? null, decisionRecordId: spec.decisionRecordId ?? null, journalEntryId: entryId,
    causeEventId: spec.causeEventId ?? null, idempotencyKey: spec.idempotencyKey, occurredAt: spec.occurredAt ?? ctx.now,
  });
  return ok({ from, to, skipped: false, eventId });
}

export function lineForEvent(l: LineRow | (NewLine & { decisionRecordId: string | null })): LineForEvent {
  return { id: l.id, practitionerId: l.practitionerId, lineType: l.lineType, direction: l.direction, amountMinor: l.amountMinor, currency: l.currency, decisionRecordId: l.decisionRecordId };
}

export async function emitAccrued(ctx: CommandContext, line: NewLine, status: LineStatus, cutoffAt: Date): Promise<Result<void>> {
  const r = await ctx.emit(PayPayLineAccrued, {
    pay_line_id: formatTypedId('pln', line.id), line_type: line.lineType, source_type: line.sourceType, source_id: line.sourceId,
    amount: moneyJson(line.amountMinor, line.currency), status, cycle_id: formatTypedId('cyc', line.cycleId), cutoff_at: cutoffAt.toISOString(),
    ...(line.placementId ? { placement_id: line.placementId } : {}),
  }, { aggregateId: line.id, subjectPractitionerId: line.practitionerId });
  return r.ok ? ok(undefined) : r;
}

export async function emitAccepted(ctx: CommandContext, line: Pick<NewLine, 'id' | 'lineType' | 'amountMinor' | 'currency' | 'labOrgId' | 'projectId' | 'engagementId' | 'billableClass' | 'workDateOn' | 'practitionerId'>): Promise<Result<void>> {
  const r = await ctx.emit(PayPayLineAccepted, {
    pay_line_id: formatTypedId('pln', line.id), line_type: line.lineType, amount: moneyJson(line.amountMinor, line.currency),
    ...(line.labOrgId ? { lab_org_id: line.labOrgId } : {}), ...(line.projectId ? { project_id: line.projectId } : {}),
    ...(line.engagementId ? { engagement_id: line.engagementId } : {}), billable_class: line.billableClass, work_date_on: line.workDateOn,
  }, { aggregateId: line.id, subjectPractitionerId: line.practitionerId });
  return r.ok ? ok(undefined) : r;
}

/**
 * Accrues a line idempotently with its first event and events (17 §4.1 item 5): a duplicate delivery finds the
 * existing line and returns it without a second event.
 */
export async function accrueLine(ctx: CommandContext, w: Tx, line: NewLine, first: 'submitted' | 'accepted', cause: { causeEventId: string | null; cutoffAt: Date }): Promise<Result<{ id: string; created: boolean }>> {
  const inserted = await insertLine(w, line);
  if (!inserted.created) return ok(inserted);
  const ev = await appendLineEvent(ctx, w, { ...lineForEvent({ ...line, decisionRecordId: line.decisionRecordId }), id: inserted.id }, {
    event: first, idempotencyKey: `accrue:${inserted.id}`, causeEventId: cause.causeEventId, decisionRecordId: line.decisionRecordId,
  });
  if (!ev.ok) return ev;
  const a = await emitAccrued(ctx, line, first, cause.cutoffAt);
  if (!a.ok) return a;
  if (first === 'accepted') {
    const b = await emitAccepted(ctx, line);
    if (!b.ok) return b;
  }
  return ok(inserted);
}

/** Staff never act on their own pay (17 §6.1). */
export async function practitionerOfUser(tx: Tx, userId: string | null): Promise<string | null> {
  if (userId === null) return null;
  const rows = await q(tx)<{ p: string | null }[]>`select app.practitioner_id_for_user(${userId}::uuid) as p`;
  return rows[0]?.p ?? null;
}

/**
 * The request actor's own grant for a permission (`app.staff_can`, 00 §5.3 — the permission column of 17 §6.1).
 *
 * 17's convention is that a role set in `domain/authz.ts` mirrors `iam.role_permissions` and RLS carries the row
 * check, so a query needs no permission call. That holds only while every permission a command names is also the
 * one its tables' policies test. Where it is not — `pay:reveal_pii`, which no policy tests — the role literal is
 * the whole enforcement, and it keeps passing after the permission is withdrawn from the role. This asks the
 * grant itself, which also brings the `aal2` requirement that `actor.staffRoles` does not carry.
 */
export async function staffCan(tx: Tx, permission: string): Promise<boolean> {
  const rows = await q(tx)<{ ok: boolean }[]>`select app.staff_can(${permission}) as ok`;
  return rows[0]?.ok === true;
}

export function typed(prefix: Parameters<typeof formatTypedId>[0], id: string): string {
  return formatTypedId(prefix, id);
}
