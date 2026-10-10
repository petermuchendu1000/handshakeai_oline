/**
 * staffing.AmendEndingNotice (14 §3.13; A-10, E-40; C2, I-11). Only a later end date with an amount never lower:
 * the promised amount is a floor even when a later date shortens the shortfall (R-102). A reduction is possible only
 * by withdrawal with the practitioner's agreement (R-060). DR `ENG-END/amend`; the extended clock follows.
 */
import { defineCommand, fail, formatTypedId, ok } from '@pantheons/kernel';
import { StaffingPlacementEndingNoticeAmended } from '@pantheons/contracts/staffing';
import { z } from 'zod';
import { staff } from '../domain/authz';
import { amendmentWorsens } from '../domain/endings';
import { STAFFING_ERRORS } from '../domain/errors';
import { sha256Text, sql } from '../infra/db';
import { amendmentsOf, findNotice, insertAmendment } from '../infra/endings-repo';
import { findPlacement } from '../infra/placements-repo';
import { staffCan } from '../infra/scope';
import { windDownFor } from './_endings';
import { decide } from './_shared';

export const AmendEndingNotice = defineCommand({
  name: 'staffing.AmendEndingNotice',
  input: z.object({ endingNoticeId: z.uuid(), newEndOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), reasoning: z.string().trim().min(20).max(4000), practitionerAgreementDrId: z.uuid().nullable().default(null) }),
  output: z.object({ amendmentNo: z.number().int(), endOn: z.string(), windDownMinor: z.string() }),
  consequential: true,
  reasonFamily: 'ENG-END',
  commitments: ['C2'],
  errors: [STAFFING_ERRORS.amendmentWorsensTerms.code, STAFFING_ERRORS.windDownUnavailable.code],
  authorize: staff('delivery_lead'),
  handler: async (ctx, input) => {
    const n = await findNotice(ctx.tx, input.endingNoticeId);
    if (!n) return fail(STAFFING_ERRORS.notFound);
    if (!(await staffCan(ctx.tx, 'endings:write', n.labOrgId))) return fail(STAFFING_ERRORS.forbidden);
    if (n.status !== 'issued' || n.issuedOn === null) return fail(STAFFING_ERRORS.invalidTransition);
    // The notice's issue date, which an amendment never changes: 17 dates wind-down pay from it (C2).
    const noticeOn: string = n.issuedOn;
    const placement = await findPlacement(ctx.tx, n.placementId);
    if (!placement) return fail(STAFFING_ERRORS.notFound);
    const wd = await windDownFor(ctx, placement.id, n.issuedOn, input.newEndOn, n.lostWeeklySeconds ?? undefined);
    if (!wd.ok) return wd;
    const newMinor = BigInt(wd.value.amountMinor) > BigInt(n.windDownMinor) ? wd.value.amountMinor : n.windDownMinor;
    if (amendmentWorsens(n.endOn, input.newEndOn, BigInt(n.windDownMinor), BigInt(newMinor))) return fail(STAFFING_ERRORS.amendmentWorsensTerms);
    if (input.newEndOn === n.endOn && newMinor === n.windDownMinor) return fail({ ...STAFFING_ERRORS.validation, details: { reason: 'no_change' } });
    const no = (await amendmentsOf(ctx.tx, n.id)).length + 1;
    const dr = await decide(ctx, {
      action: 'ENG-END/amend', reasonCode: n.reasonCode, reasoning: input.reasoning, subject: { type: 'ending_notice', id: n.id }, subjectPractitionerId: n.practitionerId, labOrgId: n.labOrgId,
      commitments: ['C2'], facts: { old_end_on: n.endOn, new_end_on: input.newEndOn, old_wind_down_minor: n.windDownMinor, new_wind_down_minor: newMinor, practitioner_agreement_dr_id: input.practitionerAgreementDrId },
    });
    if (!dr.ok) return dr;
    return ctx.asWriter('staffing', async (w) => {
      await insertAmendment(w, { labOrgId: n.labOrgId, noticeId: n.id, amendmentNo: no, oldEndOn: n.endOn, newEndOn: input.newEndOn, oldMinor: n.windDownMinor, newMinor, reasonSha256: await sha256Text(w, input.reasoning), drId: dr.value });
      if (n.slaClockId && input.newEndOn > n.endOn) {
        await sql(w)`select platform.extend_clock(${n.slaClockId}, ${`${input.newEndOn}T23:59:59Z`}::timestamptz, 'notice_extended', ${dr.value}, 'system', null, ${ctx.actor.correlationId})`;
      }
      await ctx.recordAudit({ action: 'edit', objectType: 'ending_notice', objectId: n.id, objectRef: n.ref, labOrgId: n.labOrgId, decisionRecordId: dr.value, details: { amendment_no: no } });
      const e = await ctx.emit(
        StaffingPlacementEndingNoticeAmended,
        { ending_notice_id: formatTypedId('enn', n.id), placement_id: formatTypedId('plc', n.placementId), notice_on: noticeOn, old_end_on: n.endOn, new_end_on: input.newEndOn, old_wind_down: { amount_minor: n.windDownMinor, currency: n.currency }, new_wind_down: { amount_minor: newMinor, currency: n.currency }, practitioner_agreement_dr_id: input.practitionerAgreementDrId },
        { aggregateId: n.id, tenantId: n.labOrgId, subjectPractitionerId: n.practitionerId },
      );
      return e.ok ? ok({ amendmentNo: no, endOn: input.newEndOn, windDownMinor: newMinor }) : e;
    });
  },
});
