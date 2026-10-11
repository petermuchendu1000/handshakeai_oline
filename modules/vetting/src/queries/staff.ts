/**
 * Staff queries (12 §5.2): GetApplicantQueue (A-02), GetApplicantCase (A-03), GetVettingQueueCounts (A-01 via 25).
 * Staff visibility is RLS (`applications:read`, field-scoped, aal2); AI summaries need `ai_assist:read` and never
 * include `outcome_hint` (column not granted); screening transcripts need `screening:read`; recordings only through
 * RevealScreeningRecording.
 */
import { defineQuery, ok, type QueryContext } from '@pantheons/kernel';
import type { z } from 'zod';
import { GetApplicantCase, GetApplicantQueue, GetVettingQueueCounts } from '@pantheons/contracts/vetting';
import { previewChecklist, reasonCodesFor, OUTCOMES } from '../domain/decision';
import { listApplicationsWhere, listEvents, listSteps, getApplication, type ApplicationRow } from '../infra/applications-repo';
import { attemptsDue, criteriaOf, currentResults, listAttempts } from '../infra/attempts-repo';
import { decisionsOf, listCaseNotes, listDrafts, openDraftFor } from '../infra/decisions-repo';
import { getScreening, latestAiSummary } from '../infra/other-repos';
import { flagOn } from '../infra/parameters';
import { listQualifications } from '../infra/qualifications-repo';
import { sql } from '../infra/rows';
import { readTexts } from '../infra/texts';
import { callUpstream, GetConflictExclusions, GetPanelCapacity, GetProfile, GetVerificationStatus, ListReasonCodes } from '../infra/upstream';
import { bandLabel, bandsForVersions, stepViews, taxonomyLabels } from './views';
import { renderS25Fallback, messageForOutcome } from '../infra/s25';

const isStaff = (actor: { kind: string }) => actor.kind === 'staff';
const DAY = 86_400_000;

async function staffCanRead(ctx: QueryContext, permission: string, fieldId: string | null): Promise<boolean> {
  const rows = await sql(ctx.tx)<{ ok: boolean }[]>`select app.staff_can(${permission}, null, ${fieldId}::uuid) as ok`;
  return rows[0]?.ok === true;
}

async function rowFor(ctx: QueryContext, app: ApplicationRow, labels: Map<string, string>) {
  const steps = await listSteps(ctx.tx, [app.id]);
  const counted = steps.filter((s) => s.kind !== 'decision' && s.requirement !== 'optional');
  const attempts = await listAttempts(ctx.tx, { practitionerId: app.practitionerId });
  const results = await currentResults(ctx.tx, { attemptIds: attempts.map((a) => a.id) });
  const result = results[0] ?? null;
  const { bands } = await bandsForVersions(ctx, result ? [result.qualificationVersionId] : []);
  const events = await listEvents(ctx.tx, app.id);
  const pauses = events.map((e) => e.facts['pause_decision_record_id']).filter((v): v is string => typeof v === 'string');
  const draft = await openDraftFor(ctx.tx, app.id);
  const ai = await latestAiSummary(ctx.tx, app.id);
  return {
    applicationId: app.id, ref: app.ref, pseudonym: null, fieldId: app.fieldId, fieldLabel: labels.get(app.fieldId) ?? null, targetType: app.targetType, targetTitle: null,
    status: app.status, stepsDone: counted.filter((s) => s.status === 'done' || s.status === 'not_required').length, stepsTotal: counted.length, blockedReason: app.blockedReason,
    bandCode: result?.bandCode ?? null, bandLabel: result ? bandLabel(bands(result.qualificationVersionId), result.bandCode) : null,
    daysInQueue: Math.max(0, Math.floor((Date.parse(ctx.now) - Date.parse(app.completedAt ?? app.createdAt)) / DAY)), decisionDueOn: app.decisionDueOn, isOverdue: app.isOverdue,
    isPaused: app.status === 'information_requested', pauseDecisionRecordIds: pauses, assignedTo: app.assignedTo, hasAiSummary: ai?.status === 'ready', draftOrigin: draft?.origin ?? null, draftId: draft?.id ?? null,
  };
}

export const getApplicantQueue = defineQuery(GetApplicantQueue, {
  authorize: isStaff,
  handler: async (ctx, input) => {
    const labels = await taxonomyLabels(ctx);
    const statusesFor = { ready: ['under_review'], waiting_applicant: ['information_requested'], in_progress: ['in_progress'], decided_recently: ['decided'], all: ['in_progress', 'under_review', 'information_requested', 'decided'] } as const;
    const pick = async (statuses: readonly ('in_progress' | 'under_review' | 'information_requested' | 'decided')[]) =>
      listApplicationsWhere(ctx.tx, { statuses, ...(input.fieldId ? { fieldId: input.fieldId } : {}), limit: 500 });
    const [ready, waiting, inProgress, decided] = await Promise.all([pick(['under_review']), pick(['information_requested']), pick(['in_progress']), pick(['decided'])]);
    const weekAgo = Date.parse(ctx.now) - 7 * DAY;
    const recent = decided.filter((a) => Date.parse(a.createdAt) >= weekAgo || a.currentDecisionId !== null);
    const chosen = (await pick(statusesFor[input.status])).slice(0, input.limit);
    const rows = [];
    for (const app of chosen.sort((a, b) => (a.decisionDueOn ?? '9999').localeCompare(b.decisionDueOn ?? '9999'))) rows.push(await rowFor(ctx, app, labels));
    const panels = [...new Set([...ready, ...inProgress].map((a) => a.panelId))].slice(0, 10);
    const demand = [];
    for (const panelId of panels) {
      const c = await callUpstream(ctx.query, ctx.tx, GetPanelCapacity, { panelId });
      const fieldId = [...ready, ...inProgress].find((a) => a.panelId === panelId)?.fieldId ?? '';
      demand.push({ panelId, fieldLabel: labels.get(fieldId) ?? null, intakeStatus: c.available ? c.value.intakeStatus : null, placesRemaining: c.available ? c.value.placesRemaining : null, asOf: c.available ? c.value.asOf : null, available: c.available });
    }
    const capacityDrafts = (await listDrafts(ctx.tx, { origin: 'capacity_rule', statuses: ['drafting'], applicationIds: ready.map((a) => a.id), limit: 200 })).map((d) => ({
      draftId: d.id, applicationId: d.applicationId, ref: ready.find((a) => a.id === d.applicationId)?.ref ?? '', bandCode: d.bandCode, whatWouldChange: d.whatWouldChange,
    }));
    const graded = await attemptsDue(ctx.tx, 'handover', ctx.now, 100);
    const quals = await listQualifications(ctx.tx, { ids: [...new Set(graded.map((a) => a.qualificationId))] });
    const resultsToIssue = graded.map((a) => ({ attemptId: a.id, qualificationName: quals.find((q) => q.id === a.qualificationId)?.name ?? '', proposedBandCode: a.proposedBandCode, graderId: a.graderId, submittedAt: a.submittedAt }));
    return ok({ rows, counts: { ready: ready.length, waitingApplicant: waiting.length, inProgress: inProgress.length, decidedRecently: recent.length }, demand, capacityDrafts, resultsToIssue });
  },
});

/** The A-03 projection of 11's `GetProfile`: practice facts only (no identity, CV internals, links or pseudonyms). */
function applicantProfile(p: z.output<(typeof GetProfile)['output']>): Record<string, unknown> {
  return {
    status: p.status,
    profileConfirmedAt: p.profileConfirmedAt,
    lastUpdatedAt: p.lastUpdatedAt,
    fields: p.fields.map((f) => ({ label: f.label, isPrimary: f.isPrimary, yearsInPractice: f.yearsInPractice, isCurrentPractice: f.isCurrentPractice })),
    languages: p.languages.map((l) => ({ code: l.code, level: l.level })),
    experience: p.experience.map((e) => ({ role: e.role, organisation: e.organisation, startOn: e.startOn, endOn: e.endOn, isCurrent: e.isCurrent, confirmed: e.confirmed })),
    education: p.education.map((e) => ({ degree: e.degree, institution: e.institution, completedYear: e.completedYear, confirmed: e.confirmed })),
  };
}

export const getApplicantCase = defineQuery(GetApplicantCase, {
  authorize: isStaff,
  handler: async (ctx, input) => {
    const app = await getApplication(ctx.tx, input.applicationId);
    if (!app) return ok(null);
    const labels = await taxonomyLabels(ctx);
    const row = await rowFor(ctx, app, labels);
    const steps = await listSteps(ctx.tx, [app.id]);
    const profile = await callUpstream(ctx.query, ctx.tx, GetProfile, { practitionerId: app.practitionerId });
    const verification = await callUpstream(ctx.query, ctx.tx, GetVerificationStatus, { practitionerId: app.practitionerId });
    const attempts = await listAttempts(ctx.tx, { practitionerId: app.practitionerId });
    const results = await currentResults(ctx.tx, { attemptIds: attempts.map((a) => a.id) });
    const { versions, bands } = await bandsForVersions(ctx, attempts.map((a) => a.qualificationVersionId));
    const quals = await listQualifications(ctx.tx, { ids: [...new Set(attempts.map((a) => a.qualificationId))] });
    const criteria = await criteriaOf(ctx.tx, results.map((r) => r.id));
    const texts = await readTexts(ctx.tx, criteria.map((c) => c.reasonSha256));
    const resultViews = attempts.map((a) => {
      const r = results.find((x) => x.attemptId === a.id) ?? null;
      const v = versions.get(a.qualificationVersionId);
      const b = bands(a.qualificationVersionId);
      return {
        attemptId: a.id, qualificationName: quals.find((q) => q.id === a.qualificationId)?.name ?? '', attemptStatus: a.status, outcome: r?.outcome ?? null,
        bandCode: r?.bandCode ?? null, bandLabel: r ? bandLabel(b, r.bandCode) : null, thresholdBandCode: v?.thresholdBandCode ?? null,
        criteria: r && v ? v.criteria.map((c) => {
          const row = criteria.find((x) => x.resultId === r.id && x.criterionKey === c.key);
          return { key: c.key, label: c.label, bandCode: row?.bandCode ?? '', bandLabel: row ? bandLabel(b, row.bandCode) : null, reason: row ? (texts.get(row.reasonSha256) ?? null) : null, evidenceSubmissionId: row?.evidenceSubmissionId ?? null, evidenceAnchor: (row?.evidenceAnchor as Record<string, unknown> | null) ?? null, clauseId: row?.clauseId ?? null };
        }) : [],
        estimateMinSeconds: v?.estimateMinSeconds ?? null, estimateMaxSeconds: v?.estimateMaxSeconds ?? null,
      };
    });
    const conv = attempts.length > 0 ? await getScreening(ctx.tx, { attemptId: attempts[0]?.id as string }) : null;
    const canAi = await staffCanRead(ctx, 'ai_assist:read', app.fieldId);
    const ai = canAi ? await latestAiSummary(ctx.tx, app.id) : null;
    const conflict = await callUpstream(ctx.query, ctx.tx, GetConflictExclusions, { caseType: 'application', caseId: app.id });
    const notes = await listCaseNotes(ctx.tx, app.id);
    const draft = await openDraftFor(ctx.tx, app.id);
    const capacity = await callUpstream(ctx.query, ctx.tx, GetPanelCapacity, { panelId: app.panelId });
    const currentBand = results[0]?.bandCode ?? null;
    const decisions = await decisionsOf(ctx.tx, app.id);
    const decisionTexts = await readTexts(ctx.tx, decisions.flatMap((d) => [d.reasoningSha256, d.whatWouldChangeSha256]));
    const allBands = attempts.flatMap((a) => bands(a.qualificationVersionId));
    const reasonCodes = await callUpstream(ctx.query, ctx.tx, ListReasonCodes, { family: 'APP' });
    const codes = Object.fromEntries(OUTCOMES.map((o) => [o, reasonCodesFor(o)])) as Record<(typeof OUTCOMES)[number], string[]>;
    // 18 answers `{ version, codes }`, not a bare array: the local copy's array shape meant A-03 never offered the
    // published taxonomy's codes, only 12's compiled-in list.
    if (reasonCodes.available) for (const o of OUTCOMES) codes[o] = [...new Set([...codes[o], ...reasonCodes.value.codes.map((c) => `APP/${c.code}`).filter((c) => o === 'admit' || o === 'need_info' || codes[o].includes(c))])];
    const preview = draft && draft.reasonCode
      ? renderS25Fallback(messageForOutcome(draft.outcome), { ref: app.ref, targetLabel: labels.get(app.fieldId) ?? app.ref, bandLabel: bandLabel(allBands, draft.bandCode), reasonLabel: draft.reasonCode, reasoning: draft.reasoning, whatWouldChange: draft.whatWouldChange })
      : null;
    return ok({
      application: { ...row, practitionerId: app.practitionerId, engagementId: app.engagementId, panelId: app.panelId, createdAt: app.createdAt, completedAt: app.completedAt, lockVersion: app.lockVersion },
      steps: await stepViews(ctx, steps),
      // A-03 reviews an applicant's practice, so the card carries the practice facts and nothing else. 11 masks
      // its own answer for staff (`identity` null, `masked` set), and this projection keeps the rest of 11's
      // answer — CV parse state, links, pseudonyms, the owner-only identity block — out of 12's payload (X10,
      // PRF-6, principle 4). The local descriptor this replaces invented `headline`, `yearsOfPractice` and
      // `currentRole`, and typed `fields` and `languages` as string arrays, so 11's answer failed the re-parse
      // and this card showed no profile at all.
      profile: profile.available ? applicantProfile(profile.value) : null,
      // 11's field names: `typeLabel`, and `verifiedAt` as an instant (A-03 shows the day it was verified).
      credentials: verification.available ? verification.value.credentials.map((c) => ({ label: c.typeLabel, status: c.status, method: c.method ?? null, verifiedOn: c.verifiedAt !== null ? c.verifiedAt.slice(0, 10) : null })) : null,
      results: resultViews,
      screening: conv ? { conversationId: conv.id, format: conv.format, status: conv.status, transcriptAvailable: conv.transcriptFileId !== null, recordingDeleteOn: conv.recordingDeleteOn, recordingDeleted: conv.recordingDeletedAt !== null, flaggedReason: conv.flaggedReason } : null,
      aiSummary: ai ? { summaryId: ai.id, status: ai.status, model: ai.model, generatedAt: ai.generatedAt, claims: (ai.claims ?? []).map((c) => ({ text: c.text, evidenceRefs: c.evidence_refs })) } : null,
      aiAssistEnabled: await flagOn(ctx.flags, 'vetting.ai_assist'),
      conflict: { checked: conflict.available, excludedSelf: conflict.available && ctx.actor.userId !== null && conflict.value.some((e) => e.userId === ctx.actor.userId) },
      notes: notes.map((n) => ({ noteId: n.id, authorId: n.authorId, body: n.body, createdAt: n.createdAt })),
      draft: draft ? {
        draftId: draft.id, origin: draft.origin, outcome: draft.outcome, reasonCode: draft.reasonCode, reasoning: draft.reasoning, whatWouldChange: draft.whatWouldChange, bandCode: draft.bandCode,
        status: draft.status, requiresSecondReview: draft.requiresSecondReview, preparedBy: draft.preparedBy, previewSnapshotSha256: draft.previewSnapshotSha256,
        preview: preview ? { subject: preview.subject, text: preview.text, templateVersionId: 'vetting.s25.fallback.v1' } : null,
        checklist: previewChecklist({ outcome: draft.outcome, reasonCode: draft.reasonCode, reasoning: draft.reasoning, whatWouldChange: draft.whatWouldChange, hasBand: draft.bandCode !== null, resultExists: currentBand !== null }),
        capacity: draft.capacitySnapshot ? { intakeStatus: String(draft.capacitySnapshot['intakeStatus'] ?? ''), placesRemaining: Number(draft.capacitySnapshot['placesRemaining'] ?? 0), asOf: String(draft.capacitySnapshot['asOf'] ?? '') } : null,
        lockVersion: draft.lockVersion,
      } : null,
      reasonCodes: codes,
      currentBandCode: currentBand,
      missingEvidence: steps.filter((s) => s.kind !== 'decision' && s.requirement !== 'optional' && (s.status === 'waiting_on_us' || s.status === 'in_progress')).map((s) => s.kind),
      decisions: decisions.map((d) => ({
        decisionId: d.id, outcome: d.outcome, reasonCode: d.reasonCode, bandCode: d.bandCode, bandLabel: bandLabel(allBands, d.bandCode),
        whatWouldChange: d.whatWouldChangeSha256 ? (decisionTexts.get(d.whatWouldChangeSha256) ?? null) : null, decidedByRoleLabel: d.decidedByRoleLabel, reviewRoute: d.reviewRoute,
        reviewDeadlineOn: d.reviewDeadlineOn, reapplyAvailableOn: d.reapplyAvailableOn, decisionRecordId: d.decisionRecordId, cause: d.cause, issuedAt: d.issuedAt,
        decidedBy: d.decidedBy, secondApproverId: d.secondApproverId, reasoning: decisionTexts.get(d.reasoningSha256) ?? null,
      })),
      capacity: capacity.available ? { intakeStatus: capacity.value.intakeStatus, placesRemaining: capacity.value.placesRemaining, asOf: capacity.value.asOf } : null,
    });
  },
});

export const getVettingQueueCounts = defineQuery(GetVettingQueueCounts, {
  authorize: (actor) => actor.kind === 'staff' || actor.kind === 'system',
  handler: async (ctx) => {
    const under = await listApplicationsWhere(ctx.tx, { statuses: ['under_review'], limit: 5000 });
    const paused = await listApplicationsWhere(ctx.tx, { statuses: ['information_requested'], limit: 5000 });
    const graded = await listAttempts(ctx.tx, { statuses: ['graded'], limit: 5000 });
    const second = await listDrafts(ctx.tx, { statuses: ['awaiting_second_review'], limit: 5000 });
    const oldest = (xs: readonly string[]) => (xs.length > 0 ? [...xs].sort()[0] ?? null : null);
    return ok([
      { queue: 'applicants' as const, count: under.length, oldestAt: oldest(under.map((a) => a.completedAt ?? a.createdAt)), breached: under.filter((a) => a.isOverdue).length },
      { queue: 'results_to_issue' as const, count: graded.length, oldestAt: oldest(graded.map((a) => a.submittedAt ?? a.startedAt)), breached: graded.filter((a) => a.isOverdue).length },
      { queue: 'second_reviews' as const, count: second.length, oldestAt: oldest(second.map((d) => d.createdAt)), breached: 0 },
      { queue: 'information_pauses' as const, count: paused.length, oldestAt: oldest(paused.map((a) => a.createdAt)), breached: paused.filter((a) => a.isOverdue).length },
    ]);
  },
});
