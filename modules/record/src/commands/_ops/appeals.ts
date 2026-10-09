/** Validation of an authorising 18 appeal decision (19 §3.11, §4.10 item 3; X13). */
import { fail, ok, type CommandContext, type Result } from '@pantheons/kernel';
import { RECORD_ERRORS } from '../../domain/errors';
import { StandingGetDecisionRecord } from '../../infra/upstream';

/** The DR must be a published `REVIEW/decide_appeal` about this practitioner, read through `standing.GetDecisionRecord`. */
export async function validateAppealDecision(ctx: CommandContext, drId: string, practitionerId: string): Promise<Result<void>> {
  const dr = await ctx.query(StandingGetDecisionRecord, ctx.tx, { decisionRecordId: drId });
  if (!dr.ok) return fail({ ...RECORD_ERRORS.authorisingDrInvalid, details: { cause: dr.error.code } });
  if (dr.value.action !== 'REVIEW/decide_appeal' || !dr.value.isPublished || dr.value.subjectPractitionerId !== practitionerId) {
    return fail({ ...RECORD_ERRORS.authorisingDrInvalid, details: { action: dr.value.action, published: dr.value.isPublished } });
  }
  return ok(undefined);
}
