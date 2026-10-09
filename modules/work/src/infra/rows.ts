/**
 * Row shapes of the work tables (20261008501000, 20261008501100) as module code sees them, and the converters
 * from postgres.js values. Instants are `Instant` strings; bigints (`rate_minor`) are decimal strings (00 §7.1).
 */
import { instantFromEpochMs, type Instant } from '@pantheons/kernel';
import type { BriefStatus, ItemStatus, Purpose } from '../domain/machines';
import type { MeterState, SessionState } from '../domain/work-log';

export const at = (d: Date | string | null | undefined): Instant | null =>
  d === null || d === undefined ? null : instantFromEpochMs((d instanceof Date ? d : new Date(d)).getTime());
export const atReq = (d: Date | string): Instant => at(d) as Instant;

export interface BriefRow {
  readonly id: string;
  readonly ref: string;
  readonly labOrgId: string | null;
  readonly itemId: string;
  readonly practitionerId: string;
  readonly purpose: Purpose;
  readonly role: 'author' | 'ceiling_rater';
  readonly slotNo: number;
  readonly engagementId: string | null;
  readonly placementId: string | null;
  readonly qualificationAttemptId: string | null;
  readonly calibrationRoundId: string | null;
  readonly briefTypeVersionId: string;
  readonly briefConfigVersionId: string;
  readonly standardVersionId: string;
  readonly estimateMinSeconds: number;
  readonly estimateMaxSeconds: number;
  readonly rateMinor: string;
  readonly rateUnit: 'hour' | 'brief' | 'item' | 'review' | 'module';
  readonly currency: string;
  readonly capSeconds: number | null;
  readonly protectedCategory: string | null;
  readonly status: BriefStatus;
  readonly reservedAt: Instant;
  readonly reservedUntil: Instant;
  readonly reservationFrozenAt: Instant | null;
  readonly lastActivityAt: Instant;
  readonly firstOpenedAt: Instant | null;
  readonly firstSubmittedAt: Instant | null;
  readonly currentSubmissionId: string | null;
  readonly reworkRound: number;
  readonly challengeState: 'none' | 'open' | 'decided';
  readonly acceptedAt: Instant | null;
  readonly returnedAt: Instant | null;
  readonly returnCause: string | null;
  readonly voidedAt: Instant | null;
  readonly voidCause: string | null;
  readonly isLateOffline: boolean;
}

export const BRIEF_COLUMNS = `b.id, b.ref, b.lab_org_id, b.item_id, b.practitioner_id, b.purpose, b.role, b.slot_no, b.engagement_id, b.placement_id,
  b.qualification_attempt_id, b.calibration_round_id, b.brief_type_version_id, b.brief_config_version_id, b.standard_version_id,
  b.estimate_min_seconds, b.estimate_max_seconds, b.rate_minor::text as rate_minor, b.rate_unit, b.currency, b.cap_seconds,
  b.protected_category, b.status, b.reserved_at, b.reserved_until, b.reservation_frozen_at, b.last_activity_at, b.first_opened_at,
  b.first_submitted_at, b.current_submission_id, b.rework_round, b.challenge_state, b.accepted_at, b.returned_at, b.return_cause,
  b.voided_at, b.void_cause, b.is_late_offline`;

export type RawRow = Record<string, unknown>;

export function toBrief(r: RawRow): BriefRow {
  return {
    id: r['id'] as string,
    ref: r['ref'] as string,
    labOrgId: (r['lab_org_id'] as string | null) ?? null,
    itemId: r['item_id'] as string,
    practitionerId: r['practitioner_id'] as string,
    purpose: r['purpose'] as Purpose,
    role: r['role'] as BriefRow['role'],
    slotNo: Number(r['slot_no']),
    engagementId: (r['engagement_id'] as string | null) ?? null,
    placementId: (r['placement_id'] as string | null) ?? null,
    qualificationAttemptId: (r['qualification_attempt_id'] as string | null) ?? null,
    calibrationRoundId: (r['calibration_round_id'] as string | null) ?? null,
    briefTypeVersionId: r['brief_type_version_id'] as string,
    briefConfigVersionId: r['brief_config_version_id'] as string,
    standardVersionId: r['standard_version_id'] as string,
    estimateMinSeconds: Number(r['estimate_min_seconds']),
    estimateMaxSeconds: Number(r['estimate_max_seconds']),
    rateMinor: String(r['rate_minor']),
    rateUnit: r['rate_unit'] as BriefRow['rateUnit'],
    currency: (r['currency'] as string).trim(),
    capSeconds: r['cap_seconds'] === null ? null : Number(r['cap_seconds']),
    protectedCategory: (r['protected_category'] as string | null) ?? null,
    status: r['status'] as BriefStatus,
    reservedAt: atReq(r['reserved_at'] as Date),
    reservedUntil: atReq(r['reserved_until'] as Date),
    reservationFrozenAt: at(r['reservation_frozen_at'] as Date | null),
    lastActivityAt: atReq(r['last_activity_at'] as Date),
    firstOpenedAt: at(r['first_opened_at'] as Date | null),
    firstSubmittedAt: at(r['first_submitted_at'] as Date | null),
    currentSubmissionId: (r['current_submission_id'] as string | null) ?? null,
    reworkRound: Number(r['rework_round']),
    challengeState: r['challenge_state'] as BriefRow['challengeState'],
    acceptedAt: at(r['accepted_at'] as Date | null),
    returnedAt: at(r['returned_at'] as Date | null),
    returnCause: (r['return_cause'] as string | null) ?? null,
    voidedAt: at(r['voided_at'] as Date | null),
    voidCause: (r['void_cause'] as string | null) ?? null,
    isLateOffline: Boolean(r['is_late_offline']),
  };
}

export interface SessionRow extends SessionState {
  readonly id: string;
  readonly labOrgId: string | null;
  readonly practitionerId: string;
  readonly subjectType: 'brief' | 'review' | 'training_module' | 'calibration_round' | 'screening_conversation';
  readonly subjectId: string;
  readonly reviewKind: 'review' | 'challenge' | 'adjudication' | null;
  readonly seq: number;
  readonly briefId: string | null;
  readonly engagementId: string | null;
  readonly placementId: string | null;
  readonly protectedCategory: string | null;
  readonly capSeconds: number | null;
  readonly estimateMinSeconds: number | null;
  readonly estimateMaxSeconds: number | null;
  readonly lastEventSeq: number;
  readonly openedAt: Instant;
  readonly closedAt: Instant | null;
  readonly closeReason: string | null;
  readonly payCycleCutoffAt: Instant | null;
}

export const SESSION_COLUMNS = `s.id, s.lab_org_id, s.practitioner_id, s.subject_type, s.subject_id, s.review_kind, s.seq, s.brief_id, s.engagement_id,
  s.placement_id, s.protected_category, s.status, s.meter_state, s.lead_tab_id, s.counting_since, s.counting_since_mono_ms, s.last_heartbeat_at,
  s.uncounted_since, s.logged_seconds, s.paused_seconds, s.held_seconds, s.added_seconds, s.outage_credit_seconds, s.cap_seconds,
  s.estimate_min_seconds, s.estimate_max_seconds, s.last_event_seq, s.opened_at, s.closed_at, s.close_reason, s.pay_cycle_cutoff_at`;

export function toSession(r: RawRow): SessionRow {
  return {
    id: r['id'] as string,
    labOrgId: (r['lab_org_id'] as string | null) ?? null,
    practitionerId: r['practitioner_id'] as string,
    subjectType: r['subject_type'] as SessionRow['subjectType'],
    subjectId: r['subject_id'] as string,
    reviewKind: (r['review_kind'] as SessionRow['reviewKind']) ?? null,
    seq: Number(r['seq']),
    briefId: (r['brief_id'] as string | null) ?? null,
    engagementId: (r['engagement_id'] as string | null) ?? null,
    placementId: (r['placement_id'] as string | null) ?? null,
    protectedCategory: (r['protected_category'] as string | null) ?? null,
    status: r['status'] as 'open' | 'closed',
    meterState: r['meter_state'] as MeterState,
    leadTabId: (r['lead_tab_id'] as string | null) ?? null,
    countingSince: at(r['counting_since'] as Date | null),
    countingSinceMonoMs: r['counting_since_mono_ms'] === null ? null : Number(r['counting_since_mono_ms']),
    lastHeartbeatAt: at(r['last_heartbeat_at'] as Date | null),
    uncountedSince: at(r['uncounted_since'] as Date | null),
    loggedSeconds: Number(r['logged_seconds']),
    pausedSeconds: Number(r['paused_seconds']),
    heldSeconds: Number(r['held_seconds']),
    addedSeconds: Number(r['added_seconds']),
    outageCreditSeconds: Number(r['outage_credit_seconds']),
    capSeconds: r['cap_seconds'] === null ? null : Number(r['cap_seconds']),
    estimateMinSeconds: r['estimate_min_seconds'] === null ? null : Number(r['estimate_min_seconds']),
    estimateMaxSeconds: r['estimate_max_seconds'] === null ? null : Number(r['estimate_max_seconds']),
    lastEventSeq: Number(r['last_event_seq']),
    openedAt: atReq(r['opened_at'] as Date),
    closedAt: at(r['closed_at'] as Date | null),
    closeReason: (r['close_reason'] as string | null) ?? null,
    payCycleCutoffAt: at(r['pay_cycle_cutoff_at'] as Date | null),
  };
}

export interface ItemRow {
  readonly id: string;
  readonly labOrgId: string | null;
  readonly poolType: 'engagement' | 'qualification' | 'calibration';
  readonly poolId: string;
  readonly projectId: string | null;
  readonly engagementId: string | null;
  readonly externalRef: string | null;
  readonly briefTypeId: string;
  readonly briefConfigVersionId: string;
  readonly contentManifest: Record<string, unknown> | null;
  readonly contentSha256: string;
  readonly protectedCategory: string | null;
  readonly contentNoteKey: string | null;
  readonly authoringsRequired: number;
  readonly authoringsReserved: number;
  readonly authoringsSubmitted: number;
  readonly status: ItemStatus;
  readonly withdrawnReason: string | null;
  readonly contentDeletedAt: Instant | null;
}

export const ITEM_COLUMNS = `i.id, i.lab_org_id, i.pool_type, i.pool_id, i.project_id, i.engagement_id, i.external_ref, i.brief_type_id,
  i.brief_config_version_id, i.content_manifest, i.content_sha256, i.protected_category, i.content_note_key, i.authorings_required,
  i.authorings_reserved, i.authorings_submitted, i.status, i.withdrawn_reason, i.content_deleted_at`;

export function toItem(r: RawRow): ItemRow {
  return {
    id: r['id'] as string,
    labOrgId: (r['lab_org_id'] as string | null) ?? null,
    poolType: r['pool_type'] as ItemRow['poolType'],
    poolId: r['pool_id'] as string,
    projectId: (r['project_id'] as string | null) ?? null,
    engagementId: (r['engagement_id'] as string | null) ?? null,
    externalRef: (r['external_ref'] as string | null) ?? null,
    briefTypeId: r['brief_type_id'] as string,
    briefConfigVersionId: r['brief_config_version_id'] as string,
    contentManifest: (r['content_manifest'] as Record<string, unknown> | null) ?? null,
    contentSha256: String(r['content_sha256']).trim(),
    protectedCategory: (r['protected_category'] as string | null) ?? null,
    contentNoteKey: (r['content_note_key'] as string | null) ?? null,
    authoringsRequired: Number(r['authorings_required']),
    authoringsReserved: Number(r['authorings_reserved']),
    authoringsSubmitted: Number(r['authorings_submitted']),
    status: r['status'] as ItemStatus,
    withdrawnReason: (r['withdrawn_reason'] as string | null) ?? null,
    contentDeletedAt: at(r['content_deleted_at'] as Date | null),
  };
}

export interface ConfigRow {
  readonly id: string;
  readonly labOrgId: string | null;
  readonly scopeType: 'engagement' | 'qualification' | 'calibration_set';
  readonly scopeId: string;
  readonly briefTypeId: string;
  readonly briefTypeVersionId: string;
  readonly versionNo: number;
  readonly status: 'draft' | 'scheduled' | 'published' | 'superseded' | 'retired';
  readonly changeClass: string | null;
  readonly standardReleaseId: string | null;
  readonly config: Record<string, unknown>;
  readonly configSha256: string;
  readonly clauseIds: readonly string[];
  readonly validatedStandardVersionId: string | null;
  readonly estimateMinSeconds: number;
  readonly estimateMaxSeconds: number;
  readonly idleHoldMinutes: number | null;
  readonly mobileOk: boolean;
  readonly requiresAttestation: boolean;
  readonly allowDeviceCache: boolean;
  readonly authoringsPerItem: number;
  readonly effectiveAt: Instant | null;
  readonly validatorKey: string;
  readonly rendererKey: string;
  readonly briefTypeCode: string;
  readonly briefTypeLabelKey: string;
  readonly pluginVersion: string;
}

export const CONFIG_COLUMNS = `c.id, c.lab_org_id, c.scope_type, c.scope_id, c.brief_type_id, c.brief_type_version_id, c.version_no, c.status, c.change_class,
  c.standard_release_id, c.config, c.config_sha256, c.clause_ids, c.validated_standard_version_id, c.estimate_min_seconds, c.estimate_max_seconds,
  c.idle_hold_minutes, c.mobile_ok, c.requires_attestation, c.allow_device_cache, c.authorings_per_item, c.effective_at,
  v.validator_key, v.renderer_key, v.version as plugin_version, t.code as brief_type_code, t.ui_label_key as brief_type_label_key`;

export function toConfig(r: RawRow): ConfigRow {
  return {
    id: r['id'] as string,
    labOrgId: (r['lab_org_id'] as string | null) ?? null,
    scopeType: r['scope_type'] as ConfigRow['scopeType'],
    scopeId: r['scope_id'] as string,
    briefTypeId: r['brief_type_id'] as string,
    briefTypeVersionId: r['brief_type_version_id'] as string,
    versionNo: Number(r['version_no']),
    status: r['status'] as ConfigRow['status'],
    changeClass: (r['change_class'] as string | null) ?? null,
    standardReleaseId: (r['standard_release_id'] as string | null) ?? null,
    config: r['config'] as Record<string, unknown>,
    configSha256: String(r['config_sha256']).trim(),
    clauseIds: (r['clause_ids'] as string[] | null) ?? [],
    validatedStandardVersionId: (r['validated_standard_version_id'] as string | null) ?? null,
    estimateMinSeconds: Number(r['estimate_min_seconds']),
    estimateMaxSeconds: Number(r['estimate_max_seconds']),
    idleHoldMinutes: r['idle_hold_minutes'] === null ? null : Number(r['idle_hold_minutes']),
    mobileOk: Boolean(r['mobile_ok']),
    requiresAttestation: Boolean(r['requires_attestation']),
    allowDeviceCache: Boolean(r['allow_device_cache']),
    authoringsPerItem: Number(r['authorings_per_item']),
    effectiveAt: at(r['effective_at'] as Date | null),
    validatorKey: r['validator_key'] as string,
    rendererKey: r['renderer_key'] as string,
    briefTypeCode: r['brief_type_code'] as string,
    briefTypeLabelKey: r['brief_type_label_key'] as string,
    pluginVersion: r['plugin_version'] as string,
  };
}
