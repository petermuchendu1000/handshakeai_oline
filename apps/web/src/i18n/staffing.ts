/**
 * Message catalogue for module 14's pages (E-16, E-17, E-18, E-20, E-35, A-05, A-08, A-10, L-07), keys
 * `<pageId>.<section>.<name>` and `component.<name>.<key>` (00 §13), in `apps/web/messages/en/staffing.json`. The
 * shared loader (`src/i18n/messages.ts`) does not import this catalogue; staffing's pages span the app, ops and labs
 * shells, so they share this one wrapper (precedent: `_vetting/messages.ts`, `_profile/messages.ts`). `{name}`
 * placeholders are filled by `t(key, values)`.
 */
import en from '../../messages/en/staffing.json';

export type StaffingMessageKey = keyof typeof en;

export function t(key: StaffingMessageKey, values: Readonly<Record<string, string | number>> = {}): string {
  return en[key].replace(/\{(\w+)\}/g, (m, name: string) => (name in values ? String(values[name]) : m));
}

export function hasKey(key: string): key is StaffingMessageKey {
  return key in en;
}

/** For keys built from data (codes, enum values); an unknown key falls back to `fallback`. */
export function tDynamic(key: string, fallback: StaffingMessageKey, values: Readonly<Record<string, string | number>> = {}): string {
  return hasKey(key) ? t(key, values) : t(fallback, values);
}
