/**
 * Authenticity signals and investigations (16 §3.10, §3.11, §4.10; C16, C9, C4; A-15, W-05 pin, L-13 flag).
 *
 * C9: only the allowlisted signal types exist; `details` holds statistics only (the database check
 * `ck_authenticity_signals__details_statistics_only` repeats the rule). AE-1 is checked here and re-counted by the
 * `authenticity_investigations__guard` trigger. Detector-only investigations can only be cleared. A restriction is
 * never imposed here: `restriction_proposed` emits `quality.investigation.finding_recorded` and 25 opens the case.
 */
import { defineCommand, hasStaffRole, isSystem, ok, type ActorContext, type CommandContext, type DbTransaction, type Result } from '@pantheons/kernel';
import { QualityAuthenticitySignalRecorded, QualityInvestigationFindingRecorded } from '@pantheons/contracts/quality';
import { z } from 'zod';
import {
  SIGNAL_CLASS,
  SIGNAL_RULE_VERSION,
  SIGNAL_TYPES,
  detailsAllowed,
  evidenceGaps,
  hasNonDetector,
  independentSignalCount,
  investigationStatusAfterLink,
  signalEnabled,
  type LinkedSignal,
  type SignalType,
} from '../domain/authenticity';
import { wordCount } from '../domain/review';
import { anyOf, isAuthenticityStaff, isLabMember, isPractitioner, labCan, practitionerIdOf, staffCan } from '../infra/access';
import { assessmentById, assessmentBySubmission } from '../infra/assessments';
import { insertInvestigation, insertSignal, investigationById, setSignalStatus, signalExists, signalsWhere, updateInvestigation, type InvestigationRow, type SignalRow } from '../infra/authenticity';
import { liveQualification } from '../infra/referees';
import { reviewById } from '../infra/reviews';
import { guarded, q, storeText } from '../infra/sql';
import { qualityPorts } from '../runtime';
import { addDays, param, plain, qfail, reasonIn, tid } from './common';

/** Referee pin: a written note of at least 30 words (16 §4.10 rule `referee_suspicion`). */
export const REFEREE_PIN_MIN_WORDS = 30;

const isLegalApprover = (a: ActorContext): boolean => hasStaffRole(a, 'legal_approver');

const HUMAN_TYPES: readonly SignalType[] = ['referee_suspicion', 'client_flag'];

async function signalSubject(ctx: CommandContext, w: DbTransaction, input: { signalType: SignalType; reviewId?: string | undefined; itemId?: string | undefined; submissionId?: string | undefined; subjectPractitionerId?: string | undefined }): Promise<Result<{ subject: string; labOrgId: string | null; submissionId: string | null; briefId: string | null; itemId: string | null }>> {
  if (input.signalType === 'referee_suspicion' && !isSystem(ctx.actor)) {
    if (!input.reviewId) return qfail('notFound');
    const review = await reviewById(w, input.reviewId);
    if (!review || review.refereePractitionerId !== practitionerIdOf(ctx.actor)) return qfail('notFound');
    const a = await assessmentById(w, review.assessmentId);
    if (!a) return qfail('notFound');
    return ok({ subject: a.authorPractitionerId, labOrgId: a.labOrgId, submissionId: a.submissionId, briefId: a.briefId, itemId: a.itemId });
  }
  if (input.signalType === 'client_flag' && !isSystem(ctx.actor)) {
    if (!input.itemId || !ctx.actor.labOrgId) return qfail('notFound');
    const rows = await q(w)<{ id: string }[]>`
      select id from quality.submission_assessments where item_id = ${input.itemId} and lab_org_id = ${ctx.actor.labOrgId} and status = 'accepted'
       order by decided_at desc nulls last limit 1`;
    const a = rows[0] ? await assessmentById(w, rows[0].id) : null;
    if (!a || a.labOrgId === null || !(await labCan(ctx.tx, a.labOrgId, 'lab_issues:write'))) return qfail('itemNotInProject');
    return ok({ subject: a.authorPractitionerId, labOrgId: a.labOrgId, submissionId: a.submissionId, briefId: a.briefId, itemId: a.itemId });
  }
  if (!isSystem(ctx.actor)) return qfail('notFound');
  if (input.submissionId) {
    const a = await assessmentBySubmission(w, input.submissionId);
    if (a) return ok({ subject: a.authorPractitionerId, labOrgId: a.labOrgId, submissionId: a.submissionId, briefId: a.briefId, itemId: a.itemId });
  }
  if (!input.subjectPractitionerId) return qfail('submissionNotFound');
  return ok({ subject: input.subjectPractitionerId, labOrgId: null, submissionId: input.submissionId ?? null, briefId: null, itemId: input.itemId ?? null });
}

export const RecordAuthenticitySignal = defineCommand({
  name: 'quality.RecordAuthenticitySignal',
  input: z.object({
    signalType: z.enum(SIGNAL_TYPES),
    reviewId: z.uuid().optional(),
    itemId: z.uuid().optional(),
    submissionId: z.uuid().optional(),
    subjectPractitionerId: z.uuid().optional(),
    strength: z.enum(['weak', 'moderate', 'strong']).optional(),
    score: z.number().finite().optional(),
    ruleId: z.string().regex(/^[A-Z0-9][A-Z0-9_.-]{0,63}$/).optional(),
    details: z.record(z.string(), z.union([z.number(), z.boolean(), z.string().max(64), z.null()])).default({}),
    /** Referee pin note or lab reason; stored as erasable text and never copied into `details`. */
    note: z.string().trim().max(5000).optional(),
    /** System rule: the project's AI-use policy allows the detected tool, or the signal duplicates another. */
    suppressedReason: z.enum(['policy_allows_tool', 'duplicate', 'rule_retired']).optional(),
  }),
  output: z.object({ signalId: z.uuid(), status: z.enum(['recorded', 'suppressed']), existing: z.boolean() }),
  consequential: false,
  errors: ['QUALITY.SIGNAL_TYPE_DISABLED', 'QUALITY.COMMENT_TOO_SHORT', 'QUALITY.ITEM_NOT_IN_PROJECT'],
  authorize: (a) => isSystem(a) || isPractitioner(a) || isLabMember(a),
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      if (!signalEnabled(input.signalType, { insertionSignalEnabled: false, detectorsEnabled: qualityPorts().detectorsEnabled })) return qfail('signalTypeDisabled', { signalType: input.signalType });
      if (!isSystem(ctx.actor) && !HUMAN_TYPES.includes(input.signalType)) return qfail('notFound');
      if (isPractitioner(ctx.actor) && input.signalType !== 'referee_suspicion') return qfail('notFound');
      if (isLabMember(ctx.actor) && input.signalType !== 'client_flag') return qfail('notFound');
      if (!detailsAllowed(input.details)) return qfail('specInvalid', { field: 'details' });
      if (input.signalType === 'referee_suspicion' && wordCount(input.note ?? '') < REFEREE_PIN_MIN_WORDS) return qfail('commentTooShort', { min: REFEREE_PIN_MIN_WORDS });
      if (input.signalType === 'client_flag' && (input.note ?? '').length < 3) return qfail('commentTooShort', { min: 1 });
      const s = await signalSubject(ctx, w, input);
      if (!s.ok) return s;
      const ruleId = input.ruleId ?? (HUMAN_TYPES.includes(input.signalType) ? null : `${input.signalType}`);
      if (ruleId && s.value.submissionId && (await signalExists(w, ruleId, s.value.submissionId))) {
        const existing = await signalsWhere(w, 'rule_id = $1 and submission_id = $2', [ruleId, s.value.submissionId]);
        const row = existing[0] as SignalRow;
        return ok({ signalId: row.id, status: row.status === 'suppressed' ? ('suppressed' as const) : ('recorded' as const), existing: true });
      }
      const status = isSystem(ctx.actor) && input.suppressedReason ? ('suppressed' as const) : ('recorded' as const);
      return guarded(w, async (sql) => {
        const details: Record<string, unknown> = { ...input.details };
        if (input.note) details.note_sha256 = await storeText(sql, input.note, s.value.labOrgId);
        const id = await insertSignal(sql, {
          labOrgId: s.value.labOrgId,
          subjectPractitionerId: s.value.subject,
          submissionId: s.value.submissionId,
          briefId: s.value.briefId,
          itemId: s.value.itemId,
          signalType: input.signalType,
          signalClass: SIGNAL_CLASS[input.signalType],
          strength: input.strength ?? 'moderate',
          score: input.score ?? null,
          ruleId,
          ruleVersion: ruleId ? SIGNAL_RULE_VERSION : null,
          details,
          status,
          suppressedReason: status === 'suppressed' ? (input.suppressedReason ?? null) : null,
          reportedByUserId: isSystem(ctx.actor) ? null : (ctx.actor.userId ?? null),
        });
        if (status === 'recorded') {
          const e = await ctx.emit(
            QualityAuthenticitySignalRecorded,
            { signal_id: tid('aus', id), subject_practitioner_id: tid('prc', s.value.subject), signal_type: input.signalType, signal_class: SIGNAL_CLASS[input.signalType] },
            { aggregateId: id, tenantId: s.value.labOrgId },
          );
          if (!e.ok) return e;
        }
        return ok({ signalId: id, status, existing: false });
      });
    }),
});

async function decideAllowed(ctx: CommandContext, labOrgId: string | null): Promise<boolean> {
  return isAuthenticityStaff(ctx.actor) && (await staffCan(ctx.tx, 'authenticity:decide', labOrgId));
}

function linked(signals: readonly SignalRow[]): LinkedSignal[] {
  return signals.map((s) => ({ signalType: s.signalType as SignalType, source: s.ruleId ?? s.reportedByUserId ?? s.id, status: s.status }));
}

export const CloseSignal = defineCommand({
  name: 'quality.CloseSignal',
  input: z.object({ signalIds: z.array(z.uuid()).min(1).max(100), reason: z.enum(['weak_isolated', 'explained', 'duplicate', 'policy_allows_tool']), note: z.string().trim().max(2000).optional() }),
  output: z.object({ closed: z.number().int() }),
  consequential: false,
  authorize: isAuthenticityStaff,
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const signals = await signalsWhere(w, 'id = any($1::uuid[])', [input.signalIds]);
      if (signals.length !== new Set(input.signalIds).size) return qfail('notFound');
      for (const s of signals) if (!(await decideAllowed(ctx, s.labOrgId))) return qfail('notFound');
      if (signals.some((s) => s.status !== 'recorded')) return qfail('invalidTransition');
      return guarded(w, async (sql) => {
        const n = await setSignalStatus(sql, input.signalIds, ['recorded'], 'closed', null);
        for (const s of signals) await ctx.recordAudit({ action: 'edit', objectType: 'authenticity_signal', objectId: s.id, labOrgId: s.labOrgId, subjectPractitionerId: s.subjectPractitionerId, clientVisibility: 'none', details: { to: 'closed', reason: input.reason } });
        return ok({ closed: n });
      });
    }),
});

async function relink(sql: Parameters<Parameters<typeof guarded>[1]>[0], w: DbTransaction, inv: InvestigationRow): Promise<string> {
  const all = await signalsWhere(w, 'investigation_id = $1', [inv.id]);
  const l = linked(all);
  const next = investigationStatusAfterLink(inv.status, l);
  await updateInvestigation(sql, inv.id, { status: next, independentSignalCount: independentSignalCount(l), hasNonDetectorSignal: hasNonDetector(l) });
  return next;
}

export const OpenInvestigation = defineCommand({
  name: 'quality.OpenInvestigation',
  input: z.object({ signalIds: z.array(z.uuid()).min(1).max(100), projectId: z.uuid().optional() }),
  output: z.object({ investigationId: z.uuid(), status: z.string() }),
  consequential: false,
  authorize: isAuthenticityStaff,
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const signals = await signalsWhere(w, 'id = any($1::uuid[])', [input.signalIds]);
      if (signals.length !== new Set(input.signalIds).size) return qfail('notFound');
      const subjects = new Set(signals.map((s) => s.subjectPractitionerId));
      if (subjects.size !== 1 || signals.some((s) => s.status !== 'recorded')) return qfail('invalidTransition');
      const labOrgId = signals.find((s) => s.labOrgId)?.labOrgId ?? null;
      if (!(await decideAllowed(ctx, labOrgId))) return qfail('notFound');
      return guarded(w, async (sql) => {
        const id = await insertInvestigation(sql, { labOrgId, subjectPractitionerId: [...subjects][0] as string, projectId: input.projectId ?? null });
        await setSignalStatus(sql, input.signalIds, ['recorded'], 'linked', id);
        const inv = (await investigationById(w, id, true)) as InvestigationRow;
        const status = await relink(sql, w, inv);
        await ctx.recordAudit({ action: 'create', objectType: 'authenticity_investigation', objectId: id, labOrgId, subjectPractitionerId: inv.subjectPractitionerId, clientVisibility: 'none', details: { signals: input.signalIds.length } });
        return ok({ investigationId: id, status });
      });
    }),
});

export const LinkSignal = defineCommand({
  name: 'quality.LinkSignal',
  input: z.object({ investigationId: z.uuid(), signalIds: z.array(z.uuid()).min(1).max(100) }),
  output: z.object({ investigationId: z.uuid(), status: z.string(), independentSignalCount: z.number().int() }),
  consequential: false,
  authorize: isAuthenticityStaff,
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const inv = await investigationById(w, input.investigationId, true);
      if (!inv || !(await decideAllowed(ctx, inv.labOrgId))) return qfail('notFound');
      if (inv.status === 'decided') return qfail('invalidTransition');
      const signals = await signalsWhere(w, 'id = any($1::uuid[])', [input.signalIds]);
      if (signals.length !== new Set(input.signalIds).size || signals.some((s) => s.subjectPractitionerId !== inv.subjectPractitionerId || s.status !== 'recorded')) return qfail('invalidTransition');
      return guarded(w, async (sql) => {
        await setSignalStatus(sql, input.signalIds, ['recorded'], 'linked', inv.id);
        const status = await relink(sql, w, inv);
        const after = (await investigationById(w, inv.id, true)) as InvestigationRow;
        return ok({ investigationId: inv.id, status, independentSignalCount: after.independentSignalCount });
      });
    }),
});

/**
 * The practitioner is asked for their account through a Legal-approved template (22). The message itself is sent
 * by 22 on `quality.investigation.account_requested` once that contract exists (reported gap); the request time
 * and template version are recorded here so the AE-1 response window runs from now.
 */
export const RequestInvestigationAccount = defineCommand({
  name: 'quality.RequestInvestigationAccount',
  input: z.discriminatedUnion('mode', [
    z.object({ mode: z.literal('request'), investigationId: z.uuid(), templateVersionId: z.uuid() }),
    /** Legal approves the waiver themselves (prejudice to an active fraud investigation); recorded as the approver. */
    z.object({ mode: z.literal('waive'), investigationId: z.uuid(), reason: z.literal('prejudice_to_active_fraud_investigation') }),
  ]),
  output: z.object({ investigationId: z.uuid(), status: z.string(), responseDueAt: z.string().nullable() }),
  consequential: false,
  authorize: anyOf(isAuthenticityStaff, isLegalApprover),
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const inv = await investigationById(w, input.investigationId, true);
      if (!inv) return qfail('notFound');
      if (inv.status !== 'open') return qfail('invalidTransition');
      if (input.mode === 'waive') {
        if (!isLegalApprover(ctx.actor) || !ctx.actor.userId) return qfail('notFound');
        const approver = ctx.actor.userId;
        return guarded(w, async (sql) => {
          await updateInvestigation(sql, inv.id, { status: 'analysis', waived: true, waiverApproverId: approver });
          await ctx.recordAudit({ action: 'edit', objectType: 'authenticity_investigation', objectId: inv.id, labOrgId: inv.labOrgId, subjectPractitionerId: inv.subjectPractitionerId, clientVisibility: 'none', details: { to: 'analysis', waiver: input.reason } });
          return ok({ investigationId: inv.id, status: 'analysis', responseDueAt: null });
        });
      }
      if (!(await decideAllowed(ctx, inv.labOrgId))) return qfail('notFound');
      const days = await param(ctx, 'quality.investigation_account_days');
      if (!days.ok) return days;
      return guarded(w, async (sql) => {
        await updateInvestigation(sql, inv.id, { status: 'awaiting_account', accountRequestedAt: ctx.now });
        await ctx.recordAudit({ action: 'edit', objectType: 'authenticity_investigation', objectId: inv.id, labOrgId: inv.labOrgId, subjectPractitionerId: inv.subjectPractitionerId, clientVisibility: 'none', details: { to: 'awaiting_account', template_version_id: input.templateVersionId } });
        return ok({ investigationId: inv.id, status: 'awaiting_account', responseDueAt: addDays(ctx.now, days.value) });
      });
    }),
});

/** The practitioner's account (their own words, through the template reply) or the window ending moves to analysis. */
export const RecordInvestigationAccount = defineCommand({
  name: 'quality.RecordInvestigationAccount',
  input: z.object({ investigationId: z.uuid(), accountText: z.string().trim().min(1).max(20000).optional(), windowEnded: z.boolean().default(false) }),
  output: z.object({ investigationId: z.uuid(), status: z.literal('analysis') }),
  consequential: false,
  authorize: anyOf(isAuthenticityStaff, isPractitioner, isSystem),
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const inv = await investigationById(w, input.investigationId, true);
      if (!inv) return qfail('notFound');
      if (isPractitioner(ctx.actor) && inv.subjectPractitionerId !== practitionerIdOf(ctx.actor)) return qfail('notFound');
      if (isAuthenticityStaff(ctx.actor) && !(await decideAllowed(ctx, inv.labOrgId))) return qfail('notFound');
      if (inv.status !== 'awaiting_account') return qfail('invalidTransition');
      if (!input.accountText) {
        const days = await param(ctx, 'quality.investigation_account_days');
        if (!days.ok) return days;
        const due = addDays(inv.accountRequestedAt ?? ctx.now, days.value);
        if (!input.windowEnded || due > ctx.now) return qfail('invalidTransition', { reason: 'account_window_open', dueAt: due });
      }
      return guarded(w, async (sql) => {
        const sha = input.accountText ? await storeText(sql, input.accountText, inv.labOrgId) : null;
        await updateInvestigation(sql, inv.id, { status: 'analysis', ...(input.accountText ? { accountReceivedAt: ctx.now } : {}) });
        await ctx.recordAudit({ action: 'edit', objectType: 'authenticity_investigation', objectId: inv.id, labOrgId: inv.labOrgId, subjectPractitionerId: inv.subjectPractitionerId, clientVisibility: 'none', details: { to: 'analysis', account_sha256: sha, window_ended: !input.accountText } });
        return ok({ investigationId: inv.id, status: 'analysis' as const });
      });
    }),
});

const OUTCOME_REASON = { cleared: 'no_substitution_found', coaching: 'coaching_offered', restriction_proposed: 'evidence_standard_met' } as const;

export const RecordInvestigationFinding = defineCommand({
  name: 'quality.RecordInvestigationFinding',
  input: z.object({
    investigationId: z.uuid(),
    outcome: z.enum(['cleared', 'coaching', 'restriction_proposed']),
    analysis: z.string().trim().min(40).max(20000),
    /** Platform files (clean, hashed) to attach as standing evidence items (AE-1 item 5). */
    evidenceFiles: z.array(z.object({ fileId: z.uuid(), mediaKind: z.enum(['document', 'image', 'text', 'audio', 'video', 'data']), description: z.string().trim().max(500).optional(), visible: z.boolean().default(true), redactionReasonCode: z.string().optional() })).max(20).default([]),
    aiUsePolicyRef: z.string().trim().min(1).max(200).optional(),
    /** For expert content: a field-qualified Referee, not the reporting Referee (AE-1 item 3). */
    coSignRefereePractitionerId: z.uuid().optional(),
  }),
  output: z.object({ investigationId: z.uuid(), outcome: z.string(), decisionRecordId: z.string(), evidenceItemIds: z.array(z.uuid()) }),
  consequential: true,
  reasonFamily: 'AUTH',
  commitments: ['C16', 'C9', 'C4'],
  errors: ['QUALITY.EVIDENCE_STANDARD_NOT_MET', 'QUALITY.DETECTOR_ONLY'],
  authorize: isAuthenticityStaff,
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const inv = await investigationById(w, input.investigationId, true);
      if (!inv || !(await decideAllowed(ctx, inv.labOrgId))) return qfail('notFound');
      const allowedFrom: Record<typeof input.outcome, readonly string[]> = { cleared: ['open', 'needs_corroboration', 'analysis'], coaching: ['open', 'analysis'], restriction_proposed: ['analysis'] };
      if (inv.status === 'needs_corroboration' && input.outcome !== 'cleared') return qfail('detectorOnly');
      if (!allowedFrom[input.outcome].includes(inv.status)) return qfail('invalidTransition');
      const signals = await signalsWhere(w, 'investigation_id = $1', [inv.id]);
      const reporting = new Set(signals.filter((s) => s.signalType === 'referee_suspicion').map((s) => s.reportedByUserId));
      const assessment = signals.find((s) => s.submissionId) ? await assessmentBySubmission(w, signals.find((s) => s.submissionId)?.submissionId as string) : null;
      let coSigned = false;
      if (input.coSignRefereePractitionerId && assessment) {
        const qual = await liveQualification(w, input.coSignRefereePractitionerId, assessment.fieldId);
        const reporterPractitioners = await q(w)<{ p: string }[]>`select referee_practitioner_id as p from quality.reviews where submission_id = ${assessment.submissionId}`;
        coSigned = qual?.status === 'active' && !reporterPractitioners.some((r) => r.p === input.coSignRefereePractitionerId && reporting.size > 0);
      }
      const days = inv.accountRequestedAt ? await param(ctx, 'quality.investigation_account_days') : null;
      if (days && !days.ok) return days;
      if (input.outcome === 'restriction_proposed') {
        const gaps = evidenceGaps({
          signals: linked(signals),
          hasWrittenAnalysis: true,
          expertCoSignRequired: assessment !== null,
          expertCoSigned: coSigned,
          accountRequestedAt: inv.accountRequestedAt,
          accountReceivedAt: inv.accountReceivedAt,
          accountWindowEnded: inv.accountRequestedAt !== null && days !== null && days.ok && addDays(inv.accountRequestedAt, days.value) <= ctx.now,
          waivedWithLegalApproval: inv.accountRequestWaived,
          evidenceItemCount: inv.evidenceItemIds.length + input.evidenceFiles.length,
          aiUsePolicyRef: input.aiUsePolicyRef ?? inv.aiUsePolicyRef,
        });
        if (gaps.includes('detector_only')) return qfail('detectorOnly');
        if (gaps.length > 0) return qfail('evidenceStandardNotMet', { gaps });
      }
      return guarded(w, async (sql) => {
        const evidenceIds: string[] = [...inv.evidenceItemIds];
        const evidenceRefs: { evidenceItemId: string; visible: boolean; redactionReasonCode?: string }[] = [];
        for (const f of input.evidenceFiles) {
          const payload = {
            fileId: f.fileId, source: 'authenticity_investigation', sourceRef: { type: 'authenticity_investigation', id: inv.id }, mediaKind: f.mediaKind,
            description: f.description ?? null, locale: 'en', capturedBy: { kind: ctx.actor.kind, userId: ctx.actor.userId ?? null }, actor: { kind: ctx.actor.kind, systemJob: null },
            subjectPractitionerId: inv.subjectPractitionerId, labOrgId: inv.labOrgId, correlationId: ctx.actor.correlationId,
          };
          const rows = await sql<{ evidence_item_id: string }[]>`select evidence_item_id from standing.attach_evidence(${sql.json(payload as never)})`;
          const id = (rows[0] as { evidence_item_id: string }).evidence_item_id;
          if (!evidenceIds.includes(id)) evidenceIds.push(id);
          evidenceRefs.push({ evidenceItemId: id, visible: f.visible, ...(f.redactionReasonCode ? { redactionReasonCode: f.redactionReasonCode } : {}) });
        }
        const dr = await ctx.recordDecision({
          action: `AUTH/${input.outcome}`,
          reasonCode: reasonIn(`AUTH/${input.outcome}`, OUTCOME_REASON[input.outcome]),
          reasoning: input.analysis,
          evidence: evidenceRefs,
          subject: { type: 'authenticity_investigation', id: tid('aui', inv.id) },
          subjectPractitionerId: tid('prc', inv.subjectPractitionerId),
          ...(inv.labOrgId ? { labOrgId: inv.labOrgId } : {}),
          commitments: ['C16', 'C9', 'C4'],
          facts: { independent_signal_count: independentSignalCount(linked(signals)), has_non_detector: hasNonDetector(linked(signals)), co_signed: coSigned, ai_use_policy_ref: input.aiUsePolicyRef ?? inv.aiUsePolicyRef ?? null, rule: 'AE-1' },
        });
        if (!dr.ok) return dr;
        const drId = plain(dr.value.decisionRecordId);
        const analysisSha = await storeText(sql, input.analysis, inv.labOrgId);
        await updateInvestigation(sql, inv.id, {
          status: 'decided', outcome: input.outcome, analysisSha256: analysisSha, ...(ctx.actor.userId ? { analystUserId: ctx.actor.userId } : {}), evidenceItemIds: evidenceIds,
          ...(input.aiUsePolicyRef ? { aiUsePolicyRef: input.aiUsePolicyRef } : {}), decisionRecordId: drId, decidedAt: ctx.now,
        });
        await setSignalStatus(sql, signals.map((s) => s.id), ['linked'], 'closed', null);
        {
          // Every finding is published; 25 opens a T&S case only for `restriction_proposed` (16 §3.11).
          const e = await ctx.emit(
            QualityInvestigationFindingRecorded,
            { investigation_id: tid('aui', inv.id), subject_practitioner_id: tid('prc', inv.subjectPractitionerId), outcome: input.outcome, evidence_item_ids: evidenceIds.map((x) => tid('evd', x)), decision_record_id: tid('dcr', drId) },
            { aggregateId: inv.id, tenantId: inv.labOrgId },
          );
          if (!e.ok) return e;
        }
        return ok({ investigationId: inv.id, outcome: input.outcome, decisionRecordId: drId, evidenceItemIds: evidenceIds });
      });
    }),
});
