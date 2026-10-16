/**
 * The value sets and the row shape of the notification-type catalogue (22 §2.2, 35 R-034, ADR-0022), in one leaf
 * file so that the generated rows (`catalogue.generated.ts`) and the rules that read them (`catalogue.ts`) can both
 * name the same type without depending on each other. `catalogue.ts` re-exports everything here, so callers keep
 * importing from `./catalogue`.
 * Pure: no I/O, no imports.
 */

export const CHANNELS = ['in_app', 'email', 'sms', 'push'] as const;
export type Channel = (typeof CHANNELS)[number];

export const PRIORITY_CLASSES = ['p0_auth_security', 'p1_rights', 'p2_transactional', 'p3_nudge', 'p4_bulk'] as const;
export type PriorityClass = (typeof PRIORITY_CLASSES)[number];

export const CATEGORIES = [
  'action_needed', 'pay', 'standing', 'engagements', 'offers_and_briefs', 'referrals', 'product_news', 'security', 'account',
  'support', 'lab_delivery', 'lab_quality', 'lab_security', 'lab_billing', 'lab_project', 'staff_alert',
] as const;
export type Category = (typeof CATEGORIES)[number];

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
