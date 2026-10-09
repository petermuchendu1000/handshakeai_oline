/**
 * staffing.AgreeToWithdrawEndingNotice (14 §3.13, 35 R-060; E-40 "Keep my engagement"). The practitioner's own
 * agreement, recorded as a DR; without it an issued notice stands and they keep working until the end date.
 */
import { defineCommand, fail, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isPractitioner } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { findNotice, recordAgreement } from '../infra/endings-repo';
import { decide } from './_shared';

export const AgreeToWithdrawEndingNotice = defineCommand({
  name: 'staffing.AgreeToWithdrawEndingNotice',
  input: z.object({ endingNoticeId: z.uuid() }),
  output: z.object({ agreementDrId: z.uuid() }),
  consequential: true,
  reasonFamily: 'ENG-END',
  commitments: ['C2'],
  authorize: isPractitioner,
  handler: async (ctx, input) => {
    const n = await findNotice(ctx.tx, input.endingNoticeId);
    if (!n || n.practitionerId !== ctx.actor.practitionerId) return fail(STAFFING_ERRORS.notFound);
    if (n.status !== 'issued') return fail(STAFFING_ERRORS.invalidTransition);
    const dr = await decide(ctx, {
      action: 'ENG-END/practitioner_agreement', reasonCode: n.reasonCode, reasoning: 'The practitioner agreed to keep the engagement and have this notice withdrawn.',
      subject: { type: 'ending_notice', id: n.id }, subjectPractitionerId: n.practitionerId, labOrgId: n.labOrgId, commitments: ['C2'],
    });
    if (!dr.ok) return dr;
    return ctx.asWriter('staffing', async (w) => {
      if (!(await recordAgreement(w, n.id, dr.value))) return fail(STAFFING_ERRORS.invalidTransition);
      await ctx.recordAudit({ action: 'edit', objectType: 'ending_notice', objectId: n.id, objectRef: n.ref, labOrgId: n.labOrgId, decisionRecordId: dr.value, details: { practitioner_agreed: true } });
      return ok({ agreementDrId: dr.value });
    });
  },
});
