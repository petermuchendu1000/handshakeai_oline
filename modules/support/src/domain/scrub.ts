/**
 * The PII scrubber run before any text goes to the LLM (24 §4.3 item 2, C15, D-43): emails, phone numbers, our
 * reference codes and typed IDs, card and bank numbers, postcodes and long digit runs are replaced with markers.
 */
export const SCRUB_RULE_VERSION = 1;

const RULES: readonly [RegExp, string][] = [
  [/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]'],
  [/\b(?:TK|PV|ST|PQ|AR|RV|BR|OF|EN|AP|DR|ERR|INC|MSG|CH|LI)-[0-9A-Z-]{4,20}\b/g, '[reference]'],
  [/\b[a-z]{3}_[0-9A-HJKMNP-TV-Z]{26}\b/g, '[id]'],
  [/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '[id]'],
  [/\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){2,7}(?:\s?[A-Z0-9]{1,3})?\b/g, '[bank account]'],
  [/\b(?:\d[ -]?){13,19}\b/g, '[card or account number]'],
  [/(?:\+\d{1,3}[\s.-]?)?(?:\(?\d{2,5}\)?[\s.-]?){2,4}\d{3,4}\b/g, '[phone]'],
  [/\b[A-Z]{1,2}\d[A-Z\d]?\s?\d[A-Z]{2}\b/g, '[postcode]'],
  [/\b\d{6,}\b/g, '[number]'],
];

export function scrubPii(text: string): string {
  let out = text;
  for (const [re, marker] of RULES) out = out.replace(re, marker);
  return out;
}

export function containsPii(text: string): boolean {
  return scrubPii(text) !== text;
}
