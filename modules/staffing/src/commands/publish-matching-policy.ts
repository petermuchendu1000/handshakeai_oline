/**
 * staffing.PublishMatchingPolicy (14 §3.6; A-08, E-16, M-06; I-13). Two people: the `data_owner` publishes, a
 * `supply_ops` approver holding `matching:approve` is named; the public summary content is published (23); only
 * allow-listed gates and tiers. DR `MATCH-POLICY/publish`; later runs carry the new version ID.
 */
import { defineCommand, fail, formatTypedId, ok } from '@pantheons/kernel';
import { StaffingMatchingPolicyPublished } from '@pantheons/contracts/staffing';
import { z } from 'zod';
import { staff } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { validatePolicyShape } from '../domain/matching';
import { approverHolds, callExternal, ContentGetPublishedEntry } from '../infra/external';
import { findPolicy, publishPolicy } from '../infra/policy-repo';
import { staffCan } from '../infra/scope';
import { decide } from './_shared';

export const PublishMatchingPolicy = defineCommand({
  name: 'staffing.PublishMatchingPolicy',
  input: z.object({ policyVersionId: z.uuid(), secondApproverId: z.uuid(), reasoning: z.string().trim().min(1).max(4000) }),
  output: z.object({ policyVersionId: z.uuid(), versionNo: z.number().int() }),
  consequential: true,
  reasonFamily: 'MATCH-POLICY',
  commitments: ['C17', 'C20'],
  errors: [STAFFING_ERRORS.forbiddenFactor.code, STAFFING_ERRORS.secondApproverRequired.code],
  authorize: staff('data_owner'),
  handler: async (ctx, input) => {
    if (!(await staffCan(ctx.tx, 'matching:configure'))) return fail(STAFFING_ERRORS.forbidden);
    if (input.secondApproverId === ctx.actor.userId || !(await approverHolds(ctx, input.secondApproverId, 'matching:approve'))) return fail(STAFFING_ERRORS.secondApproverRequired);
    const policy = await findPolicy(ctx.tx, input.policyVersionId);
    if (!policy) return fail(STAFFING_ERRORS.notFound);
    if (policy.status !== 'draft') return fail(STAFFING_ERRORS.invalidTransition);
    const bad = validatePolicyShape(policy.gates, policy.tiers, Object.keys(policy.parameters));
    if (bad) return fail({ ...STAFFING_ERRORS.forbiddenFactor, details: { part: bad } });
    const summary = await callExternal(ctx, ContentGetPublishedEntry, { key: policy.publicSummaryKey }, { code: 'STAFFING.DEPENDENCY_UNAVAILABLE', category: 'precondition' });
    if (!summary.ok) return summary;
    if (!summary.value.published) return fail({ ...STAFFING_ERRORS.validation, details: { reason: 'public_summary_unpublished' } });
    const dr = await decide(ctx, {
      action: 'MATCH-POLICY/publish', reasoning: input.reasoning, subject: { type: 'matching_policy_version', id: policy.id }, commitments: ['C17', 'C20'],
      secondApproverUserId: input.secondApproverId, facts: { version_no: policy.versionNo, gates: policy.gates.join(','), tiers: policy.tiers.join(',') },
    });
    if (!dr.ok) return dr;
    return ctx.asWriter('staffing', async (w) => {
      if (!(await publishPolicy(w, policy.id, ctx.actor.userId as string, input.secondApproverId, dr.value, ctx.now))) return fail(STAFFING_ERRORS.invalidTransition);
      await ctx.recordAudit({ action: 'publish', objectType: 'matching_policy_version', objectId: policy.id, decisionRecordId: dr.value, details: { version_no: policy.versionNo } });
      const e = await ctx.emit(StaffingMatchingPolicyPublished, { policy_version_id: formatTypedId('mpv', policy.id), version_no: policy.versionNo, decision_record_id: dr.value }, { aggregateId: policy.id });
      return e.ok ? ok({ policyVersionId: policy.id, versionNo: policy.versionNo }) : e;
    });
  },
});
