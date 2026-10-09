/**
 * The state machines of 15 §3, as allowed-transition tables. The database mirrors each one with a
 * `*_guard` / `*_transition_guard` trigger (20261008501000, 20261008501100); commands check here first so a refused
 * transition is a typed `WORK.INVALID_TRANSITION` result rather than a trigger exception.
 */

export const BRIEF_STATUSES = [
  'reserved',
  'in_progress',
  'submitted',
  'in_review',
  'rework_requested',
  'accepted',
  'not_accepted',
  'skipped',
  'set_aside',
  'returned',
  'voided',
] as const;
export type BriefStatus = (typeof BRIEF_STATUSES)[number];

/** §3.3 (W §0.11). `in_review`, `rework_requested`, `accepted`, `not_accepted` follow 16's events only. */
export const BRIEF_TRANSITIONS: Readonly<Record<BriefStatus, readonly BriefStatus[]>> = {
  reserved: ['in_progress', 'returned', 'voided'],
  in_progress: ['submitted', 'skipped', 'set_aside', 'returned', 'voided'],
  set_aside: ['voided', 'returned', 'in_progress'],
  returned: ['reserved', 'submitted'],
  submitted: ['in_review', 'accepted', 'not_accepted', 'voided'],
  in_review: ['accepted', 'rework_requested', 'not_accepted', 'voided'],
  rework_requested: ['in_progress', 'accepted'],
  accepted: [],
  not_accepted: [],
  skipped: [],
  voided: [],
};

export const TERMINAL_BRIEF_STATUSES: readonly BriefStatus[] = ['accepted', 'not_accepted', 'skipped', 'voided'];

/** Statuses in which the practitioner still holds the brief (reservation counts toward the one-active rule). */
export const ACTIVE_BRIEF_STATUSES: readonly BriefStatus[] = ['reserved', 'in_progress'];

export function canBriefTransition(from: BriefStatus, to: BriefStatus): boolean {
  return BRIEF_TRANSITIONS[from].includes(to);
}

/**
 * C1 / I9: leaving `in_progress` for any of these closes the round's Work log session in the same transaction,
 * with the matching close reason. Only `submitted` arrives from `returned` (late offline), where the session was
 * closed at return already.
 */
export const SESSION_CLOSE_REASON_FOR: Readonly<Partial<Record<BriefStatus, SessionCloseReason>>> = {
  submitted: 'submitted',
  skipped: 'skipped',
  returned: 'returned',
  voided: 'voided',
  set_aside: 'set_aside',
};

export const SESSION_CLOSE_REASONS = ['submitted', 'skipped', 'returned', 'voided', 'set_aside', 'completed', 'abandoned', 'decided'] as const;
export type SessionCloseReason = (typeof SESSION_CLOSE_REASONS)[number];

export const ITEM_STATUSES = ['queued', 'in_work', 'authored', 'finalised', 'withdrawn', 'content_deleted'] as const;
export type ItemStatus = (typeof ITEM_STATUSES)[number];

/** §3.1. */
export const ITEM_TRANSITIONS: Readonly<Record<ItemStatus, readonly ItemStatus[]>> = {
  queued: ['in_work', 'authored', 'withdrawn'],
  in_work: ['queued', 'authored', 'withdrawn'],
  authored: ['finalised', 'in_work', 'withdrawn', 'content_deleted'],
  finalised: ['content_deleted'],
  withdrawn: ['content_deleted'],
  content_deleted: [],
};

export const IMPORT_STATUSES = ['received', 'validating', 'completed', 'completed_with_errors', 'failed'] as const;
export type ImportStatus = (typeof IMPORT_STATUSES)[number];

/** §3.2 (the database also lets a `received` import fail before validation starts, e.g. an unreadable file). */
export const IMPORT_TRANSITIONS: Readonly<Record<ImportStatus, readonly ImportStatus[]>> = {
  received: ['validating', 'failed'],
  validating: ['completed', 'completed_with_errors', 'failed'],
  completed: [],
  completed_with_errors: [],
  failed: ['received'],
};

export const CONFIG_STATUSES = ['draft', 'scheduled', 'published', 'superseded', 'retired'] as const;
export type ConfigStatus = (typeof CONFIG_STATUSES)[number];

/** §3.4. */
export const CONFIG_TRANSITIONS: Readonly<Record<ConfigStatus, readonly ConfigStatus[]>> = {
  draft: ['published', 'scheduled'],
  scheduled: ['published', 'draft'],
  published: ['superseded', 'retired'],
  superseded: [],
  retired: [],
};

export const PLUGIN_VERSION_STATUSES = ['registered', 'active', 'deprecated', 'retired'] as const;
export type PluginVersionStatus = (typeof PLUGIN_VERSION_STATUSES)[number];

/** §3.5. */
export const PLUGIN_VERSION_TRANSITIONS: Readonly<Record<PluginVersionStatus, readonly PluginVersionStatus[]>> = {
  registered: ['active'],
  active: ['deprecated'],
  deprecated: ['active', 'retired'],
  retired: [],
};

export const CORRECTION_STATUSES = ['pending', 'auto_accepted', 'accepted', 'rejected', 'withdrawn'] as const;
export type CorrectionStatus = (typeof CORRECTION_STATUSES)[number];

/** §3.7. */
export const CORRECTION_TRANSITIONS: Readonly<Record<CorrectionStatus, readonly CorrectionStatus[]>> = {
  pending: ['accepted', 'rejected', 'withdrawn'],
  auto_accepted: [],
  accepted: [],
  rejected: [],
  withdrawn: [],
};

export const REPORT_STATUSES = ['sent', 'acknowledged', 'resolved'] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

/** §3.8. */
export const REPORT_TRANSITIONS: Readonly<Record<ReportStatus, readonly ReportStatus[]>> = {
  sent: ['acknowledged', 'resolved'],
  acknowledged: ['resolved'],
  resolved: [],
};

export function canTransition<S extends string>(table: Readonly<Record<S, readonly S[]>>, from: S, to: S): boolean {
  return table[from].includes(to);
}

/** The return causes and void causes the briefs table admits (15 §2.2). */
export const RETURN_CAUSES = ['reservation_expired', 'restriction', 'placement_ended', 'stepped_away', 'problem_resolved', 'project_ended'] as const;
export type ReturnCause = (typeof RETURN_CAUSES)[number];
export const VOID_CAUSES = ['item_withdrawn', 'broken_content', 'duplicate', 'personal_data', 'ops_decision'] as const;
export type VoidCause = (typeof VOID_CAUSES)[number];

export const PURPOSES = ['production', 'qualification', 'calibration', 'ceiling', 'realism', 'gold_check'] as const;
export type Purpose = (typeof PURPOSES)[number];

export const SKIP_REASONS = ['outside_field', 'conflict_of_interest', 'rather_not_review', 'something_broken', 'other'] as const;
export type SkipReason = (typeof SKIP_REASONS)[number];
