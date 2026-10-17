/**
 * Message catalogue for module 12's pages (E-01, E-05, E-11–E-14, A-02, A-03, S-11), keys `<pageId>.<section>.<name>`
 * and `component.<name>.<key>` (00 §13), in `apps/web/messages/en/vetting.json`. The shared loader
 * (`src/i18n/messages.ts`) does not import this catalogue, so the module's pages use this wrapper (precedent:
 * `app/(app)/app-shell/_profile/messages.ts`). `{name}` placeholders are filled by `t(key, values)`.
 */
import en from '../../../../messages/en/vetting.json';

export type VettingMessageKey = keyof typeof en;

export function t(key: VettingMessageKey, values: Readonly<Record<string, string | number>> = {}): string {
  return en[key].replace(/\{(\w+)\}/g, (m, name: string) => (name in values ? String(values[name]) : m));
}

export function hasKey(key: string): key is VettingMessageKey {
  return key in en;
}

/** For keys built from data (step kinds, statuses, outcomes); an unknown key falls back to `fallback`. */
export function tDynamic(key: string, fallback: VettingMessageKey, values: Readonly<Record<string, string | number>> = {}): string {
  return hasKey(key) ? t(key as VettingMessageKey, values) : t(fallback, values);
}

/** The text for an error code from a command (`errors.<CODE>`), or the generic text with the reference. */
export function errorText(code: string, ref: string | null): string {
  return hasKey(`errors.${code}`) ? t(`errors.${code}` as VettingMessageKey) : t('component.vettingError.generic', { ref: ref ?? '–' });
}
