/**
 * Payout methods and tax forms (17 §3.8, §3.9, §4.13; C15, C20, D-29). Pure transitions and the form a payee needs.
 */
import type { PayeeStatus } from './ports';
import type { Rail } from './types';

export type MethodStatus = 'pending_setup' | 'verifying' | 'ready' | 'needs_attention' | 'disabled' | 'removed';

const METHOD_MOVES: ReadonlySet<string> = new Set([
  'pending_setup>verifying', 'needs_attention>verifying', 'verifying>ready', 'verifying>needs_attention', 'ready>needs_attention', 'ready>disabled',
  'needs_attention>disabled', 'pending_setup>removed', 'ready>removed', 'needs_attention>removed', 'disabled>removed',
]);
export function canMoveMethod(from: MethodStatus, to: MethodStatus): boolean {
  return METHOD_MOVES.has(`${from}>${to}`);
}

/** The path from a method's status to the provider-reported one (17 §3.8 ApplyPayeeStatus); [] when nothing moves. */
export function methodPath(from: MethodStatus, provider: PayeeStatus): MethodStatus[] {
  const target: MethodStatus = provider === 'pending' ? 'pending_setup' : provider;
  if (from === target || from === 'removed') return [];
  if (canMoveMethod(from, target)) return [target];
  // pending_setup → ready / needs_attention passes through verifying (details submitted, then reviewed).
  if ((from === 'pending_setup' || from === 'needs_attention') && (target === 'ready' || target === 'needs_attention')) return ['verifying', target];
  if (from === 'pending_setup' && target === 'disabled') return [];
  return [];
}

/** Normalised requirement codes (no PII): provider codes lowercased to `[a-z0-9_.]`, at most 80 chars each. */
export function normaliseRequirements(codes: readonly string[]): string[] {
  return [...new Set(codes.map((c) => c.toLowerCase().replace(/[^a-z0-9_.]/g, '_').replace(/_+/g, '_').slice(0, 80)).filter((c) => /^[a-z0-9_.]{1,80}$/.test(c)))].sort();
}

/**
 * Tax form a payee needs (ADR-0004 §2, §5; 17 §2.2.2): US persons file a W-9 inside Stripe Connect onboarding; everyone
 * else signs the in-app W-8BEN. [decided in build] "US person" is read from the pay country, the one tax fact pay
 * holds; Legal confirms treaty and withholding handling before the first non-US payout (D-29).
 */
export function taxFormFor(countryCode: string, rail: Rail | null): { formType: 'w9' | 'w8ben'; collectedVia: 'stripe_connect' | 'in_app' } {
  if (countryCode === 'US' && (rail === null || rail === 'stripe_connect')) return { formType: 'w9', collectedVia: 'stripe_connect' };
  return { formType: 'w8ben', collectedVia: 'in_app' };
}

export function taxReady(profile: { status: string; formType: string } | null): boolean {
  if (profile === null) return false;
  return profile.formType === 'none_required' || profile.status === 'valid' || profile.status === 'expiring';
}

export interface FeeFormula {
  readonly fixed_minor: string | number;
  readonly fixed_currency: string;
  readonly bps: number;
  readonly fx_bps: number;
}

export function parseFeeFormula(json: unknown): FeeFormula | null {
  if (typeof json !== 'object' || json === null) return null;
  const o = json as Record<string, unknown>;
  const fixed = o['fixed_minor'];
  if ((typeof fixed !== 'string' && typeof fixed !== 'number') || typeof o['fixed_currency'] !== 'string' || typeof o['bps'] !== 'number' || typeof o['fx_bps'] !== 'number') return null;
  return { fixed_minor: fixed, fixed_currency: o['fixed_currency'], bps: o['bps'], fx_bps: o['fx_bps'] };
}

/** The masked hint a page shows: never more than the provider's own last-four style hint (C15). */
export function maskedHint(hint: string | null, rail: string, currency: string): string {
  return hint && hint.length <= 80 ? hint : `${rail} · ${currency}`;
}
