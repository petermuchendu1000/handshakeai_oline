/**
 * Message catalogue for module 25's ops-console pages (A-01, A-21, A-22, A-23, A-27, A-28), keys
 * `<pageId>.<section>.<name>` and `component.<name>.<key>` (00 §13), in `apps/web/messages/en/ops.json`. The shared
 * loader (`src/i18n/messages.ts`) does not import this catalogue, so the module's pages use this wrapper
 * (precedent: `_vetting/messages.ts`). `{name}` placeholders are filled by `t(key, values)`.
 */
import en from '../../../messages/en/ops.json';

export type OpsMessageKey = keyof typeof en;

export function t(key: OpsMessageKey, values: Readonly<Record<string, string | number>> = {}): string {
  return en[key].replace(/\{(\w+)\}/g, (m, name: string) => (name in values ? String(values[name]) : m));
}

export function hasKey(key: string): key is OpsMessageKey {
  return key in en;
}

export function tDynamic(key: string, fallback: OpsMessageKey, values: Readonly<Record<string, string | number>> = {}): string {
  return hasKey(key) ? t(key, values) : t(fallback, values);
}
