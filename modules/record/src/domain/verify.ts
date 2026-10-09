/**
 * Verify codes (19 §3.6, §4.4): display form, canonical signed payload (zod `VerifyPayloadV1`, RFC 8785 JCS) and the
 * fingerprint shown on the verify page. Pure: hashing and signing happen in infra through the ArtifactSigner port.
 */
import { CROCKFORD_ALPHABET, encodeBigInt, normaliseHumanCode } from '@pantheons/kernel';
import { z } from 'zod';
import { canonicalJson, outcomeForAudience, type OutcomeCategory } from './facts';

export const ISSUER = 'pantheonsai.com';

/** Stored form `R7K2QM9XD` → displayed `R7K-2QM-9XD` (00 §3.3). */
export function displayCode(stored: string): string {
  return `${stored.slice(0, 3)}-${stored.slice(3, 6)}-${stored.slice(6, 9)}`;
}

/** Typed input → stored form, or null when it cannot be a code (19 §4.4 lookup item 1: no database hit). */
export function normaliseCode(input: string): string | null {
  const body = normaliseHumanCode(input);
  return /^[0-9A-HJKMNP-TV-Z]{9}$/.test(body) ? body : null;
}

/** Fingerprint: the first 20 bytes of sha256(signature), Crockford, in eight groups of four (19 §2.2). */
export function fingerprintFromDigest(sha256OfSignature: Uint8Array): string {
  const first = sha256OfSignature.slice(0, 20);
  let n = 0n;
  for (const b of first) n = (n << 8n) | BigInt(b);
  const text = encodeBigInt(n, 32);
  return text.match(/.{4}/g)!.join('-');
}

export function isFingerprint(text: string): boolean {
  return new RegExp(`^[${CROCKFORD_ALPHABET}]{4}(-[${CROCKFORD_ALPHABET}]{4}){7}$`).test(text);
}

export const verifyPayloadV1Schema = z
  .object({
    v: z.literal(1),
    code: z.string().regex(/^[0-9A-HJKMNP-TV-Z]{9}$/),
    issuer: z.literal(ISSUER),
    key_ref: z.string().min(1),
    target_type: z.enum(['record_entry', 'reference_letter', 'record_snapshot']),
    target_id: z.string().min(1),
    lineage_id: z.string().nullable(),
    version_no: z.number().int().positive().nullable(),
    record_ref: z.string().regex(/^RC-[0-9A-HJKMNP-TV-Z]{6}$/),
    holder_name: z.string().nullable(),
    issued_at: z.string(),
    facts: z.record(z.string(), z.unknown()),
  })
  .strict();
export type VerifyPayloadV1 = z.infer<typeof verifyPayloadV1Schema>;

/** The canonical bytes that are signed and hashed: JCS of the validated payload. */
export function canonicalPayload(payload: VerifyPayloadV1): string {
  return canonicalJson(verifyPayloadV1Schema.parse(payload));
}

export interface EntryForPayload {
  readonly entryType: 'engagement' | 'qualification' | 'level' | 'reference_letter';
  readonly facts: Readonly<Record<string, unknown>>;
  readonly title: string | null;
  readonly sectorLabel: string | null;
  readonly startedOn: string | null;
  readonly endedOn: string | null;
  readonly role: string | null;
  readonly clientDisplayName: string | null;
  readonly namedCreditAllowed: boolean;
}

export interface DisplayChoices {
  readonly showClientName: boolean;
  readonly showHours: boolean;
  readonly showReviewSummary: boolean;
  readonly showOutcomeReason: boolean;
}

/**
 * The public rendering of an entry signed into its code (19 §4.4 issuing item 2): title, sector, dates, role, outcome
 * category, Standard versions, review summary if shown. No pay, no hours unless shown, no client name unless the
 * description allows named credit and the owner opted in (REC-5).
 */
export function publicEntryFacts(entry: EntryForPayload, choices: DisplayChoices): Record<string, unknown> {
  const f = entry.facts;
  const base: Record<string, unknown> = { entry_type: entry.entryType };
  if (entry.entryType === 'engagement') {
    Object.assign(base, {
      title: entry.title,
      sector_label: entry.sectorLabel ?? f['sector_label'] ?? null,
      started_on: entry.startedOn,
      ended_on: entry.endedOn,
      role: entry.role,
      outcome_category: outcomeForAudience((f['outcome_category'] as OutcomeCategory | null) ?? null, 'shared', choices.showOutcomeReason),
      standard_version_labels: f['standard_version_labels'] ?? [],
    });
    if (choices.showReviewSummary) {
      Object.assign(base, { review_agreement_bps: f['review_agreement_bps'] ?? null, review_n: f['review_n'] ?? 0 });
    }
    if (choices.showHours && f['hours_logged'] !== undefined) base['hours_logged'] = f['hours_logged'];
    if (choices.showClientName && entry.namedCreditAllowed && entry.clientDisplayName) base['client_display_name'] = entry.clientDisplayName;
    return base;
  }
  return { ...base, ...f };
}
