/**
 * Message catalogue for IAM's pages (S-01–S-05, S-10, E-50, A-29), keys `<pageId>.<section>.<name>` and
 * `component.<name>.<key>` (00 §13). `{name}` placeholders are filled by `t(key, values)`; the ICU library is not
 * chosen yet (apps/web/src/i18n/messages.ts), so nothing here needs plural rules.
 */
import en from './en.json';

export type AuthMessageKey = keyof typeof en;

export function t(key: AuthMessageKey, values: Readonly<Record<string, string | number>> = {}): string {
  return en[key].replace(/\{(\w+)\}/g, (_, name: string) => String(values[name] ?? `{${name}}`));
}

/** For keys built from data (error codes, context keys); unknown keys fall back to the generic text. */
export function tDynamic(key: string, values: Readonly<Record<string, string | number>> = {}): string {
  return key in en ? t(key as AuthMessageKey, values) : t('errors.generic');
}
