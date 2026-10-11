/**
 * vetting.SetJurisdictionEligibility (12 §5.1, §3.7, §4.9; M-13, S-11). A legal approver inserts a new current
 * version for a country or region and supersedes the previous one in the same transaction (VET-16). DR
 * `ELIGIBILITY/set`; emits `vetting.jurisdiction.eligibility_changed` (14 notifies waitlists; 12 re-evaluates open
 * applications).
 */
import { defineCommand, ok, toUuid } from '@pantheons/kernel';
import { VettingJurisdictionEligibilityChanged } from '@pantheons/contracts/vetting';
import { z } from 'zod';
import { checkEligibilityInput, ELIGIBILITY_VALUES, REASON_CATEGORIES } from '../domain/eligibility';
import { insertEligibility, lockCurrentEligibility, maxEligibilityVersion, newId, supersedeEligibility } from '../infra/other-repos';
import { errorsOf, isStaffWith, staffCan, vfail } from './support';

export const SetJurisdictionEligibility = defineCommand({
  name: 'vetting.SetJurisdictionEligibility',
  input: z.object({
    countryCode: z.string().regex(/^[A-Z]{2}$/),
    regionCode: z.string().regex(/^[A-Z]{2}-[A-Z0-9]{1,3}$/).nullable().default(null),
    eligibility: z.enum(ELIGIBILITY_VALUES),
    reasonCategory: z.enum(REASON_CATEGORIES).nullable().default(null),
    expectedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
    publicNoteKey: z.string().regex(/^[A-Za-z0-9_.-]{1,120}$/).nullable().default(null),
    waitlistAllowed: z.boolean(),
    contractingEntityRef: z.string().max(100).nullable().default(null),
    reasonCode: z.string().regex(/^ELIGIBILITY\/[a-z0-9_]+$/),
    reasoning: z.string().trim().min(1).max(2000),
  }),
  output: z.object({ eligibilityId: z.uuid(), versionNo: z.number().int(), decisionRecordRef: z.string() }),
  consequential: true,
  reasonFamily: 'ELIGIBILITY',
  errors: errorsOf('eligibilityReasonRequired', 'invalidState'),
  authorize: (actor) => isStaffWith(actor, ['legal_approver']),
  handler: async (ctx, input) => {
    if (!(await staffCan(ctx, 'eligibility:configure', null))) return vfail('invalidState', { reason: 'not_permitted' });
    const refusal = checkEligibilityInput(input);
    if (refusal === 'reason_required') return vfail('eligibilityReasonRequired');
    if (refusal !== null) return vfail('invalidState', { reason: 'invalid_input' });
    // A Decision Record's `subject_id` is a uuid (18 §2.2, `standing.record_decision`), so the subject is the
    // eligibility VERSION this command is about to write, not the jurisdiction's code. `GB` was passed here
    // before, and `toUuid` threw `TypeError: Not a typed ID: GB` out of the kernel conversion — so this command
    // could never list a single country, which is why `vetting.jurisdiction_eligibility` was empty on every
    // database and `labs.DefineEngagement` refused every engagement with `COUNTRY_NOT_ELIGIBLE`. The id is
    // minted first so the row the DR names is the row that gets written; the country and region are in `facts`.
    const eligibilityId = await newId(ctx.tx);
    const dr = await ctx.recordDecision({
      action: 'ELIGIBILITY/set',
      reasonCode: input.reasonCode,
      reasoning: input.reasoning,
      subject: { type: 'jurisdiction', id: eligibilityId },
      commitments: ['C7'],
      facts: { country_code: input.countryCode, region_code: input.regionCode, eligibility: input.eligibility, reason_category: input.reasonCategory },
    });
    if (!dr.ok) return dr;
    return ctx.asWriter('vetting', async (w) => {
      const previous = await lockCurrentEligibility(w, input.countryCode, input.regionCode);
      const versionNo = (await maxEligibilityVersion(w, input.countryCode, input.regionCode)) + 1;
      if (previous) await supersedeEligibility(w, previous.id);
      await insertEligibility(w, { ...input, id: eligibilityId, versionNo, setBy: ctx.actor.userId as string, effectiveAt: ctx.now, decisionRecordId: toUuid(dr.value.decisionRecordId) });
      const emitted = await ctx.emit(
        VettingJurisdictionEligibilityChanged,
        { country_code: input.countryCode, ...(input.regionCode ? { region_code: input.regionCode } : {}), eligibility: input.eligibility, previous_eligibility: previous?.eligibility ?? null, waitlist_allowed: input.waitlistAllowed, version_no: versionNo },
        { aggregateId: eligibilityId },
      );
      if (!emitted.ok) return emitted;
      return ok({ eligibilityId, versionNo, decisionRecordRef: dr.value.ref });
    });
  },
});
