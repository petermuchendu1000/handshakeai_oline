/**
 * Opening an appeal (18 §3.3 row — → submitted), shared by SubmitAppeal, OpenDefaultReview, AcceptFinding and
 * SubmitFurtherReview: the appeal row, SLA-APPEAL started in the same transaction (STD-7), conflict exclusions,
 * Standing event, status and `standing.appeal.submitted`. Runs inside `ctx.asWriter('standing')`.
 */
import { StandingAppealSubmitted } from '@pantheons/contracts/standing';
import { ok, type CommandContext, type DbTransaction, type Result } from '@pantheons/kernel';
import { CONTRACTING_ENTITY_CALENDAR } from '../infra/case-kernel';
import { calendarId, computeExclusions, insertAppeal, recomputeStatus, appendStandingEvent, startAppealClock } from '../infra/case-repo';
import { readNumberWithVersion } from '../infra/parameters';
import { apl, appealRoute, dcr, outcomeRoute, subjectKey } from './shared';

export interface NewAppeal {
  readonly id: string;
  readonly ref: string;
  readonly practitionerId: string;
  readonly subjectType: string;
  readonly subjectId: string;
  readonly accountReviewId: string | null;
  readonly originalDrId: string;
  readonly reviewLevel: 1 | 2;
  readonly parentAppealId: string | null;
  readonly origin: 'practitioner_request' | 'default_review';
  readonly statementSha256: string | null;
  readonly hasNewEvidence: boolean;
  readonly isLate: boolean;
  readonly lateReasonSha256: string | null;
  readonly wantsCall: boolean;
  readonly fieldId: string | null;
  readonly requiresFieldQualification: boolean;
  /** Users excluded from deciding it from facts known at opening (`is_subject`, `decided_earlier_level`). */
  readonly exclusionFacts: readonly { userId: string; rule: string; sourceRefType?: string; sourceRefId?: string }[];
}

export interface CreatedAppeal {
  readonly appealId: string;
  readonly ref: string;
  readonly decisionDueAt: string;
  readonly slaClockId: string;
}

/** Reads `C4.appeal_sla_business_days` before the writer block (fails closed, 00 §12.3). */
export async function appealSla(ctx: CommandContext): Promise<Result<{ value: number; ref: string; calendarId: string }>> {
  const target = await readNumberWithVersion(ctx, 'C4.appeal_sla_business_days');
  if (!target.ok) return target;
  const cal = await calendarId(ctx.tx, CONTRACTING_ENTITY_CALENDAR);
  if (!cal) return { ok: false, error: { code: 'PLATFORM.CALENDAR_INCOMPLETE', category: 'precondition', messageKey: 'errors.PLATFORM.CALENDAR_INCOMPLETE', refCode: 'ERR-000000' } };
  return ok({ ...target.value, calendarId: cal });
}

export async function createAppeal(ctx: CommandContext, w: DbTransaction, a: NewAppeal, sla: { value: number; ref: string; calendarId: string }): Promise<Result<CreatedAppeal>> {
  const clockRow = await startAppealClock(w, {
    appealId: a.id, practitionerId: a.practitionerId, target: sla.value, parameterRef: sla.ref, calendarId: sla.calendarId,
    actorKind: ctx.actor.kind === 'anonymous' ? 'system' : ctx.actor.kind, actorId: ctx.actor.userId, correlationId: ctx.actor.correlationId,
  });
  await insertAppeal(w, {
    id: a.id, ref: a.ref, practitionerId: a.practitionerId, subjectType: a.subjectType, subjectId: a.subjectId, accountReviewId: a.accountReviewId,
    originalDrId: a.originalDrId, reviewLevel: a.reviewLevel, parentAppealId: a.parentAppealId, origin: a.origin, statementSha256: a.statementSha256,
    hasNewEvidence: a.hasNewEvidence, isLate: a.isLate, lateReasonSha256: a.lateReasonSha256, wantsCall: a.wantsCall, fieldId: a.fieldId,
    requiresFieldQualification: a.requiresFieldQualification, slaClockId: clockRow.id, decisionDueAt: clockRow.due_at,
  });
  await computeExclusions(w, 'appeal', a.id, a.exclusionFacts, 'standing.submit_appeal');
  await appendStandingEvent(w, {
    practitionerId: a.practitionerId, eventType: 'appeal_submitted', subjectType: 'appeal', subjectId: a.id, drId: null,
    linkRoute: a.reviewLevel === 2 ? outcomeRoute(subjectKey(a)) : appealRoute(subjectKey(a)),
    facts: { origin: a.origin, review_level: a.reviewLevel, decision_due_at: clockRow.due_at },
  });
  await recomputeStatus(w, a.practitionerId);
  const emitted = await ctx.emit(StandingAppealSubmitted, {
    appeal_id: apl(a.id), ref: a.ref, subject: { type: a.subjectType, id: a.subjectId }, origin: a.origin, review_level: a.reviewLevel,
    decision_due_at: clockRow.due_at, original_dr_id: dcr(a.originalDrId),
  }, { aggregateId: a.id, subjectPractitionerId: a.practitionerId });
  if (!emitted.ok) return emitted;
  return ok({ appealId: apl(a.id), ref: a.ref, decisionDueAt: clockRow.due_at, slaClockId: clockRow.id });
}
