/**
 * `labs.ApproveStandardVersion` (13 §5.1.4, §4.6 item 4; D-44): an approval bound to the exact content hash. Lab side
 * `standards:approve` (lab admin, researcher); platform side the QA lead (MVP); Legal for `safety_urgent`.
 * `changes_requested` returns the version to `draft` (prior approvals become stale with the hash). When lab and
 * platform sides have approved the current hash: `labs.standard_version.approved`.
 */
import { LabsStandardVersionApproved } from '@pantheons/contracts/labs';
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { labsCodes, labsFail } from '../domain/errors';
import { bothSidesApproved } from '../domain/standards';
import { guarded } from '../infra/sql';
import { getStandard, getStandardVersion, insertApproval, listApprovals, returnVersionToDraft } from '../infra/standards-repo';
import { isLabMember, isStaffWith, labCan, staffCan, tid, userOf } from './_shared';

export const ApproveStandardVersion = defineCommand({
  name: 'labs.ApproveStandardVersion',
  input: z.object({ standardVersionId: z.uuid(), decision: z.enum(['approved', 'changes_requested']), contentSha256: z.string().regex(/^[0-9a-f]{64}$/) }),
  output: z.object({ standardVersionId: z.uuid(), side: z.enum(['lab', 'platform', 'legal']), bothSidesApproved: z.boolean(), status: z.enum(['in_review', 'draft']) }),
  consequential: false,
  errors: labsCodes('APPROVAL_HASH_STALE', 'SAME_PERSON_APPROVAL', 'INVALID_TRANSITION'),
  authorize: (actor) => isLabMember(actor) || isStaffWith(actor, ['qa_lead', 'legal_approver']),
  handler: async (ctx, input) => {
    const version = await getStandardVersion(ctx.tx, input.standardVersionId);
    if (!version) return labsFail('NOT_FOUND');
    const standard = await getStandard(ctx.tx, version.standardId);
    if (!standard) return labsFail('NOT_FOUND');
    let side: 'lab' | 'platform' | 'legal';
    let role: string;
    if (ctx.actor.kind === 'lab_member') {
      if (ctx.actor.labOrgId !== standard.labOrgId) return labsFail('NOT_FOUND');
      if (!(await labCan(ctx.tx, standard.labOrgId, 'standards:approve', standard.projectId))) return labsFail('FORBIDDEN');
      side = 'lab';
      role = (await labCan(ctx.tx, standard.labOrgId, 'org:configure')) ? 'lab_admin' : 'lab_researcher';
    } else {
      if (!(await staffCan(ctx.tx, 'standards:approve', standard.labOrgId))) return labsFail('FORBIDDEN');
      const isQa = (ctx.actor.staffRoles ?? []).includes('qa_lead');
      side = isQa ? 'platform' : 'legal';
      role = isQa ? 'qa_lead' : 'legal_approver';
    }
    if (version.status !== 'in_review') return labsFail('INVALID_TRANSITION', { status: version.status });
    if (version.contentSha256 !== input.contentSha256) return labsFail('APPROVAL_HASH_STALE');
    const approvals = await listApprovals(ctx.tx, version.id);
    // One person cannot approve for two sides (D-44: one lab and one platform approver, different people).
    if (approvals.some((a) => a.approverUserId === ctx.actor.userId && a.approverSide !== side && a.contentSha256 === version.contentSha256 && a.decision === 'approved')) return labsFail('SAME_PERSON_APPROVAL');
    return ctx.asWriter('labs', async (w) => {
      const inserted = await guarded(w, async () => insertApproval(w, { labOrgId: standard.labOrgId, versionId: version.id, approverUserId: userOf(ctx.actor), approverSide: side, approverRole: role, decision: input.decision, contentSha256: input.contentSha256, recordedBy: ctx.actor.userId }));
      if (!inserted.ok) return inserted;
      await ctx.recordAudit({ action: 'edit', objectType: 'standard_version', objectId: version.id, labOrgId: standard.labOrgId, projectId: standard.projectId, clientVisibility: 'visible', details: { approval: input.decision, side } });
      if (input.decision === 'changes_requested') {
        if (!(await returnVersionToDraft(w, version.id))) return labsFail('INVALID_TRANSITION');
        return ok({ standardVersionId: version.id, side, bothSidesApproved: false, status: 'draft' as const });
      }
      const all = await listApprovals(w, version.id);
      const before = bothSidesApproved(approvals, version.contentSha256);
      const after = bothSidesApproved(all, version.contentSha256);
      if (after && !before) {
        const emitted = await ctx.emit(LabsStandardVersionApproved, { standard_version_id: tid('std', version.id), content_sha256: input.contentSha256 }, { aggregateId: version.id, tenantId: standard.labOrgId });
        if (!emitted.ok) return emitted;
      }
      return ok({ standardVersionId: version.id, side, bothSidesApproved: after, status: 'in_review' as const });
    });
  },
});
