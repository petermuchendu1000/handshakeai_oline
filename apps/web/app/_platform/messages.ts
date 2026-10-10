/**
 * Message catalogue for module 26's pages (L-19, L-20, S-08, S-12), keys `<pageId>.<section>.<name>` and
 * `component.<name>.<key>` (00 §13), in `apps/web/messages/en/platform.json`. The shared loader does not import
 * this catalogue, so the module's pages use this wrapper (precedent: `app/_delivery/messages.ts`). `_platform`
 * is a private folder, so it is not a route. `{name}` placeholders are filled by `t(key, values)`.
 */
import en from '../../messages/en/platform.json';

export type PlatformMessageKey = keyof typeof en;

export function t(key: PlatformMessageKey, values: Readonly<Record<string, string | number>> = {}): string {
  return en[key].replace(/\{(\w+)\}/g, (m, name: string) => (name in values ? String(values[name]) : m));
}

export function hasKey(key: string): key is PlatformMessageKey {
  return key in en;
}

/** For keys built from data (component names, incident statuses, assessment kinds). */
export function tDynamic(key: string, fallback: PlatformMessageKey, values: Readonly<Record<string, string | number>> = {}): string {
  return hasKey(key) ? t(key, values) : t(fallback, values);
}
