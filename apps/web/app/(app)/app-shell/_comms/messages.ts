/**
 * Message catalogue for module 22's pages (E-48, E-55, A-30, L-17 webhooks, the unsubscribe page), keys
 * `<pageId>.<section>.<name>` and `component.<name>.<key>` (00 §13), in `apps/web/messages/en/comms.json`. The
 * shared loader (`src/i18n/messages.ts`) does not import this catalogue, so the module's pages use this wrapper
 * (precedent: `app/(app)/app-shell/_profile/messages.ts`). `{name}` placeholders are filled by `t(key, values)`.
 */
import en from '../../../../messages/en/comms.json';

export type CommsMessageKey = keyof typeof en;

export function t(key: CommsMessageKey, values: Readonly<Record<string, string | number>> = {}): string {
  return en[key].replace(/\{(\w+)\}/g, (m, name: string) => (name in values ? String(values[name]) : m));
}

export function hasKey(key: string): key is CommsMessageKey {
  return key in en;
}

/** For keys built from data (categories, statuses, enum values); an unknown key falls back to `fallback`. */
export function tDynamic(key: string, fallback: CommsMessageKey, values: Readonly<Record<string, string | number>> = {}): string {
  return hasKey(key) ? t(key, values) : t(fallback, values);
}

/** The text for an error code from a command or query (`errors.<CODE>`), or the generic text with the reference. */
export function errorText(code: string, ref: string | null): string {
  return hasKey(`errors.${code}`) ? t(`errors.${code}` as CommsMessageKey) : t('errors.commsGeneric', { ref: ref ?? '–' });
}
