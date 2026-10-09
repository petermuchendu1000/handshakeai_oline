/**
 * Qualification queries (12 §5.2): ListQualifications (E-11; 19), GetQualification (E-11, E-12 intro),
 * GetQualificationRunSpec (15 sync), GetQualificationResult (E-14, E-28, S-25; 14, 16, 19, 22), GetResultIssueForm
 * (W-05, A-02), GetScreeningConversation (E-13). Owner, assigned grader and field-scoped staff read through RLS.
 */
import { defineQuery, ok, type QueryContext } from '@pantheons/kernel';
import {
  GetQualification,
  GetQualificationResult,
  GetQualificationRunSpec,
  GetResultIssueForm,
  GetScreeningConversation,
  ListQualifications,
} from '@pantheons/contracts/vetting';
import { proposeBand } from '../domain/qualification';
import { listApplicationsOf, listSteps } from '../infra/applications-repo';
import { criteriaOf, currentGrades, currentResults, getAttempt, getResult, listAttempts } from '../infra/attempts-repo';
import { getScreening } from '../infra/other-repos';
import { flagOn } from '../infra/parameters';
import { getQualification, listQualifications, usageCounts, type QualificationRow } from '../infra/qualifications-repo';
import { readTexts } from '../infra/texts';
import { callUpstream, GetRateCard } from '../infra/upstream';
import { bandLabel, bandList, bandsForVersions, decisionCards, taxonomyLabels } from './views';

async function summaries(ctx: QueryContext, quals: readonly QualificationRow[]) {
  const { versions } = await bandsForVersions(ctx, quals.map((q) => q.currentVersionId).filter((v): v is string => v !== null));
  const labels = await taxonomyLabels(ctx);
  const usage = await usageCounts(ctx.tx, quals.map((q) => q.id));
  const out = [];
  for (const q of quals) {
    const v = q.currentVersionId ? versions.get(q.currentVersionId) : undefined;
    const published = v && v.status !== 'draft' ? v : undefined;
    let payRate = null;
    if (published) {
      const rate = await callUpstream(ctx.query, ctx.tx, GetRateCard, { paySubject: 'qualification', fieldId: q.fieldId, level: null, payLocationGroup: null, at: ctx.now, rateCardId: published.rateCardId });
      if (rate.available && rate.value) payRate = { minor: String(rate.value.rateMinor), currency: rate.value.currency.toUpperCase(), unit: 'hour' as const };
    }
    out.push({
      qualificationId: q.id, slug: q.slug, name: q.name, fieldId: q.fieldId, fieldLabel: labels.get(q.fieldId) ?? null, status: q.status, versionId: published?.id ?? null,
      format: published?.format ?? null, description: published?.description ?? null, briefCount: published?.briefCount ?? null, estimateMinSeconds: published?.estimateMinSeconds ?? null,
      estimateMaxSeconds: published?.estimateMaxSeconds ?? null, payRate, maxAttempts: published?.maxAttempts ?? null, usedByEngagements: usage.get(q.id) ?? 0,
    });
  }
  return out;
}

export const listQualificationsQuery = defineQuery(ListQualifications, {
  handler: async (ctx, input) => {
    const quals = (await listQualifications(ctx.tx, input.fieldId ? { fieldId: input.fieldId } : {})).filter((q) => q.currentVersionId !== null);
    const available = await summaries(ctx, quals);
    if (ctx.actor.kind !== 'practitioner' || !ctx.actor.practitionerId) return ok({ available, requiredForApplications: [], attempts: [] });
    const practitionerId = ctx.actor.practitionerId;
    const apps = await listApplicationsOf(ctx.tx, practitionerId, true);
    const steps = await listSteps(ctx.tx, apps.map((a) => a.id));
    const required = steps
      .filter((s) => (s.kind === 'qualification' || s.kind === 'screening_conversation') && s.subjectId !== null && s.status !== 'done' && s.status !== 'not_required')
      .map((s) => ({ qualificationId: s.subjectId as string, applicationId: s.applicationId, applicationRef: apps.find((a) => a.id === s.applicationId)?.ref ?? '' }));
    const attempts = await listAttempts(ctx.tx, { practitionerId });
    const results = await currentResults(ctx.tx, { attemptIds: attempts.map((a) => a.id) });
    const { bands } = await bandsForVersions(ctx, attempts.map((a) => a.qualificationVersionId));
    return ok({
      available,
      requiredForApplications: required,
      attempts: attempts.map((a) => {
        const r = results.find((x) => x.attemptId === a.id);
        return {
          attemptId: a.id, qualificationId: a.qualificationId, status: a.status, startedAt: a.startedAt, resumeBy: a.resumeBy, resultDueOn: a.resultDueOn,
          outcome: r?.outcome ?? null, bandCode: r?.bandCode ?? null, bandLabel: r ? bandLabel(bands(a.qualificationVersionId), r.bandCode) : null,
          retakeAvailableOn: r?.retakeAvailableOn ?? null, validUntil: r?.validUntil ?? null,
          attemptsUsed: attempts.filter((x) => x.qualificationId === a.qualificationId && x.countsTowardLimit).length,
        };
      }),
    });
  },
});

export const getQualificationQuery = defineQuery(GetQualification, {
  handler: async (ctx, input) => {
    const q = await getQualification(ctx.tx, input.qualificationId);
    if (!q || q.currentVersionId === null) return ok(null);
    const [summary] = await summaries(ctx, [q]);
    const { versions, bands } = await bandsForVersions(ctx, [q.currentVersionId]);
    const v = versions.get(q.currentVersionId);
    if (!summary || !v) return ok(null);
    const b = bands(v.id);
    return ok({
      ...summary, aiToolsPolicy: v.aiToolsPolicy, proctoring: v.proctoring, resumeWindowDays: v.resumeWindowDays, cooloffDays: v.cooloffDays,
      thresholdBandCode: v.thresholdBandCode, thresholdBandLabel: bandLabel(b, v.thresholdBandCode), bands: bandList(b), criteria: v.criteria.map((c) => ({ key: c.key, label: c.label })),
      standardVersionId: v.standardVersionId,
    });
  },
});

export const getQualificationRunSpec = defineQuery(GetQualificationRunSpec, {
  authorize: (actor) => actor.kind === 'system' || actor.kind === 'practitioner',
  handler: async (ctx, input) => {
    const a = await getAttempt(ctx.tx, input.attemptId);
    if (!a) return ok(null);
    const q = await getQualification(ctx.tx, a.qualificationId);
    const { versions } = await bandsForVersions(ctx, [a.qualificationVersionId]);
    const v = versions.get(a.qualificationVersionId);
    if (!q || !v) return ok(null);
    return ok({
      attemptId: a.id, status: a.status, practitionerId: a.practitionerId, qualificationId: q.id, qualificationVersionId: v.id, fieldId: q.fieldId,
      itemPoolId: q.id, itemSetRef: v.itemSetRef, labOrgId: v.labOrgId, briefCount: v.briefCount, briefTypeIds: v.briefTypeIds, standardVersionId: v.standardVersionId,
      rateCardId: v.rateCardId, estimateMinSeconds: v.estimateMinSeconds, estimateMaxSeconds: v.estimateMaxSeconds, resumeBy: a.resumeBy, aiToolsPolicy: v.aiToolsPolicy, proctoring: v.proctoring,
    });
  },
});

export const getQualificationResultQuery = defineQuery(GetQualificationResult, {
  handler: async (ctx, input) => {
    let attemptId = input.attemptId ?? null;
    if (attemptId === null && input.resultId) attemptId = (await getResult(ctx.tx, input.resultId))?.attemptId ?? null;
    if (attemptId === null) return ok(null);
    const a = await getAttempt(ctx.tx, attemptId);
    if (!a) return ok(null);
    const q = await getQualification(ctx.tx, a.qualificationId);
    if (!q) return ok(null);
    const { versions, bands } = await bandsForVersions(ctx, [a.qualificationVersionId]);
    const v = versions.get(a.qualificationVersionId);
    const b = bands(a.qualificationVersionId);
    const r = input.resultId ? await getResult(ctx.tx, input.resultId) : ((await currentResults(ctx.tx, { attemptIds: [a.id] }))[0] ?? null);
    let result = null;
    if (r && v) {
      const criteria = await criteriaOf(ctx.tx, [r.id]);
      const texts = await readTexts(ctx.tx, [r.summarySha256, ...criteria.map((c) => c.reasonSha256)]);
      result = {
        resultId: r.id, outcome: r.outcome, bandCode: r.bandCode, bandLabel: bandLabel(b, r.bandCode), thresholdBandCode: r.thresholdBandCode, thresholdBandLabel: bandLabel(b, r.thresholdBandCode),
        bands: bandList(b), summary: texts.get(r.summarySha256) ?? null, isPartiallyGraded: r.isPartiallyGraded, decidedByRoleLabel: r.decidedByRoleLabel, decisionRecordId: r.decisionRecordId,
        cause: r.cause, supersedesResultId: r.supersedesResultId, challengeDeadlineOn: r.challengeDeadlineOn, retakeAvailableOn: r.retakeAvailableOn, validUntil: r.validUntil, issuedAt: r.issuedAt,
        criteria: v.criteria.map((c) => {
          const row = criteria.find((x) => x.criterionKey === c.key);
          return {
            key: c.key, label: c.label, bandCode: row?.bandCode ?? '', bandLabel: row ? bandLabel(b, row.bandCode) : null, reason: row ? (texts.get(row.reasonSha256) ?? null) : null,
            evidenceSubmissionId: row?.evidenceSubmissionId ?? null, evidenceAnchor: (row?.evidenceAnchor as Record<string, unknown> | null) ?? null, clauseId: row?.clauseId ?? null,
          };
        }),
      };
    }
    let decision = null;
    let panelId: string | null = null;
    if (a.applicationId) {
      const apps = ctx.actor.kind === 'practitioner' ? await listApplicationsOf(ctx.tx, a.practitionerId) : [];
      panelId = apps.find((x) => x.id === a.applicationId)?.panelId ?? null;
      const cards = await decisionCards(ctx, [a.applicationId], (code) => bandLabel(b, code));
      decision = [...(cards.get(a.applicationId) ?? [])].reverse().find((d) => d.outcome !== 'need_info') ?? null;
    }
    return ok({ attemptId: a.id, qualificationId: q.id, qualificationName: q.name, fieldId: q.fieldId, panelId, applicationId: a.applicationId, attemptStatus: a.status, resultDueOn: a.resultDueOn, isOverdue: a.isOverdue, result, decision });
  },
});

export const getResultIssueForm = defineQuery(GetResultIssueForm, {
  authorize: (actor) => actor.kind === 'practitioner' || actor.kind === 'staff',
  handler: async (ctx, input) => {
    const a = await getAttempt(ctx.tx, input.attemptId);
    if (!a) return ok(null);
    // Only the assigned grader among practitioners; staff through the field-scoped policy.
    if (ctx.actor.kind === 'practitioner' && a.graderId !== ctx.actor.practitionerId) return ok(null);
    const q = await getQualification(ctx.tx, a.qualificationId);
    const { versions, bands } = await bandsForVersions(ctx, [a.qualificationVersionId]);
    const v = versions.get(a.qualificationVersionId);
    if (!q || !v) return ok(null);
    const grades = await currentGrades(ctx.tx, a.id);
    const graded = grades.filter((g) => g.status === 'graded');
    const p = graded.length > 0 ? proposeBand(v.criteria, graded.map((g) => g.criterionBands ?? {}), bands(v.id), v.aggregationMethod) : null;
    return ok({
      attemptId: a.id, status: a.status, qualificationName: q.name, versionNo: v.versionNo, aggregationMethod: v.aggregationMethod, thresholdBandCode: v.thresholdBandCode,
      proposedBandCode: a.proposedBandCode, proposedPerCriterion: p?.perCriterion ?? {}, bands: bandList(bands(v.id)),
      criteria: v.criteria.map((c) => ({ key: c.key, label: c.label, clauseIds: c.clause_ids })),
      briefs: grades.map((g) => ({ briefId: g.briefId, submissionId: g.submissionId, status: g.status, criterionBands: g.criterionBands })),
      excludedBriefCount: a.excludedBriefCount, graderId: a.graderId,
    });
  },
});

export const getScreeningConversationQuery = defineQuery(GetScreeningConversation, {
  authorize: (actor) => actor.kind === 'practitioner' || actor.kind === 'staff',
  handler: async (ctx, input) => {
    const a = await getAttempt(ctx.tx, input.attemptId);
    if (!a) return ok(null);
    const q = await getQualification(ctx.tx, a.qualificationId);
    const { versions } = await bandsForVersions(ctx, [a.qualificationVersionId]);
    const v = versions.get(a.qualificationVersionId);
    if (!q || !v || v.format !== 'conversation') return ok(null);
    const conv = await getScreening(ctx.tx, { attemptId: a.id });
    if (ctx.actor.kind === 'staff' && conv?.interviewerStaffId !== ctx.actor.userId) return ok(null);
    const ai = await flagOn(ctx.flags, 'vetting.ai_screening');
    const rate = await callUpstream(ctx.query, ctx.tx, GetRateCard, { paySubject: 'qualification', fieldId: q.fieldId, level: null, payLocationGroup: null, at: ctx.now, rateCardId: v.rateCardId });
    return ok({
      attemptId: a.id, attemptStatus: a.status, qualificationName: q.name, estimateMinSeconds: v.estimateMinSeconds, estimateMaxSeconds: v.estimateMaxSeconds,
      payRate: rate.available && rate.value ? { minor: String(rate.value.rateMinor), currency: rate.value.currency.toUpperCase(), unit: 'hour' as const } : null,
      formatsAvailable: ['written', ...(ai ? (['ai_assisted'] as const) : []), 'live_person'] as ('written' | 'ai_assisted' | 'live_person')[],
      bookingLink: null,
      conversation: conv ? { conversationId: conv.id, format: conv.format, status: conv.status, scheduledAt: conv.scheduledAt, currentQuestionNo: conv.currentQuestionNo, accommodationRequested: conv.accommodationRequested, recordingDeleteOn: conv.recordingDeleteOn, lockVersion: conv.lockVersion } : null,
      resultDueOn: a.resultDueOn,
    });
  },
});
