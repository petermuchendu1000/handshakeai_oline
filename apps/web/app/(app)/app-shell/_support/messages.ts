/**
 * Message catalogue for module 24's pages (E-49, E-52, E-53, E-54, L-25, A-31, A-32), keys
 * `<pageId>.<section>.<name>` and `component.<name>.<key>` (00 §13), in `apps/web/messages/en/support.json`. The
 * shared loader (`src/i18n/messages.ts`) does not import this catalogue, so the module's pages use this wrapper
 * (precedent: `app/(app)/app-shell/_profile/messages.ts`). `{name}` placeholders are filled by `t(key, values)`.
 */
import en from '../../../../messages/en/support.json';

export type SupportMessageKey = keyof typeof en;

export function t(key: SupportMessageKey, values: Readonly<Record<string, string | number>> = {}): string {
  return en[key].replace(/\{(\w+)\}/g, (m, name: string) => (name in values ? String(values[name]) : m));
}

export function hasKey(key: string): key is SupportMessageKey {
  return key in en;
}

/** For keys built from data (route keys, statuses, category keys); an unknown key falls back to `fallback`. */
export function tDynamic(key: string, fallback: SupportMessageKey, values: Readonly<Record<string, string | number>> = {}): string {
  return hasKey(key) ? t(key, values) : t(fallback, values);
}

/** The text for an error code from a command or query (`errors.<CODE>`), or the generic text with the reference. */
export function errorText(code: string, ref: string | null): string {
  return hasKey(`errors.${code}`) ? t(`errors.${code}` as SupportMessageKey) : t('errors.generic', { ref: ref ?? '—' });
}

/**
 * An SLA target as the catalogue words it: the value and its unit, both from the parameter the query returned
 * (00 §12.3). Never a literal number in copy.
 */
export function targetText(target: { readonly value: number; readonly unit: string } | null): string | null {
  if (target === null) return null;
  return t('component.support.target', { value: target.value, unit: tDynamic(`component.support.unit.${target.unit}`, 'component.support.unit.hours') });
}

/**
 * The label for a contact route.
 *
 * `support.ListTickets` / `GetSupportQueue` build `labelKey` as `topic.<routeKey>` rather than returning the
 * route's own `label_key` column, so the catalogue key it names does not exist and every topic cell fell back to
 * the column heading. This resolves the route's real key instead: the row's `labelKey` first (so it starts working
 * the moment 24 returns the column), then the namespaces the seeded catalogue actually uses (24 §2.3). Reported.
 */
const ROUTE_LABEL_KEYS = (routeKey: string): readonly string[] => [
  `E-53.topic.${routeKey}`,
  `L-25.category.${routeKey}`,
  `A-31.route.${routeKey}`,
  `S-04.topic.${routeKey}`,
  `E-49.topic.${routeKey}`,
  `M-16.topic.${routeKey}`,
  `S-19.topic.${routeKey}`,
  `S-21.topic.${routeKey}`,
  `S-06.topic.${routeKey}`,
];

export function routeLabel(routeKey: string, labelKey?: string): string {
  if (labelKey !== undefined && hasKey(labelKey)) return t(labelKey);
  for (const candidate of ROUTE_LABEL_KEYS(routeKey)) {
    if (hasKey(candidate)) return t(candidate);
  }
  return t('E-54.col.topic');
}
