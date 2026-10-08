/**
 * Human reference codes (00 §3.3). Random, not sequential, so references never leak volumes.
 */
import { CROCKFORD_CLASS, normaliseHumanCode, randomCrockford } from './crockford';
import { REF_CODE_PREFIXES } from './prefixes.generated';

export type RefCodePrefix = (typeof REF_CODE_PREFIXES)[number];

/** Source of random bytes (port). The default uses WebCrypto, present in Workers and Node 22. */
export interface RandomSource {
  bytes(length: number): Uint8Array;
}

export const webCryptoRandom: RandomSource = {
  bytes(length) {
    const out = new Uint8Array(length);
    globalThis.crypto.getRandomValues(out);
    return out;
  },
};

const REF_PREFIX_SET: ReadonlySet<string> = new Set(REF_CODE_PREFIXES);

export function isRefCodePrefix(value: string): value is RefCodePrefix {
  return REF_PREFIX_SET.has(value);
}

/** `<PREFIX>-<6 Crockford chars>`, e.g. `BR-7K2QMA`; `ERR-7F3KQA` for error references. */
export function newRefCode(prefix: RefCodePrefix, random: RandomSource = webCryptoRandom): string {
  return `${prefix}-${randomCrockford(random.bytes(4), 6)}`;
}

const REF_PATTERN = new RegExp(`^([A-Z]{2,3})-(${CROCKFORD_CLASS}{6})$`);

/** Parses a reference code typed by a person (case-insensitive, Crockford aliases applied to the body). */
export function parseRefCode(text: string): { prefix: RefCodePrefix; body: string; canonical: string } | null {
  const trimmed = text.trim().toUpperCase();
  const dash = trimmed.indexOf('-');
  if (dash < 0) return null;
  const prefix = trimmed.slice(0, dash);
  const body = normaliseHumanCode(trimmed.slice(dash + 1));
  const canonical = `${prefix}-${body}`;
  const m = REF_PATTERN.exec(canonical);
  if (!m || !isRefCodePrefix(prefix)) return null;
  return { prefix, body, canonical };
}

/** Verify code `XXX-XXX-XXX`, 45 bits (00 §3.3, 19). */
export function newVerifyCode(random: RandomSource = webCryptoRandom): string {
  const body = randomCrockford(random.bytes(6), 9);
  return `${body.slice(0, 3)}-${body.slice(3, 6)}-${body.slice(6)}`;
}

const VERIFY_PATTERN = new RegExp(`^${CROCKFORD_CLASS}{9}$`);

/** Normalises a verify code typed by a person; null when it cannot be one. Codes are not case-sensitive (R-015). */
export function parseVerifyCode(text: string): string | null {
  const body = normaliseHumanCode(text);
  if (!VERIFY_PATTERN.test(body)) return null;
  return `${body.slice(0, 3)}-${body.slice(3, 6)}-${body.slice(6)}`;
}

/** Pseudonym `P-<4 Crockford>` (lab view) and Referee ID `RF-<4 Crockford>` (00 §3.3). */
export function newPseudonym(random: RandomSource = webCryptoRandom): string {
  return `P-${randomCrockford(random.bytes(3), 4)}`;
}

export function newRefereeId(random: RandomSource = webCryptoRandom): string {
  return `RF-${randomCrockford(random.bytes(3), 4)}`;
}

/** Decision Record reference `DR-YYYY-MM-DD-NNNNNN` (daily sequence, 00 §3.3). */
export function formatDecisionRecordRef(day: string, sequence: number): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new RangeError(`Not a civil date: ${day}`);
  if (!Number.isInteger(sequence) || sequence < 1 || sequence > 999_999) throw new RangeError('DR sequence out of range');
  return `DR-${day}-${String(sequence).padStart(6, '0')}`;
}

/** Appeal reference `<subject ref>-R<level>` (00 §3.3). */
export function formatAppealRef(subjectRef: string, level: number): string {
  if (!Number.isInteger(level) || level < 1) throw new RangeError('Appeal level must be a positive integer');
  return `${subjectRef}-R${level}`;
}

/** Invoice number `INV-YYYY-NNNNNN`, gapless per contracting entity (00 §3.3; sequence from 13). */
export function formatInvoiceNumber(year: number, sequence: number): string {
  if (!Number.isInteger(year) || year < 2000 || year > 9999) throw new RangeError('Invoice year out of range');
  if (!Number.isInteger(sequence) || sequence < 1 || sequence > 999_999) throw new RangeError('Invoice sequence out of range');
  return `INV-${year}-${String(sequence).padStart(6, '0')}`;
}
