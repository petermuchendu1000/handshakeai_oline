/**
 * staffing.SetPanelIntake (14 §3.1, §4.2, A-05; C7). A new append-only intake version with DR `INTAKE/set`; opening
 * needs a current forecast, a second approver above the recommendation and an idle-override reason while admitted
 * practitioners wait for work. Places opened are offered to the waitlist first (PromoteFromWaitlist, one DR each).
 */
import { defineCommand, fail, formatTypedId, ok } from '@pantheons/kernel';
import { StaffingPanelIntakeChanged } from '@pantheons/contracts/staffing';
import { z } from 'zod';
import { staff } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { checkIntakeDecision } from '../domain/intake';
import { auditFor, hashReason, readNumber } from '../infra/db';
import { findPanel, idleCount, insertIntakeSetting, latestForecast, nextIntakeVersion, setPanelIntake } from '../infra/panels-repo';
import { staffCan } from '../infra/scope';
import { approverHolds } from '../infra/external';
import { promoteWaitlisted } from './_promotion';
import { decide } from './_shared';

const REFUSALS = {
  forecast_not_current: STAFFING_ERRORS.forecastNotCurrent,
  second_approver_required: STAFFING_ERRORS.secondApproverRequired,
  idle_override_reason_required: STAFFING_ERRORS.idleOverrideReasonRequired,
  places_invalid: STAFFING_ERRORS.validation,
  reason_required: STAFFING_ERRORS.validation,
} as const;

export const SetPanelIntake = defineCommand({
  name: 'staffing.SetPanelIntake',
  input: z.object({
    panelId: z.uuid(),
    intakeStatus: z.enum(['open', 'waitlist_only', 'closed']),
    placesSet: z.number().int().min(0).max(100_000),
    waitlistOrderRule: z.enum(['first_come', 'sub_field_need']).default('first_come'),
    reasoning: z.string().trim().min(1).max(4000),
    idleOverrideReason: z.string().trim().min(20).max(1000).nullable().default(null),
    secondApproverId: z.uuid().nullable().default(null),
    expectedLockVersion: z.number().int().optional(),
  }),
  output: z.object({ intakeSettingId: z.uuid(), versionNo: z.number().int(), placesRemaining: z.number().int(), promoted: z.number().int() }),
  consequential: true,
  reasonFamily: 'INTAKE',
  commitments: ['C7'],
  errors: [STAFFING_ERRORS.forecastNotCurrent.code, STAFFING_ERRORS.secondApproverRequired.code, STAFFING_ERRORS.idleOverrideReasonRequired.code, STAFFING_ERRORS.conflict.code],
  authorize: staff('supply_ops'),
  handler: async (ctx, input) => {
    if (!(await staffCan(ctx.tx, 'panels:configure'))) return fail(STAFFING_ERRORS.forbidden);
    const panel = await findPanel(ctx.tx, input.panelId);
    if (!panel) return fail(STAFFING_ERRORS.notFound);
    const idleDays = await readNumber(ctx, 'staffing.idle_priority_days');
    if (!idleDays.ok) return idleDays;
    const forecast = await latestForecast(ctx.tx, panel.id);
    const lookahead = input.intakeStatus === 'open' ? await readNumber(ctx, 'C7.intake_lookahead_weeks') : null;
    if (lookahead && !lookahead.ok) return lookahead;
    let recommended = 0;
    if (forecast && lookahead?.ok) {
      let cum = 0;
      for (const w of forecast.weeks.slice(0, lookahead.value)) cum = Math.max(cum, w.newPlacesForecast);
      recommended = cum;
    }
    const idle = await idleCount(ctx.tx, panel.id, idleDays.value, ctx.now);
    const refusal = checkIntakeDecision({
      target: input.intakeStatus, placesSet: input.placesSet, placesRecommended: recommended, forecastStatus: panel.forecastStatus,
      idlePractitionersN: idle, idleOverrideReason: input.idleOverrideReason, actorId: ctx.actor.userId as string,
      secondApproverId: input.secondApproverId, hasReason: input.reasoning.length > 0,
    });
    if (refusal) return fail({ ...REFUSALS[refusal], details: { reason: refusal, placesRecommended: recommended, idle } });
    if (input.secondApproverId !== null && !(await approverHolds(ctx, input.secondApproverId, 'intake:approve'))) return fail(STAFFING_ERRORS.secondApproverRequired);
    const dr = await decide(ctx, {
      action: 'INTAKE/set', reasoning: input.reasoning, subject: { type: 'panel', id: panel.id }, commitments: ['C7'],
      secondApproverUserId: input.secondApproverId ?? undefined,
      facts: { intake_status: input.intakeStatus, places_set: input.placesSet, places_recommended: recommended, idle_practitioners_n: idle, waitlist_order_rule: input.waitlistOrderRule },
    });
    if (!dr.ok) return dr;
    const written = await ctx.asWriter('staffing', async (w) => {
      const versionNo = await nextIntakeVersion(w, panel.id);
      const reasonSha256 = await hashReason(w, input.reasoning);
      const settingId = await insertIntakeSetting(w, {
        panelId: panel.id, versionNo, intakeStatus: input.intakeStatus, placesRecommended: recommended, placesSet: input.placesSet, idlePractitionersN: idle,
        idleOverrideReason: input.idleOverrideReason, waitlistOrderRule: input.waitlistOrderRule, forecastIdBasis: forecast?.runId ?? null, reasonSha256,
        actorId: ctx.actor.userId as string, secondApproverId: input.secondApproverId, decisionRecordId: dr.value, effectiveAt: ctx.now,
      });
      await setPanelIntake(w, panel.id, input.intakeStatus, input.intakeStatus === 'open' ? input.placesSet : 0, settingId);
      await auditFor(ctx)(w, { action: 'edit', objectType: 'panel', objectId: panel.id, details: { intake_status: input.intakeStatus, places_set: input.placesSet, version_no: versionNo } });
      const emitted = await ctx.emit(
        StaffingPanelIntakeChanged,
        { panel_id: formatTypedId('pnl', panel.id), field_id: formatTypedId('fld', panel.fieldId), intake_status: input.intakeStatus, places_remaining: input.placesSet, reason: 'set', intake_setting_id: formatTypedId('ins', settingId) },
        { aggregateId: panel.id },
      );
      if (!emitted.ok) return emitted;
      return ok({ settingId, versionNo });
    });
    if (!written.ok) return written;
    // Waitlisted members come before any new applicant (§4.2), in this transaction.
    let promoted = 0;
    if (input.intakeStatus === 'open') {
      const result = await promoteWaitlisted(ctx, panel.id, dr.value);
      if (!result.ok) return result;
      promoted = result.value.promoted;
    }
    const after = await findPanel(ctx.tx, panel.id);
    return ok({ intakeSettingId: written.value.settingId, versionNo: written.value.versionNo, placesRemaining: after?.placesRemaining ?? 0, promoted });
  },
});

