/**
 * staffing.DraftMatchingPolicy (14 §3.6; A-08 method tab). A `data_owner` drafts the published method: gate order,
 * tier order and the parameter snapshot. No weights exist to hide (D-69); forbidden factors are refused (I-13).
 */
import { defineCommand, fail, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { staff } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { GATE_CODES, TIER_CODES, validatePolicyShape } from '../domain/matching';
import { sha256Text } from '../infra/db';
import { insertDraftPolicy } from '../infra/policy-repo';
import { staffCan } from '../infra/scope';

export const DraftMatchingPolicy = defineCommand({
  name: 'staffing.DraftMatchingPolicy',
  input: z.object({
    gates: z.array(z.enum(GATE_CODES)).min(1),
    tiers: z.array(z.enum(TIER_CODES)).min(1),
    parameters: z.record(z.string().regex(/^[a-z_]+$/), z.number().int().min(0)),
    publicSummaryKey: z.string().min(1).max(200),
    changeSummary: z.string().trim().min(1).max(4000).nullable().default(null),
  }),
  output: z.object({ policyVersionId: z.uuid(), versionNo: z.number().int() }),
  consequential: false,
  errors: [STAFFING_ERRORS.forbiddenFactor.code],
  authorize: staff('data_owner'),
  handler: async (ctx, input) => {
    if (!(await staffCan(ctx.tx, 'matching:configure'))) return fail(STAFFING_ERRORS.forbidden);
    const bad = validatePolicyShape(input.gates, input.tiers, Object.keys(input.parameters));
    if (bad) return fail({ ...STAFFING_ERRORS.forbiddenFactor, details: { part: bad } });
    return ctx.asWriter('staffing', async (w) => {
      const v = await insertDraftPolicy(w, { gates: input.gates, tiers: input.tiers, parameters: input.parameters, publicSummaryKey: input.publicSummaryKey, changeSummarySha256: input.changeSummary ? await sha256Text(w, input.changeSummary) : null });
      await ctx.recordAudit({ action: 'create', objectType: 'matching_policy_version', objectId: v.id, details: { version_no: v.versionNo } });
      return ok({ policyVersionId: v.id, versionNo: v.versionNo });
    });
  },
});
