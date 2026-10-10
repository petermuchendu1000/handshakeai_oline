/**
 * `labs.AddBillingMilestone` (13 §5.1.6, §4.13 item 1): a fixed fee from the SOW (pilot, calibration, standards
 * authoring, minimum true-up). An amount that differs from the SOW's needs reasoning and a DR `BILLING/manual_line`.
 */
import { civilDateIn, defineCommand, ok, toUuid } from '@pantheons/kernel';
import { z } from 'zod';
import { billingPeriodOn } from '../domain/billing';
import { clauseKeySchema } from '../domain/enums';
import { labsCodes, labsFail } from '../domain/errors';
import { insertUsage } from '../infra/billing-repo';
import { getProject } from '../infra/projects-repo';
import { signedVersionForProject } from '../infra/sow-repo';
import { newId } from '../infra/standards-repo';
import { isStaffWith, staffCan } from './_shared';

const MILESTONE_TYPES = ['pilot', 'calibration', 'standards_authoring', 'minimum_commitment_true_up', 'qualification', 'adjustment'] as const;

export const AddBillingMilestone = defineCommand({
  name: 'labs.AddBillingMilestone',
  input: z.object({
    projectId: z.uuid(),
    lineType: z.enum(MILESTONE_TYPES),
    amountMinor: z.union([z.string().regex(/^\d+$/), z.number().int().positive()]).transform((v) => BigInt(v)),
    sowClauseKey: clauseKeySchema,
    reasoning: z.string().trim().min(10).max(4000).nullable().default(null),
  }),
  output: z.object({ usageRecordId: z.uuid(), manual: z.boolean() }),
  consequential: false,
  errors: labsCodes('MILESTONE_NOT_IN_SOW'),
  authorize: (actor) => isStaffWith(actor, ['finance_preparer', 'delivery_lead']),
  handler: async (ctx, input) => {
    const project = await getProject(ctx.tx, input.projectId);
    if (!project) return labsFail('NOT_FOUND');
    if (!(await staffCan(ctx.tx, 'billing:read', project.labOrgId))) return labsFail('FORBIDDEN');
    const signed = await signedVersionForProject(ctx.tx, project.id);
    if (!signed) return labsFail('MILESTONE_NOT_IN_SOW', { reason: 'no_signed_sow' });
    if (!signed.body.clauses.some((c) => c.clause_key === input.sowClauseKey)) return labsFail('MILESTONE_NOT_IN_SOW', { clause: input.sowClauseKey });
    const fixed = input.lineType === 'pilot' ? signed.terms.pilot_price_minor : input.lineType === 'minimum_commitment_true_up' ? signed.terms.minimum_commitment_minor : (() => {
      const p = (signed.terms.unit_prices as Record<string, { unit?: string; unit_price_minor?: string | number }>)[input.lineType];
      return p && p.unit === 'fixed' && p.unit_price_minor !== undefined ? BigInt(p.unit_price_minor) : null;
    })();
    const manual = fixed === null || fixed !== input.amountMinor;
    if (manual && input.reasoning === null) return labsFail('MILESTONE_NOT_IN_SOW', { expected: fixed?.toString() ?? null });
    return ctx.asWriter('labs', async (w) => {
      const sourceId = await newId(w);
      let decisionRecordId: string | null = null;
      if (manual) {
        const dr = await ctx.recordDecision({ action: 'BILLING/manual_line', reasonCode: 'BILLING/manual_line', reasoning: input.reasoning as string, subject: { type: 'project', id: project.id }, labOrgId: project.labOrgId, commitments: [], facts: { amount_minor: input.amountMinor.toString(), sow_amount_minor: fixed?.toString() ?? null } });
        if (!dr.ok) return dr;
        decisionRecordId = toUuid(dr.value.decisionRecordId);
      }
      const id = await insertUsage(w, {
        labOrgId: project.labOrgId, projectId: project.id, engagementId: null, lineType: input.lineType, sourceType: manual ? 'manual' : 'milestone', sourceId, sourceEventId: null,
        quantity: 1n, quantityUnit: 'fixed', amountMinor: input.amountMinor, currency: signed.terms.currency, occurredAt: ctx.now,
        billingPeriodOn: billingPeriodOn(civilDateIn(ctx.now, 'Europe/London')), decisionRecordId, recordedBy: ctx.actor.userId,
      });
      if (id === null) return labsFail('CONFLICT');
      await ctx.recordAudit({ action: 'create', objectType: 'usage_record', objectId: id, labOrgId: project.labOrgId, projectId: project.id, decisionRecordId, details: { line_type: input.lineType, manual } });
      return ok({ usageRecordId: id, manual });
    });
  },
});
