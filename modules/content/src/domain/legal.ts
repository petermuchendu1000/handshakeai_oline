/**
 * Legal hub rules (23 §3.3, §4.4; C19, C3; invariants CNT-3, CNT-4). Pure: no clock, no I/O — the caller passes
 * today's civil date in the contracting entity's zone (`legal.entity_time_zone`).
 */
import type { LegalDocumentKey } from '@pantheons/contracts/content';

/** Documents whose material revision changes practitioners' terms and therefore writes a Decision Record (00 §12.1). */
export const PRACTITIONER_FACING_LEGAL_KEYS: readonly LegalDocumentKey[] = [
  'practitioner_agreement', 'terms', 'privacy_practitioners', 'referral_terms', 'work_log_policy',
];

export function isPractitionerFacing(key: string): boolean {
  return (PRACTITIONER_FACING_LEGAL_KEYS as readonly string[]).includes(key);
}

/** Documents a signed-in person is asked to acknowledge when a new version takes effect (§4.4). */
export const ACKNOWLEDGED_LEGAL_KEYS: readonly LegalDocumentKey[] = ['terms', 'practitioner_agreement', 'client_terms', 'privacy_practitioners'];

export function requiresAcknowledgement(key: string): boolean {
  return (ACKNOWLEDGED_LEGAL_KEYS as readonly string[]).includes(key);
}

export function daysBetween(fromIso: string, toIso: string): number {
  const from = Date.UTC(Number(fromIso.slice(0, 4)), Number(fromIso.slice(5, 7)) - 1, Number(fromIso.slice(8, 10)));
  const to = Date.UTC(Number(toIso.slice(0, 4)), Number(toIso.slice(5, 7)) - 1, Number(toIso.slice(8, 10)));
  return Math.round((to - from) / 86_400_000);
}

export type NoticeCheck =
  | { readonly ok: true; readonly status: 'scheduled' | 'in_force' }
  | { readonly ok: false; readonly reason: 'notice_too_short'; readonly noticeDays: number; readonly requiredDays: number }
  | { readonly ok: false; readonly reason: 'non_material_reason_required' };

/**
 * CNT-4: a material change takes effect no sooner than the published notice period
 * (`C19.terms_change_notice_days`, default 30). A first version and a non-material change with a reason may take
 * effect at once; a non-material change without a reason is refused (§2.2 `non_material_reason`).
 */
export function checkNoticeAndStatus(input: {
  readonly today: string;
  readonly effectiveOn: string;
  readonly isMaterial: boolean;
  readonly isFirstVersion: boolean;
  readonly nonMaterialReason: string | null;
  readonly noticeDays: number;
}): NoticeCheck {
  if (!input.isMaterial && !input.isFirstVersion && (input.nonMaterialReason ?? '').trim().length === 0) {
    return { ok: false, reason: 'non_material_reason_required' };
  }
  const notice = daysBetween(input.today, input.effectiveOn);
  if (input.isMaterial && !input.isFirstVersion && notice < input.noticeDays) {
    return { ok: false, reason: 'notice_too_short', noticeDays: notice, requiredDays: input.noticeDays };
  }
  return { ok: true, status: notice > 0 ? 'scheduled' : 'in_force' };
}

/** The next `vN.M` label: a material change bumps the major, a non-material one the minor (S-13 change strip). */
export function nextVersionLabel(previous: string | null, isMaterial: boolean): string {
  if (previous === null) return 'v1.0';
  const m = /^v(\d+)\.(\d+)$/.exec(previous);
  if (!m) return 'v1.0';
  const major = Number(m[1]);
  const minor = Number(m[2]);
  return isMaterial ? `v${major + 1}.0` : `v${major}.${minor + 1}`;
}

/** CNT-LEGAL: the plain summary is 1–8 bullets (S §0.3), each a sentence a person can read. */
export function checkPlainSummary(bullets: readonly string[]): { ok: boolean; reason?: 'count' | 'empty_bullet' | 'too_long' } {
  if (bullets.length < 1 || bullets.length > 8) return { ok: false, reason: 'count' };
  if (bullets.some((b) => b.trim().length === 0)) return { ok: false, reason: 'empty_bullet' };
  if (bullets.some((b) => b.length > 400)) return { ok: false, reason: 'too_long' };
  return { ok: true };
}

/**
 * Parses the `versionRef` other modules store on their own rows (14's offer terms documents):
 * a UUID, a `lgv_…` typed id, or `<document_key>@<version_label>`.
 */
export type VersionRef =
  | { readonly kind: 'id'; readonly id: string }
  | { readonly kind: 'typed'; readonly typedId: string }
  | { readonly kind: 'key'; readonly documentKey: string; readonly versionLabel: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseVersionRef(ref: string): VersionRef | null {
  const trimmed = ref.trim();
  if (UUID.test(trimmed)) return { kind: 'id', id: trimmed.toLowerCase() };
  if (/^lgv_[0-9A-HJKMNP-TV-Za-hjkmnp-tv-z]+$/.test(trimmed)) return { kind: 'typed', typedId: trimmed };
  const at = /^([a-z_]+)@(v[0-9]+\.[0-9]+)$/.exec(trimmed);
  if (at) return { kind: 'key', documentKey: at[1] as string, versionLabel: at[2] as string };
  return null;
}
