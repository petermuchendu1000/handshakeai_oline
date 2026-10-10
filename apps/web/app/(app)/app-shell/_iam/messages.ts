/**
 * Message catalogue for module 10's app-shell pages (E-09, E-49 additions, E-50 additions, E-51, E-55), keys
 * `<pageId>.<section>.<name>` and `errors.<CODE>` (00 §13), in `apps/web/messages/en/iam.json`. The shared
 * loader (`src/i18n/messages.ts`) does not import this catalogue yet, so the module's pages use this wrapper
 * (precedent: `app/(auth)/_lib/messages.ts`, `app-shell/_profile/messages.ts`). `{name}` placeholders are
 * filled by `t(key, values)`.
 */
import en from '../../../../messages/en/iam.json';

export type IamMessageKey = keyof typeof en;

export function t(key: IamMessageKey, values: Readonly<Record<string, string | number>> = {}): string {
  return en[key].replace(/\{(\w+)\}/g, (m, name: string) => (name in values ? String(values[name]) : m));
}

export function hasKey(key: string): key is IamMessageKey {
  return key in en;
}

/** For keys built from data (reason codes, enum values); an unknown key falls back to `fallback`. */
export function tDynamic(key: string, fallback: IamMessageKey, values: Readonly<Record<string, string | number>> = {}): string {
  return hasKey(key) ? t(key, values) : t(fallback, values);
}

/** The catalogue message for an error code, or the generic one when the code has no entry yet. */
export function tError(code: string): string {
  const key = `errors.${code}`;
  return hasKey(key) ? t(key) : t('errors.IAM.INVALID_STATE');
}
