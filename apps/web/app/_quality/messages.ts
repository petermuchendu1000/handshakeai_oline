/**
 * Message catalogue for module 16's pages (E-22, E-26–E-28, E-45, A-11–A-15, L-10–L-14), keys
 * `<pageId>.<section>.<name>` and `component.<name>.<key>` (00 §13), in `apps/web/messages/en/quality.json`.
 * The shared loader (`src/i18n/messages.ts`) does not import this catalogue, so the module's pages use this
 * wrapper (precedent: `app/(app)/app-shell/_profile/messages.ts`, `(labs)/labs-shell/_labs/messages.ts`).
 * The folder is private (`_quality`), so it is not a route; the practitioner, ops and lab pages of module 16
 * all import it, as A-07 already imports `(labs)/labs-shell/_labs`. `{name}` placeholders are filled by
 * `t(key, values)`.
 */
import en from '../../messages/en/quality.json';

export type QualityMessageKey = keyof typeof en;

export function t(key: QualityMessageKey, values: Readonly<Record<string, string | number>> = {}): string {
  return en[key].replace(/\{(\w+)\}/g, (m, name: string) => (name in values ? String(values[name]) : m));
}

export function hasKey(key: string): key is QualityMessageKey {
  return key in en;
}

/** For keys built from data (bands, statuses, outcomes); an unknown key falls back to `fallback`. */
export function tDynamic(
  key: string,
  fallback: QualityMessageKey,
  values: Readonly<Record<string, string | number>> = {},
): string {
  return hasKey(key) ? t(key, values) : t(fallback, values);
}
