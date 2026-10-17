/**
 * Message catalogue for module 13's pages (L-01–L-06, L-22, A-06, A-07, A-09, E-21, E-24, E-25), keys
 * `<pageId>.<section>.<name>` and `component.<name>.<key>` (00 §13), in `apps/web/messages/en/labs.json`.
 * The shared loader (`src/i18n/messages.ts`) does not import this catalogue, so the module's pages use this
 * wrapper (precedent: `app/(app)/app-shell/_profile/messages.ts`, `_vetting/messages.ts`). `{name}`
 * placeholders are filled by `t(key, values)`.
 */
import en from '../../../../messages/en/labs.json';

export type LabsMessageKey = keyof typeof en;

export function t(key: LabsMessageKey, values: Readonly<Record<string, string | number>> = {}): string {
  return en[key].replace(/\{(\w+)\}/g, (m, name: string) => (name in values ? String(values[name]) : m));
}

export function hasKey(key: string): key is LabsMessageKey {
  return key in en;
}

/** For keys built from data (phases, statuses, change types); an unknown key falls back to `fallback`. */
export function tDynamic(key: string, fallback: LabsMessageKey, values: Readonly<Record<string, string | number>> = {}): string {
  return hasKey(key) ? t(key as LabsMessageKey, values) : t(fallback, values);
}

/** The text for an error code from a command (`errors.<CODE>`), or the generic text with the reference. */
export function errorText(code: string, ref: string | null): string {
  return hasKey(`errors.${code}`) ? t(`errors.${code}` as LabsMessageKey) : t('component.labsError.generic', { ref: ref ?? '–' });
}
