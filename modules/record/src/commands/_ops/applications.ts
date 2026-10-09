/** Promotion application operations (19 §3.5): the submitted event (16 starts calibration from it, R-058) and assignment. */
import { RecordPromotionAssigned, RecordPromotionSubmitted } from '@pantheons/contracts/record';
import { fail, ok, type CommandContext, type DbTransaction, type Result } from '@pantheons/kernel';
import { addBusinessDays, dayOf } from '../../domain/calendar';
import { RECORD_ERRORS } from '../../domain/errors';
import type { DeciderRule } from '../../domain/levels';
import { calibrationAttempts, findCriteria, updateApplication, type ApplicationRow } from '../../infra/levels';
import { startPromotionClock } from '../../infra/platform';
import { typed } from '../_support';
import { deciderCandidates } from './levels';

export async function emitSubmitted(ctx: CommandContext, app: ApplicationRow, requiresCalibration: boolean, attemptNo: number): Promise<Result<void>> {
  const r = await ctx.emit(
    RecordPromotionSubmitted,
    {
      application_id: typed.application(app.id),
      practitioner_id: typed.practitioner(app.practitioner_id),
      field_id: typed.field(app.field_id),
      target_level: app.target_level_code,
      requires_calibration: requiresCalibration,
      attempt_no: attemptNo,
    },
    { aggregateId: app.id, subjectPractitionerId: app.practitioner_id },
  );
  return r.ok ? ok(undefined) : r;
}

export async function nextAttemptNo(tx: DbTransaction, applicationId: string): Promise<number> {
  return (await calibrationAttempts(tx, applicationId)) + 1;
}

/**
 * Assigns the decider and starts SLA-PROMOTION on first assignment (19 §3.5, §4.8). No eligible decider or no clock:
 * the application stays where it is (fail closed; qa_lead is alerted by the job). Call outside `asWriter`.
 */
export async function assignDecider(
  ctx: CommandContext,
  app: ApplicationRow,
  options: { deciderUserId?: string; exclude?: readonly string[]; targetDays: number; parameterVersionRef: string },
): Promise<Result<{ deciderUserId: string; kind: 'panel_lead' | 'qa_lead'; decisionDueOn: string }>> {
  const criteria = await findCriteria(ctx.tx, app.criteria_version_id);
  if (!criteria?.decider_rule) return fail(RECORD_ERRORS.notApplicationLevel);
  const candidates = await deciderCandidates(ctx, { id: app.id, practitionerId: app.practitioner_id, fieldId: app.field_id, target: app.target_level_code, rule: criteria.decider_rule as DeciderRule }, options.exclude ?? []);
  if (!candidates.ok) return candidates;
  const chosen = options.deciderUserId ? candidates.value.find((c) => c.userId === options.deciderUserId) : candidates.value[0];
  if (!chosen) return fail(options.deciderUserId ? RECORD_ERRORS.deciderNotFieldQualified : RECORD_ERRORS.noEligibleDecider);
  return ctx.asWriter('record', async (w) => {
    let due = app.decision_due_on;
    let clockId: string | undefined;
    if (!app.sla_clock_id) {
      const clock = await startPromotionClock(w, {
        applicationId: app.id,
        targetDays: options.targetDays,
        parameterVersionRef: options.parameterVersionRef,
        practitionerId: app.practitioner_id,
        actorKind: ctx.actor.kind,
        actorId: ctx.actor.userId,
        correlationId: ctx.actor.correlationId,
      });
      if (!clock) return fail(RECORD_ERRORS.slaClockUnavailable);
      clockId = clock.id;
      due = clock.due_at.slice(0, 10);
    }
    const decisionDueOn = due ?? addBusinessDays(dayOf(ctx.now), options.targetDays);
    const updated = await updateApplication(w, app.id, ['submitted', 'calibration_pending', 'under_review'], {
      status: 'under_review',
      assignedDeciderUserId: chosen.userId,
      ...(clockId ? { slaClockId: clockId } : {}),
      decisionDueOn,
    });
    if (!updated) return fail(RECORD_ERRORS.conflict);
    const emitted = await ctx.emit(
      RecordPromotionAssigned,
      { application_id: typed.application(app.id), decider_kind: chosen.kind, decision_due_on: decisionDueOn },
      { aggregateId: app.id, subjectPractitionerId: app.practitioner_id },
    );
    if (!emitted.ok) return emitted;
    return ok({ deciderUserId: chosen.userId, kind: chosen.kind, decisionDueOn });
  });
}
