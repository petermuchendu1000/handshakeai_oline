/**
 * Pure rules for account reviews, appeals, decisions and remedies (18 §3.1–§3.5, §4.3–§4.6, §10). No I/O, no clock.
 */
import { lintBannedWords } from '@pantheons/lexicon';
import { z } from 'zod';
import { STANDING_ERRORS } from './errors';

export const APPEAL_SUBJECT_TYPES = ['account_review', 'ending', 'application_decision', 'level_change', 'pay_dispute'] as const;
export type AppealSubjectType = (typeof APPEAL_SUBJECT_TYPES)[number];
export const STANCES = ['agree', 'disagree', 'partly'] as const;
export const OUTCOMES = ['upheld', 'partly_upheld', 'overturned'] as const;
export type Outcome = (typeof OUTCOMES)[number];
export const LIVE_APPEAL_STATUSES = ['submitted', 'assigned', 'escalated'] as const;
export const OPEN_REVIEW_STATUSES = ['open', 'responded', 'in_review'] as const;

/** Which DR subject types an appeal subject reviews (18 §2.2 appeals.subject_id). */
export const DR_SUBJECT_FOR_APPEAL: Readonly<Record<Exclude<AppealSubjectType, 'account_review'>, readonly string[]>> = {
  ending: ['ending_notice', 'placement'],
  application_decision: ['application', 'qualification_result'],
  level_change: ['level_assignment', 'promotion_application'],
  pay_dispute: ['pay_dispute'],
};

export function appealSubjectForDr(drSubjectType: string): Exclude<AppealSubjectType, 'account_review'> | null {
  for (const [k, v] of Object.entries(DR_SUBJECT_FOR_APPEAL)) if (v.includes(drSubjectType)) return k as Exclude<AppealSubjectType, 'account_review'>;
  return null;
}

/** E-42 autosave content (`AppealDraftV1`, 18 §2.2 appeal_drafts.content). */
export const appealDraftV1 = z.object({
  responses: z.array(z.object({ position: z.number().int().min(1).max(10), stance: z.enum(STANCES).optional(), text: z.string().max(5000).optional() })).max(10).default([]),
  statement: z.string().max(5000).optional(),
  captions: z.record(z.string(), z.string().max(500)).default({}),
  pointers: z.array(z.object({ recordType: z.enum(['work_log_entry', 'brief_draft', 'submission', 'review_outcome', 'challenge_outcome', 'pay_line']), recordId: z.uuid() })).max(10).default([]),
  wantsCall: z.boolean().default(false),
  lateReason: z.string().max(2000).optional(),
});
export type AppealDraftV1 = z.infer<typeof appealDraftV1>;

/** Submitted after the response window: late, never refused (E-41 "the page never shuts the door"). */
export function isLate(nowMs: number, respondByAt: string): boolean {
  return nowMs > Date.parse(respondByAt);
}

type Failure = { readonly error: (typeof STANDING_ERRORS)[keyof typeof STANDING_ERRORS]; readonly details?: Record<string, unknown> };

/** Input limits for a review request (18 §2.2 appeal_* notes; parameters). */
export function checkSubmissionLimits(args: {
  responses: readonly { text?: string | undefined }[];
  statement?: string | undefined;
  attachments: readonly { sizeBytes?: number | undefined }[];
  pointers: readonly unknown[];
  maxChars: number;
  maxAttachments: number;
  maxFileBytes: number;
  late: boolean;
  lateReason?: string | undefined;
}): Failure | null {
  if (args.late && !args.lateReason?.trim()) return { error: STANDING_ERRORS.lateReasonRequired };
  if ([args.statement, ...args.responses.map((r) => r.text)].some((t) => (t?.length ?? 0) > args.maxChars)) return { error: STANDING_ERRORS.responseTooLong, details: { max: args.maxChars } };
  if (args.attachments.length + args.pointers.length > args.maxAttachments) return { error: STANDING_ERRORS.tooManyAttachments, details: { max: args.maxAttachments } };
  if (args.attachments.some((a) => (a.sizeBytes ?? 0) > args.maxFileBytes)) return { error: STANDING_ERRORS.fileTooLarge, details: { max: args.maxFileBytes } };
  return null;
}

/** Practitioner-visible decision text lint (18 §3.3: no "final", "no appeal", playbook §5.2 words). */
export function lintDecisionText(...texts: readonly (string | null | undefined)[]): string[] {
  const terms = new Set<string>();
  for (const t of texts) if (t) for (const f of lintBannedWords(t, { audience: 'practitioner', standing: true })) terms.add(f.termId);
  return [...terms];
}

export interface DecisionDraftFacts {
  readonly outcome: Outcome | null;
  readonly grounds: 'merits' | 'process' | null;
  readonly reasoning: string | null;
  readonly nextSteps: string | null;
  readonly findings: readonly { position: number; finding: 'upheld' | 'not_upheld'; reasoning: string | null }[];
  /** Positions that need a finding: one per account-review reason, or one for single-reason subjects. */
  readonly reasonPositions: readonly number[];
}

/** The A-25 publish checklist (18 §3.3 row assigned → decided). */
export function decisionChecklist(d: DecisionDraftFacts, minReasoningChars: number): Failure | null {
  const missing: string[] = [];
  if (!d.outcome) missing.push('outcome');
  if (!d.grounds) missing.push('grounds');
  if (!d.reasoning || d.reasoning.trim().length < minReasoningChars) missing.push('reasoning');
  if (d.outcome && d.outcome !== 'overturned' && !d.nextSteps?.trim()) missing.push('next_steps');
  const covered = new Set(d.findings.map((f) => f.position));
  if (d.reasonPositions.some((p) => !covered.has(p))) missing.push('findings');
  if (d.findings.some((f) => !f.reasoning?.trim())) missing.push('finding_reasoning');
  if (d.outcome === 'overturned' && d.findings.some((f) => f.finding === 'upheld')) missing.push('findings_match_outcome');
  if (d.outcome === 'upheld' && d.findings.some((f) => f.finding === 'not_upheld')) missing.push('findings_match_outcome');
  if (d.outcome === 'partly_upheld' && (d.findings.every((f) => f.finding === 'upheld') || d.findings.every((f) => f.finding === 'not_upheld')) && d.findings.length > 1) missing.push('findings_match_outcome');
  if (missing.length > 0) return { error: STANDING_ERRORS.decisionIncomplete, details: { missing } };
  const banned = lintDecisionText(d.reasoning, d.nextSteps, ...d.findings.map((f) => f.reasoning));
  if (banned.length > 0) return { error: STANDING_ERRORS.bannedWords, details: { terms: banned } };
  return null;
}

/** Reason code recorded on `REVIEW/decide_appeal` for each outcome (Ops §0.6 REVIEW codes). */
export function reviewReasonCodeFor(outcome: Outcome): string {
  return outcome === 'upheld' ? 'REVIEW/upheld' : outcome === 'overturned' ? 'REVIEW/overturned' : 'REVIEW/revised';
}

/** Account review outcome for a level-1 appeal outcome (18 §3.1). */
export function reviewOutcomeFor(outcome: Outcome): 'cleared' | 'partly_upheld' | 'upheld' {
  return outcome === 'overturned' ? 'cleared' : outcome;
}

export interface RemedyPlan {
  readonly direction: 'remedy' | 'confirmed_effect';
  readonly effectType: string;
  readonly targetModule: 'standing' | 'pay' | 'record' | 'quality' | 'vetting' | 'staffing' | 'iam';
  readonly targetRefType: string | null;
  readonly targetRefId: string | null;
  readonly params?: Record<string, unknown>;
}

/**
 * The automatic remedy set by outcome (18 §4.5 table; X4, STD-11). The reviewer may add remedies, never remove these.
 *   overturned    lift every active restriction, release every linked hold, restore Record entries, subject remedies
 *   partly_upheld narrow (when a scope is chosen) or lift restrictions; release holds unless a fraud finding covers
 *                 them; restore Record entries for not-upheld reasons
 *   upheld        finalise interim restrictions; release holds unless a fraud-finding DR covers them
 */
export function automaticRemedies(args: {
  outcome: Outcome;
  subjectType: AppealSubjectType;
  subjectId: string;
  activeRestrictions: readonly { id: string; kind: string }[];
  linkedHoldIds: readonly string[];
  fraudFindingCoversHolds: boolean;
  notUpheldReasonsAffectingRecord: readonly string[];
  narrowedScope: string | null;
}): RemedyPlan[] {
  const out: RemedyPlan[] = [];
  const holds = (): void => {
    for (const h of args.linkedHoldIds) out.push({ direction: 'remedy', effectType: 'release_pay', targetModule: 'pay', targetRefType: 'hold', targetRefId: h });
  };
  const record = (): void => {
    for (const r of args.notUpheldReasonsAffectingRecord) out.push({ direction: 'remedy', effectType: 'restore_record_entry', targetModule: 'record', targetRefType: 'account_review_reason', targetRefId: r });
  };
  if (args.outcome === 'overturned') {
    for (const r of args.activeRestrictions) out.push({ direction: 'remedy', effectType: 'lift_restriction', targetModule: 'standing', targetRefType: 'restriction', targetRefId: r.id });
    holds();
    record();
    if (args.subjectType === 'application_decision') out.push({ direction: 'remedy', effectType: 'reinstate_application', targetModule: 'vetting', targetRefType: 'vetting_decision', targetRefId: args.subjectId });
    if (args.subjectType === 'ending') out.push({ direction: 'remedy', effectType: 'restore_engagement_access', targetModule: 'staffing', targetRefType: 'ending_notice', targetRefId: args.subjectId });
    if (args.subjectType === 'level_change') out.push({ direction: 'remedy', effectType: 'restore_level', targetModule: 'record', targetRefType: 'level_assignment', targetRefId: args.subjectId });
  } else if (args.outcome === 'partly_upheld') {
    for (const r of args.activeRestrictions) {
      out.push(args.narrowedScope
        ? { direction: 'remedy', effectType: 'narrow_restriction', targetModule: 'standing', targetRefType: 'restriction', targetRefId: r.id, params: { scope: args.narrowedScope } }
        : { direction: 'remedy', effectType: 'lift_restriction', targetModule: 'standing', targetRefType: 'restriction', targetRefId: r.id });
    }
    if (!args.fraudFindingCoversHolds) holds();
    record();
  } else {
    for (const r of args.activeRestrictions.filter((x) => x.kind === 'interim')) out.push({ direction: 'confirmed_effect', effectType: 'finalise_restriction', targetModule: 'standing', targetRefType: 'restriction', targetRefId: r.id });
    if (!args.fraudFindingCoversHolds) holds();
  }
  if (out.length === 0) out.push({ direction: 'remedy', effectType: 'none', targetModule: 'standing', targetRefType: null, targetRefId: null });
  return out;
}

/** Remedies the reviewer added must not drop any automatic one (A-25: add, not remove). */
export function mergeRemedies(auto: readonly RemedyPlan[], extra: readonly RemedyPlan[]): RemedyPlan[] {
  const key = (r: RemedyPlan): string => `${r.effectType}:${r.targetRefId ?? ''}`;
  const seen = new Set(auto.map(key));
  const merged = [...auto];
  for (const r of extra) if (!seen.has(key(r))) { seen.add(key(r)); merged.push(r); }
  return merged.filter((r, _i, all) => r.effectType !== 'none' || all.length === 1);
}

/** The remedies that the deciding transaction executes itself (18 §4.5: in-module lift, narrow, finalise). */
export function isInModuleRemedy(effectType: string): boolean {
  return effectType === 'lift_restriction' || effectType === 'narrow_restriction' || effectType === 'finalise_restriction';
}

/** Eligibility of a reviewer for one appeal (18 §3.3 AssignAppealReviewer guards; X6, C10). */
export function reviewerEligibility(args: {
  reviewerUserId: string;
  excludedUserIds: readonly string[];
  requiresFieldQualification: boolean;
  appealFieldId: string | null;
  reviewerFieldScope: readonly string[] | null;
  openAssigned: number;
  maxOpen: number;
}): 'eligible' | 'excluded' | 'field' | 'capacity' {
  if (args.excludedUserIds.includes(args.reviewerUserId)) return 'excluded';
  if (args.requiresFieldQualification && args.reviewerFieldScope !== null && (args.appealFieldId === null || !args.reviewerFieldScope.includes(args.appealFieldId))) return 'field';
  if (args.openAssigned >= args.maxOpen) return 'capacity';
  return 'eligible';
}

/** Queue order (18 §4.4 step 3): appeals with held pay first (C5), then the earliest decision due. */
export function queueOrder<T extends { held_amount_minor: string | null; decision_due_at: string }>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => {
    const ha = a.held_amount_minor !== null && a.held_amount_minor !== '0' ? 0 : 1;
    const hb = b.held_amount_minor !== null && b.held_amount_minor !== '0' ? 0 : 1;
    return ha - hb || (a.decision_due_at < b.decision_due_at ? -1 : a.decision_due_at > b.decision_due_at ? 1 : 0);
  });
}

/** Clock state shown in A-24 and E-42 (no countdowns, P5: an absolute date and a state word). */
export function clockState(nowMs: number, dueAt: string, atRiskFraction = 0.8, startedAt?: string): 'on_track' | 'at_risk' | 'breached' {
  const due = Date.parse(dueAt);
  if (nowMs > due) return 'breached';
  if (startedAt) {
    const start = Date.parse(startedAt);
    if (due > start && (nowMs - start) / (due - start) >= atRiskFraction) return 'at_risk';
  }
  return 'on_track';
}
