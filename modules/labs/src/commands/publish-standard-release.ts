/**
 * `labs.PublishStandardRelease` (13 §5.1.4, §4.6 items 5–6, §4.7; C3 Rule Lock, C1, D-44): the delivery lead with
 * the QA lead as second approver (not for an `initial` release while no placement or offer exists), plus Legal for
 * `safety_urgent`. Guards: both-side approvals of the current hash, `effective_at` no earlier than
 * `C3.min_grace_days.<change_type>` business days on the contracting entity's calendar, grace end ≥ effect, a
 * linted practitioner reason, a published refresher when retraining is required. One transaction: version
 * `scheduled`, release `published`, DR `STD-CHANGE/<change_type>`, `SLA-RULE-GRACE` (due at `effective_at`), one
 * `standard_release` notice per affected engagement, events. An immediate `initial` release becomes live at once.
 */
import { LabsStandardReleasePublished } from '@pantheons/contracts/labs';
import { defineCommand, instantSchema, ok, toUuid, type Instant } from '@pantheons/kernel';
import { z } from 'zod';
import { changeTypeSchema } from '../domain/enums';
import { labsCodes, labsFail } from '../domain/errors';
import { lintReason } from '../domain/lint';
import { minGraceParameterKey, releaseProblems } from '../domain/standards';
import { addBusinessDays, contractingCalendarId, startClock } from '../infra/clocks';
import {
  dbNow, engagementsUsingStandard, getStandard, getStandardVersion, getTrainingModule, insertRelease, listApprovals, listVersions, newId, scheduleVersion,
} from '../infra/standards-repo';
import { inFlightShape, upstreamOrNull, WorkGetEngagementQueue } from '../queries/upstream';
import { isStaffWith, numberParam, staffCan, tid, userOf } from './_shared';
import { issueInternalNotice } from './_notices';
import { makeEffectiveInTx } from './_release-effective';
import { staffingCounts } from './_staffing';

export const PublishStandardRelease = defineCommand({
  name: 'labs.PublishStandardRelease',
  input: z.object({
    standardVersionId: z.uuid(),
    changeType: changeTypeSchema,
    reasonForPractitioners: z.string().trim().min(1).max(2000),
    effectiveAt: instantSchema.nullable().default(null),
    graceEndsAt: instantSchema.nullable().default(null),
    requiresRetraining: z.boolean().default(false),
    refresherTrainingModuleId: z.uuid().nullable().default(null),
    recalibrationRequested: z.boolean().default(false),
    goldSetImpact: z.enum(['none', 'update_required']).default('none'),
    secondApproverUserId: z.uuid().nullable().default(null),
    legalApproverUserId: z.uuid().nullable().default(null),
    reasoning: z.string().trim().min(10).max(4000),
  }),
  output: z.object({ standardReleaseId: z.uuid(), effectiveAt: z.string(), graceEndsAt: z.string(), noticeIds: z.array(z.uuid()), live: z.boolean() }),
  consequential: true,
  reasonFamily: 'STD-CHANGE',
  errors: labsCodes('APPROVALS_MISSING', 'GRACE_BELOW_MINIMUM', 'SAME_PERSON_APPROVAL', 'RETRAINING_MODULE_MISSING', 'URGENT_REQUIRES_LEGAL', 'REASON_LINT_FAILED', 'INVALID_TRANSITION', 'RULE_GRACE_CLOCK_UNAVAILABLE'),
  authorize: (actor) => isStaffWith(actor, ['delivery_lead']),
  handler: async (ctx, input) => {
    const version = await getStandardVersion(ctx.tx, input.standardVersionId);
    if (!version) return labsFail('NOT_FOUND');
    const standard = await getStandard(ctx.tx, version.standardId);
    if (!standard) return labsFail('NOT_FOUND');
    if (!(await staffCan(ctx.tx, 'standard_releases:write', standard.labOrgId))) return labsFail('FORBIDDEN');
    if (version.status !== 'in_review') return labsFail('INVALID_TRANSITION', { status: version.status });

    const engagements = (await engagementsUsingStandard(ctx.tx, standard.id)).filter((e) => e.status === 'open' || e.status === 'closed' || e.status === 'draft');
    const affected = engagements.filter((e) => e.status === 'open' || e.status === 'closed');
    const counts = await staffingCounts(ctx, affected.map((e) => ({ id: e.id, labOrgId: standard.labOrgId })));
    if (!counts.ok && affected.length > 0) return counts;
    const countMap = counts.ok ? counts.value : new Map();
    const practitionersExist = [...countMap.values()].some((c) => c.activePlacements > 0 || c.openOffers > 0);
    const initialWithoutPractitioners = input.changeType === 'initial' && !practitionersExist;

    const graceKey = minGraceParameterKey(input.changeType);
    let minDays = 0;
    let versionRef = `${graceKey}@exempt`;
    if (!initialWithoutPractitioners) {
      const p = await numberParam(ctx, graceKey);
      if (!p.ok) return p;
      minDays = p.value.value;
      versionRef = p.value.versionRef;
    }
    const overlap = await numberParam(ctx, 'labs.old_version_overlap_days');
    if (!overlap.ok) return overlap;
    const publishedAt = await dbNow(ctx.tx);
    const calendar = await contractingCalendarId(ctx.tx);
    if (calendar === null) return labsFail('DEPENDENCY_UNAVAILABLE', { dependency: 'business_calendar' });
    const minimumEffectiveAt = minDays > 0 ? await addBusinessDays(ctx.tx, calendar, publishedAt, minDays) : publishedAt;
    const effectiveAt: Instant = input.effectiveAt ?? minimumEffectiveAt;
    const graceEndsAt: Instant = input.graceEndsAt ?? (new Date(Date.parse(effectiveAt) + overlap.value.value * 86_400_000).toISOString() as Instant);

    const refresher = input.refresherTrainingModuleId ? await getTrainingModule(ctx.tx, input.refresherTrainingModuleId) : null;
    const approvals = await listApprovals(ctx.tx, version.id);
    const problems = releaseProblems({
      changeType: input.changeType, approvals, contentSha256: version.contentSha256, publishedAtMs: Date.parse(publishedAt), effectiveAtMs: Date.parse(effectiveAt),
      graceEndsAtMs: Date.parse(graceEndsAt), minimumEffectiveAtMs: Date.parse(minimumEffectiveAt), publisherUserId: userOf(ctx.actor),
      secondApproverUserId: input.secondApproverUserId, legalApproverUserId: input.legalApproverUserId, versionAuthorUserId: version.createdBy,
      initialWithoutPractitioners, requiresRetraining: input.requiresRetraining,
      refresherPublishedForVersion: refresher !== null && refresher.status === 'published' && refresher.kind === 'refresher' && refresher.standardVersionId === version.id,
      reasonLintFindings: lintReason(input.reasonForPractitioners).length,
    });
    if (problems.length > 0) {
      const first = problems[0] === 'SECOND_APPROVER_REQUIRED' ? 'SAME_PERSON_APPROVAL' : (problems[0] as Exclude<(typeof problems)[number], 'SECOND_APPROVER_REQUIRED'>);
      return labsFail(first, { problems, minimumEffectiveAt });
    }
    const inFlight = await upstreamOrNull(ctx.query, ctx.tx, WorkGetEngagementQueue, { engagementIds: affected.map((e) => e.id), standardId: standard.id, scope: 'in_flight' }, inFlightShape);
    const previous = (await listVersions(ctx.tx, standard.id)).find((v) => v.status === 'live') ?? null;

    return ctx.asWriter('labs', async (w) => {
      const commitments = input.requiresRetraining ? (['C3', 'C1'] as const) : (['C3'] as const);
      const dr = await ctx.recordDecision({
        action: `STD-CHANGE/${input.changeType}`, reasonCode: `STD-CHANGE/${input.changeType}`, reasoning: input.reasoning, subject: { type: 'standard_version', id: version.id },
        labOrgId: standard.labOrgId, secondApproverUserId: input.secondApproverUserId ?? undefined, commitments: [...commitments],
        facts: { effective_at: effectiveAt, grace_ends_at: graceEndsAt, min_grace_days_applied: minDays, legal_approver_user_id: input.legalApproverUserId },
      });
      if (!dr.ok) return dr;
      // `recordDecision` answers the canonical typed id (`dcr_01M4K…`); every decision-record column in the schema
      // is `uuid`, so anything bound into SQL takes the database form. Writing the typed form raises
      // `invalid input syntax for type uuid`, which aborts the transaction and then surfaces as the abort
      // (`25P02`) rather than as the type error — the real cause hidden behind its own consequence. Events keep the
      // typed form (00 §9.1), and `recordAudit` accepts either since the shared fix in `packages/db/src/audit.ts`.
      const decisionRecordId = toUuid(dr.value.decisionRecordId);
      const releaseId = await newId(w);
      let slaClockId: string | null = null;
      if (!initialWithoutPractitioners) {
        const clock = await startClock(w, {
          clockCode: 'SLA-RULE-GRACE', subjectType: 'standard_release', subjectId: releaseId, targetValue: minDays, parameterVersionRef: versionRef, labOrgId: standard.labOrgId,
          dueAt: effectiveAt, startDecisionRecordId: decisionRecordId, actorKind: 'staff', actorId: ctx.actor.userId, correlationId: ctx.actor.correlationId,
        });
        if (!clock.ok) return labsFail('RULE_GRACE_CLOCK_UNAVAILABLE', clock.error.details as Record<string, unknown>);
        slaClockId = clock.value.clockId;
      }
      if (!(await scheduleVersion(w, version.id, effectiveAt))) return labsFail('INVALID_TRANSITION');
      await insertRelease(w, {
        id: releaseId, slaClockId, labOrgId: standard.labOrgId, standardId: standard.id, standardVersionId: version.id, previousVersionId: previous?.id ?? null,
        changeType: input.changeType, reason: input.reasonForPractitioners, publishedAt, effectiveAt, graceEndsAt, minGraceParameterKey: graceKey, minGraceDaysApplied: minDays,
        requiresRetraining: input.requiresRetraining, refresherTrainingModuleId: input.refresherTrainingModuleId, recalibrationRequested: input.recalibrationRequested,
        goldSetImpact: input.goldSetImpact, affectedEngagementIds: affected.map((e) => e.id), inFlightBriefCount: inFlight?.inFlightBriefCount ?? 0,
        publishedByUserId: userOf(ctx.actor), secondApproverUserId: input.secondApproverUserId, legalApproverUserId: input.legalApproverUserId, decisionRecordId,
      });
      const noticeIds: string[] = [];
      if (!initialWithoutPractitioners) {
        for (const e of affected) {
          const urgent = input.changeType === 'safety_urgent';
          const n = await issueInternalNotice(ctx, w, {
            labOrgId: standard.labOrgId, engagementId: e.id, timeZone: e.timeZone, noticeType: 'standard_release',
            title: `${urgent ? 'Urgent change: ' : ''}${standard.title} v${version.versionLabel}`,
            whatChanges: `Standard v${version.versionLabel} applies to briefs reserved from ${effectiveAt.slice(0, 10)}. Briefs pinned to the earlier version may be submitted until ${graceEndsAt.slice(0, 10)} and are judged under that version.`,
            why: input.reasonForPractitioners, options: ['accept', 'ask_question', 'decline_with_wind_down'], effectiveAt, requiresAcknowledgement: true,
            standardReleaseId: releaseId, decisionRecordId, recipientCount: countMap.get(e.id)?.activePlacements ?? 0,
          });
          if (!n.ok) return n;
          noticeIds.push(n.value.noticeId);
        }
      }
      const emitted = await ctx.emit(
        LabsStandardReleasePublished,
        {
          standard_release_id: tid('rel', releaseId), standard_version_id: tid('std', version.id), previous_version_id: previous ? tid('std', previous.id) : null,
          change_type: input.changeType, effective_at: effectiveAt, grace_ends_at: graceEndsAt, engagement_ids: affected.map((e) => tid('eng', e.id)),
          requires_retraining: input.requiresRetraining, recalibration_requested: input.recalibrationRequested,
        },
        { aggregateId: releaseId, tenantId: standard.labOrgId },
      );
      if (!emitted.ok) return emitted;
      await ctx.recordAudit({ action: 'publish', objectType: 'standard_release', objectId: releaseId, labOrgId: standard.labOrgId, projectId: standard.projectId, decisionRecordId, clientVisibility: 'visible', details: { change_type: input.changeType, version_label: version.versionLabel } });
      let live = false;
      if (Date.parse(effectiveAt) <= Date.parse(publishedAt)) {
        const effective = await makeEffectiveInTx(ctx, w, releaseId);
        if (!effective.ok) return effective;
        live = effective.value;
      }
      return ok({ standardReleaseId: releaseId, effectiveAt, graceEndsAt, noticeIds, live });
    });
  },
});
