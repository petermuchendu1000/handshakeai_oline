/**
 * Placements (14 §3.10, §3.11, §4.8, §4.9): the onboarding checklist created at StartPlacement (with reuse), the
 * readiness rule, Rate Lock (upward only, I-1) and the hours-reduction threshold (D-03). Pure.
 */
import { addDays } from './matching';

export const STEP_KINDS = ['documents', 'verification', 'client_checks', 'mfa', 'standards_training', 'calibration', 'pay_setup'] as const;
export type StepKind = (typeof STEP_KINDS)[number];
export type StepStatus = 'locked' | 'not_started' | 'in_progress' | 'done' | 'reused' | 'not_required';
export type StepGroup = 'before_first_brief' | 'before_first_payout';

export interface StepPlan {
  kind: StepKind;
  stepGroup: StepGroup;
  position: number;
  status: StepStatus;
  lockedReasonKey: string | null;
  isPaid: boolean;
  subjectRef: string | null;
  reusedFromOn: string | null;
  completedAt: string | null;
}

export interface OnboardingFacts {
  signedAt: string; // documents are complete when the placement starts
  identityVerifiedOn: string | null;
  requiresIdentityVerification: boolean;
  requiresClientChecks: boolean;
  restrictedTier: boolean;
  mfaEnrolledOn: string | null;
  standardVersionId: string;
  trainedOn: string | null; // completed training on this Standard version
  requiresCalibration: boolean;
  calibratedOn: string | null;
  payoutReadyOn: string | null;
}

/**
 * Steps in the E-20 order: documents → verification → client checks → MFA → training → calibration → pay setup.
 * Training is locked until verification is done; calibration is locked until training is done (§3.11, R-099).
 */
export function planOnboarding(f: OnboardingFacts): StepPlan[] {
  const out: StepPlan[] = [];
  const push = (kind: StepKind, group: StepGroup, status: StepStatus, extra: Partial<StepPlan> = {}) =>
    out.push({ kind, stepGroup: group, position: out.length + 1, status, lockedReasonKey: null, isPaid: false, subjectRef: null, reusedFromOn: null, completedAt: null, ...extra });
  push('documents', 'before_first_brief', 'done', { completedAt: f.signedAt });
  const verificationDone = !f.requiresIdentityVerification || f.identityVerifiedOn !== null;
  if (!f.requiresIdentityVerification) push('verification', 'before_first_brief', 'not_required');
  else if (f.identityVerifiedOn !== null) push('verification', 'before_first_brief', 'reused', { reusedFromOn: f.identityVerifiedOn });
  else push('verification', 'before_first_brief', 'not_started');
  push('client_checks', 'before_first_brief', f.requiresClientChecks ? 'not_started' : 'not_required');
  if (!f.restrictedTier) push('mfa', 'before_first_brief', 'not_required');
  else if (f.mfaEnrolledOn !== null) push('mfa', 'before_first_brief', 'reused', { reusedFromOn: f.mfaEnrolledOn });
  else push('mfa', 'before_first_brief', 'not_started');
  const trained = f.trainedOn !== null;
  if (trained) push('standards_training', 'before_first_brief', 'reused', { isPaid: true, subjectRef: f.standardVersionId, reusedFromOn: f.trainedOn });
  else if (verificationDone) push('standards_training', 'before_first_brief', 'not_started', { isPaid: true, subjectRef: f.standardVersionId });
  else push('standards_training', 'before_first_brief', 'locked', { isPaid: true, subjectRef: f.standardVersionId, lockedReasonKey: 'component.onboarding.locked.afterVerification' });
  if (!f.requiresCalibration) push('calibration', 'before_first_brief', 'not_required', { isPaid: true });
  else if (f.calibratedOn !== null) push('calibration', 'before_first_brief', 'reused', { isPaid: true, subjectRef: f.standardVersionId, reusedFromOn: f.calibratedOn });
  else if (trained) push('calibration', 'before_first_brief', 'not_started', { isPaid: true, subjectRef: f.standardVersionId });
  else push('calibration', 'before_first_brief', 'locked', { isPaid: true, subjectRef: f.standardVersionId, lockedReasonKey: 'component.onboarding.locked.afterTraining' });
  if (f.payoutReadyOn !== null) push('pay_setup', 'before_first_payout', 'reused', { reusedFromOn: f.payoutReadyOn });
  else push('pay_setup', 'before_first_payout', 'not_started');
  return out;
}

const SATISFIED: ReadonlySet<StepStatus> = new Set(['done', 'reused', 'not_required']);

export function stepSatisfied(status: StepStatus): boolean {
  return SATISFIED.has(status);
}

/** MarkPlacementReady (§3.10): every before-first-brief step satisfied and the start date reached. */
export function isReady(steps: readonly { stepGroup: StepGroup; status: StepStatus }[], startOn: string, today: string): boolean {
  return startOn <= today && steps.filter((s) => s.stepGroup === 'before_first_brief').every((s) => stepSatisfied(s.status));
}

/** Steps a completion unlocks (§3.11 order). */
export function unlockedBy(kind: StepKind): StepKind | null {
  if (kind === 'verification') return 'standards_training';
  if (kind === 'standards_training') return 'calibration';
  return null;
}

/** "3 of 6 steps · about 55 min left · 55 min of it paid" (E-20). */
export function onboardingSummary(steps: readonly { status: StepStatus; isPaid: boolean; estimateMaxSeconds: number | null }[]) {
  const counted = steps.filter((s) => s.status !== 'not_required');
  const done = counted.filter((s) => stepSatisfied(s.status)).length;
  const open = counted.filter((s) => !stepSatisfied(s.status));
  const leftSeconds = open.reduce((n, s) => n + (s.estimateMaxSeconds ?? 0), 0);
  const paidSeconds = open.filter((s) => s.isPaid).reduce((n, s) => n + (s.estimateMaxSeconds ?? 0), 0);
  return { done, total: counted.length, leftSeconds, paidSeconds };
}

/** I-1 (C3): a locked rate only goes up. */
export function rateRaiseAllowed(oldMinor: string, newMinor: string): boolean {
  return BigInt(newMinor) > BigInt(oldMinor);
}

/** D-03: a reduction above the threshold is a partial ending with notice or wind-down on the lost hours. */
export function hoursReductionNeedsNotice(oldSeconds: number, newSeconds: number, thresholdBps: number): boolean {
  if (newSeconds >= oldSeconds) return false;
  return (oldSeconds - newSeconds) * 10_000 > oldSeconds * thresholdBps;
}

/** Client postpones the start (§4.8): start moves later only. */
export function laterStart(current: string, proposed: string): string {
  return proposed > current ? proposed : current;
}

/** Planned-end notice due (§4.11): planned_end_on − notice_days is today or past. */
export function plannedEndNoticeDue(plannedEndOn: string | null, noticeDays: number, today: string): boolean {
  return plannedEndOn !== null && addDays(plannedEndOn, -noticeDays) <= today;
}
