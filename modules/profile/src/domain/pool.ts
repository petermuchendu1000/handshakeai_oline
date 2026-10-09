/** Pool counts (11 §2.2 `pool_index`; PRF-7, PRF-9): the projection row and small-n suppression for lab callers. */
export const SMALL_N_K = 5;

/** `suppressSmallN(n, k)` (00 §4): null below k. */
export function suppressSmallN(n: number, k: number = SMALL_N_K): number | null {
  return n < k ? null : n;
}

/** Only primary-grade verified credentials count toward "verified" (PRF-9, D-42). */
export function verifiedPrimaryTypeIds(rows: readonly { credentialTypeId: string; status: string; evidenceGrade: string | null; countsForCredVer: boolean }[]): string[] {
  return [...new Set(rows.filter((r) => r.status === 'verified' && r.evidenceGrade === 'primary' && r.countsForCredVer).map((r) => r.credentialTypeId))].sort();
}

/** Current-practice fields plus their ancestors (11 §2.2 `field_ids`). */
export function fieldsWithAncestors(fieldIds: readonly string[], parentOf: ReadonlyMap<string, string | null>): string[] {
  const out = new Set<string>();
  for (const id of fieldIds) {
    let cur: string | null | undefined = id;
    let guard = 0;
    while (cur && guard < 8) {
      out.add(cur);
      cur = parentOf.get(cur) ?? null;
      guard += 1;
    }
  }
  return [...out].sort();
}
