/**
 * Human admission decisions (12 §3.4, §4.4, §4.5; C4, C7, C8, D-40, D-47). Pure: the draft state machine, the
 * guards `DecideApplication` and `ApproveVettingDecision` run, reason-code rules and the review route.
 */
export const OUTCOMES = ['admit', 'waitlist', 'decline', 'need_info'] as const;
export type Outcome = (typeof OUTCOMES)[number];
export type IssuableOutcome = Exclude<Outcome, 'need_info'>;

export const DRAFT_ORIGINS = ['reviewer', 'capacity_rule', 'eligibility_rule', 'appeal_remedy', 'result_revision'] as const;
export type DraftOrigin = (typeof DRAFT_ORIGINS)[number];

export const DRAFT_STATUSES = ['drafting', 'awaiting_second_review', 'issued', 'discarded', 'superseded'] as const;
export type DraftStatus = (typeof DRAFT_STATUSES)[number];

const DRAFT_TRANSITIONS: ReadonlySet<string> = new Set([
  'drafting>drafting',
  'drafting>issued',
  'drafting>awaiting_second_review',
  'awaiting_second_review>issued',
  'awaiting_second_review>drafting',
  'drafting>discarded',
  'drafting>superseded',
  'awaiting_second_review>superseded',
]);

export function canTransitionDraft(from: DraftStatus, to: DraftStatus): boolean {
  return DRAFT_TRANSITIONS.has(`${from}>${to}`);
}

/** DR actions of this module (12 §5 table). */
export function decisionAction(outcome: Outcome): `APP/${'admit' | 'waitlist' | 'decline' | 'request_info'}` {
  return outcome === 'need_info' ? 'APP/request_info' : `APP/${outcome}`;
}

/** Reason codes are `APP/<code>` in 18's family `APP` (35 R-112; DB check `^APP/[a-z0-9_]+$`). */
export const REASON_CODE_PATTERN = /^APP\/[a-z0-9_]+$/;

/**
 * Codes of the seeded APP taxonomy (18 seed, Ops §0.6) and the outcome each may justify. `panel_at_capacity`
 * waitlists and never declines (C7). Codes for `admit` and `request_info` are not seeded yet: the form accepts any
 * `APP/<code>` for them and 18's `RecordDecision` validates it against the published taxonomy (reported).
 */
export const KNOWN_REASON_CODES: Readonly<Record<string, readonly Outcome[]>> = {
  // Seeded by 12's own reference migration (20261009120100), [decided in build] names.
  'APP/meets_panel_requirements': ['admit'],
  'APP/information_needed': ['need_info'],
  'APP/credential_not_verifiable': ['decline'],
  'APP/field_mismatch': ['decline'],
  'APP/score_band_below_threshold': ['decline', 'waitlist'],
  'APP/panel_at_capacity': ['waitlist'],
  'APP/eligibility_jurisdiction': ['decline', 'waitlist'],
};

export function reasonCodeAllowed(outcome: Outcome, reasonCode: string): boolean {
  if (!REASON_CODE_PATTERN.test(reasonCode)) return false;
  const known = KNOWN_REASON_CODES[reasonCode];
  if (known === undefined) return outcome === 'admit' || outcome === 'need_info';
  return known.includes(outcome);
}

export function reasonCodesFor(outcome: Outcome): string[] {
  return Object.entries(KNOWN_REASON_CODES)
    .filter(([, outcomes]) => outcomes.includes(outcome))
    .map(([code]) => code);
}

/** Sentences in a reasoning text (A-03: "≥ 2 sentences for decline"). */
export function sentenceCount(text: string): number {
  return text
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => /[A-Za-z0-9]/.test(s) && /[.!?]$/.test(s)).length;
}

export interface CapacityFacts {
  readonly intakeStatus: 'open' | 'waitlist_only' | 'closed';
  readonly placesRemaining: number;
  readonly asOf: string;
}

/** C7 (VET-3): admit only when 14 reports intake open and at least one place (14 opens intake only with a forecast). */
export function capacityAllowsAdmit(capacity: CapacityFacts | null): boolean {
  return capacity !== null && capacity.intakeStatus === 'open' && capacity.placesRemaining > 0;
}

export interface DecideGuardInput {
  readonly outcome: Outcome;
  readonly reasonCode: string | null;
  readonly reasoning: string | null;
  readonly whatWouldChange: string | null;
  /** Band copied on the draft and the current result's band (12 §3.4: copied unchanged). */
  readonly draftBand: string | null;
  readonly currentResultBand: string | null;
  readonly missingEvidence: readonly string[];
  readonly previewGiven: string;
  readonly previewStored: string | null;
  readonly capacity: CapacityFacts | null;
  readonly deciderFieldQualified: boolean;
  readonly deciderExcluded: boolean;
  readonly tsFlagged: boolean;
  readonly tsCosigned: boolean;
}

export type DecideRefusal =
  | 'decider_not_field_qualified'
  | 'actor_excluded_by_conflict'
  | 'reason_required'
  | 'what_would_change_required'
  | 'band_mismatch'
  | 'evidence_pending'
  | 'preview_stale'
  | 'panel_at_capacity'
  | 'ts_cosign_required';

/** 12 §3.4 `drafting → issued` guards, in the order the A-03 panel reports them. */
export function checkDecide(input: DecideGuardInput): DecideRefusal | null {
  if (!input.deciderFieldQualified) return 'decider_not_field_qualified';
  if (input.deciderExcluded) return 'actor_excluded_by_conflict';
  if (input.reasonCode === null || !reasonCodeAllowed(input.outcome, input.reasonCode)) return 'reason_required';
  const reasoning = input.reasoning?.trim() ?? '';
  if (reasoning.length === 0) return 'reason_required';
  if (input.outcome === 'decline' && sentenceCount(reasoning) < 2) return 'reason_required';
  if ((input.outcome === 'decline' || input.outcome === 'waitlist') && (input.whatWouldChange?.trim() ?? '').length === 0) return 'what_would_change_required';
  if (input.draftBand !== input.currentResultBand) return 'band_mismatch';
  if (input.missingEvidence.length > 0 && input.outcome !== 'need_info') return 'evidence_pending';
  if (input.previewStored === null || input.previewGiven !== input.previewStored) return 'preview_stale';
  if (input.outcome === 'admit' && !capacityAllowsAdmit(input.capacity)) return 'panel_at_capacity';
  if (input.tsFlagged && !input.tsCosigned) return 'ts_cosign_required';
  return null;
}

/**
 * Second review (D-47, 12 §3.4): a decline in a configured field (or its taxonomy parent), or any decision on a
 * T&S-flagged applicant. Unknown field taxonomy fails closed (second review required).
 */
export function requiresSecondReview(input: { outcome: Outcome; fieldSlugs: readonly string[] | null; secondReviewFields: readonly string[]; tsFlagged: boolean }): boolean {
  if (input.tsFlagged) return true;
  if (input.outcome !== 'decline') return false;
  if (input.fieldSlugs === null) return true;
  return input.fieldSlugs.some((slug) => input.secondReviewFields.includes(slug));
}

/** Review route on the decision (12 §5 DR table, C4, 35 R-165): decline and waitlist → appeal; admit → none. */
export function reviewRouteFor(outcome: Outcome): 'appeal' | 'none' {
  return outcome === 'decline' || outcome === 'waitlist' ? 'appeal' : 'none';
}

/** The second reviewer must differ from the preparer (VET-13); for T&S-flagged cases the approver is a ts_lead. */
export function checkApprover(input: { preparedBy: string | null; approverId: string; tsFlagged: boolean; approverIsTsLead: boolean }): 'same_person_cannot_approve' | 'ts_cosign_required' | null {
  if (input.preparedBy === null || input.preparedBy === input.approverId) return 'same_person_cannot_approve';
  if (input.tsFlagged && !input.approverIsTsLead) return 'ts_cosign_required';
  return null;
}

/** "What the practitioner will see" checklist (Ops §0.7): every item must pass before Decide is enabled. */
export function previewChecklist(input: { outcome: Outcome; reasonCode: string | null; reasoning: string | null; whatWouldChange: string | null; hasBand: boolean; resultExists: boolean }): { key: string; ok: boolean }[] {
  const route = reviewRouteFor(input.outcome);
  return [
    { key: 'reason_specific', ok: input.reasonCode !== null && (input.reasoning?.trim().length ?? 0) > 0 },
    { key: 'band_shown', ok: !input.resultExists || input.hasBand },
    { key: 'what_would_change', ok: !(input.outcome === 'decline' || input.outcome === 'waitlist') || (input.whatWouldChange?.trim().length ?? 0) > 0 },
    { key: 'review_route', ok: route === 'appeal' || input.outcome === 'admit' || input.outcome === 'need_info' },
  ];
}
