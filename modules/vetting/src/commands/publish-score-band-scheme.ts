/**
 * vetting.PublishScoreBandScheme (12 §5.1, §3.5; D-61). A data owner publishes a draft scheme with a qa_lead approver
 * (two people). ≥ 2 bands, unique codes and ranks. DR `QUAL-DEF/band_scheme`; never changes issued results.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { validateBandScheme } from '../domain/qualification';
import { getBandScheme, publishBandScheme } from '../infra/qualifications-repo';
import { errorsOf, isStaffWith, vfail, lockBandScheme } from './support';

export const PublishScoreBandScheme = defineCommand({
  name: 'vetting.PublishScoreBandScheme',
  input: z.object({ schemeId: z.uuid(), approvedBy: z.uuid(), reasonCode: z.string().regex(/^QUAL-DEF\/[a-z0-9_]+$/), reasoning: z.string().trim().min(1).max(2000) }),
  output: z.object({ schemeId: z.uuid(), decisionRecordRef: z.string() }),
  consequential: true,
  reasonFamily: 'QUAL-DEF',
  errors: errorsOf('bandSchemeInvalid', 'samePersonCannotApprove', 'notFound', 'invalidState'),
  authorize: (actor) => isStaffWith(actor, ['data_owner']),
  handler: async (ctx, input) => {
    const scheme = await lockBandScheme(ctx, input.schemeId);
    if (!scheme) return vfail('notFound');
    if (scheme.status !== 'draft') return vfail('invalidState', { status: scheme.status });
    if (input.approvedBy === ctx.actor.userId) return vfail('samePersonCannotApprove');
    const invalid = validateBandScheme(scheme.bands);
    if (invalid !== null) return vfail('bandSchemeInvalid', { reason: invalid });
    const dr = await ctx.recordDecision({ action: 'QUAL-DEF/band_scheme', reasonCode: input.reasonCode, reasoning: input.reasoning, subject: { type: 'score_band_scheme', id: scheme.id }, secondApproverUserId: input.approvedBy, commitments: ['C8'] });
    if (!dr.ok) return dr;
    await ctx.asWriter('vetting', (w) => publishBandScheme(w, scheme.id, ctx.actor.userId as string, input.approvedBy, dr.value.decisionRecordId));
    return ok({ schemeId: scheme.id, decisionRecordRef: dr.value.ref });
  },
});
