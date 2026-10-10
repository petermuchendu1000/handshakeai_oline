/**
 * `labs.RaiseEngagementRate` (13 §5.1.5, §4.9; C3 Rate Lock, L7): strictly greater, same unit and currency, two-person
 * with a finance approver. The `rate_increase` notice is inserted first in the same transaction, so the terms-lock
 * trigger sees it; DR `ENG-TERMS/rate_increase`; `labs.engagement.rate_raised` (14 raises active placements, R-052).
 * There is no path that lowers a rate: a lower rate is a new engagement with `predecessor_engagement_id`.
 */
import { LabsEngagementRateRaised } from '@pantheons/contracts/labs';
import { defineCommand, instantSchema, ok, toUuid } from '@pantheons/kernel';
import { z } from 'zod';
import { labsCodes, labsFail } from '../domain/errors';
import { lintReason } from '../domain/lint';
import { getEngagement, raiseRate } from '../infra/engagements-repo';
import { guarded } from '../infra/sql';
import { isStaffWith, moneyJson, staffCan, tid } from './_shared';
import { issueInternalNotice } from './_notices';
import { staffingCounts } from './_staffing';

const minor = z.union([z.string().regex(/^\d+$/), z.number().int().positive()]).transform((v) => BigInt(v));

export const RaiseEngagementRate = defineCommand({
  name: 'labs.RaiseEngagementRate',
  input: z.object({
    engagementId: z.uuid(),
    newRateMinor: minor,
    rateUnit: z.string().min(1).max(20),
    currency: z.string().regex(/^[A-Z]{3}$/),
    effectiveAt: instantSchema,
    applyToActivePlacements: z.boolean().default(true),
    reasoning: z.string().trim().min(10).max(4000),
    noticeWhy: z.string().trim().min(10).max(2000),
    secondApproverUserId: z.uuid(),
  }),
  output: z.object({ engagementId: z.uuid(), noticeId: z.uuid(), newRateMinor: z.string() }),
  consequential: true,
  reasonFamily: 'ENG-TERMS',
  errors: labsCodes('RATE_DECREASE_FORBIDDEN', 'RATE_UNIT_CHANGE_REQUIRES_NEW_ENGAGEMENT', 'SAME_PERSON_APPROVAL', 'REASON_LINT_FAILED', 'INVALID_TRANSITION'),
  authorize: (actor) => isStaffWith(actor, ['delivery_lead']),
  handler: async (ctx, input) => {
    const e = await getEngagement(ctx.tx, input.engagementId);
    if (!e) return labsFail('NOT_FOUND');
    if (!(await staffCan(ctx.tx, 'engagements:write', e.labOrgId))) return labsFail('FORBIDDEN');
    if (input.secondApproverUserId === ctx.actor.userId) return labsFail('SAME_PERSON_APPROVAL');
    if (e.status !== 'open' && e.status !== 'closed') return labsFail('INVALID_TRANSITION', { status: e.status });
    if (input.rateUnit !== e.rateUnit || input.currency !== e.currency) return labsFail('RATE_UNIT_CHANGE_REQUIRES_NEW_ENGAGEMENT');
    if (input.newRateMinor <= e.rateMinor) return labsFail('RATE_DECREASE_FORBIDDEN', { currentRateMinor: e.rateMinor.toString() });
    if (lintReason(input.noticeWhy).length > 0) return labsFail('REASON_LINT_FAILED');
    const counts = await staffingCounts(ctx, [e]);
    if (!counts.ok) return counts;
    return ctx.asWriter('labs', async (w) => {
      const dr = await ctx.recordDecision({
        action: 'ENG-TERMS/rate_increase', reasonCode: 'ENG-TERMS/rate_increase', reasoning: input.reasoning, subject: { type: 'engagement', id: e.id }, labOrgId: e.labOrgId,
        secondApproverUserId: input.secondApproverUserId, commitments: ['C3'], facts: { previous_rate_minor: e.rateMinor.toString(), new_rate_minor: input.newRateMinor.toString() },
      });
      if (!dr.ok) return dr;
      // Every decision-record column in the schema is `uuid`, and the outbox envelope's `decision_record_id` is
      // cast `::uuid` as well, so the id reaches SQL in database form. The typed id (`dcr_…`) would raise
      // `invalid input syntax for type uuid`, abort the transaction, and then be reported as the abort (`25P02`)
      // rather than the type error.
      const decisionRecordId = toUuid(dr.value.decisionRecordId);
      const notice = await issueInternalNotice(ctx, w, {
        labOrgId: e.labOrgId, engagementId: e.id, timeZone: e.timeZone, noticeType: 'rate_increase', title: 'Your rate is going up',
        whatChanges: `The rate rises from ${e.rateMinor.toString()} to ${input.newRateMinor.toString()} (${e.currency} minor units per ${e.rateUnit}) from ${input.effectiveAt.slice(0, 10)}.`,
        why: input.noticeWhy, options: ['accept', 'ask_question'], effectiveAt: input.effectiveAt, requiresAcknowledgement: false,
        previousRateMinor: e.rateMinor, newRateMinor: input.newRateMinor, decisionRecordId, recipientCount: counts.value.get(e.id)?.activePlacements ?? 0,
      });
      if (!notice.ok) return notice;
      const raised = await guarded(w, async () => raiseRate(w, e.id, e.rateMinor, input.newRateMinor));
      if (!raised.ok) return raised;
      if (!raised.value) return labsFail('CONFLICT');
      const emitted = await ctx.emit(LabsEngagementRateRaised, {
        engagement_id: tid('eng', e.id), previous_rate: moneyJson(e.rateMinor, e.currency), new_rate: moneyJson(input.newRateMinor, e.currency), rate_unit: e.rateUnit,
        effective_at: input.effectiveAt, apply_to_active_placements: input.applyToActivePlacements,
      }, { aggregateId: e.id, tenantId: e.labOrgId });
      if (!emitted.ok) return emitted;
      await ctx.recordAudit({ action: 'edit', objectType: 'engagement', objectId: e.id, labOrgId: e.labOrgId, projectId: e.projectId, decisionRecordId, clientVisibility: 'visible', details: { rate_raised: true } });
      return ok({ engagementId: e.id, noticeId: notice.value.noticeId, newRateMinor: input.newRateMinor.toString() });
    });
  },
});
