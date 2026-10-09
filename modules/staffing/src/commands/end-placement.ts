/**
 * staffing.EndPlacement (14 §3.10, §4.11; job `staffing.end_placements`): once the notice's end date has passed in
 * the placement's time zone, the placement ends with the notice's kind, the notice becomes effective and SLA-NOTICE
 * stops (`met`). `staffing.placement.ended` → 15 stops briefs, 19 finalises the Record entry, 18 history.
 */
import { defineCommand, fail, formatTypedId, ok } from '@pantheons/kernel';
import { StaffingPlacementEnded } from '@pantheons/contracts/staffing';
import { z } from 'zod';
import { isSystemActor } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { noticesWhere, setNoticeStatus, stopClock } from '../infra/endings-repo';
import { findPlacement, setPlacementStatus } from '../infra/placements-repo';
import { todayIn } from './_shared';

const END_KIND: Readonly<Record<string, string>> = {
  planned_end: 'planned_end', early_end: 'early_end', immediate_stop: 'immediate_stop', practitioner_request: 'practitioner_request', cancel_before_start: 'cancel_before_start',
};

export const EndPlacement = defineCommand({
  name: 'staffing.EndPlacement',
  input: z.object({ placementId: z.uuid() }),
  output: z.object({ ended: z.boolean() }),
  consequential: false,
  authorize: isSystemActor,
  handler: async (ctx, input) => {
    const p = await findPlacement(ctx.tx, input.placementId);
    if (!p) return fail(STAFFING_ERRORS.notFound);
    if (p.status !== 'ending') return ok({ ended: false });
    const notice = (await noticesWhere(ctx.tx, { placementId: p.id, statuses: ['issued'] })).find((n) => n.kind !== 'hours_reduction');
    const today = todayIn(ctx, p.timeZone);
    if (!notice || !(notice.endOn < today)) return ok({ ended: false });
    return ctx.asWriter('staffing', async (w) => {
      await setNoticeStatus(w, notice.id, ['issued'], 'effective');
      if (!(await setPlacementStatus(w, p.id, ['ending'], 'ended', { endedOn: notice.endOn, endKind: END_KIND[notice.kind] ?? 'early_end' }))) return ok({ ended: false });
      if (notice.slaClockId) await stopClock(w, notice.slaClockId, 'met', ctx.actor.correlationId);
      const e = await ctx.emit(
        StaffingPlacementEnded,
        { placement_id: formatTypedId('plc', p.id), ended_on: notice.endOn, end_kind: END_KIND[notice.kind] ?? 'early_end', ending_notice_id: formatTypedId('enn', notice.id) },
        { aggregateId: p.id, tenantId: p.labOrgId, subjectPractitionerId: p.practitionerId },
      );
      return e.ok ? ok({ ended: true }) : e;
    });
  },
});
