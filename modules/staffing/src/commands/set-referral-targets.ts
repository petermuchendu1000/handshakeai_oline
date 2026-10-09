/**
 * staffing.SetReferralTargetStatus (v1, 14 §3.14; C7): links pause while their target has no work (intake not open,
 * engagement closed) and reactivate when it reopens (the trigger refuses an active link into a closed panel).
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isSystemActor } from '../domain/authz';
import { codesForTarget, setCodeStatus } from '../infra/referrals-repo';

export const SetReferralTargetStatus = defineCommand({
  name: 'staffing.SetReferralTargetStatus',
  input: z.object({ panelId: z.uuid().optional(), engagementId: z.uuid().optional(), hasWork: z.boolean() }),
  output: z.object({ changed: z.number().int() }),
  consequential: false,
  authorize: isSystemActor,
  handler: async (ctx, input) =>
    ctx.asWriter('staffing', async (w) => {
      let changed = 0;
      for (const c of await codesForTarget(w, { ...(input.panelId ? { panelId: input.panelId } : {}), ...(input.engagementId ? { engagementId: input.engagementId } : {}) })) {
        if (await setCodeStatus(w, c.id, input.hasWork ? ['paused'] : ['active'], input.hasWork ? 'active' : 'paused')) changed += 1;
      }
      return ok({ changed });
    }),
});
