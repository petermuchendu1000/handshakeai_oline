/** vetting.ReturnVettingDecision (12 §5.1, §3.4): the second reviewer sends the draft back with a comment (audited). */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { getDraft, updateDraft } from '../infra/decisions-repo';
import { errorsOf, isStaffWith, vfail } from './support';

export const ReturnVettingDecision = defineCommand({
  name: 'vetting.ReturnVettingDecision',
  input: z.object({ draftId: z.uuid(), comment: z.string().trim().max(2000), lockVersion: z.number().int() }),
  output: z.object({ draftId: z.uuid(), status: z.literal('drafting') }),
  consequential: false,
  errors: errorsOf('commentRequired', 'invalidState', 'notFound', 'samePersonCannotApprove'),
  authorize: (actor) => isStaffWith(actor, ['vetting_reviewer', 'ts_lead']),
  handler: async (ctx, input) => {
    if (input.comment.length === 0) return vfail('commentRequired');
    const draft = await getDraft(ctx.tx, input.draftId, true);
    if (!draft) return vfail('notFound');
    if (draft.status !== 'awaiting_second_review') return vfail('invalidState', { status: draft.status });
    if (draft.preparedBy === ctx.actor.userId) return vfail('samePersonCannotApprove');
    return ctx.asWriter('vetting', async (w) => {
      const moved = await updateDraft(w, draft.id, { status: 'drafting' }, input.lockVersion);
      if (!moved) return vfail('invalidState', { reason: 'lock_version' });
      await ctx.recordAudit({ action: 'edit', objectType: 'vetting_decision_draft', objectId: draft.id, details: { to: 'drafting', returned: true, comment_chars: input.comment.length } });
      void w;
      return ok({ draftId: draft.id, status: 'drafting' as const });
    });
  },
});
