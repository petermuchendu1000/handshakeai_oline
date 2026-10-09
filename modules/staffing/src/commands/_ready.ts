/** MarkPlacementReady's rule (14 §3.10): before-first-brief steps satisfied and the start date reached. */
import { formatTypedId, ok, type CommandContext, type Result } from '@pantheons/kernel';
import { StaffingPlacementReady } from '@pantheons/contracts/staffing';
import { isReady } from '../domain/placements';
import { findPlacement, setPlacementStatus, stepsOf } from '../infra/placements-repo';
import { todayIn } from './_shared';

export async function markReadyIfDue(ctx: CommandContext, placementId: string): Promise<Result<{ ready: boolean }>> {
  return ctx.asWriter('staffing', async (w) => {
    const p = await findPlacement(w, placementId, true);
    if (!p || p.status !== 'onboarding') return ok({ ready: false });
    if (!isReady(await stepsOf(w, p.id), p.startOn, todayIn(ctx, p.timeZone))) return ok({ ready: false });
    if (!(await setPlacementStatus(w, p.id, ['onboarding'], 'active', { readyAt: ctx.now }))) return ok({ ready: false });
    const e = await ctx.emit(StaffingPlacementReady, { placement_id: formatTypedId('plc', p.id), ready_at: ctx.now }, { aggregateId: p.id, tenantId: p.labOrgId, subjectPractitionerId: p.practitionerId });
    return e.ok ? ok({ ready: true }) : e;
  });
}
