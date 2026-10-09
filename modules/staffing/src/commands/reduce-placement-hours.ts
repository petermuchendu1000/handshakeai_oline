/**
 * staffing.ReducePlacementHours (14 §3.10, §4.9; A-08, A-10, E-40; C2, D-03). A delivery lead proposes and a
 * `finance_approver` approves. Above `C2.hours_reduction_threshold_bps` the cut is a partial ending: an
 * `hours_reduction` notice with 17's wind-down on the lost hours (fail closed), DR `ENG-END/hours_reduced`, and the
 * rate-change row (rate unchanged, C3). At or below it the hours change is recorded and 13 sends the engagement notice.
 */
import { defineCommand, fail, newRefCode, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { staff } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { hoursReductionNeedsNotice } from '../domain/placements';
import { readNumber, sha256Text } from '../infra/db';
import { approverHolds } from '../infra/external';
import { insertBatch, insertNotice, noticesWhere, setBatchStatus } from '../infra/endings-repo';
import { readText } from '../infra/params-text';
import { findPlacement, insertHoursChange, setExpectedHours } from '../infra/placements-repo';
import { staffCan } from '../infra/scope';
import { issueOne, windDownFor } from './_endings';
import { decide, todayIn } from './_shared';

export const ReducePlacementHours = defineCommand({
  name: 'staffing.ReducePlacementHours',
  input: z.object({
    placementId: z.uuid(),
    newExpectedWeeklySeconds: z.number().int().min(0),
    effectiveOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    reasonCode: z.literal('ENG-END/client_scope_reduced').default('ENG-END/client_scope_reduced'),
    reasoning: z.string().trim().min(20).max(4000),
    proposedByUserId: z.uuid(),
    contactStaffId: z.uuid(),
  }),
  output: z.object({ endingNoticeId: z.uuid().nullable(), issued: z.boolean() }),
  consequential: true,
  reasonFamily: 'ENG-END',
  commitments: ['C2', 'C3'],
  errors: [STAFFING_ERRORS.windDownUnavailable.code, STAFFING_ERRORS.secondApproverRequired.code],
  authorize: staff('finance_approver'),
  handler: async (ctx, input) => {
    const p = await findPlacement(ctx.tx, input.placementId);
    if (!p) return fail(STAFFING_ERRORS.notFound);
    if (!(await staffCan(ctx.tx, 'placement_rates:approve', p.labOrgId))) return fail(STAFFING_ERRORS.forbidden);
    if (input.proposedByUserId === ctx.actor.userId || !(await approverHolds(ctx, input.proposedByUserId, 'endings:write', p.labOrgId))) return fail(STAFFING_ERRORS.secondApproverRequired);
    if (p.status !== 'active') return fail(STAFFING_ERRORS.invalidTransition);
    if (input.newExpectedWeeklySeconds >= p.expectedWeeklySeconds) return fail({ ...STAFFING_ERRORS.validation, details: { reason: 'not_a_reduction' } });
    const threshold = await readNumber(ctx, 'C2.hours_reduction_threshold_bps');
    if (!threshold.ok) return threshold;
    const needsNotice = hoursReductionNeedsNotice(p.expectedWeeklySeconds, input.newExpectedWeeklySeconds, threshold.value);
    if (!needsNotice) {
      const dr = await decide(ctx, { action: 'ENG-END/hours_reduced', reasonCode: input.reasonCode, reasoning: input.reasoning, subject: { type: 'placement', id: p.id }, subjectPractitionerId: p.practitionerId, labOrgId: p.labOrgId, commitments: ['C2'], secondApproverUserId: input.proposedByUserId, facts: { below_threshold: true } });
      if (!dr.ok) return dr;
      await ctx.asWriter('staffing', (w) => setExpectedHours(w, p.id, input.newExpectedWeeklySeconds));
      return ok({ endingNoticeId: null, issued: false });
    }
    if ((await noticesWhere(ctx.tx, { placementId: p.id, statuses: ['pending', 'issued'] })).length > 0) return fail({ ...STAFFING_ERRORS.conflict, details: { reason: 'live_notice_exists' } });
    const lost = p.expectedWeeklySeconds - input.newExpectedWeeklySeconds;
    const today = todayIn(ctx, p.timeZone);
    const wd = await windDownFor(ctx, p.id, today, input.effectiveOn, lost);
    if (!wd.ok) return wd;
    const template = await readText(ctx, 'staffing.ending_notice_template_version_id');
    if (!template.ok) return template;
    const dr = await decide(ctx, {
      action: 'ENG-END/approve_batch', reasonCode: input.reasonCode, reasoning: input.reasoning, subject: { type: 'placement', id: p.id }, subjectPractitionerId: p.practitionerId,
      labOrgId: p.labOrgId, commitments: ['C2'], secondApproverUserId: input.proposedByUserId, facts: { lost_weekly_seconds: lost, wind_down_minor: wd.value.amountMinor },
    });
    if (!dr.ok) return dr;
    const ids = await ctx.asWriter('staffing', async (w) => {
      const batchId = await insertBatch(w, {
        labOrgId: p.labOrgId, projectId: p.projectId, engagementId: p.engagementId, scope: 'named', cohortCriterion: null, reasonCode: input.reasonCode, reasoningSha256: await sha256Text(w, input.reasoning),
        proposedEndOn: input.effectiveOn, requiresSecondApprover: true, totalWindDownMinor: wd.value.amountMinor, currency: wd.value.currency, contactStaffId: input.contactStaffId,
        preparedBy: input.proposedByUserId, templateVersionId: template.value,
      });
      const noticeId = await insertNotice(w, {
        ref: newRefCode('EN'), labOrgId: p.labOrgId, batchId, placementId: p.id, practitionerId: p.practitionerId, kind: 'hours_reduction', reasonCode: input.reasonCode, endOn: input.effectiveOn,
        noticeDaysRequired: p.noticeDays, shortfallDays: wd.value.shortfallDays, lostWeeklySeconds: lost, expectedHoursBasis: wd.value.expectedHoursBasis, expectedWeeklySecondsOffer: p.expectedWeeklySeconds,
        expectedWeeklySecondsTrailing: wd.value.expectedWeeklySecondsTrailing, windDownMinor: wd.value.amountMinor, currency: wd.value.currency, windDownCalcSha256: wd.value.calculationSha256,
        windDownRuleVersion: wd.value.ruleVersion, evidenceIds: [], contactStaffId: input.contactStaffId,
      });
      await setBatchStatus(w, batchId, ['draft'], 'approved', { approvedBy: ctx.actor.userId, approvalDrId: dr.value });
      return { batchId, noticeId };
    });
    const issued = await issueOne(ctx, ids.noticeId);
    if (!issued.ok) return issued;
    await ctx.asWriter('staffing', async (w) => {
      await setBatchStatus(w, ids.batchId, ['approved'], 'issuing');
      await setBatchStatus(w, ids.batchId, ['issuing'], 'issued');
      await insertHoursChange(w, { labOrgId: p.labOrgId, placementId: p.id, oldSeconds: p.expectedWeeklySeconds, newSeconds: input.newExpectedWeeklySeconds, effectiveOn: input.effectiveOn, endingNoticeId: ids.noticeId, drId: dr.value });
      await setExpectedHours(w, p.id, input.newExpectedWeeklySeconds);
    });
    return ok({ endingNoticeId: ids.noticeId, issued: issued.value.issued });
  },
});
