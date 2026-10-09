/**
 * AI-assist summaries (12 §3.7, §4.8; C8). The summary is staff-only and never decides: no command accepts it as an
 * actor or as evidence. Pure helpers: the claim filter ("claims without refs are dropped before storage") and the
 * evidence-bundle shape the port receives (IDs and facts only: no contact details, no identity documents).
 */
import { AssistClaimsV1, type AssistClaim } from './schemas';

export const AI_SUMMARY_STATUSES = ['queued', 'generating', 'ready', 'failed', 'superseded'] as const;
export type AiSummaryStatus = (typeof AI_SUMMARY_STATUSES)[number];

const AI_TRANSITIONS: ReadonlySet<string> = new Set(['queued>generating', 'generating>ready', 'generating>failed', 'failed>queued', 'ready>superseded', 'queued>superseded', 'failed>superseded', 'generating>superseded']);

export function canTransitionAiSummary(from: AiSummaryStatus, to: AiSummaryStatus): boolean {
  return AI_TRANSITIONS.has(`${from}>${to}`);
}

/** The evidence the summariser may read (12 §4.8 item 1). Every item has an ID the claims cite. */
export interface EvidenceBundle {
  readonly applicationRef: string;
  readonly fieldLabel: string | null;
  readonly items: readonly { readonly type: AssistClaim['evidence_refs'][number]['type']; readonly id: string; readonly facts: Readonly<Record<string, string | number | boolean | null>> }[];
}

/**
 * Keeps only claims that cite at least one item that exists in the bundle; returns null when the output does not
 * parse (→ `failed`, VETTING.AI_OUTPUT_INVALID).
 */
export function filterClaims(raw: unknown, bundle: EvidenceBundle): AssistClaim[] | null {
  const parsed = AssistClaimsV1.safeParse(raw);
  if (!parsed.success) return null;
  const known = new Set(bundle.items.map((i) => `${i.type}:${i.id}`));
  return parsed.data
    .map((c) => ({ ...c, evidence_refs: c.evidence_refs.filter((r) => known.has(`${r.type}:${r.id}`)) }))
    .filter((c) => c.evidence_refs.length > 0);
}

/** Stable serialisation for the input digest (a changed bundle supersedes the summary). */
export function canonicalBundle(bundle: EvidenceBundle): string {
  const items = [...bundle.items]
    .sort((a, b) => `${a.type}:${a.id}`.localeCompare(`${b.type}:${b.id}`))
    .map((i) => ({ type: i.type, id: i.id, facts: Object.fromEntries(Object.entries(i.facts).sort(([a], [b]) => a.localeCompare(b))) }));
  return JSON.stringify({ applicationRef: bundle.applicationRef, fieldLabel: bundle.fieldLabel, items });
}
