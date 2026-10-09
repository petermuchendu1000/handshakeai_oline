/** vetting.DiscardVettingDecisionDraft (12 §5.1, §3.4): a draft in `drafting` is discarded (audited). */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { getDraft, updateDraft } from '../infra/decisions-repo';
import { errorsOf, isStaffWith, vfail } from './support';

export const DiscardVettingDecisionDraft = defineCommand({
  name: 'vetting.DiscardVettingDecisionDraft',
  input: z.object({ draftId: z.uuid(), lockVersion: z.number().int().optional() }),
  output: z.object({ draftId: z.uuid(), status: z.literal('discarded') }),
  consequential: false,
  errors: errorsOf('invalidState', 'notFound'),
  authorize: (actor) => isStaffWith(actor, ['vetting_reviewer', 'ts_lead']),
  handler: async (ctx, input) => {
    const draft = await getDraft(ctx.tx, input.draftId, true);
    if (!draft) return vfail('notFound');
    if (draft.status !== 'drafting') return vfail('invalidState', { status: draft.status });
    return ctx.asWriter('vetting', async (w) => {
      const moved = await updateDraft(w, draft.id, { status: 'discarded' }, input.lockVersion);
      if (!moved) return vfail('invalidState', { reason: 'lock_version' });
      await ctx.recordAudit({ action: 'edit', objectType: 'vetting_decision_draft', objectId: draft.id, details: { to: 'discarded' } });
      return ok({ draftId: draft.id, status: 'discarded' as const });
    });
  },
});
