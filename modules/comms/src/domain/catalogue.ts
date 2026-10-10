/**
 * The notification-type catalogue (22 §2.2, 35 R-034, ADR-0022). The rows live in `catalogue.generated.ts` (the same
 * rows as the seed migration); this file adds the typing and the code-only rules the documents state as conditions:
 * payload filters ("outcome decline", "priority p1"), resolve keys and the scheduled nudges of §5.4.
 * Pure: no I/O.
 */
import { CATALOGUE_ROWS as GENERATED_ROWS, CATALOGUE_VERSION as GENERATED_VERSION } from './catalogue.generated';

export const CHANNELS = ['in_app', 'email', 'sms', 'push'] as const;
export type Channel = (typeof CHANNELS)[number];

export const PRIORITY_CLASSES = ['p0_auth_security', 'p1_rights', 'p2_transactional', 'p3_nudge', 'p4_bulk'] as const;
export type PriorityClass = (typeof PRIORITY_CLASSES)[number];

export const CATEGORIES = [
  'action_needed', 'pay', 'standing', 'engagements', 'offers_and_briefs', 'referrals', 'product_news', 'security', 'account',
  'support', 'lab_delivery', 'lab_quality', 'lab_security', 'lab_billing', 'lab_project', 'staff_alert',
] as const;
export type Category = (typeof CATEGORIES)[number];

/** E-48 rows a practitioner sees (blueprint E-48 layout item 2) plus account and security. */
export const PRACTITIONER_CATEGORIES: readonly Category[] = ['action_needed', 'pay', 'standing', 'engagements', 'offers_and_briefs', 'referrals', 'product_news', 'security', 'account', 'support'];
/** S-30 / L-27 rows. */
export const LAB_CATEGORIES: readonly Category[] = ['lab_delivery', 'lab_quality', 'lab_security', 'lab_billing', 'lab_project', 'action_needed', 'security', 'support'];

export type InAppGroup = 'action_needed' | 'pay' | 'standing' | 'engagements' | 'other';
export type Audience = 'practitioner' | 'lab_member' | 'staff' | 'visitor' | 'any';
export type CatalogueStatus = 'active' | 'deferred' | 'retired';

export interface CatalogueType {
  readonly key: string;
  readonly audience: Audience;
  readonly recipientRule: string;
  readonly category: Category;
  readonly inAppGroup: InAppGroup | null;
  readonly priorityClass: PriorityClass;
  readonly defaultChannels: readonly Channel[];
  readonly allowedChannels: readonly Channel[];
  readonly lockedChannels: readonly Channel[];
  readonly respectsQuietHours: boolean;
  readonly isLockScreenPrivate: boolean;
  readonly isActionNeeded: boolean;
  readonly triggerEvents: readonly string[];
  readonly resolveOnEvents: readonly string[];
  readonly conditionQuery: string | null;
  readonly factsQuery: string;
  readonly linkedPageId: string;
  readonly commitments: readonly string[];
  readonly requiredVariables: readonly string[];
  readonly dedupeWindowSeconds: number;
  readonly digestible: boolean;
  readonly status: CatalogueStatus;
}

/**
 * Facts queries that answer 22's facts contract under a different name than the seed row gives: a module's page
 * query (`support.GetPrivacyRequest`) has its own input shape, so the privacy types read the ticket facts query of 24,
 * which handles both tickets and privacy requests [decided in build: one contract-shaped facts query per module].
 * The release sync mirrors the change into `comms.notification_types` (catalogue version 2).
 */
const FACTS_QUERY_OVERRIDES: Readonly<Record<string, string>> = {
  'support.privacy_request_received': 'support.GetTicketNotificationFacts',
  'support.privacy_request_decided': 'support.GetTicketNotificationFacts',
};

export const CATALOGUE_VERSION = GENERATED_VERSION + 1;
export const CATALOGUE_ROWS: readonly CatalogueType[] = (GENERATED_ROWS as readonly CatalogueType[]).map((t) => {
  const factsQuery = FACTS_QUERY_OVERRIDES[t.key];
  return factsQuery === undefined ? t : { ...t, factsQuery };
});

const BY_KEY: ReadonlyMap<string, CatalogueType> = new Map(CATALOGUE_ROWS.map((t) => [t.key, t]));

export function catalogueType(key: string): CatalogueType | undefined {
  return BY_KEY.get(key);
}

/** Rights types (C2, C3, C4, C5): in-app and email locked on, `p1_rights` budget class (22 §1.3, COM-2). */
export function isRightsType(type: Pick<CatalogueType, 'commitments'>): boolean {
  return type.commitments.some((c) => c === 'C2' || c === 'C3' || c === 'C4' || c === 'C5');
}

/** The union `comms.notify_from_catalogue` subscribes to: trigger and resolving events of active types (R-034). */
export function subscribedEventTypes(rows: readonly CatalogueType[] = CATALOGUE_ROWS): string[] {
  const out = new Set<string>();
  for (const t of rows) {
    if (t.status !== 'active') continue;
    for (const e of t.triggerEvents) out.add(e);
    for (const e of t.resolveOnEvents) out.add(e);
  }
  for (const rule of SCHEDULE_RULES) {
    out.add(rule.onEvent);
    for (const e of rule.cancelOnEvents) out.add(e);
  }
  return [...out].sort();
}

/** The event as the rules see it (envelope fields of 00 §9.1 that matter here). */
export interface CatalogueEvent {
  readonly id: string;
  readonly type: string;
  readonly occurredAt: string;
  readonly aggregate: { readonly type: string; readonly id: string };
  readonly tenantId: string | null;
  readonly subjectPractitionerId: string | null;
  readonly decisionRecordId: string | null;
  readonly payload: Readonly<Record<string, unknown>>;
}

const str = (v: unknown): string | null => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : null);

/**
 * Payload conditions 22 states per type (§2.2 round-2 table and §5.4). A type whose event fails its condition is not
 * sent for that event. Keys absent here have no payload condition.
 */
const CONDITIONS: Readonly<Record<string, (e: CatalogueEvent) => boolean>> = {
  'vetting.decision_declined': (e) => str(e.payload['outcome']) === 'decline',
  'vetting.decision_review_outcome': (e) =>
    e.type === 'standing.appeal.decided' ? str(e.payload['subject_type']) === 'application' : str(e.payload['subject_type']) === 'application' || e.aggregate.type === 'application',
  'quality.challenge_decided': (e) => str(e.payload['subject_type']) !== 'application',
  'quality.review_completed': (e) => str(e.payload['purpose']) !== 'qualification',
  'work.time_correction_decided': (e) => ['accepted', 'rejected'].includes(str(e.payload['outcome']) ?? ''),
  'record.promotion_decided': (e) => str(e.payload['outcome']) !== 'promoted',
  'lab.batch_auto_accepted': (e) => str(e.payload['decision']) === 'auto_accepted',
  'lab.datasheet_corrected': (e) => Number(e.payload['version_no'] ?? 2) > 1,
  'content.ownership_update': (e) => str(e.payload['category']) === 'ownership',
  'lab.ownership_change': (e) => str(e.payload['category']) === 'ownership',
  'content.subprocessors_update': (e) => str(e.payload['legal_document_key']) === 'subprocessors',
  'content.research_update': (e) => e.type === 'content.benchmark.published' || str(e.payload['type']) === 'research_article',
  'ledger.first_edition': (e) => Number(e.payload['revision_no'] ?? -1) === 0,
  'support.ticket_reply': (e) => str(e.payload['author_kind']) === 'staff',
  'support.ticket_acknowledged': (e) => str(e.payload['route_key']) !== 'privacy' && str(e.payload['origin_channel']) !== 'system',
  'staff.lab_p1_page': (e) => str(e.payload['audience']) === 'lab' && str(e.payload['priority']) === 'p1',
  'staff.lab_p1_security_page': (e) => str(e.payload['priority']) === 'p1' && str(e.payload['route_key']) === 'lab_security',
  'staff.ticket_at_risk': (e) => str(e.payload['owner_module']) === 'support' || (str(e.payload['clock_code']) ?? '').startsWith('SLA-SUPPORT'),
  'staff.promotion_decision_at_risk': (e) => str(e.payload['clock_code']) === 'SLA-PROMOTION',
  'standing.review_late': (e) => str(e.payload['clock_code']) === 'SLA-APPEAL',
  'staff.critical_signal': (e) => str(e.payload['severity']) === 'critical',
  'labs.training_required': (e) => e.payload['is_required'] === true,
  'standing.standing_restored': (e) => e.type !== 'standing.status.changed' || str(e.payload['to']) === 'good_standing',
  'platform.tenant_incident_notice': (e) => e.payload['affects_tenant_data'] === true,
  'content.legal_change_notice': (e) => e.payload['is_material'] !== false,
};

export function conditionHolds(type: CatalogueType, event: CatalogueEvent): boolean {
  const rule = CONDITIONS[type.key];
  return rule === undefined ? true : rule(event);
}

/**
 * The key that ties an action-needed item to the events that resolve it (22 §2.2 `resolve_key`). Default: the
 * event's aggregate (`offer:<id>` for staffing.offer.sent and staffing.offer.accepted alike). Overrides where the
 * resolving event's aggregate differs from the triggering one. [decided in build: 22 names the key per type only
 * for engagement notices; the aggregate is the shared subject in every other documented pair.]
 */
const RESOLVE_KEY_FIELDS: Readonly<Record<string, readonly string[]>> = {
  'labs.engagement_notice': ['engagement_notice_id'],
  'quality.rework_requested': ['submission_id', 'brief_id'],
  'labs.training_required': ['training_module_id'],
  'pay.payout_failed': ['practitioner_id'],
  'pay.payout_method_needs_attention': ['practitioner_id'],
  'pay.tax_form_status': ['practitioner_id'],
  'vetting.information_requested': ['application_id'],
  'vetting.checklist_reopened': ['application_id'],
  'vetting.step_needs_action': ['application_id'],
  'lab.scope_returned': ['project_scope_id', 'scope_id'],
  'staff.scope_submitted': ['project_scope_id', 'scope_id'],
  'staff.sow_changes_requested': ['sow_id'],
  'staff.standard_approval_needed': ['standard_version_id'],
  'lab.standard_approval_needed': ['standard_version_id'],
  'lab.pause_deadline_reached': ['project_id'],
  'staff.pause_deadline_reached': ['project_id'],
  'staff.time_correction_review': ['correction_id'],
  'record.letter_signer_task': ['letter_request_id', 'request_id'],
  'record.description_approval_needed': ['description_id'],
  'staff.welfare_request_opened': ['welfare_request_id'],
  'standing.appeal_extension_requested': ['appeal_id'],
  'labs.invoice_overdue': ['invoice_id'],
  'staffing.offer': ['offer_id'],
};

export function resolveKeyFor(typeKey: string, event: CatalogueEvent): string {
  for (const field of RESOLVE_KEY_FIELDS[typeKey] ?? []) {
    const value = str(event.payload[field]);
    if (value !== null) return `${typeKey}:${field.replace(/_id$/, '')}:${value}`;
  }
  return `${typeKey}:${event.aggregate.type}:${event.aggregate.id}`;
}

/**
 * Scheduled nudges (22 §3.6, §5.4): which event schedules which type, when, how often, and which events cancel it.
 * The condition query is re-checked at fire time (COM-15).
 */
export interface ScheduleRule {
  readonly onEvent: string;
  readonly typeKey: string;
  /** Seconds after the event, or before a payload instant when `beforeField` is set. */
  readonly offsetSeconds: number;
  readonly beforeField?: string;
  readonly repeatEverySeconds?: number;
  readonly cancelOnEvents: readonly string[];
  readonly subjectField: string;
}

export const SCHEDULE_RULES: readonly ScheduleRule[] = [
  // S-25.2: a required step open more than 48 h.
  { onEvent: 'vetting.application.started', typeKey: 'vetting.step_needs_action', offsetSeconds: 48 * 3600, cancelOnEvents: ['vetting.application.completed', 'vetting.application.withdrawn'], subjectField: 'application_id' },
  // S-25.4: every 14 days while undecided.
  { onEvent: 'vetting.application.started', typeKey: 'vetting.waiting_update', offsetSeconds: 14 * 86400, repeatEverySeconds: 14 * 86400, cancelOnEvents: ['vetting.application.decided', 'vetting.application.withdrawn'], subjectField: 'application_id' },
  // S-26.2: 48 h before respond-by.
  { onEvent: 'staffing.offer.sent', typeKey: 'staffing.offer_reminder', offsetSeconds: 48 * 3600, beforeField: 'expires_at', cancelOnEvents: ['staffing.offer.accepted', 'staffing.offer.declined', 'staffing.offer.expired', 'staffing.offer.withdrawn', 'staffing.offer.revised'], subjectField: 'offer_id' },
  // S-27.4: payout setup needed before the pay date (condition re-checks pay.GetPaySetup).
  { onEvent: 'pay.cycle.closed', typeKey: 'pay.payout_setup_needed', offsetSeconds: 0, cancelOnEvents: ['pay.payout_method.ready'], subjectField: 'cycle_id' },
];

/** The instant a scheduled nudge is due (pure). Null when the payload lacks the anchor field. */
export function scheduleDueAt(rule: ScheduleRule, event: CatalogueEvent): string | null {
  if (rule.beforeField !== undefined) {
    const anchor = str(event.payload[rule.beforeField]);
    if (anchor === null || Number.isNaN(Date.parse(anchor))) return null;
    return new Date(Date.parse(anchor) - rule.offsetSeconds * 1000).toISOString();
  }
  return new Date(Date.parse(event.occurredAt) + rule.offsetSeconds * 1000).toISOString();
}
