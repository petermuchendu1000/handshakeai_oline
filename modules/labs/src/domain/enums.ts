/**
 * Shared enumerations of module 13 (13 §2.2 "Shared enumerations" and the check-constraint lists of the labs
 * migrations). One list per concept; zod enums are derived from these so commands, queries and the database agree.
 */
import { z } from 'zod';

export const SECTOR_LABELS = [
  'frontier_lab',
  'ai_product_company',
  'enterprise_legal',
  'enterprise_health',
  'enterprise_finance',
  'enterprise_other',
  'research_institution',
  'public_sector',
] as const;
export type SectorLabel = (typeof SECTOR_LABELS)[number];

export const SECURITY_TIERS = ['standard', 'restricted', 'isolated'] as const;
export type SecurityTier = (typeof SECURITY_TIERS)[number];

export const PROJECT_PHASES = ['scoping', 'contracting', 'panel_forming', 'pilot', 'production', 'winding_down', 'complete'] as const;
export type ProjectPhase = (typeof PROJECT_PHASES)[number];

export const CHANGE_TYPES = ['initial', 'clarification', 'criterion_change', 'threshold_change', 'scope_change', 'safety_urgent'] as const;
export type ChangeType = (typeof CHANGE_TYPES)[number];

export const BILLING_LINE_TYPES = [
  'production_items',
  'production_hours',
  'referee_review',
  'pilot',
  'calibration',
  'qualification',
  'standards_authoring',
  'wind_down',
  'rework_zero_cost',
  'minimum_commitment_true_up',
  'adjustment',
] as const;
export type BillingLineType = (typeof BILLING_LINE_TYPES)[number];

export const RATE_UNITS = ['hour', 'brief', 'item', 'review', 'module'] as const;
export type RateUnit = (typeof RATE_UNITS)[number];

export const ORG_STATUSES = ['onboarding', 'active', 'suspended', 'closed'] as const;
export type OrgStatus = (typeof ORG_STATUSES)[number];

export const CLIENT_NAME_DISCLOSURES = ['withheld', 'after_contract', 'permitted'] as const;
export type ClientNameDisclosure = (typeof CLIENT_NAME_DISCLOSURES)[number];

export const ORGANISATION_TYPES = ['frontier_lab', 'ai_product_company', 'enterprise_regulated', 'research_institution', 'other'] as const;
export type OrganisationType = (typeof ORGANISATION_TYPES)[number];

export const LEAD_NEEDS = ['evaluations_rubrics', 'preference_sft', 'environments_verifiers', 'pilot', 'rubric_audit', 'not_sure'] as const;
export type LeadNeed = (typeof LEAD_NEEDS)[number];

export const LEAD_TIMELINES = ['now', 'within_month', 'within_quarter', 'exploring'] as const;
export const LEAD_SECURITY_NEEDS = ['standard', 'client_environment', 'air_gapped_request'] as const;
export const LEAD_STATUSES = ['new', 'contacted', 'qualified', 'converted', 'disqualified', 'duplicate'] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];
export const DISQUALIFY_REASONS = ['practitioner_misrouted', 'not_a_fit', 'no_response', 'spam'] as const;
export type DisqualifyReason = (typeof DISQUALIFY_REASONS)[number];

export const SCOPE_STATUSES = ['draft', 'submitted', 'in_review', 'returned', 'accepted', 'withdrawn'] as const;
export type ScopeStatus = (typeof SCOPE_STATUSES)[number];
export const SCOPE_STEP_KEYS = ['objective', 'brief_types', 'fields_credentials', 'volume_timeline', 'quality_targets', 'security_tier'] as const;
export type ScopeStepKey = (typeof SCOPE_STEP_KEYS)[number];

export const PAUSE_REASONS = ['client_request', 'budget_review', 'data_issue', 'legal_hold', 'safety_review'] as const;
export type PauseReason = (typeof PAUSE_REASONS)[number];
export const ARCHIVE_REASONS = ['not_contracted', 'duplicate', 'lab_withdrew'] as const;

export const SOW_STATUSES = ['negotiating', 'signed', 'void'] as const;
export const SOW_VERSION_STATUSES = ['draft', 'sent', 'changes_requested', 'signed', 'superseded', 'withdrawn'] as const;
export type SowVersionStatus = (typeof SOW_VERSION_STATUSES)[number];
export const PRICE_MODELS = ['per_item', 'per_hour', 'fixed_fee', 'mixed'] as const;
export const BILLING_CADENCES = ['monthly', 'milestone'] as const;
export const MONITORING_POLICIES = ['output_only', 'proctored_disclosed'] as const;
export type MonitoringPolicy = (typeof MONITORING_POLICIES)[number];
export const WIND_DOWN_BILLING = ['absorbed', 'billed_at_cost'] as const;
export type WindDownBilling = (typeof WIND_DOWN_BILLING)[number];
export const PAY_SHARE_DISCLOSURES = ['value', 'band', 'ledger_only', 'not_shown'] as const;

export const STANDARD_VERSION_STATUSES = ['draft', 'in_review', 'scheduled', 'live', 'superseded', 'withdrawn'] as const;
export type StandardVersionStatus = (typeof STANDARD_VERSION_STATUSES)[number];
export const CLAUSE_KINDS = ['purpose', 'definition', 'criterion', 'scoring_scale', 'edge_case', 'example', 'prohibited'] as const;
export type ClauseKind = (typeof CLAUSE_KINDS)[number];
export const CLAUSE_COMMENT_KINDS = ['comment', 'suggestion', 'clarification_request'] as const;
export const APPROVER_SIDES = ['lab', 'platform', 'legal'] as const;
export type ApproverSide = (typeof APPROVER_SIDES)[number];
export const APPROVER_ROLES = ['lab_researcher', 'lab_admin', 'qa_lead', 'standards_author', 'legal_approver'] as const;
export type ApproverRole = (typeof APPROVER_ROLES)[number];
export const APPROVAL_DECISIONS = ['approved', 'changes_requested'] as const;
export const RELEASE_STATUSES = ['published', 'effective', 'withdrawn'] as const;
export const GOLD_SET_IMPACTS = ['none', 'update_required'] as const;

export const TRAINING_KINDS = ['onboarding', 'refresher'] as const;
export const TRAINING_STATUSES = ['draft', 'published', 'retired'] as const;
export const WORKFLOW_VERSION_STATUSES = ['draft', 'active', 'superseded'] as const;

export const ENGAGEMENT_STATUSES = ['draft', 'open', 'closed', 'ended'] as const;
export type EngagementStatus = (typeof ENGAGEMENT_STATUSES)[number];
export const CLOSE_REASONS = ['places_filled', 'closes_on_reached', 'client_paused', 'project_winding_down', 'staff_decision'] as const;
export type CloseReason = (typeof CLOSE_REASONS)[number];
export const LISTING_STATUSES = ['unpublished', 'live', 'closed', 'archived'] as const;
export const NOTICE_TYPES = [
  'standard_release',
  'rate_increase',
  'hours_change',
  'timeline_change',
  'pause',
  'resume',
  'review_process',
  'staffing_contact',
  'general',
] as const;
export type NoticeType = (typeof NOTICE_TYPES)[number];
/** Notice types a delivery lead issues directly (13 §5.1.5 IssueEngagementNotice); the rest come from their commands. */
export const ISSUABLE_NOTICE_TYPES = ['hours_change', 'timeline_change', 'staffing_contact', 'general'] as const;
export type IssuableNoticeType = (typeof ISSUABLE_NOTICE_TYPES)[number];

export const INVOICE_STATUSES = ['draft', 'issued', 'overdue', 'paid', 'void'] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];
export const PAYMENT_METHODS = ['ach_debit', 'card', 'bank_transfer', 'credit_note'] as const;
export const USAGE_SOURCE_TYPES = [
  'work_session_closed',
  'time_correction',
  'item_finalised',
  'batch_accepted',
  'batch_rework_requested',
  'batch_superseded',
  'pay_line_accepted',
  'milestone',
  'manual',
] as const;
export type UsageSourceType = (typeof USAGE_SOURCE_TYPES)[number];
export const USAGE_QUANTITY_UNITS = ['item', 'second', 'batch', 'fixed'] as const;
export type UsageQuantityUnit = (typeof USAGE_QUANTITY_UNITS)[number];
export const PRACTITIONER_COUNT_BANDS = ['fewer_than_5', '5_to_19', '20_plus'] as const;

export const sectorLabelSchema = z.enum(SECTOR_LABELS);
export const securityTierSchema = z.enum(SECURITY_TIERS);
export const projectPhaseSchema = z.enum(PROJECT_PHASES);
export const changeTypeSchema = z.enum(CHANGE_TYPES);
export const billingLineTypeSchema = z.enum(BILLING_LINE_TYPES);
export const rateUnitSchema = z.enum(RATE_UNITS);

/** Clause keys and slugs as the labs check constraints spell them. */
export const clauseKeySchema = z.string().regex(/^[a-z0-9][a-z0-9_.-]{0,80}$/);
export const slugSchema = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(120);
export const countryCodeSchema = z.string().regex(/^[A-Z]{2}$/);
export const currencySchema = z.string().regex(/^[A-Z]{3}$/);
/**
 * The kernel's rule, not a second one. The regex this replaces (`^[A-Za-z_]+(/[A-Za-z0-9_+-]+)*$`, the shape
 * `ck_projects__time_zone` and `ck_engagements__time_zone` check) accepted `Europe/Kyiv_Oblast`,
 * `Mars/Olympus_Mons` and `Atlantis`: all three shape-valid, all three a `RangeError` the first time
 * `Intl.DateTimeFormat` sees them. A project's calendar drives delivery dates, closing dates and notice
 * arithmetic, so a zone that only looks validated is worse here than a misread date — and the name also
 * collided with the kernel's, so two spellings of "a time zone" were in scope in the same module. Every one of
 * the 418 zones `Intl` resolves still satisfies both check constraints (longest is 30 characters), so this is
 * strictly narrower than the regex and needs no migration.
 */
export { timeZoneSchema } from '@pantheons/kernel';
export const civilDateInput = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const sha256Schema = z.string().regex(/^[0-9a-f]{64}$/);
export const versionLabelSchema = z.string().regex(/^[0-9]+\.[0-9]+$/);
