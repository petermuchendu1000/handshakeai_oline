/**
 * `labs.WithdrawEngagementNotice` (13 §5.1.5, §3.15): before `effective_at`, with a reason; not a Standard release
 * notice (withdraw the release). A notice that carried a DR is withdrawn under `ENG-TERMS/withdraw_notice` reversing it.
 */
import { defineCommand, ok, toUuid } from '@pantheons/kernel';
import { z } from 'zod';
import { labsCodes, labsFail } from '../domain/errors';
import { getEngagement, getNotice } from '../infra/engagements-repo';
import { guarded } from '../infra/sql';
import { dbNow } from '../infra/standards-repo';
import { isStaffWith, staffCan } from './_shared';
import { withdrawInternalNotice } from './_notices';

export const WithdrawEngagementNotice = defineCommand({
  name: 'labs.WithdrawEngagementNotice',
  input: z.object({ engagementNoticeId: z.uuid(), reason: z.string().trim().min(10).max(2000), reasoning: z.string().trim().min(10).max(4000).nullable().default(null) }),
  output: z.object({ engagementNoticeId: z.uuid() }),
  consequential: false,
  errors: labsCodes('NOTICE_ALREADY_EFFECTIVE', 'INVALID_TRANSITION'),
  authorize: (actor) => isStaffWith(actor, ['delivery_lead']),
  handler: async (ctx, input) => {
    const n = await getNotice(ctx.tx, input.engagementNoticeId);
    if (!n) return labsFail('NOT_FOUND');
    if (!(await staffCan(ctx.tx, 'engagements:write', n.labOrgId))) return labsFail('FORBIDDEN');
    if (n.noticeType === 'standard_release') return labsFail('INVALID_TRANSITION', { use: 'WithdrawStandardRelease' });
    if (n.status !== 'issued') return labsFail('INVALID_TRANSITION', { status: n.status });
    if (Date.parse(await dbNow(ctx.tx)) >= Date.parse(n.effectiveAt)) return labsFail('NOTICE_ALREADY_EFFECTIVE');
    if (n.decisionRecordId !== null && input.reasoning === null) return labsFail('INVALID_TRANSITION', { missing: 'reasoning' });
    const e = await getEngagement(ctx.tx, n.engagementId);
    return ctx.asWriter('labs', async (w) => {
      let decisionRecordId: string | null = null;
      if (n.decisionRecordId !== null) {
        const dr = await ctx.recordDecision({ action: 'ENG-TERMS/withdraw_notice', reasonCode: 'ENG-TERMS/withdraw_notice', reasoning: input.reasoning as string, subject: { type: 'engagement_notice', id: n.id }, labOrgId: n.labOrgId, reversesDrId: n.decisionRecordId, commitments: ['C2'] });
        if (!dr.ok) return dr;
        decisionRecordId = toUuid(dr.value.decisionRecordId);
      }
      const r = await guarded(w, async () => withdrawInternalNotice(ctx, w, { noticeId: n.id, engagementId: n.engagementId, labOrgId: n.labOrgId, reason: input.reason, decisionRecordId }));
      if (!r.ok) return r;
      if (!r.value.ok) return r.value;
      if (!r.value.value) return labsFail('INVALID_TRANSITION');
      await ctx.recordAudit({ action: 'edit', objectType: 'engagement_notice', objectId: n.id, labOrgId: n.labOrgId, projectId: e?.projectId ?? null, decisionRecordId, clientVisibility: 'visible', details: { withdrawn: true } });
      return ok({ engagementNoticeId: n.id });
    });
  },
});
