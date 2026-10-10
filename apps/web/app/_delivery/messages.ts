/**
 * Message catalogue for module 21's pages (L-15, L-16, L-20 and the A-07 Deliveries section), keys
 * `<pageId>.<section>.<name>` and `component.<name>.<key>` (00 §13), in `apps/web/messages/en/delivery.json`.
 * The shared loader (`src/i18n/messages.ts`) does not import this catalogue, so the module's pages use this
 * wrapper (precedent: `app/(app)/app-shell/_profile/messages.ts`). `_delivery` is a private folder, so it is
 * not a route. `{name}` placeholders are filled by `t(key, values)`.
 */
import en from '../../messages/en/delivery.json';

export type DeliveryMessageKey = keyof typeof en;

export function t(key: DeliveryMessageKey, values: Readonly<Record<string, string | number>> = {}): string {
  return en[key].replace(/\{(\w+)\}/g, (m, name: string) => (name in values ? String(values[name]) : m));
}

export function hasKey(key: string): key is DeliveryMessageKey {
  return key in en;
}

/** For keys built from data (batch statuses, destination statuses, security tiers). */
export function tDynamic(
  key: string,
  fallback: DeliveryMessageKey,
  values: Readonly<Record<string, string | number>> = {},
): string {
  return hasKey(key) ? t(key, values) : t(fallback, values);
}
