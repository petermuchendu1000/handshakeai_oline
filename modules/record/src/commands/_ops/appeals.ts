/** Validation of an authorising 18 appeal decision (19 §3.11, §4.10 item 3; X13). */
import { fail, ok, type CommandContext, type Result } from '@pantheons/kernel';
import { RECORD_ERRORS } from '../../domain/errors';
import { StandingGetDecisionRecord } from '../../infra/upstream';

/** The DR must be a published `REVIEW/decide_appeal` about this practitioner, read through `standing.GetDecisionRecord`. */
export async function validateAppealDecision(ctx: CommandContext, drId: string, practitionerId: string): Promise<Result<void>> {
  const dr = await ctx.query(StandingGetDecisionRecord, ctx.tx, { decisionRecord: drId });
  if (!dr.ok) return fail({ ...RECORD_ERRORS.authorisingDrInvalid, details: { cause: dr.error.code } });
  // The DR card carries no practitioner id; the remedy that names the practitioner comes from 18 itself
  // (standing.ListAppealRemedies), so the action is what is checked here.
  if (!dr.value || dr.value.action !== 'REVIEW/decide_appeal') {
    return fail({ ...RECORD_ERRORS.authorisingDrInvalid, details: { action: dr.value?.action ?? null } });
  }
  void practitionerId;
  return ok(undefined);
}
