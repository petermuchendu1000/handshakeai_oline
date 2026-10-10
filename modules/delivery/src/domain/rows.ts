/**
 * Delivered row builder (21 §2.3). A row carries only the allowlisted fields; contributors are per-tenant pseudonyms
 * with a ladder level, never a name; `finalised_on` is a date, never a time (C9, D-07). A row that would carry a
 * forbidden field, or whose verdict is missing, is a `SCHEMA_VALIDATION_FAILED` stop, never a silent skip. Pure.
 */
import { sha256OfCanonical } from './canonical';
import { ALLOWED_ROW_FIELDS } from './pii-lint';

export type RowKind = 'new' | 'correction' | 'retraction';

export interface VerdictFacts {
  readonly labItemId: string;
  readonly pantheonsItemId: string;
  readonly verdictVersion: number;
  readonly briefType: string;
  readonly standard: { readonly id: string; readonly version: string; readonly sha256: string };
  readonly verdict: Record<string, unknown>;
  readonly contributors: readonly { readonly rater: string; readonly role: 'author' | 'referee'; readonly level: string; readonly attested: boolean }[];
  readonly reviewPath: 'unanimous' | 'majority' | 'referee' | 'escalated';
  readonly provenance: { readonly content_source: 'lab_provided' | 'practitioner_authored' | 'licensed'; readonly licence_id?: string };
  readonly finalisedOn: string;
}

export interface DeliveredRow {
  readonly item_id: string;
  readonly pantheons_item_id: string;
  readonly row_kind: RowKind;
  readonly corrects_row_sha256?: string;
  readonly verdict_version: number;
  readonly brief_type: string;
  readonly standard: { id: string; version: string; sha256: string };
  readonly verdict: Record<string, unknown>;
  readonly contributors: { rater: string; role: string; level: string; attested: boolean }[];
  readonly review_path: string;
  readonly provenance: { content_source: string; licence_id?: string };
  readonly finalised_on: string;
}

export type RowResult = { readonly ok: true; readonly row: DeliveredRow; readonly sha256: string } | { readonly ok: false; readonly reason: string };

/** `finalised_on` is date-only (10 chars); reject anything that smells like a timestamp (C9). */
function dateOnly(value: string): string | null {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : /^\d{4}-\d{2}-\d{2}T/.test(value) ? value.slice(0, 10) : null;
}

export function buildRow(facts: VerdictFacts, rowKind: RowKind, correctsRowSha256: string | null): RowResult {
  if (!facts.verdict || Object.keys(facts.verdict).length === 0) return { ok: false, reason: 'verdict_empty' };
  const finalisedOn = dateOnly(facts.finalisedOn);
  if (finalisedOn === null) return { ok: false, reason: 'finalised_on_not_a_date' };
  const row: DeliveredRow = {
    item_id: facts.labItemId,
    pantheons_item_id: facts.pantheonsItemId,
    row_kind: rowKind,
    ...(correctsRowSha256 ? { corrects_row_sha256: correctsRowSha256 } : {}),
    verdict_version: facts.verdictVersion,
    brief_type: facts.briefType,
    standard: { id: facts.standard.id, version: facts.standard.version, sha256: facts.standard.sha256 },
    verdict: facts.verdict,
    contributors: facts.contributors.map((c) => ({ rater: c.rater, role: c.role, level: c.level, attested: c.attested })),
    review_path: facts.reviewPath,
    provenance: { content_source: facts.provenance.content_source, ...(facts.provenance.licence_id ? { licence_id: facts.provenance.licence_id } : {}) },
    finalised_on: finalisedOn,
  };
  // Defence in depth: every key the row carries must be on the allowlist (21 §2.3).
  const stray = Object.keys(row).find((k) => !ALLOWED_ROW_FIELDS.has(k));
  if (stray) return { ok: false, reason: `forbidden_field:${stray}` };
  return { ok: true, row, sha256: sha256OfCanonical(row) };
}
