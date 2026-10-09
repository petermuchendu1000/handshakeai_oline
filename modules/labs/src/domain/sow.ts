/**
 * Statements of work (13 §2.2 `sows`, `sow_versions`, `sow_signatures`, §3.6, §3.7, §4.3): the `SowBody` v1 shape,
 * the nine required sections, the SendSow checklist, the content-hash input, the signature completion rule (L11)
 * and the redline diff. Pure.
 */
import { z } from 'zod';
import { canonicalJson } from './canonical';
import { clauseKeySchema, type SowVersionStatus } from './enums';
import { lintDocumentText } from './lint';

export const SOW_BODY_SCHEMA_VERSION = 1;

/** Required sections (13 §4.3 step 2; L-03 layout). */
export const SOW_SECTIONS = [
  'scope',
  'panel_requirements',
  'quality',
  'standards_governance',
  'security_data',
  'practitioner_terms',
  'commercials',
  'ending_early',
  'provenance_ip',
] as const;
export type SowSection = (typeof SOW_SECTIONS)[number];

export const sowClauseSchema = z.object({
  clause_key: clauseKeySchema,
  section: z.enum(SOW_SECTIONS),
  heading: z.string().trim().min(1).max(200),
  legal_text: z.string().max(20000),
  plain_summary: z.string().max(2000),
});
export type SowClause = z.infer<typeof sowClauseSchema>;

export const sowBodySchema = z.object({
  clauses: z.array(sowClauseSchema).max(200),
});
export type SowBody = z.infer<typeof sowBodySchema>;

/** The clause the C2 wind-down estimate fills (L-03 "Ending the project early"; invoice lines cite it). */
export const ENDING_EARLY_CLAUSE_KEY = 'ending-early';

/** An empty template: one clause per required section, text left for the delivery lead (placeholders fail lint). */
export function sowSkeleton(headings: Readonly<Record<SowSection, string>>, placeholder: string): SowBody {
  return {
    clauses: SOW_SECTIONS.map((section) => ({
      clause_key: section === 'ending_early' ? ENDING_EARLY_CLAUSE_KEY : section.replace(/_/g, '-'),
      section,
      heading: headings[section],
      legal_text: placeholder,
      plain_summary: placeholder,
    })),
  };
}

/** Term columns of a version that the hash covers with the body (13 §2.2 `content_sha256`). */
export const SOW_TERM_KEYS = [
  'currency',
  'price_model',
  'unit_prices',
  'price_total_minor',
  'price_range_min_minor',
  'price_range_max_minor',
  'pilot_price_minor',
  'minimum_commitment_minor',
  'billing_cadence',
  'payment_terms_days',
  'planned_items_count',
  'planned_start_on',
  'planned_end_on',
  'agreement_target_bps',
  'review_depth_bps',
  'acceptance_criteria',
  'auto_accept_days',
  'delivery_schedule',
  'security_tier',
  'content_retention_days',
  'breach_notice_hours',
  'practitioner_notice_days',
  'monitoring_policy',
  'has_protected_assignments',
  'lab_ending_notice_days',
  'wind_down_billing',
  'wind_down_estimate_minor',
  'pay_share_disclosure',
  'pay_share_bps',
  'pay_share_band_min_bps',
  'pay_share_band_max_bps',
  'rework_at_our_cost',
  'required_lab_signatures',
] as const;
export type SowTermKey = (typeof SOW_TERM_KEYS)[number];

/** Canonical text hashed into `content_sha256`: the body plus every term column (bigints as decimal strings). */
export function sowHashInput(body: SowBody, terms: Readonly<Partial<Record<SowTermKey, unknown>>>): string {
  const t: Record<string, unknown> = {};
  for (const key of SOW_TERM_KEYS) {
    const v = terms[key];
    t[key] = v === undefined ? null : typeof v === 'bigint' ? v.toString() : v;
  }
  return canonicalJson({ body, terms: t, v: SOW_BODY_SCHEMA_VERSION });
}

export type SendSowProblem =
  | { kind: 'lint'; clauseKey: string; match: string }
  | { kind: 'missing_section'; section: SowSection }
  | { kind: 'wind_down_estimate' }
  | { kind: 'notice_below_minimum'; minimum: number }
  | { kind: 'pay_share_disclosure' };

/** §4.3 step 2: everything that must hold before a version is sent. */
export function sendSowProblems(input: {
  body: SowBody;
  windDownEstimateMinor: bigint | null;
  practitionerNoticeDays: number;
  minimumNoticeDays: number;
  payShareDisclosure: string | null;
}): SendSowProblem[] {
  const out: SendSowProblem[] = [];
  for (const clause of input.body.clauses) {
    for (const f of [...lintDocumentText(clause.heading), ...lintDocumentText(clause.legal_text), ...lintDocumentText(clause.plain_summary)]) {
      out.push({ kind: 'lint', clauseKey: clause.clause_key, match: f.match });
    }
    if (clause.legal_text.trim().length === 0) out.push({ kind: 'lint', clauseKey: clause.clause_key, match: '' });
  }
  for (const section of SOW_SECTIONS) {
    if (!input.body.clauses.some((c) => c.section === section && c.legal_text.trim().length > 0)) out.push({ kind: 'missing_section', section });
  }
  if (input.windDownEstimateMinor === null) out.push({ kind: 'wind_down_estimate' });
  if (input.practitionerNoticeDays < input.minimumNoticeDays) out.push({ kind: 'notice_below_minimum', minimum: input.minimumNoticeDays });
  if (input.payShareDisclosure === null) out.push({ kind: 'pay_share_disclosure' });
  return out;
}

/** Which LABS code a non-empty SendSow checklist maps to (the first by precedence). */
export function sendSowErrorReason(
  problems: readonly SendSowProblem[],
): 'SOW_LINT_FAILED' | 'SOW_REQUIRED_CLAUSE_MISSING' | 'WIND_DOWN_ESTIMATE_REQUIRED' | 'NOTICE_DAYS_BELOW_MINIMUM' | null {
  if (problems.some((p) => p.kind === 'wind_down_estimate')) return 'WIND_DOWN_ESTIMATE_REQUIRED';
  if (problems.some((p) => p.kind === 'missing_section')) return 'SOW_REQUIRED_CLAUSE_MISSING';
  if (problems.some((p) => p.kind === 'notice_below_minimum')) return 'NOTICE_DAYS_BELOW_MINIMUM';
  if (problems.some((p) => p.kind === 'lint' || p.kind === 'pay_share_disclosure')) return 'SOW_LINT_FAILED';
  return null;
}

/** L11: a version is fully executed with `required` lab signatures and the countersignature, all over its hash. */
export function signaturesComplete(
  signatures: readonly { party: 'lab' | 'pantheons'; signedContentSha256: string }[],
  contentSha256: string,
  requiredLabSignatures: number,
): boolean {
  const valid = signatures.filter((s) => s.signedContentSha256 === contentSha256);
  return valid.filter((s) => s.party === 'lab').length >= requiredLabSignatures && valid.some((s) => s.party === 'pantheons');
}

/** Countersignature comes last (LABS.COUNTERSIGN_BEFORE_LAB). */
export function canCountersign(labSignatures: number, requiredLabSignatures: number): boolean {
  return labSignatures >= requiredLabSignatures;
}

/** The companion key of a typed signature: per-tenant salted hash input of name and title (13 §2.2 sow_signature_texts). */
export function typedNameHashInput(labOrgId: string, typedName: string, signerTitle: string | null): string {
  return canonicalJson({ lab_org_id: labOrgId, signer_title: signerTitle?.trim() ?? null, typed_name: typedName.trim() });
}

export function sowVersionIsOpen(status: SowVersionStatus): boolean {
  return status === 'draft' || status === 'sent' || status === 'changes_requested';
}

export type ClauseChange = 'added' | 'removed' | 'modified' | 'unchanged';

/** Clause-level redline between two bodies (GetSowDiff), keyed by `clause_key` so threads follow the clause. */
export function diffSowBodies(before: SowBody | null, after: SowBody): { clauseKey: string; heading: string; change: ClauseChange; before: SowClause | null; after: SowClause | null }[] {
  const prior = new Map((before?.clauses ?? []).map((c) => [c.clause_key, c]));
  const rows: { clauseKey: string; heading: string; change: ClauseChange; before: SowClause | null; after: SowClause | null }[] = [];
  for (const c of after.clauses) {
    const p = prior.get(c.clause_key);
    const change: ClauseChange = !p ? 'added' : canonicalJson(p) === canonicalJson(c) ? 'unchanged' : 'modified';
    rows.push({ clauseKey: c.clause_key, heading: c.heading, change, before: p ?? null, after: c });
    prior.delete(c.clause_key);
  }
  for (const p of prior.values()) rows.push({ clauseKey: p.clause_key, heading: p.heading, change: 'removed', before: p, after: null });
  return rows;
}

/** Inputs of `pay.CalculateWindDown(mode = 'projection')` for the "Ending early" clause (13 §4.3 step 1, R-103). */
export function windDownProjectionShortfallDays(labEndingNoticeDays: number, practitionerNoticeDays: number): number {
  return Math.max(0, practitionerNoticeDays - labEndingNoticeDays);
}
