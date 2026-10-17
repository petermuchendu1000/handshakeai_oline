/**
 * Message catalogue for module 18's ops pages (A-24 appeals queue, A-25 appeal decision), keys
 * `<pageId>.<section>.<name>` (00 §13), in `apps/web/messages/en/standing.json`. The shared loader does not
 * import this catalogue yet, so these pages use this wrapper (precedent: `app/(app)/app-shell/_profile/messages.ts`).
 */
import en from '../../../../../messages/en/standing.json';

export type StandingOpsMessageKey = keyof typeof en;

export function t(key: StandingOpsMessageKey, values: Readonly<Record<string, string | number>> = {}): string {
  return en[key].replace(/\{(\w+)\}/g, (m, name: string) => (name in values ? String(values[name]) : m));
}

export function hasKey(key: string): key is StandingOpsMessageKey {
  return key in en;
}

export function tDynamic(key: string, fallback: StandingOpsMessageKey, values: Readonly<Record<string, string | number>> = {}): string {
  return hasKey(key) ? t(key, values) : t(fallback, values);
}

export function errorText(code: string, ref: string | null): string {
  return hasKey(`errors.${code}`) ? t(`errors.${code}` as StandingOpsMessageKey) : t('errors.standingGeneric', { ref: ref ?? '–' });
}
