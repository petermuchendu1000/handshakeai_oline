/**
 * Queue, empty-state and Work log queries (15 §5.2; E-23, E-15, W-06, W-07, E-31, M-11, E-49, A-07, A-16/A-17).
 * Practitioner-facing ones read through the owner policies; per-person time never reaches a lab role (D-07).
 */
import { defineQuery, isSystem, ok, type QueryContext } from '@pantheons/kernel';
import {
  GetEmptyState,
  GetEngagementQueue,
  GetWorkLog,
  GetWorkLogPolicy,
  GetWorkLogReconciliation,
  GetWorkLogTotalsForCycle,
  ListPendingTimeCorrections,
  ListPractitionersWithWorkInWindow,
} from '@pantheons/contracts/work';
import { sqlOf } from '@pantheons/db';
import { workLogPolicy } from '../domain/policy';
import { correctionWindowOpen } from '../domain/time-corrections';
import { briefsOfPractitioner } from '../infra/briefs';
import { findEligibility } from '../infra/eligibility';
import { noteThresholdMinutes, readNumber } from '../infra/parameters';
import { correctionsOfSessions, type CorrectionRow } from '../infra/records';
import { at, atReq, SESSION_COLUMNS, toSession, type BriefRow, type RawRow } from '../infra/rows';
import { pauseCounts } from '../infra/sessions';
import { reconcileSessions } from '../commands/maintenance';

const practitioner = (a: QueryContext['actor']): boolean => a.kind === 'practitioner' && a.practitionerId !== undefined;
const estimateOf = (b: { estimateMinSeconds: number; estimateMaxSeconds: number }) => ({ minSeconds: b.estimateMinSeconds, maxSeconds: b.estimateMaxSeconds });

const correctionView = (c: CorrectionRow) => ({
  correctionId: c.id,
  status: c.status,
  loggedSeconds: c.loggedSeconds,
  requestedSeconds: c.requestedSeconds,
  deltaSeconds: c.deltaSeconds,
  reason: c.reason,
  decisionReason: c.decisionReason,
  decisionRecordId: c.decisionRecordId,
  reviewDueAt: c.reviewDueAt,
  decidedAt: c.decidedAt,
  requestedAt: c.createdAt,
});

const briefRow = (b: BriefRow, code: string) => ({ briefId: b.id, ref: b.ref, status: b.status, briefTypeCode: code, reservedUntil: b.reservedUntil, reworkRound: b.reworkRound, estimate: estimateOf(b) });

async function typeCodes(ctx: QueryContext, briefs: readonly BriefRow[]): Promise<Map<string, string>> {
  const ids = [...new Set(briefs.map((b) => b.briefTypeVersionId))];
  if (ids.length === 0) return new Map();
  const rows = await sqlOf(ctx.tx)<{ id: string; code: string }[]>`select v.id, t.code from work.brief_type_versions v join work.brief_types t on t.id = v.brief_type_id where v.id = any(${ids})`;
  return new Map(rows.map((r) => [r.id, r.code]));
}

export const getEngagementQueue = defineQuery(GetEngagementQueue, {
  authorize: practitioner,
  handler: async (ctx, input) => {
    const pid = ctx.actor.practitionerId as string;
    const sql = sqlOf(ctx.tx);
    const e = await findEligibility(ctx.tx, pid, input.engagementId);
    const queue = await sql<{ brief_type_id: string; code: string; ui_label_key: string; ready_count: number; in_progress_count: number; as_of: Date; emin: number | null; emax: number | null }[]>`
      select q.brief_type_id, t.code, t.ui_label_key, q.ready_count, q.in_progress_count, q.as_of, c.estimate_min_seconds as emin, c.estimate_max_seconds as emax
        from work.brief_queue_counts q join work.brief_types t on t.id = q.brief_type_id
        left join work.brief_config_versions c on c.scope_type = 'engagement' and c.scope_id = q.engagement_id and c.brief_type_id = q.brief_type_id and c.status = 'published'
       where q.engagement_id = ${input.engagementId} order by t.code`;
    const mine = (await briefsOfPractitioner(ctx.tx, pid, ['reserved', 'in_progress', 'rework_requested', 'returned', 'set_aside'])).filter((b) => b.engagementId === input.engagementId);
    const codes = await typeCodes(ctx, mine);
    const code = (b: BriefRow) => codes.get(b.briefTypeVersionId) ?? 'unknown';
    const week = await sql<{ w: number; m: number; n: number }[]>`
      select coalesce(sum(case when opened_at >= date_trunc('week', ${ctx.now}::timestamptz) then logged_seconds + added_seconds + outage_credit_seconds else 0 end), 0)::int as w,
             coalesce(sum(case when opened_at >= date_trunc('month', ${ctx.now}::timestamptz) then logged_seconds + added_seconds + outage_credit_seconds else 0 end), 0)::int as m,
             count(*)::int as n
        from work.work_sessions where engagement_id = ${input.engagementId}`;
    const reports = await sql<{ id: string; ref: string; category: string; status: string; created_at: Date }[]>`
      select r.id, r.ref, r.category, r.status, r.created_at from work.problem_reports r join work.briefs b on b.id = r.brief_id
       where b.engagement_id = ${input.engagementId} order by r.created_at desc limit 10`;
    return ok({
      engagementId: input.engagementId,
      eligibility: e
        ? {
            placementStatus: e.placementStatus,
            ready: e.readyAt !== null,
            endsOn: e.endsOn,
            projectPaused: e.projectPaused,
            newBriefsBlocked: e.newBriefsBlocked,
            protectiveLockActive: e.protectiveLockActive,
            protectedCapReachedUntil: e.protectedCapReachedUntil,
            rate: e.lockedRateMinor && e.rateUnit && e.currency ? { amountMinor: e.lockedRateMinor, unit: e.rateUnit as 'hour', currency: e.currency } : null,
          }
        : null,
      queue: queue.map((q) => ({
        briefTypeId: q.brief_type_id,
        briefTypeCode: q.code,
        labelKey: q.ui_label_key,
        readyCount: Number(q.ready_count),
        inProgressCount: Number(q.in_progress_count),
        asOf: atReq(q.as_of),
        estimate: q.emin !== null && q.emax !== null ? { minSeconds: Number(q.emin), maxSeconds: Number(q.emax) } : null,
      })),
      inProgress: mine.filter((b) => b.status === 'reserved' || b.status === 'in_progress' || b.status === 'set_aside').map((b) => briefRow(b, code(b))),
      rework: mine.filter((b) => b.status === 'rework_requested').map((b) => briefRow(b, code(b))),
      returned: mine.filter((b) => b.status === 'returned').map((b) => ({ ...briefRow(b, code(b)), returnedAt: b.returnedAt, returnCause: b.returnCause })),
      workLog: { weekSeconds: Number(week[0]?.w ?? 0), monthSeconds: Number(week[0]?.m ?? 0), sessions: Number(week[0]?.n ?? 0) },
      reports: reports.map((r) => ({ reportId: r.id, ref: r.ref, category: r.category as never, status: r.status as never, createdAt: atReq(r.created_at) })),
    });
  },
});

/** W-07: the truth about why there is no next brief; the forecast is 14's (`GetPanelOutlook`). */
export const getEmptyState = defineQuery(GetEmptyState, {
  authorize: practitioner,
  handler: async (ctx, input) => {
    const pid = ctx.actor.practitionerId as string;
    const active = (await briefsOfPractitioner(ctx.tx, pid, ['reserved', 'in_progress'])).length;
    if (input.engagementId === null) return ok({ reason: 'no_engagement' as const, engagementId: null, protectedCapReachedUntil: null, inProgressElsewhere: active, asOf: null });
    const e = await findEligibility(ctx.tx, pid, input.engagementId);
    const base = { engagementId: input.engagementId, inProgressElsewhere: active };
    if (!e || e.placementStatus !== 'active' || e.protectiveLockActive) return ok({ ...base, reason: 'not_eligible' as const, protectedCapReachedUntil: null, asOf: e?.updatedAt ?? null });
    if (e.newBriefsBlocked) return ok({ ...base, reason: 'restricted' as const, protectedCapReachedUntil: null, asOf: e.updatedAt });
    if (e.projectPaused) return ok({ ...base, reason: 'paused' as const, protectedCapReachedUntil: null, asOf: e.updatedAt });
    const counts = await sqlOf(ctx.tx)<{ ready: number; reserved: number; as_of: Date | null }[]>`
      select coalesce(sum(ready_count), 0)::int as ready, coalesce(sum(in_progress_count), 0)::int as reserved, max(as_of) as as_of
        from work.brief_queue_counts where engagement_id = ${input.engagementId}`;
    const c = counts[0];
    const asOf = at(c?.as_of ?? null);
    if (e.protectedCapReachedUntil !== null && e.protectedCapReachedUntil > ctx.now && Number(c?.ready ?? 0) > 0) {
      return ok({ ...base, reason: 'protected_cap' as const, protectedCapReachedUntil: e.protectedCapReachedUntil, asOf });
    }
    if (Number(c?.ready ?? 0) === 0 && Number(c?.reserved ?? 0) > 0) return ok({ ...base, reason: 'all_reserved' as const, protectedCapReachedUntil: null, asOf });
    return ok({ ...base, reason: 'no_items' as const, protectedCapReachedUntil: null, asOf });
  },
});

export const getWorkLog = defineQuery(GetWorkLog, {
  authorize: practitioner,
  handler: async (ctx, input) => {
    const sql = sqlOf(ctx.tx);
    const rows = await sql<RawRow[]>`
      select ${sql.unsafe(SESSION_COLUMNS)}, b.purpose, b.ref as brief_ref, b.status as brief_status, b.current_submission_id
        from work.work_sessions s left join work.briefs b on b.id = s.brief_id
       where (${input.engagementId ?? null}::uuid is null or s.engagement_id = ${input.engagementId ?? null})
         and (${input.from ?? null}::timestamptz is null or s.opened_at >= ${input.from ?? null})
         and (${input.to ?? null}::timestamptz is null or s.opened_at < ${input.to ?? null})
       order by s.opened_at desc limit ${input.limit}`;
    const sessions = rows.map((r) => ({ s: toSession(r), purpose: (r['purpose'] as string | null) ?? null, briefRef: (r['brief_ref'] as string | null) ?? null, briefStatus: (r['brief_status'] as string | null) ?? null, submissionId: (r['current_submission_id'] as string | null) ?? null }));
    const ids = sessions.map((x) => x.s.id);
    const pauses = await pauseCounts(ctx.tx, ids);
    const corrections = await correctionsOfSessions(ctx.tx, ids);
    const submissionOf = new Map((await sql<{ work_session_id: string; id: string }[]>`select work_session_id, id from work.submissions where work_session_id = any(${ids})`).map((r) => [r.work_session_id, r.id]));
    const itemType = (subjectType: string, purpose: string | null) =>
      subjectType === 'training_module' ? 'training' : subjectType === 'review' ? 'review' : purpose === 'qualification' ? 'qualification' : purpose === 'calibration' ? 'calibration' : 'brief';
    let out = sessions.map(({ s, purpose, briefRef, briefStatus }) => {
      const total = s.loggedSeconds + s.addedSeconds + s.outageCreditSeconds;
      return {
        sessionId: s.id,
        subjectType: s.subjectType,
        purpose: purpose as never,
        briefId: s.briefId,
        briefRef,
        engagementId: s.engagementId,
        seq: s.seq,
        openedAt: s.openedAt,
        closedAt: s.closedAt,
        status: s.status,
        closeReason: s.closeReason,
        estimate: s.estimateMinSeconds !== null && s.estimateMaxSeconds !== null ? { minSeconds: s.estimateMinSeconds, maxSeconds: s.estimateMaxSeconds } : null,
        loggedSeconds: s.loggedSeconds,
        addedSeconds: s.addedSeconds,
        outageCreditSeconds: s.outageCreditSeconds,
        pausedSeconds: s.pausedSeconds,
        pauseCount: pauses.get(s.id) ?? 0,
        heldSeconds: s.heldSeconds,
        totalSeconds: total,
        capSeconds: s.capSeconds,
        briefStatus: briefStatus as never,
        submissionId: submissionOf.get(s.id) ?? null,
        corrections: corrections.filter((c) => c.sessionId === s.id).map(correctionView),
        correctionWindowOpen: s.status === 'closed' && submissionOf.has(s.id) && correctionWindowOpen(s.payCycleCutoffAt, ctx.now),
        cycleCutoffAt: s.payCycleCutoffAt,
        _type: itemType(s.subjectType, purpose),
      };
    });
    if (input.itemType) out = out.filter((r) => r._type === input.itemType);
    if (input.overEstimateOnly) out = out.filter((r) => r.estimate !== null && r.totalSeconds > r.estimate.maxSeconds);
    const withEstimate = out.filter((r) => r.estimate !== null && r.status === 'closed' && r.totalSeconds > 0);
    const ratios = withEstimate.map((r) => Math.round((r.totalSeconds / (r.estimate as { maxSeconds: number }).maxSeconds) * 10_000)).sort((a, b) => a - b);
    const median = ratios.length === 0 ? null : ratios.length % 2 === 1 ? (ratios[(ratios.length - 1) / 2] as number) : Math.round(((ratios[ratios.length / 2 - 1] as number) + (ratios[ratios.length / 2] as number)) / 2);
    return ok({
      rows: out.map(({ _type, ...r }) => r),
      summary: {
        totalSeconds: out.reduce((n, r) => n + r.totalSeconds, 0),
        overEstimateSeconds: out.reduce((n, r) => n + (r.estimate ? Math.max(0, r.totalSeconds - r.estimate.maxSeconds) : 0), 0),
        sessions: out.length,
        medianRatioBps: median,
      },
    });
  },
});

/** The published policy (C9): anyone, also anonymous (M-11). Rendered from the same constants the schema checks. */
export const getWorkLogPolicy = defineQuery(GetWorkLogPolicy, {
  authorize: () => true,
  handler: async (ctx) => {
    const flags = await ctx.flags.evaluate(['work.paste_event_logging', 'work.code_critic', 'work.code_runner']);
    const idle = await readNumber(ctx, 'work.idle_hold_minutes');
    if (!idle.ok) return idle;
    const threshold = await noteThresholdMinutes(ctx);
    const p = workLogPolicy({ pasteLogging: flags['work.paste_event_logging'] === true, critic: flags['work.code_critic'] === true, codeRunner: flags['work.code_runner'] === true, idleHoldMinutes: idle.value, addTimeNoteRequired: threshold !== null });
    return ok({ ...p, eventTypes: [...p.eventTypes], causes: [...p.causes], processEventTypes: [...p.processEventTypes], pauseCapture: [...p.pauseCapture], neverCollected: [...p.neverCollected] });
  },
});

export const listPendingTimeCorrections = defineQuery(ListPendingTimeCorrections, {
  authorize: (a) => a.kind === 'staff',
  handler: async (ctx, input) => {
    const sql = sqlOf(ctx.tx);
    const rows = await sql<RawRow[]>`
      select c.*, b.ref, b.estimate_min_seconds, b.estimate_max_seconds from work.time_corrections c join work.briefs b on b.id = c.brief_id
       where c.status = 'pending' and (${input.labOrgId ?? null}::uuid is null or c.lab_org_id = ${input.labOrgId ?? null}) order by c.review_due_at`;
    return ok(
      rows.map((r) => ({
        correctionId: r['id'] as string,
        briefRef: r['ref'] as string,
        submissionId: r['submission_id'] as string,
        labOrgId: (r['lab_org_id'] as string | null) ?? null,
        loggedSeconds: Number(r['logged_seconds']),
        requestedSeconds: Number(r['requested_seconds']),
        deltaSeconds: Number(r['delta_seconds']),
        reason: r['reason'] as string,
        estimate: { minSeconds: Number(r['estimate_min_seconds']), maxSeconds: Number(r['estimate_max_seconds']) },
        requestedAt: atReq(r['created_at'] as Date),
        reviewDueAt: atReq(r['review_due_at'] as Date),
        overdue: atReq(r['review_due_at'] as Date) < ctx.now,
      })),
    );
  },
});

/** 22's recipient query for maintenance notices (S-08): practitioner IDs only, app_system only. */
export const listPractitionersWithWorkInWindow = defineQuery(ListPractitionersWithWorkInWindow, {
  authorize: (a) => isSystem(a),
  handler: async (ctx, input) => {
    const rows = await sqlOf(ctx.tx)<{ practitioner_id: string; earliest: Date }[]>`
      select practitioner_id, min(reserved_until) as earliest from work.briefs
       where status in ('reserved','in_progress') and reserved_until >= ${input.startsAt} and reserved_until < ${input.endsAt}
       group by practitioner_id order by min(reserved_until)`;
    return ok(rows.map((r) => ({ practitionerId: r.practitioner_id, earliestAt: atReq(r.earliest) })));
  },
});

/** 17's cycle input: closed-session totals per practitioner (focused = counted + added, credited apart; R-051). */
export const getWorkLogTotalsForCycle = defineQuery(GetWorkLogTotalsForCycle, {
  authorize: (a) => isSystem(a),
  handler: async (ctx, input) => {
    const rows = await sqlOf(ctx.tx)<{ practitioner_id: string; n: number; f: number; c: number }[]>`
      select practitioner_id, count(*)::int as n, coalesce(sum(logged_seconds + added_seconds), 0)::int as f, coalesce(sum(outage_credit_seconds), 0)::int as c
        from work.work_sessions where status = 'closed' and closed_at >= ${input.from} and closed_at < ${input.to} group by practitioner_id`;
    return ok(rows.map((r) => ({ practitionerId: r.practitioner_id, sessions: Number(r.n), focusedSeconds: Number(r.f), creditedSeconds: Number(r.c) })));
  },
});

/** I6 reconciliation for 17's pre-run check and A-17: a mismatch blocks pay-run approval until explained (AP11). */
export const getWorkLogReconciliation = defineQuery(GetWorkLogReconciliation, {
  authorize: (a) => isSystem(a) || a.kind === 'staff',
  handler: async (ctx, input) => ok(await reconcileSessions(ctx.tx, input.from, input.to, 20_000)),
});

