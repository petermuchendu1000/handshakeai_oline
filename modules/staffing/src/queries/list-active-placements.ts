/** staffing.ListActivePlacements (14 §5.2, R-070) and its former name ListLivePlacements: live placements by engagement or practitioner. */
import { defineQuery, ok, type QueryContext } from '@pantheons/kernel';
import { ListActivePlacements, ListLivePlacements } from '@pantheons/contracts/staffing';
import { either, isSystemActor, staff } from '../domain/authz';
import { placementsWhere } from '../infra/placements-repo';

async function list(ctx: QueryContext, input: { engagementId?: string | undefined; practitionerId?: string | undefined }) {
  const rows = await placementsWhere(ctx.tx, { ...(input.engagementId ? { engagementId: input.engagementId } : {}), ...(input.practitionerId ? { practitionerId: input.practitionerId } : {}), statuses: ['onboarding', 'active', 'ending'] });
  return ok({ placements: rows.map((p) => ({ placementId: p.id, practitionerId: p.practitionerId, engagementId: p.engagementId, projectId: p.projectId, status: p.status as 'onboarding' | 'active' | 'ending', startOn: p.startOn, readyAt: p.readyAt })) });
}

const who = either(isSystemActor, staff('delivery_lead', 'supply_ops', 'finance_preparer', 'finance_approver'));
export const listActivePlacements = defineQuery(ListActivePlacements, { authorize: who, handler: list });
export const listLivePlacements = defineQuery(ListLivePlacements, { authorize: who, handler: list });
