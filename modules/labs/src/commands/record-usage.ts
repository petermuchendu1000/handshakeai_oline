/**
 * `labs.RecordUsage` (13 §5.1.6, §4.13 item 1; R-094): what happened that may be billed, from subscribers. Idempotent
 * on (source type, source id, line type). Only when the project has a signed SOW whose price model bills the source;
 * wind-down only when the engagement bills it at cost (D-33). Skips are results, not errors (the event is handled).
 */
import { civilDateIn, defineCommand, instantSchema, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { billingPeriodOn, priceModelBills } from '../domain/billing';
import { BILLING_LINE_TYPES, USAGE_QUANTITY_UNITS, USAGE_SOURCE_TYPES } from '../domain/enums';
import { labsCodes, labsFail } from '../domain/errors';
import { insertUsage } from '../infra/billing-repo';
import { getEngagement } from '../infra/engagements-repo';
import { getProject } from '../infra/projects-repo';
import { signedVersionForProject } from '../infra/sow-repo';
import { isSystemActor } from './_shared';

const SOURCE_KIND: Record<string, 'hours' | 'items' | 'batches' | 'other'> = {
  work_session_closed: 'hours', time_correction: 'hours', item_finalised: 'items', batch_accepted: 'batches', batch_rework_requested: 'other',
  batch_superseded: 'other', pay_line_accepted: 'other', milestone: 'other', manual: 'other',
};

export const RecordUsage = defineCommand({
  name: 'labs.RecordUsage',
  input: z.object({
    projectId: z.uuid(),
    engagementId: z.uuid().nullable().default(null),
    lineType: z.enum(BILLING_LINE_TYPES),
    sourceType: z.enum(USAGE_SOURCE_TYPES),
    sourceId: z.uuid(),
    sourceEventId: z.uuid().nullable().default(null),
    quantity: z.union([z.string().regex(/^\d+$/), z.number().int().nonnegative()]).transform((v) => BigInt(v)),
    quantityUnit: z.enum(USAGE_QUANTITY_UNITS),
    amountMinor: z.union([z.string().regex(/^\d+$/), z.number().int().nonnegative()]).transform((v) => BigInt(v)).nullable().default(null),
    currency: z.string().regex(/^[A-Z]{3}$/).nullable().default(null),
    occurredAt: instantSchema,
    decisionRecordId: z.uuid().nullable().default(null),
  }),
  output: z.object({ usageRecordId: z.uuid().nullable(), outcome: z.enum(['recorded', 'duplicate', 'not_billed']) }),
  consequential: false,
  errors: labsCodes('USAGE_NOT_BILLABLE'),
  authorize: (actor) => isSystemActor(actor),
  handler: async (ctx, input) =>
    ctx.asWriter('labs', async (w) => {
      const project = await getProject(w, input.projectId);
      if (!project) return labsFail('NOT_FOUND');
      const signed = await signedVersionForProject(w, project.id);
      if (!signed) return ok({ usageRecordId: null, outcome: 'not_billed' as const });
      const kind = SOURCE_KIND[input.sourceType] ?? 'other';
      if (kind !== 'other' && !priceModelBills(signed.terms.price_model, kind)) return ok({ usageRecordId: null, outcome: 'not_billed' as const });
      if (input.lineType === 'wind_down') {
        const e = input.engagementId ? await getEngagement(w, input.engagementId) : null;
        if (!e || e.windDownBilling !== 'billed_at_cost') return ok({ usageRecordId: null, outcome: 'not_billed' as const });
      }
      const id = await insertUsage(w, {
        labOrgId: project.labOrgId, projectId: project.id, engagementId: input.engagementId, lineType: input.lineType, sourceType: input.sourceType, sourceId: input.sourceId,
        sourceEventId: input.sourceEventId, quantity: input.quantity, quantityUnit: input.quantityUnit, amountMinor: input.amountMinor, currency: input.currency,
        occurredAt: input.occurredAt, billingPeriodOn: billingPeriodOn(civilDateIn(input.occurredAt, 'Europe/London')), decisionRecordId: input.decisionRecordId, recordedBy: null,
      });
      return ok({ usageRecordId: id, outcome: id === null ? ('duplicate' as const) : ('recorded' as const) });
    }),
});
