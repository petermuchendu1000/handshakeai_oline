/**
 * Message catalogue for module 18's practitioner pages (E-39 to E-43), keys `<pageId>.<section>.<name>` and
 * `component.standing.<name>` (00 §13), in `apps/web/messages/en/standing.json`. The shared loader
 * (`src/i18n/messages.ts`) does not import this catalogue yet, so these pages use this wrapper (precedent:
 * `app/(app)/app-shell/_profile/messages.ts`). `{name}` placeholders are filled by `t(key, values)`.
 */
import en from '../../../../../messages/en/standing.json';

export type StandingMessageKey = keyof typeof en;

export function t(key: StandingMessageKey, values: Readonly<Record<string, string | number>> = {}): string {
  return en[key].replace(/\{(\w+)\}/g, (m, name: string) => (name in values ? String(values[name]) : m));
}

export function hasKey(key: string): key is StandingMessageKey {
  return key in en;
}

/** For keys built from data (event types, scopes, outcomes); an unknown key falls back to `fallback`. */
export function tDynamic(key: string, fallback: StandingMessageKey, values: Readonly<Record<string, string | number>> = {}): string {
  return hasKey(key) ? t(key, values) : t(fallback, values);
}

/** The text for an error code from a command, or the generic text with the reference. */
export function errorText(code: string, ref: string | null): string {
  return hasKey(`errors.${code}`) ? t(`errors.${code}` as StandingMessageKey) : t('errors.standingGeneric', { ref: ref ?? '–' });
}
