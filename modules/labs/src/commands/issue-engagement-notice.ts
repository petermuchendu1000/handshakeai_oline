/**
 * `labs.IssueEngagementNotice` (13 §5.1.5, §4.10; C2, C3): `hours_change`, `timeline_change`, `staffing_contact`,
 * `general`. A timeline notice only extends the end date (shortening is an ending, 14); an hours reduction at or
 * above `C2.hours_reduction_threshold_bps` is a partial ending (14 `ReducePlacementHours`); hours changes need at
 * least `C2.min_change_notice_days`; the "why" is linted. DR `ENG-TERMS/notice` except contact and general notices.
 *
 * [decided in build] `consequential: false`, recording the DR for the types 13 §3.15 requires it for (reported).
 */
import { civilDateIn, defineCommand, instantSchema, ok, toUuid } from '@pantheons/kernel';
import { z } from 'zod';
import { ISSUABLE_NOTICE_TYPES } from '../domain/enums';
import { labsCodes, labsFail } from '../domain/errors';
import { lintReason } from '../domain/lint';
import { DEFAULT_NOTICE_OPTIONS, hoursReductionBps, issueNoticeProblems, noticeDecisionAction, noticeGivenDays, noticeOptionsSchema } from '../domain/notices';
import { extendEndDate, getEngagement } from '../infra/engagements-repo';
import { isStaffWith, numberParam, staffCan } from './_shared';
import { issueInternalNotice } from './_notices';
import { staffingCounts } from './_staffing';

export const IssueEngagementNotice = defineCommand({
  name: 'labs.IssueEngagementNotice',
  input: z.object({
    engagementId: z.uuid(),
    noticeType: z.enum(ISSUABLE_NOTICE_TYPES),
    title: z.string().trim().min(1).max(200),
    whatChanges: z.string().trim().min(1).max(2000),
    why: z.string().trim().min(1).max(2000),
    effectiveAt: instantSchema,
    options: noticeOptionsSchema.default([...DEFAULT_NOTICE_OPTIONS]),
    requiresAcknowledgement: z.boolean().default(true),
    newEndOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
    newHoursPerWeekMax: z.number().int().min(1).max(80).nullable().default(null),
    reasoning: z.string().trim().min(10).max(4000).nullable().default(null),
  }),
  output: z.object({ noticeId: z.uuid() }),
  consequential: false,
  errors: labsCodes('TIMELINE_SHORTENING_IS_ENDING', 'HOURS_REDUCTION_IS_PARTIAL_ENDING', 'REASON_LINT_FAILED', 'NOTICE_TOO_SHORT', 'INVALID_TRANSITION'),
  authorize: (actor) => isStaffWith(actor, ['delivery_lead']),
  handler: async (ctx, input) => {
    const e = await getEngagement(ctx.tx, input.engagementId);
    if (!e) return labsFail('NOT_FOUND');
    if (!(await staffCan(ctx.tx, 'engagements:write', e.labOrgId))) return labsFail('FORBIDDEN');
    if (e.status === 'draft' || e.status === 'ended') return labsFail('INVALID_TRANSITION', { status: e.status });
    if (lintReason(input.why).length > 0) return labsFail('REASON_LINT_FAILED', { findings: lintReason(input.why) });
    const action = noticeDecisionAction(input.noticeType);
    if (action !== null && input.reasoning === null) return labsFail('REASON_LINT_FAILED', { missing: 'reasoning' });
    let threshold: number | null = null;
    let minNotice: number | null = null;
    if (input.noticeType === 'hours_change') {
      const t = await numberParam(ctx, 'C2.hours_reduction_threshold_bps');
      if (!t.ok) return t;
      threshold = t.value.value;
      const m = await numberParam(ctx, 'C2.min_change_notice_days');
      if (!m.ok) return m;
      minNotice = m.value.value;
    }
    const given = noticeGivenDays(civilDateIn(ctx.now, e.timeZone), civilDateIn(input.effectiveAt, e.timeZone));
    const problems = issueNoticeProblems({
      type: input.noticeType, currentEndOn: e.expectedEndOn, newEndOn: input.newEndOn,
      hoursReductionBps: input.newHoursPerWeekMax === null ? null : hoursReductionBps(e.hoursPerWeekMax, input.newHoursPerWeekMax),
      hoursReductionThresholdBps: threshold, noticeGivenDays: given, minChangeNoticeDays: minNotice,
    });
    if (problems.length > 0) return labsFail(problems[0] as (typeof problems)[number], { problems });
    const counts = await staffingCounts(ctx, [e]);
    if (!counts.ok) return counts;
    return ctx.asWriter('labs', async (w) => {
      let decisionRecordId: string | null = null;
      if (action !== null) {
        const dr = await ctx.recordDecision({ action, reasonCode: `ENG-TERMS/${input.noticeType}`, reasoning: input.reasoning as string, subject: { type: 'engagement', id: e.id }, labOrgId: e.labOrgId, commitments: ['C2'] });
        if (!dr.ok) return dr;
        decisionRecordId = toUuid(dr.value.decisionRecordId);
      }
      if (input.noticeType === 'timeline_change' && !(await extendEndDate(w, e.id, input.newEndOn as string))) return labsFail('TIMELINE_SHORTENING_IS_ENDING');
      const n = await issueInternalNotice(ctx, w, {
        labOrgId: e.labOrgId, engagementId: e.id, timeZone: e.timeZone, noticeType: input.noticeType, title: input.title, whatChanges: input.whatChanges, why: input.why,
        options: input.options, effectiveAt: input.effectiveAt, requiresAcknowledgement: input.requiresAcknowledgement,
        previousEndOn: input.noticeType === 'timeline_change' ? e.expectedEndOn : null, newEndOn: input.noticeType === 'timeline_change' ? input.newEndOn : null,
        decisionRecordId, recipientCount: counts.value.get(e.id)?.activePlacements ?? 0,
      });
      if (!n.ok) return n;
      await ctx.recordAudit({ action: 'create', objectType: 'engagement_notice', objectId: n.value.noticeId, labOrgId: e.labOrgId, projectId: e.projectId, decisionRecordId, clientVisibility: 'visible', details: { notice_type: input.noticeType } });
      return ok({ noticeId: n.value.noticeId });
    });
  },
});
