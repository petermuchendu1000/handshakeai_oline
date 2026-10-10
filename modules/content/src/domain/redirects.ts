/**
 * Redirect rules (23 §2.2 `content.redirects`, invariant CNT-5). Pure: no chains and no loops — a new redirect
 * whose target is itself a redirect source is rewritten to the final target before it is written, which is what
 * the sync does and what the database trigger `redirects__no_chain` then refuses to break.
 */

export interface RedirectRule {
  readonly fromPath: string;
  readonly toPath: string | null;
  readonly statusCode: 301 | 410;
}

export type ResolvedTarget =
  | { readonly ok: true; readonly toPath: string | null; readonly rewritten: boolean }
  | { readonly ok: false; readonly reason: 'loop' | 'target_is_source' };

/** Follows the existing rules to the final target, refusing a cycle (CONTENT.REDIRECT_LOOP). */
export function resolveTarget(existing: readonly RedirectRule[], fromPath: string, toPath: string | null): ResolvedTarget {
  if (toPath === null) return { ok: true, toPath: null, rewritten: false };
  if (toPath === fromPath) return { ok: false, reason: 'loop' };
  const byFrom = new Map(existing.filter((r) => r.toPath !== null).map((r) => [r.fromPath, r.toPath as string]));
  const seen = new Set<string>([fromPath]);
  let target = toPath;
  let rewritten = false;
  while (byFrom.has(target)) {
    if (seen.has(target)) return { ok: false, reason: 'loop' };
    seen.add(target);
    target = byFrom.get(target) as string;
    rewritten = true;
    if (target === fromPath) return { ok: false, reason: 'loop' };
  }
  // The new source must not already be another rule's target: that rule would then chain.
  if (existing.some((r) => r.toPath === fromPath)) return { ok: false, reason: 'target_is_source' };
  return { ok: true, toPath: target, rewritten };
}

export const RETIRE_REASON_TO_REDIRECT_REASON: Readonly<Record<string, 'slug_change' | 'retired_successor' | 'consent_withdrawn' | 'template_retired' | 'legacy'>> = {
  replaced: 'retired_successor',
  consent_withdrawn: 'consent_withdrawn',
  outdated: 'retired_successor',
  legal: 'retired_successor',
  client_request: 'consent_withdrawn',
};
