/**
 * `labs.CloseEngagement` (13 §5.1.5, §3.13; job `labs.close_due_engagements`): intake stops, the listing stays as a
 * read-only closed page (D-70). Closing is not an ending: placements continue (endings are 14's, C2).
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { CLOSE_REASONS } from '../domain/enums';
import { labsCodes, labsFail } from '../domain/errors';
import { engagementsDueToClose, getEngagement } from '../infra/engagements-repo';
import { isStaffWith, isSystemActor, staffCan } from './_shared';
import { closeEngagementInTx } from './_engagement-close';

export const CLOSE_DUE_ENGAGEMENTS_JOB = 'labs.close_due_engagements';

export const CloseEngagement = defineCommand({
  name: 'labs.CloseEngagement',
  input: z.object({ engagementId: z.uuid().nullable().default(null), closeReason: z.enum(CLOSE_REASONS).default('staff_decision'), batchSize: z.number().int().min(1).max(500).default(100) }),
  output: z.object({ closed: z.number().int() }),
  consequential: false,
  errors: labsCodes('INVALID_TRANSITION'),
  authorize: (actor) => isStaffWith(actor, ['delivery_lead']) || isSystemActor(actor, CLOSE_DUE_ENGAGEMENTS_JOB),
  handler: async (ctx, input) => {
    if (ctx.actor.kind === 'system') {
      return ctx.asWriter('labs', async (w) => {
        let closed = 0;
        for (const due of await engagementsDueToClose(w, input.batchSize)) {
          const e = await getEngagement(w, due.id);
          if (!e) continue;
          const r = await closeEngagementInTx(ctx, w, e, 'closes_on_reached');
          if (!r.ok) return r;
          if (r.value) closed += 1;
        }
        return ok({ closed });
      });
    }
    if (input.engagementId === null) return labsFail('NOT_FOUND');
    const e = await getEngagement(ctx.tx, input.engagementId);
    if (!e) return labsFail('NOT_FOUND');
    if (!(await staffCan(ctx.tx, 'engagements:write', e.labOrgId))) return labsFail('FORBIDDEN');
    return ctx.asWriter('labs', async (w) => {
      const r = await closeEngagementInTx(ctx, w, e, input.closeReason);
      if (!r.ok) return r;
      if (!r.value) return labsFail('INVALID_TRANSITION', { status: e.status });
      await ctx.recordAudit({ action: 'edit', objectType: 'engagement', objectId: e.id, labOrgId: e.labOrgId, projectId: e.projectId, clientVisibility: 'visible', details: { closed: input.closeReason } });
      return ok({ closed: 1 });
    });
  },
});
