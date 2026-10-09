/**
 * staffing.WithdrawEndingNotice (14 §3.13; A-10, E-40; R-060). Only with the practitioner's recorded agreement; the
 * placement returns to `active`, the SLA-NOTICE clock stops (`withdrawn`), DR `ENG-END/withdraw`, and the event
 * carries the agreement DR so 17 may supersede the unpaid wind-down line.
 */
import { defineCommand, fail, formatTypedId, ok } from '@pantheons/kernel';
import { StaffingPlacementEndingNoticeWithdrawn } from '@pantheons/contracts/staffing';
import { z } from 'zod';
import { staff } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { agreementOf, findNotice, setNoticeStatus, stopClock } from '../infra/endings-repo';
import { setPlacementStatus } from '../infra/placements-repo';
import { staffCan } from '../infra/scope';
import { decide } from './_shared';

export const WithdrawEndingNotice = defineCommand({
  name: 'staffing.WithdrawEndingNotice',
  input: z.object({ endingNoticeId: z.uuid(), reasoning: z.string().trim().min(20).max(4000) }),
  output: z.object({ withdrawn: z.boolean() }),
  consequential: true,
  reasonFamily: 'ENG-END',
  commitments: ['C2'],
  errors: [STAFFING_ERRORS.practitionerAgreementRequired.code],
  authorize: staff('delivery_lead'),
  handler: async (ctx, input) => {
    const n = await findNotice(ctx.tx, input.endingNoticeId);
    if (!n) return fail(STAFFING_ERRORS.notFound);
    if (!(await staffCan(ctx.tx, 'endings:write', n.labOrgId))) return fail(STAFFING_ERRORS.forbidden);
    if (n.status !== 'issued') return fail(STAFFING_ERRORS.invalidTransition);
    const agreement = await agreementOf(ctx.tx, n.id);
    if (agreement === null) return fail(STAFFING_ERRORS.practitionerAgreementRequired);
    const dr = await decide(ctx, {
      action: 'ENG-END/withdraw', reasonCode: n.reasonCode, reasoning: input.reasoning, subject: { type: 'ending_notice', id: n.id }, subjectPractitionerId: n.practitionerId,
      labOrgId: n.labOrgId, commitments: ['C2'], authorisedByDrId: agreement,
    });
    if (!dr.ok) return dr;
    return ctx.asWriter('staffing', async (w) => {
      if (!(await setNoticeStatus(w, n.id, ['issued'], 'withdrawn'))) return fail(STAFFING_ERRORS.invalidTransition);
      if (n.kind !== 'hours_reduction') await setPlacementStatus(w, n.placementId, ['ending'], 'active', { activeEndingNoticeId: null });
      if (n.slaClockId) await stopClock(w, n.slaClockId, 'withdrawn', ctx.actor.correlationId);
      await ctx.recordAudit({ action: 'edit', objectType: 'ending_notice', objectId: n.id, objectRef: n.ref, labOrgId: n.labOrgId, decisionRecordId: dr.value, details: { status: 'withdrawn' } });
      const e = await ctx.emit(
        StaffingPlacementEndingNoticeWithdrawn,
        { ending_notice_id: formatTypedId('enn', n.id), placement_id: formatTypedId('plc', n.placementId), decision_record_id: dr.value, practitioner_agreement_dr_id: agreement },
        { aggregateId: n.id, tenantId: n.labOrgId, subjectPractitionerId: n.practitionerId, decisionRecordId: dr.value },
      );
      return e.ok ? ok({ withdrawn: true }) : e;
    });
  },
});
