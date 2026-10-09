/**
 * Statutory clocks for privacy requests (24 §3.2, §4.10). UK GDPR and GDPR: one calendar month from receipt
 * (where the following month has no corresponding date, the last day of that month), extendable by two further
 * months; CCPA/CPRA: 45 days plus 45. The deadline is never moved to the next working day: the earlier date is the
 * conservative one [decided in build]. Day counts come from parameters; the month rule is the statute's.
 */
export type Regime = 'gdpr' | 'uk_gdpr' | 'ccpa_cpra' | 'other';
export type PrivacyStatus = 'received' | 'verifying_identity' | 'in_progress' | 'extended' | 'fulfilled' | 'partially_fulfilled' | 'refused' | 'withdrawn';

export function addCalendarMonths(iso: string, months: number): string {
  const d = new Date(iso);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + months;
  const target = new Date(Date.UTC(y, m, 1, d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds()));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d.getUTCDate(), lastDay));
  return target.toISOString();
}

export function isMonthRegime(regime: Regime): boolean {
  return regime === 'gdpr' || regime === 'uk_gdpr';
}

/** Response due: month rule for (UK) GDPR, otherwise `days` calendar days; never later than `days` for month regimes. */
export function statutoryDueAt(regime: Regime, receivedAt: string, days: number): string {
  const byDays = new Date(Date.parse(receivedAt) + days * 86_400_000).toISOString();
  if (!isMonthRegime(regime)) return byDays;
  const byMonth = addCalendarMonths(receivedAt, 1);
  return Date.parse(byMonth) < Date.parse(byDays) ? byMonth : byDays;
}

/** Extended due: (UK) GDPR three months from receipt in total; otherwise the response due plus `extensionDays`. */
export function extendedDueAt(regime: Regime, receivedAt: string, firstDueAt: string, extensionDays: number): string {
  if (isMonthRegime(regime)) {
    const byMonths = addCalendarMonths(receivedAt, 3);
    const byDays = new Date(Date.parse(firstDueAt) + extensionDays * 86_400_000).toISOString();
    return Date.parse(byMonths) < Date.parse(byDays) ? byMonths : byDays;
  }
  return new Date(Date.parse(firstDueAt) + extensionDays * 86_400_000).toISOString();
}

export function isOpenPrivacy(status: PrivacyStatus): boolean {
  return status === 'received' || status === 'verifying_identity' || status === 'in_progress' || status === 'extended';
}

export const REFUSAL_REASONS = ['legal_obligation_to_retain', 'manifestly_unfounded', 'identity_not_verified', 'third_party_rights', 'not_our_data'] as const;
export type RefusalReason = (typeof REFUSAL_REASONS)[number];

/** Regime from a residence country (24 §4.10): UK → uk_gdpr, EEA → gdpr, US-CA → ccpa_cpra, else other. */
const EEA = new Set(['AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'IS', 'LI', 'NO']);
export function regimeForCountry(country: string | null, region: string | null = null): Regime {
  if (country === null) return 'uk_gdpr';
  const c = country.toUpperCase();
  if (c === 'GB') return 'uk_gdpr';
  if (EEA.has(c)) return 'gdpr';
  if (c === 'US' && (region ?? '').toUpperCase() === 'CA') return 'ccpa_cpra';
  return 'other';
}
