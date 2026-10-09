/**
 * CV import and parse (11 §3.2, §4.2; E-02). Pure: the parse schema `CvParseV1`, the CV state machine, taxonomy
 * matching of parsed fields of practice, and years in practice computed from experience rows (D-69).
 */
import { z } from 'zod';

export const CV_MIME_TYPES = ['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'] as const;
export type CvMimeType = (typeof CV_MIME_TYPES)[number];

export function isAllowedCvMime(mime: string): mime is CvMimeType {
  return (CV_MIME_TYPES as readonly string[]).includes(mime);
}

export const CV_STATUSES = ['uploaded', 'scanning', 'parsing', 'parsed', 'parse_failed', 'rejected', 'confirmed', 'superseded', 'deleted'] as const;
export type CvStatus = (typeof CV_STATUSES)[number];

export const CV_FAILURE_CODES = ['no_text_layer', 'unsupported_language', 'timeout', 'provider_error', 'malware', 'too_large'] as const;
export type CvFailureCode = (typeof CV_FAILURE_CODES)[number];

/** Failures a retry can fix (11 §5.1 RetryCvParse "retryable code"). */
export const RETRYABLE_CV_FAILURES: readonly CvFailureCode[] = ['timeout', 'provider_error'];

export type CvEvent = 'scan_started' | 'scan_clean' | 'scan_blocked' | 'parse_ok' | 'parse_failed' | 'retry' | 'confirm' | 'supersede' | 'delete';

/** 11 §3.2. Returns the next state or null when the transition is not allowed. */
export function nextCvStatus(from: CvStatus, event: CvEvent): CvStatus | null {
  switch (event) {
    case 'scan_started':
      return from === 'uploaded' ? 'scanning' : null;
    case 'scan_clean':
      return from === 'scanning' || from === 'uploaded' ? 'parsing' : null;
    case 'scan_blocked':
      return from === 'scanning' || from === 'uploaded' ? 'rejected' : null;
    case 'parse_ok':
      return from === 'parsing' ? 'parsed' : null;
    case 'parse_failed':
      return from === 'parsing' ? 'parse_failed' : null;
    case 'retry':
      return from === 'parse_failed' ? 'parsing' : null;
    case 'confirm':
      return from === 'parsed' ? 'confirmed' : null;
    case 'supersede':
      return ['uploaded', 'scanning', 'parsing', 'parsed', 'parse_failed', 'confirmed'].includes(from) ? 'superseded' : null;
    case 'delete':
      return from === 'superseded' || from === 'confirmed' || from === 'rejected' ? 'deleted' : null;
  }
}

const bps = z.number().int().min(0).max(10_000);
const yearMonth = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const text = (max: number) => z.string().trim().min(1).max(max);

/** zod `CvParseV1` (11 §2.2 `parsed_payload`): per-field confidence, no free text beyond the documented lengths. */
export const cvParseV1Schema = z.object({
  schemaVersion: z.literal(1),
  headline: z
    .object({ role: text(200), organisation: text(200).nullable(), confidenceBps: bps })
    .nullable(),
  experience: z
    .array(
      z.object({
        role: text(200),
        organisation: text(200),
        startOn: yearMonth,
        endOn: yearMonth.nullable(),
        isCurrent: z.boolean(),
        description: z.string().trim().max(280).nullable(),
        confidenceBps: bps,
      }),
    )
    .max(40),
  education: z
    .array(z.object({ degree: text(200), institution: text(200), completedYear: z.number().int().min(1900).max(2100).nullable(), confidenceBps: bps }))
    .max(20),
  fields: z.array(z.object({ label: text(120), confidenceBps: bps })).max(20),
  languages: z
    .array(z.object({ code: z.string().regex(/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/), level: z.enum(['native', 'fluent', 'professional', 'basic']), confidenceBps: bps }))
    .max(20),
});
export type CvParseV1 = z.infer<typeof cvParseV1Schema>;

/** End must not precede start (DB check `ck_experience_entries__dates`); a current role has no end. */
export function experienceDatesValid(e: { startOn: string; endOn: string | null; isCurrent: boolean }): boolean {
  if (e.isCurrent) return e.endOn === null;
  return e.endOn === null || e.endOn >= e.startOn;
}

/** Drops entries that cannot be stored instead of failing the whole parse (partial parse, E-02). */
export function normaliseParse(p: CvParseV1): CvParseV1 {
  return {
    ...p,
    experience: p.experience.filter(experienceDatesValid),
    languages: p.languages.filter((l, i, all) => all.findIndex((o) => o.code === l.code) === i),
  };
}

export interface TaxonomyFieldRef {
  readonly id: string;
  readonly slug: string;
  readonly label: string;
  readonly synonyms: readonly string[];
  readonly status: 'active' | 'retired';
}

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').trim();

/** Fields of practice are matched to the taxonomy by slug, label and synonyms; unmatched labels become suggestions (11 §4.2 item 4). */
export function matchFields(labels: readonly string[], taxonomy: readonly TaxonomyFieldRef[]): { matched: string[]; unmatched: string[] } {
  const matched = new Set<string>();
  const unmatched: string[] = [];
  for (const label of labels) {
    const n = norm(label);
    const hit = taxonomy.find((f) => f.status === 'active' && (norm(f.slug) === n || norm(f.label) === n || f.synonyms.some((s) => norm(s) === n)));
    if (hit) matched.add(hit.id);
    else if (n.length > 0) unmatched.push(label.trim().slice(0, 300));
  }
  return { matched: [...matched], unmatched: [...new Set(unmatched)] };
}

function monthIndex(ym: string): number {
  const [y, m] = ym.split('-').map(Number) as [number, number];
  return y * 12 + (m - 1);
}

/**
 * Years in practice computed from experience rows (D-69): the union of the role intervals in whole months, floored to
 * years and capped at 70 (DB check). `asOf` is `YYYY-MM` in the practitioner's time zone.
 */
export function computeYearsInPractice(rows: readonly { startOn: string; endOn: string | null; isCurrent: boolean }[], asOf: string): number {
  const now = monthIndex(asOf);
  const intervals = rows
    .map((r) => [monthIndex(r.startOn.slice(0, 7)), r.isCurrent || r.endOn === null ? now : monthIndex(r.endOn.slice(0, 7))] as const)
    .filter(([s, e]) => e >= s && s <= now)
    .map(([s, e]) => [s, Math.min(e, now)] as const)
    .sort((a, b) => a[0] - b[0]);
  let months = 0;
  let curStart = -1;
  let curEnd = -2;
  for (const [s, e] of intervals) {
    if (s > curEnd + 1) {
      if (curEnd >= curStart && curStart >= 0) months += curEnd - curStart + 1;
      curStart = s;
      curEnd = e;
    } else curEnd = Math.max(curEnd, e);
  }
  if (curStart >= 0 && curEnd >= curStart) months += curEnd - curStart + 1;
  return Math.min(70, Math.floor(months / 12));
}

/** Low-confidence parses are outlined with "Check this" (E-02) below `profile.cv_low_confidence_bps`. */
export function needsCheck(confidenceBps: number | null, thresholdBps: number): boolean {
  return confidenceBps !== null && confidenceBps < thresholdBps;
}
