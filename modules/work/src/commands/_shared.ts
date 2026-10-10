/**
 * Application helpers shared by Work's commands: authorisation predicates, the Work log write path (apply the pure
 * meter rule, append the event, save the projection), session closing on every terminal path (C1, I9) with its
 * `work.work_session.closed` event, and the brief return / void paths every caller uses the same way.
 */
import {
  addSeconds,
  compareInstants,
  fail,
  formatTypedId,
  hasStaffRole,
  isSystem,
  ok,
  type ActorContext,
  type CommandContext,
  type DbTransaction,
  type Instant,
  type Result,
  type StaffRole,
} from '@pantheons/kernel';
import { WORK_ERRORS } from '../domain/errors';
import type { ReturnCause, SessionCloseReason, VoidCause } from '../domain/machines';
import { applyEvent, findGap, latestGap, type Gap, type IncomingEvent, type SessionState, type WorkLogParams } from '../domain/work-log';
import { WorkBriefReturned, WorkBriefVoided, WorkWorkSessionClosed } from '../events';
import { freeSlot, setDraftExpiry, updateBrief } from '../infra/briefs';
import { findConfig, refreshQueueCounts } from '../infra/catalogue';
import { readNumbers } from '../infra/parameters';
import type { BriefRow, SessionRow } from '../infra/rows';
import { sessionPaySubject } from '../infra/upstream';
import { appendEvent, findSession, openSessionOf, otherCountingSession, saveSession, sessionEvents, type EventToAppend } from '../infra/sessions';

// ---- authorisation ------------------------------------------------------------------------------------------

/** A practitioner acting on their own work in a live session (15 §6.1 "own" cells). */
export function isPractitioner(actor: ActorContext): boolean {
  return actor.kind === 'practitioner' && actor.practitionerId !== undefined && actor.userId !== null && actor.sessionId !== undefined;
}

export function practitionerIdOf(ctx: { actor: ActorContext }): string {
  return ctx.actor.practitionerId as string;
}

export function isStaffWith(actor: ActorContext, roles: readonly StaffRole[]): boolean {
  return actor.kind === 'staff' && actor.userId !== null && roles.some((r) => hasStaffRole(actor, r));
}

export function isSystemActor(actor: ActorContext): boolean {
  return isSystem(actor);
}

export const failNotFound = (): Result<never> => fail(WORK_ERRORS.notFound);
export const failTransition = (from: string, to: string): Result<never> => fail({ ...WORK_ERRORS.invalidTransition, details: { from, to } });

// ---- typed IDs in payloads (00 §3.2) ------------------------------------------------------------------------

export const typed = {
  brief: (id: string) => formatTypedId('brf', id),
  item: (id: string) => formatTypedId('itm', id),
  submission: (id: string) => formatTypedId('sub', id),
  session: (id: string) => formatTypedId('wss', id),
  report: (id: string) => formatTypedId('prb', id),
  correction: (id: string) => formatTypedId('tcr', id),
  config: (id: string) => formatTypedId('bcv', id),
  import: (id: string) => formatTypedId('imp', id),
  training: (id: string) => formatTypedId('trp', id),
};

// ---- Work log -----------------------------------------------------------------------------------------------

export async function workLogParams(ctx: CommandContext): Promise<Result<WorkLogParams & { heartbeatGraceSeconds: number }>> {
  const p = await readNumbers(ctx, ['work.heartbeat_timeout_seconds', 'work.clock_skew_tolerance_seconds', 'work.heartbeat_grace_seconds']);
  if (!p.ok) return p;
  return ok({
    heartbeatTimeoutSeconds: p.value['work.heartbeat_timeout_seconds'],
    skewToleranceSeconds: p.value['work.clock_skew_tolerance_seconds'],
    heartbeatGraceSeconds: p.value['work.heartbeat_grace_seconds'],
  });
}

const REFUSALS = {
  LEASE_LOST: WORK_ERRORS.leaseLost,
  SESSION_CLOSED: WORK_ERRORS.sessionClosed,
  EVENT_TYPE_UNKNOWN: WORK_ERRORS.eventTypeUnknown,
  TIME_ADDED_EXCEEDS_GAP: WORK_ERRORS.timeAddedExceedsGap,
} as const;

export interface PersistOptions {
  readonly clientEventId?: string | null;
  readonly clientOccurredAt?: Instant | null;
  readonly noteSha256?: string | null;
  readonly incidentRef?: string | null;
  readonly decisionRecordId?: string | null;
  readonly closeReason?: SessionCloseReason;
}

/**
 * Applies one event to a session and persists it: the pure rule decides the counted seconds and the meter state,
 * the event is appended with its server-adjusted `occurred_at`, and the projection is saved. The caller holds the
 * session row lock (`findSession(…, true)`) and runs inside `asWriter('work')`.
 */
export async function persistEvent(
  w: DbTransaction,
  now: Instant,
  params: WorkLogParams,
  session: SessionRow,
  e: IncomingEvent,
  opts: PersistOptions = {},
  gap: Gap | null = null,
): Promise<Result<SessionRow>> {
  const applied = applyEvent(session, e, now, params, gap);
  if (!applied.ok) return fail({ ...REFUSALS[applied.reason], ...(applied.details ? { details: applied.details } : {}) });
  const event: EventToAppend = {
    sessionId: session.id,
    type: e.type,
    cause: e.cause,
    source: e.source,
    tabId: e.tabId,
    occurredAt: applied.occurredAt,
    clientEventId: opts.clientEventId ?? null,
    clientOccurredAt: opts.clientOccurredAt ?? null,
    clientMonoMs: e.clientMonoMs,
    seconds: e.seconds ?? null,
    refersToGapFrom: e.refersToGapFrom ?? null,
    noteSha256: opts.noteSha256 ?? null,
    incidentRef: opts.incidentRef ?? null,
    decisionRecordId: opts.decisionRecordId ?? null,
  };
  await appendEvent(w, event);
  const next: SessionRow = { ...session, ...applied.session };
  const closing = applied.session.status === 'closed' && session.status === 'open';
  await saveSession(w, session.id, { ...applied.session, ...(closing ? { closedAt: now, closeReason: opts.closeReason ?? 'abandoned' } : {}) });
  return ok(closing ? { ...next, closedAt: now, closeReason: opts.closeReason ?? 'abandoned' } : next);
}

/** The gap a `time_added` refers to: the named one, or the latest gap of the session. */
export async function gapFor(w: DbTransaction, sessionId: string, from: Instant | null): Promise<Gap | null> {
  const events = await sessionEvents(w, sessionId);
  return from !== null ? findGap(events, from) : latestGap(events);
}

/**
 * I5: before a session starts counting, any other counting session of the practitioner ends with cause
 * `other_session_focused` at now, so two sessions never count the same minutes.
 */
export async function endOtherCounting(w: DbTransaction, now: Instant, params: WorkLogParams, practitionerId: string, exceptSessionId: string | null): Promise<void> {
  const other = await otherCountingSession(w, practitionerId, exceptSessionId ?? '00000000-0000-0000-0000-000000000000');
  if (!other) return;
  await persistEvent(w, now, params, other, { type: 'focus_lost', cause: 'other_session_focused', source: 'server', tabId: other.leadTabId, clientMonoMs: null, endAt: now });
}

/**
 * Where a server-side close ends a still-running interval: now when the practitioner is present (their own action),
 * otherwise the last sign of presence plus the heartbeat grace, never later than now (§4.5 rule 2).
 */
export function serverEndAt(session: SessionState, now: Instant, present: boolean, graceSeconds: number): Instant {
  if (present || session.countingSince === null) return now;
  const lastSeen = session.lastHeartbeatAt ?? session.countingSince;
  const end = addSeconds(compareInstants(lastSeen, session.countingSince) > 0 ? lastSeen : session.countingSince, graceSeconds);
  return compareInstants(end, now) < 0 ? end : now;
}

/** Facts of the brief a closed brief session carries (35 R-051 contract). */
export interface ClosedSessionContext {
  readonly rate?: { readonly amountMinor: string; readonly currency: string; readonly unit: string } | null;
  readonly purpose?: string | null;
  /** The brief type of a brief session, so the event can name the 17 pay subject its time prices under. */
  readonly briefTypeCode?: string | null;
}

/** Emits `work.work_session.closed` (C1, 35 R-051): facts only; the practitioner is the envelope subject. */
export async function emitSessionClosed(ctx: CommandContext, s: SessionRow, extra: ClosedSessionContext = {}): Promise<Result<void>> {
  const emitted = await ctx.emit(
    WorkWorkSessionClosed,
    {
      work_session_id: typed.session(s.id),
      subject_type: s.subjectType,
      subject_id: s.subjectId,
      ...(s.reviewKind !== null ? { review_kind: s.reviewKind } : {}),
      engagement_id: s.engagementId,
      lab_org_id: s.labOrgId,
      focused_seconds: s.loggedSeconds + s.addedSeconds,
      credited_seconds: s.outageCreditSeconds,
      is_rework: s.subjectType === 'brief' && s.seq > 1,
      closed_at: (s.closedAt ?? ctx.now) as string,
      placement_id: s.placementId,
      protected_category: s.protectedCategory,
      close_reason: s.closeReason,
      paused_seconds: s.pausedSeconds,
      held_seconds: s.heldSeconds,
      cap_seconds: s.capSeconds,
      estimate_min_seconds: s.estimateMinSeconds,
      estimate_max_seconds: s.estimateMaxSeconds,
      ...(extra.rate ? { rate: { amount_minor: extra.rate.amountMinor, currency: extra.rate.currency, unit: extra.rate.unit } } : {}),
      ...(extra.purpose ? { purpose: extra.purpose } : {}),
      // 17 prices this time under its pay subject; null for measurement work that is not priced (AP11).
      pay_subject: sessionPaySubject({ subjectType: s.subjectType, purpose: extra.purpose ?? null, briefTypeCode: extra.briefTypeCode ?? null }),
    },
    { aggregateId: s.id, tenantId: s.labOrgId, subjectPractitionerId: s.practitionerId },
  );
  return emitted.ok ? ok() : emitted;
}

/** The rate snapshot a session carries. Module-private: brief sessions go through `briefSessionContext`, so the
 * closed event always names a brief type and never emits a null `pay_subject` for priced work. */
const briefRate = (b: BriefRow) => ({ amountMinor: b.rateMinor, currency: b.currency, unit: b.rateUnit });

/**
 * The closed-session facts of a brief: its rate snapshot, purpose and brief type (the last for the event's
 * `pay_subject`). One config read; a brief whose config has gone leaves the pay subject null rather than guessed.
 */
export async function briefSessionContext(tx: DbTransaction, b: BriefRow): Promise<ClosedSessionContext> {
  const config = await findConfig(tx, b.briefConfigVersionId);
  return { rate: briefRate(b), purpose: b.purpose, briefTypeCode: config?.briefTypeCode ?? null };
}

/**
 * Closes a session with the event for its terminal path (`submitted` for a submission, `closed` otherwise) and emits
 * `work.work_session.closed`. Idempotent: a closed session is returned as it is.
 */
export async function closeSession(
  ctx: CommandContext,
  w: DbTransaction,
  params: WorkLogParams & { heartbeatGraceSeconds: number },
  sessionId: string,
  reason: SessionCloseReason,
  opts: { present: boolean; tabId?: string | null; extra?: ClosedSessionContext } ,
): Promise<Result<SessionRow>> {
  const session = await findSession(w, sessionId, true);
  if (!session) return failNotFound();
  if (session.status === 'closed') return ok(session);
  const endAt = serverEndAt(session, ctx.now, opts.present, params.heartbeatGraceSeconds);
  const closed = await persistEvent(
    w,
    ctx.now,
    params,
    session,
    { type: reason === 'submitted' ? 'submitted' : 'closed', cause: null, source: 'server', tabId: opts.tabId ?? session.leadTabId, clientMonoMs: null, endAt },
    { closeReason: reason },
  );
  if (!closed.ok) return closed;
  const emitted = await emitSessionClosed(ctx, closed.value, opts.extra);
  return emitted.ok ? closed : emitted;
}

/** Closes the brief's open session, if any (every terminal brief transition, I9). */
export async function closeBriefSession(
  ctx: CommandContext,
  w: DbTransaction,
  params: WorkLogParams & { heartbeatGraceSeconds: number },
  brief: BriefRow,
  reason: SessionCloseReason,
  present: boolean,
): Promise<Result<SessionRow | null>> {
  const open = await openSessionOf(w, 'brief', brief.id);
  if (!open) return ok(null);
  return closeSession(ctx, w, params, open.id, reason, { present, extra: await briefSessionContext(w, brief) });
}

/**
 * Returns a brief to the queue (§3.3 `reserved|in_progress|set_aside → returned`): session closed with its time paid,
 * slot freed, draft kept for `work.returned_draft_retention_days`, `work.brief.returned` emitted.
 */
export async function returnBrief(ctx: CommandContext, w: DbTransaction, brief: BriefRow, cause: ReturnCause, present: boolean): Promise<Result<BriefRow>> {
  if (!['reserved', 'in_progress', 'set_aside'].includes(brief.status)) return failTransition(brief.status, 'returned');
  const params = await workLogParams(ctx);
  if (!params.ok) return params;
  const retention = await readNumbers(ctx, ['work.returned_draft_retention_days']);
  if (!retention.ok) return retention;
  const closed = await closeBriefSession(ctx, w, params.value, brief, 'returned', present);
  if (!closed.ok) return closed;
  const moved = await updateBrief(w, brief.id, [brief.status], { status: 'returned', returned_at: ctx.now, return_cause: cause });
  if (!moved) return failTransition(brief.status, 'returned');
  // A set-aside brief held its slot until resolution (§3.3); every return frees it.
  await freeSlot(w, brief.itemId);
  await setDraftExpiry(w, brief.id, addSeconds(ctx.now, retention.value['work.returned_draft_retention_days'] * 86_400));
  const emitted = await ctx.emit(
    WorkBriefReturned,
    { brief_id: typed.brief(brief.id), cause, session_id: closed.value ? typed.session(closed.value.id) : null },
    { aggregateId: brief.id, tenantId: brief.labOrgId, subjectPractitionerId: brief.practitionerId },
  );
  if (!emitted.ok) return emitted;
  if (brief.engagementId) await refreshQueueCounts(w, brief.engagementId, ctx.now);
  return ok(moved);
}

/**
 * Voids a brief (§3.3): any open session closed with its time paid (C1), submissions kept, the slot freed unless
 * the item itself is withdrawn, `work.brief.voided` emitted (17 pays, 16 excludes).
 */
export async function voidBrief(ctx: CommandContext, w: DbTransaction, brief: BriefRow, cause: VoidCause, opts: { problemReportId?: string | null; freeTheSlot: boolean; present?: boolean }): Promise<Result<BriefRow>> {
  if (!['reserved', 'in_progress', 'set_aside', 'submitted', 'in_review'].includes(brief.status)) return failTransition(brief.status, 'voided');
  const params = await workLogParams(ctx);
  if (!params.ok) return params;
  const closed = await closeBriefSession(ctx, w, params.value, brief, 'voided', opts.present ?? false);
  if (!closed.ok) return closed;
  const moved = await updateBrief(w, brief.id, [brief.status], { status: 'voided', voided_at: ctx.now, void_cause: cause });
  if (!moved) return failTransition(brief.status, 'voided');
  if (opts.freeTheSlot && ['reserved', 'in_progress', 'set_aside'].includes(brief.status)) await freeSlot(w, brief.itemId);
  await setDraftExpiry(w, brief.id, ctx.now);
  const emitted = await ctx.emit(
    WorkBriefVoided,
    { brief_id: typed.brief(brief.id), cause, ...(opts.problemReportId ? { problem_report_id: typed.report(opts.problemReportId) } : {}) },
    { aggregateId: brief.id, tenantId: brief.labOrgId, subjectPractitionerId: brief.practitionerId },
  );
  if (!emitted.ok) return emitted;
  if (brief.engagementId) await refreshQueueCounts(w, brief.engagementId, ctx.now);
  return ok(moved);
}

/** UTF-8 bytes of a JSON value (the `work.max_answer_bytes` check, §2.2). */
export function jsonBytes(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value) ?? '').length;
}

/** Salted SHA-256 of a note for `work.work_log_notes` (salt || UTF-8 text). */
export async function noteHash(note: string, salt: Uint8Array): Promise<string> {
  const text = new TextEncoder().encode(note);
  const buf = new Uint8Array(salt.length + text.length);
  buf.set(salt, 0);
  buf.set(text, salt.length);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}
