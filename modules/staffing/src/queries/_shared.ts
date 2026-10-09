/** Helpers shared by staffing's queries. Not a query file. */
import type { DbTransaction, QueryCaller } from '@pantheons/kernel';
import { callExternal, ProfileGetPseudonyms } from '../infra/external';

/** X10, I-5: lab- and practitioner-facing aggregates below 5 are not shown (`suppressSmallN(n, 5)`, 14 §4.4). */
export const SMALL_N = 5;
export function suppressSmallN(n: number): number | null {
  return n < SMALL_N ? null : n;
}

/** Pseudonyms (11) for staff tables; identity only through RevealPii (Ops §0.8). Unavailable ⇒ no labels. */
export async function pseudonymsFor(ctx: { readonly query: QueryCaller; readonly tx: DbTransaction }, labOrgId: string, practitionerIds: readonly string[]): Promise<Map<string, string>> {
  if (practitionerIds.length === 0) return new Map();
  const r = await callExternal(ctx, ProfileGetPseudonyms, { audienceType: 'lab_org', scopeId: labOrgId, practitionerIds: [...new Set(practitionerIds)].slice(0, 1000) });
  return r.ok ? new Map(r.value.map((p) => [p.practitionerId, p.code])) : new Map();
}

export function instantNow(ctx: { readonly now: string }): string {
  return ctx.now;
}
