/**
 * staffing.RaisePlacementRate (14 §3.10, §4.9; A-08, E-23, E-25; C3, I-1). Upward only: the domain rule, the
 * `placements__rate_never_decreases` trigger and the only write path `staffing.raise_placement_rate()` (rate-change
 * row in the same call). The system applies `labs.engagement.rate_raised`; an individual raise is two people: a
 * `finance_approver` approves what a delivery lead proposed. DR `PLACEMENT/rate_raise`.
 */
import { defineCommand, fail, formatTypedId, ok } from '@pantheons/kernel';
import { StaffingPlacementRateRaised } from '@pantheons/contracts/staffing';
import { z } from 'zod';
import { either, isSystemActor, staff } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { rateRaiseAllowed } from '../domain/placements';
import { guarded } from '../infra/db';
import { approverHolds } from '../infra/external';
import { findPlacement, raiseRate } from '../infra/placements-repo';
import { staffCan } from '../infra/scope';
import { decide } from './_shared';

export const RaisePlacementRate = defineCommand({
  name: 'staffing.RaisePlacementRate',
  input: z.object({
    placementId: z.uuid(),
    newRateMinor: z.string().regex(/^[1-9][0-9]{0,17}$/),
    effectiveOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    reasoning: z.string().trim().min(1).max(4000),
    proposedByUserId: z.uuid().nullable().default(null),
    sourceDrId: z.uuid().nullable().default(null),
  }),
  output: z.object({ rateChangeId: z.uuid(), oldRateMinor: z.string(), newRateMinor: z.string() }),
  consequential: true,
  reasonFamily: 'PLACEMENT',
  commitments: ['C3'],
  errors: [STAFFING_ERRORS.rateDecreaseForbidden.code, STAFFING_ERRORS.secondApproverRequired.code],
  authorize: either(isSystemActor, staff('finance_approver')),
  handler: async (ctx, input) => {
    const p = await findPlacement(ctx.tx, input.placementId);
    if (!p) return fail(STAFFING_ERRORS.notFound);
    const individual = ctx.actor.kind === 'staff';
    if (individual) {
      if (!(await staffCan(ctx.tx, 'placement_rates:approve', p.labOrgId))) return fail(STAFFING_ERRORS.forbidden);
      if (input.proposedByUserId === null || input.proposedByUserId === ctx.actor.userId || !(await approverHolds(ctx, input.proposedByUserId, 'offers:write', p.labOrgId))) return fail(STAFFING_ERRORS.secondApproverRequired);
    }
    if (p.status === 'ended') return fail(STAFFING_ERRORS.invalidTransition);
    if (!rateRaiseAllowed(p.lockedRateMinor, input.newRateMinor)) return fail({ ...STAFFING_ERRORS.rateDecreaseForbidden, details: { lockedRateMinor: p.lockedRateMinor } });
    const dr = await decide(ctx, {
      action: 'PLACEMENT/rate_raise', reasoning: input.reasoning, subject: { type: 'placement', id: p.id }, subjectPractitionerId: p.practitionerId, labOrgId: p.labOrgId, commitments: ['C3'],
      ...(individual && input.proposedByUserId ? { secondApproverUserId: input.proposedByUserId } : {}), ...(input.sourceDrId ? { authorisedByDrId: input.sourceDrId } : {}),
      facts: { old_rate_minor: p.lockedRateMinor, new_rate_minor: input.newRateMinor, currency: p.currency, rate_unit: p.rateUnit, effective_on: input.effectiveOn },
    });
    if (!dr.ok) return dr;
    return ctx.asWriter('staffing', (w) =>
      guarded(w, async (g) => {
        const id = await raiseRate(g, p.id, input.newRateMinor, input.effectiveOn, dr.value, individual ? 'individual_raise' : 'engagement_rate_raised');
        await ctx.recordAudit({ action: 'edit', objectType: 'placement', objectId: p.id, labOrgId: p.labOrgId, subjectPractitionerId: p.practitionerId, decisionRecordId: dr.value, details: { locked_rate_minor: input.newRateMinor } });
        const e = await ctx.emit(
          StaffingPlacementRateRaised,
          { placement_id: formatTypedId('plc', p.id), old_rate: { amount_minor: p.lockedRateMinor, currency: p.currency }, new_rate: { amount_minor: input.newRateMinor, currency: p.currency }, effective_on: input.effectiveOn, decision_record_id: dr.value },
          { aggregateId: p.id, tenantId: p.labOrgId, subjectPractitionerId: p.practitionerId, decisionRecordId: dr.value },
        );
        return e.ok ? ok({ rateChangeId: id, oldRateMinor: p.lockedRateMinor, newRateMinor: input.newRateMinor }) : e;
      }),
    );
  },
});
