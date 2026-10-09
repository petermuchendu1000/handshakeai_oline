/**
 * `standing.expire_appeal_drafts` (18 §7 daily 04:00 UTC): unsent review-request drafts past `expires_at`
 * (`standing.appeal_draft_retention_days` after the last save) are deleted as `app_retention` (ephemeral_draft).
 */
import { PgTransaction } from '@pantheons/db';
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { deleteExpiredDrafts } from '../infra/case-repo';

export const EXPIRE_APPEAL_DRAFTS_JOB = 'standing.expire_appeal_drafts';

export const ExpireAppealDrafts = defineCommand({
  name: 'standing.ExpireAppealDrafts',
  consequential: false,
  input: z.object({}),
  output: z.object({ deleted: z.number().int() }),
  authorize: (actor) => isSystem(actor, EXPIRE_APPEAL_DRAFTS_JOB),
  handler: async (ctx) => {
    if (!(ctx.tx instanceof PgTransaction)) return ok({ deleted: 0 });
    const deleted = await ctx.tx.asRetention((r) => deleteExpiredDrafts(r));
    if (deleted > 0) await ctx.recordAudit({ action: 'retention_execute', objectType: 'appeal_draft', objectId: null, details: { deleted } });
    return ok({ deleted });
  },
});
