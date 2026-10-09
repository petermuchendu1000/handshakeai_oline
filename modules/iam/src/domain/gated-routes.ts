/**
 * S-05 context registry (blueprint S-05, 10 §5.2 GetGatedRouteContext): the context-tab text key for a gated route.
 * Neutral wording only: no outcome or personal data in the tab (S-05 "may be seen by others"). Pure.
 */
export const GATED_ROUTE_CONTEXTS: readonly { readonly pattern: RegExp; readonly key: string }[] = [
  { pattern: /^\/pay\/statements\/[^/]+$/, key: 'S-05.context.payStatement' },
  { pattern: /^\/offers\/[^/]+$/, key: 'S-05.context.offer' },
  { pattern: /^\/standing\/notices\/[^/]+$/, key: 'S-05.context.notice' },
  { pattern: /^\/record(\/.*)?$/, key: 'S-05.context.record' },
  { pattern: /^\/settings\/security$/, key: 'S-05.context.security' },
];

export const GENERIC_CONTEXT_KEY = 'S-05.context.generic';

export function contextKeyFor(nextPath: string | null): string | null {
  if (nextPath === null) return null;
  const path = nextPath.split(/[?#]/)[0] ?? '';
  return GATED_ROUTE_CONTEXTS.find((c) => c.pattern.test(path))?.key ?? GENERIC_CONTEXT_KEY;
}
