/**
 * Applications and their checklist (12 §3.1, §3.2, §4.2). Pure: state machines, the checklist planner with the C1
 * guard (VET-4), the merge rule ("add steps, never remove a completed one") and completion.
 */
import type { StepGroup, StepKind, StepTemplates } from './schemas';

// ---- Application state machine (12 §3.1) -----------------------------------------------------------------------

export const APPLICATION_STATUSES = ['in_progress', 'under_review', 'information_requested', 'decided', 'withdrawn'] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

const APPLICATION_TRANSITIONS: ReadonlySet<string> = new Set([
  'in_progress>under_review',
  'in_progress>withdrawn',
  'under_review>information_requested',
  'under_review>decided',
  'under_review>withdrawn',
  'under_review>in_progress',
  'information_requested>under_review',
  'information_requested>withdrawn',
  // 12 §4.6 step 2: a reviewer may decide after the response window through the normal decision path.
  'information_requested>decided',
  // 12 §3.1: appeal outcomes and capacity reopening write a superseding decision.
  'decided>decided',
]);

export function canTransitionApplication(from: ApplicationStatus, to: ApplicationStatus): boolean {
  return APPLICATION_TRANSITIONS.has(`${from}>${to}`);
}

export function isOpenApplication(status: ApplicationStatus): boolean {
  return status === 'in_progress' || status === 'under_review' || status === 'information_requested';
}

export const BLOCKED_REASONS = ['jurisdiction', 'credential_unverifiable', 'ts_hold'] as const;
export type BlockedReason = (typeof BLOCKED_REASONS)[number];

export const APPLICATION_SOURCES = ['listing', 'panel_page', 'referral', 'lab_outreach', 'direct'] as const;
export type ApplicationSource = (typeof APPLICATION_SOURCES)[number];

// ---- Step state machine (12 §3.2) ------------------------------------------------------------------------------

export const STEP_STATUSES = ['locked', 'not_started', 'in_progress', 'waiting_on_us', 'needs_attention', 'done', 'not_required'] as const;
export type StepStatus = (typeof STEP_STATUSES)[number];
export type StepRequirement = 'required' | 'optional' | 'client_required';

const STEP_TRANSITIONS: ReadonlySet<string> = new Set([
  'locked>not_started',
  'not_started>in_progress',
  'in_progress>waiting_on_us',
  'waiting_on_us>done',
  'waiting_on_us>needs_attention',
  'needs_attention>waiting_on_us',
  'in_progress>done',
  'done>needs_attention',
  'not_started>not_required',
  'locked>not_required',
  // Facts from 11 can skip a state the practitioner passed through between two refreshes; the planner moves a
  // step forward to what the facts say (12 §4.2: "Map facts to step statuses"), never back from `done` except to
  // `needs_attention` (expired or withdrawn).
  'not_started>waiting_on_us',
  'not_started>done',
  'not_started>needs_attention',
  'locked>in_progress',
  'locked>waiting_on_us',
  'locked>done',
  'in_progress>needs_attention',
  'needs_attention>done',
  'needs_attention>in_progress',
  'in_progress>not_started',
  'not_started>locked',
]);

export function canTransitionStep(from: StepStatus, to: StepStatus): boolean {
  return from === to || STEP_TRANSITIONS.has(`${from}>${to}`);
}

// ---- Facts the planner maps (12 §4.2) --------------------------------------------------------------------------

/** One reusable-step fact from `profile.GetReusableSteps` (11 §5.2) or from 12's own qualification results. */
export interface StepFact {
  readonly status: 'not_started' | 'in_progress' | 'waiting' | 'needs_attention' | 'done' | 'unverifiable';
  readonly doneAt: string | null;
  /** `waiting_detail_key` copy, e.g. `checking_with_registry`. */
  readonly waitingDetailKey?: string | null;
  /** True when the fact was established before this application (reuse label "Done for a previous application"). */
  readonly reused?: boolean;
  readonly reusedFromApplicationId?: string | null;
}

/** A requirement of the target (engagement or panel) as one checklist row. */
export interface RequirementRow {
  readonly kind: StepKind;
  readonly requirement: StepRequirement;
  readonly subjectType: 'credential_requirement' | 'qualification' | 'qualification_attempt' | 'background_check' | null;
  readonly subjectId: string | null;
  /** Qualification rows carry their own estimate and pay (from the published version and 17's rate card). */
  readonly estimateMinSeconds?: number;
  readonly estimateMaxSeconds?: number;
  readonly isPaid?: boolean;
  readonly payRate?: { readonly minor: bigint; readonly currency: string; readonly unit: 'hour' } | null;
}

export interface PlannedStep {
  readonly kind: StepKind;
  readonly groupKey: StepGroup;
  readonly position: number;
  readonly requirement: StepRequirement;
  readonly status: StepStatus;
  readonly lockReasonKey: string | null;
  readonly isPaid: boolean;
  readonly payRate: { readonly minor: bigint; readonly currency: string; readonly unit: 'hour' } | null;
  readonly estimateMinSeconds: number;
  readonly estimateMaxSeconds: number;
  readonly subjectType: RequirementRow['subjectType'];
  readonly subjectId: string | null;
  readonly reusedDoneAt: string | null;
  readonly reusedFromApplicationId: string | null;
  readonly doneAt: string | null;
  readonly waitingDetailKey: string | null;
  readonly c1ThresholdSeconds: number;
  /** The step resolves the application to a person because it cannot be completed normally (12 §4.2 item 3). */
  readonly blocks: 'credential_unverifiable' | null;
}

export interface C1Violation {
  readonly kind: StepKind;
  readonly subjectId: string | null;
  readonly estimateMaxSeconds: number;
  readonly thresholdSeconds: number;
}

/**
 * C1 (D-01, VET-4): a required step that is unpaid and may take longer than the threshold cannot be snapshotted.
 * Optional steps are exempt; the decision row is never an applicant action.
 */
export function violatesC1(step: { requirement: StepRequirement; isPaid: boolean; estimateMaxSeconds: number }, thresholdSeconds: number): boolean {
  return step.requirement !== 'optional' && !step.isPaid && step.estimateMaxSeconds > thresholdSeconds;
}

const PROFILE_GROUP: ReadonlySet<StepKind> = new Set(['profile', 'credentials', 'availability']);

function statusFromFact(fact: StepFact | undefined): { status: StepStatus; doneAt: string | null; blocks: PlannedStep['blocks'] } {
  if (!fact) return { status: 'not_started', doneAt: null, blocks: null };
  switch (fact.status) {
    case 'done':
      return { status: 'done', doneAt: fact.doneAt, blocks: null };
    case 'unverifiable':
      return { status: 'done', doneAt: fact.doneAt, blocks: 'credential_unverifiable' };
    case 'waiting':
      return { status: 'waiting_on_us', doneAt: null, blocks: null };
    case 'needs_attention':
      return { status: 'needs_attention', doneAt: null, blocks: null };
    case 'in_progress':
      return { status: 'in_progress', doneAt: null, blocks: null };
    default:
      return { status: 'not_started', doneAt: null, blocks: null };
  }
}

export interface PlanInput {
  readonly requirements: readonly RequirementRow[];
  readonly templates: StepTemplates;
  readonly thresholdSeconds: number;
  /** Facts keyed by `kind` or `kind:subjectId`. */
  readonly facts: ReadonlyMap<string, StepFact>;
  /** True once every applicant step is done, so the decision row reads "waiting on us". */
}

export function factKey(kind: StepKind, subjectId: string | null): string {
  return subjectId === null ? kind : `${kind}:${subjectId}`;
}

/**
 * Plans the checklist (12 §4.2): one row per requirement plus the decision row, statuses from facts, qualification
 * rows locked until the profile group is done, the C1 check on every row. Returns the violations instead of rows
 * when any required step breaks C1 (fail closed).
 */
export function planChecklist(input: PlanInput): { ok: true; steps: PlannedStep[] } | { ok: false; violations: C1Violation[] } {
  const rows: PlannedStep[] = [];
  const violations: C1Violation[] = [];
  const all = [...input.requirements];
  if (!all.some((r) => r.kind === 'decision')) {
    all.push({ kind: 'decision', requirement: 'required', subjectType: null, subjectId: null });
  }
  for (const req of all) {
    const template = input.templates[req.kind];
    if (!template) {
      violations.push({ kind: req.kind, subjectId: req.subjectId, estimateMaxSeconds: Number.NaN, thresholdSeconds: input.thresholdSeconds });
      continue;
    }
    const estimateMin = req.estimateMinSeconds ?? template.estimate_min_seconds;
    const estimateMax = Math.max(req.estimateMaxSeconds ?? template.estimate_max_seconds, estimateMin);
    const isPaid = req.isPaid ?? template.is_paid;
    if (req.kind !== 'decision' && violatesC1({ requirement: req.requirement, isPaid, estimateMaxSeconds: estimateMax }, input.thresholdSeconds)) {
      violations.push({ kind: req.kind, subjectId: req.subjectId, estimateMaxSeconds: estimateMax, thresholdSeconds: input.thresholdSeconds });
      continue;
    }
    const fact = input.facts.get(factKey(req.kind, req.subjectId));
    const mapped = req.kind === 'decision' ? { status: 'locked' as StepStatus, doneAt: null, blocks: null } : statusFromFact(fact);
    rows.push({
      kind: req.kind,
      groupKey: template.group_key,
      position: template.position,
      requirement: req.requirement,
      status: mapped.status,
      lockReasonKey: req.kind === 'decision' ? 'decision_after_steps' : null,
      isPaid,
      payRate: isPaid ? (req.payRate ?? null) : null,
      estimateMinSeconds: estimateMin,
      estimateMaxSeconds: estimateMax,
      subjectType: req.subjectType,
      subjectId: req.subjectId,
      reusedDoneAt: mapped.status === 'done' && fact?.reused ? (fact.doneAt ?? null) : null,
      reusedFromApplicationId: mapped.status === 'done' && fact?.reused ? (fact.reusedFromApplicationId ?? null) : null,
      doneAt: mapped.status === 'done' && !fact?.reused ? (mapped.doneAt ?? null) : null,
      waitingDetailKey: mapped.status === 'waiting_on_us' ? (fact?.waitingDetailKey ?? null) : null,
      c1ThresholdSeconds: input.thresholdSeconds,
      blocks: mapped.blocks,
    });
  }
  if (violations.length > 0) return { ok: false, violations };

  // Qualification rows unlock after the profile group (12 §3.2 "Unlocks after your profile").
  const profileDone = rows.filter((r) => PROFILE_GROUP.has(r.kind) && r.requirement !== 'optional').every((r) => r.status === 'done' || r.status === 'not_required');
  const locked = rows.map((r) => {
    if ((r.kind === 'qualification' || r.kind === 'screening_conversation') && !profileDone && r.status === 'not_started') {
      return { ...r, status: 'locked' as StepStatus, lockReasonKey: 'after_profile' };
    }
    return r;
  });
  // The decision row waits on us once every applicant step is done (12 §2.2: "always last and never an applicant action").
  const applicantDone = isApplicantWorkDone(locked);
  const steps = locked.map((r) => (r.kind === 'decision' ? { ...r, status: (applicantDone ? 'waiting_on_us' : 'locked') as StepStatus, lockReasonKey: applicantDone ? null : r.lockReasonKey } : r));
  steps.sort((a, b) => groupOrder(a.groupKey) - groupOrder(b.groupKey) || a.position - b.position || (a.subjectId ?? '').localeCompare(b.subjectId ?? ''));
  return { ok: true, steps };
}

function groupOrder(group: StepGroup): number {
  return { profile: 0, verification: 1, qualification: 2, decision: 3 }[group];
}

function countsForCompletion(step: { kind: StepKind; requirement: StepRequirement }): boolean {
  return step.kind !== 'decision' && step.requirement !== 'optional';
}

/** Every `required` and `client_required` step is done (blocked steps are `done` with a blocked reason) or no longer required. */
export function isApplicantWorkDone(steps: readonly { kind: StepKind; requirement: StepRequirement; status: StepStatus }[]): boolean {
  return steps.filter(countsForCompletion).every((s) => s.status === 'done' || s.status === 'not_required');
}

export interface ExistingStep {
  readonly id: string;
  readonly kind: StepKind;
  readonly subjectId: string | null;
  readonly requirement: StepRequirement;
  readonly status: StepStatus;
  readonly doneAt: string | null;
  readonly reusedDoneAt: string | null;
}

export interface ChecklistMerge {
  readonly inserts: PlannedStep[];
  readonly updates: { id: string; step: PlannedStep }[];
  /** Steps the target no longer requires and that are not done: they become `not_required`. */
  readonly notRequired: string[];
  /** A new `required`/`client_required` step was added after the first snapshot (12 §3.1 under_review → in_progress). */
  readonly newRequiredStep: StepKind | null;
  /** Steps that moved to `done` in this refresh (timeline `step_done`). */
  readonly newlyDone: StepKind[];
  readonly newlyNeedsAttention: StepKind[];
}

/**
 * Merges a fresh plan into the snapshot (12 §4.2 item 1): adds steps, never removes a completed one; a step that
 * moved backwards illegally keeps its current status.
 */
export function mergeChecklist(existing: readonly ExistingStep[], planned: readonly PlannedStep[]): ChecklistMerge {
  const byKey = new Map(existing.map((e) => [factKey(e.kind, e.subjectId), e]));
  const plannedKeys = new Set(planned.map((p) => factKey(p.kind, p.subjectId)));
  const inserts: PlannedStep[] = [];
  const updates: { id: string; step: PlannedStep }[] = [];
  const newlyDone: StepKind[] = [];
  const newlyNeedsAttention: StepKind[] = [];
  let newRequiredStep: StepKind | null = null;
  for (const p of planned) {
    const e = byKey.get(factKey(p.kind, p.subjectId));
    if (!e) {
      inserts.push(p);
      if (existing.length > 0 && countsForCompletion(p) && p.status !== 'done') newRequiredStep ??= p.kind;
      continue;
    }
    const target = canTransitionStep(e.status, p.status) ? p.status : e.status;
    // A done step keeps its done date when the fact still says done.
    const step: PlannedStep = { ...p, status: target, doneAt: target === 'done' ? (e.doneAt ?? p.doneAt) : p.doneAt, reusedDoneAt: target === 'done' ? (e.reusedDoneAt ?? p.reusedDoneAt) : null };
    if (target !== e.status || e.requirement !== p.requirement) updates.push({ id: e.id, step });
    if (target === 'done' && e.status !== 'done' && p.kind !== 'decision') newlyDone.push(p.kind);
    if (target === 'needs_attention' && e.status !== 'needs_attention') newlyNeedsAttention.push(p.kind);
  }
  const notRequired = existing
    .filter((e) => !plannedKeys.has(factKey(e.kind, e.subjectId)) && e.status !== 'done' && e.status !== 'not_required' && e.kind !== 'decision')
    .filter((e) => canTransitionStep(e.status, 'not_required'))
    .map((e) => e.id);
  return { inserts, updates, notRequired, newRequiredStep, newlyDone, newlyNeedsAttention };
}

/** The next open applicant step (E-05 "Continue: …"), required first, in display order. */
export function nextOpenStep<T extends { kind: StepKind; requirement: StepRequirement; status: StepStatus; groupKey: StepGroup; position: number }>(steps: readonly T[]): T | null {
  const open = steps
    .filter((s) => s.kind !== 'decision' && (s.status === 'not_started' || s.status === 'in_progress' || s.status === 'needs_attention'))
    .sort((a, b) => Number(a.requirement === 'optional') - Number(b.requirement === 'optional') || groupOrder(a.groupKey) - groupOrder(b.groupKey) || a.position - b.position);
  return open[0] ?? null;
}

/** Remaining applicant time for "3 of 6 steps · about 14 min left" (sum of maxima of the open required steps). */
export function progress(steps: readonly { kind: StepKind; requirement: StepRequirement; status: StepStatus; estimateMinSeconds: number; estimateMaxSeconds: number }[]): {
  done: number;
  total: number;
  remainingMinSeconds: number;
  remainingMaxSeconds: number;
} {
  const counted = steps.filter(countsForCompletion);
  const open = counted.filter((s) => s.status !== 'done' && s.status !== 'not_required');
  return {
    done: counted.length - open.length,
    total: counted.length,
    remainingMinSeconds: open.reduce((n, s) => n + s.estimateMinSeconds, 0),
    remainingMaxSeconds: open.reduce((n, s) => n + s.estimateMaxSeconds, 0),
  };
}
