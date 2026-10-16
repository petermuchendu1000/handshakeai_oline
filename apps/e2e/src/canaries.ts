/**
 * Canary tokens for the `privacy` project (X10, C15; 33 §3.5, §7.9).
 *
 * The seeder writes a canary into every direct-identifier field of every seeded practitioner, so any
 * lab-facing page or response body that contains one is leaking an identifier. The tokens are spelled
 * here exactly as `tooling/seed/src/profiles/minimal.ts` spells them, but the scan is on the two
 * PREFIXES rather than the literals, so a new canary value is caught without editing this file.
 *
 * The practitioner's PSEUDONYM is deliberately not a canary (`minimal.ts` step `04-canary-identifiers`):
 * it is exactly what a lab is meant to see (C20, D-07). A test that treated the pseudonym as a leak
 * would be asserting the opposite of the commitment, so `isLeak` only ever looks for the prefixes.
 *
 * The database half of this guarantee is already covered by pgTAP and by the per-module read-model
 * tests (`staffing.lab_read_models_pseudonymous`, `labs.x10_lab_read_models_have_no_identifiers`,
 * 33 §7.5). This file is only about what reaches the browser.
 */

/** Scan prefixes, per 33 §3.5 ("the token prefix `CANARY-`/`canary-`"). */
export const CANARY_PREFIXES: readonly string[] = ['CANARY-', 'canary-'];

/**
 * Literal tokens the current seed writes, listed so a failure can name which field leaked rather than
 * only that something matched. Not used to decide whether text is a leak.
 */
export const KNOWN_CANARIES: readonly string[] = [
  'CANARY-NAME-7Q2K',
  'CANARY-LEGAL-7Q2K',
  'CANARY-CITY-7Q2K',
  'CANARY-7Q2K',
];

/** Every canary occurrence in a piece of text, with a little context for the failure message. */
export function canaryHits(text: string): readonly string[] {
  const hits: string[] = [];
  for (const prefix of CANARY_PREFIXES) {
    let from = 0;
    for (;;) {
      const at = text.indexOf(prefix, from);
      if (at === -1) break;
      hits.push(text.slice(at, Math.min(at + 48, text.length)));
      from = at + prefix.length;
    }
  }
  return hits;
}

export function isLeak(text: string): boolean {
  return canaryHits(text).length > 0;
}
