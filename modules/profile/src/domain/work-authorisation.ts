/**
 * Work authorisation and tax residence (11 §2.2, §3.5, §4.6; E-08). Declarations are recorded with the hash of the
 * exact copy shown (zod `WorkAuthDeclarationsV1`); personal details live in the companion text row keyed by the SHA-256
 * of their canonical JSON (35 R-126), so erasure never edits the version row.
 */
import { z } from 'zod';

/** The three declarations E-08 shows; all are required. */
export const REQUIRED_DECLARATIONS = ['legal_to_contract', 'work_from_country', 'tell_us_of_changes'] as const;
export type DeclarationKey = (typeof REQUIRED_DECLARATIONS)[number];

export const declarationsV1Schema = z
  .array(z.object({ key: z.enum(REQUIRED_DECLARATIONS), accepted: z.boolean(), copy_version_sha256: z.string().regex(/^[0-9a-f]{64}$/) }))
  .min(1);
export type DeclarationsV1 = z.infer<typeof declarationsV1Schema>;

export function allDeclarationsAccepted(d: DeclarationsV1): boolean {
  return REQUIRED_DECLARATIONS.every((k) => d.some((x) => x.key === k && x.accepted));
}

/** Region-dependent questions (e.g. IR35-equivalent status). None are published yet: any answers are rejected. */
export const JURISDICTION_QUESTIONS: Readonly<Record<string, readonly string[]>> = {};

export function jurisdictionAnswersValid(country: string, answers: Readonly<Record<string, unknown>> | null): boolean {
  const allowed = JURISDICTION_QUESTIONS[country] ?? [];
  if (answers === null) return true;
  return Object.keys(answers).every((k) => allowed.includes(k));
}

export interface DeclarationDetails {
  readonly residenceRegion: string | null;
  readonly residenceCity: string | null;
  readonly postalCode: string | null;
  readonly jurisdictionAnswers: Readonly<Record<string, unknown>> | null;
}

function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
}

/** Canonical JSON of the details, salted with the practitioner and version so equal details never share a row. */
export function canonicalDetails(practitionerId: string, versionNo: number, d: DeclarationDetails): string {
  return canonical({ p: practitionerId, v: versionNo, region: d.residenceRegion, city: d.residenceCity, postal: d.postalCode, answers: d.jurisdictionAnswers });
}

export function hasDetails(d: DeclarationDetails): boolean {
  return d.residenceRegion !== null || d.residenceCity !== null || d.postalCode !== null || d.jurisdictionAnswers !== null;
}

export type EligibilityStatus = 'eligible' | 'not_yet' | 'not_possible';
