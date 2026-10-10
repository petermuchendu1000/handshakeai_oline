/**
 * Datasheet assembly (21 §4.4; L-16). The datasheet JSON is the canonical artefact — Markdown, PDF and the L-16 HTML
 * all render from it, so the four cannot drift. Every figure carries a `definition_ref` (X11, 35 R-030):
 * `ledger:<LG-key>@v<n>` where a Ledger metric defines it, else `export_schema:<version>#datasheet.<field_key>`.
 * Small cells are merged into "fewer than k" / "Other" via `suppressSmallN`. Pure.
 */

export type DefinitionRef = `ledger:${string}` | `export_schema:${string}`;

export const ledgerRef = (lgKey: string, versionNo: number): DefinitionRef => `ledger:${lgKey}@v${versionNo}`;
export const schemaRef = (schemaVersion: string, fieldKey: string): DefinitionRef => `export_schema:${schemaVersion}#datasheet.${fieldKey}`;

export interface Figure {
  readonly key: string;
  readonly label: string;
  readonly value: number | string | null;
  readonly n: number | null;
  readonly ciLow?: number | null;
  readonly ciHigh?: number | null;
  readonly definitionRef: DefinitionRef;
  /** True when the cell was suppressed for a small n (shown as "fewer than k"). */
  readonly suppressed: boolean;
}

/** `suppressSmallN` (00 §4; shared with 20): a count below `minN` is reported as "fewer than k", never the exact n. */
export function suppressSmallN(n: number | null, minN: number): { value: number | null; suppressed: boolean; label: string | null } {
  if (n === null) return { value: null, suppressed: false, label: null };
  if (n < minN) return { value: null, suppressed: true, label: `fewer than ${minN}` };
  return { value: n, suppressed: false, label: String(n) };
}

export interface DatasheetSection {
  readonly key: string;
  readonly title: string;
  readonly figures: readonly Figure[];
  readonly text?: string;
}

export interface DatasheetInput {
  readonly schemaVersion: string;
  readonly datasheetSchemaVersion: number;
  readonly batchRef: string;
  readonly projectName: string;
  readonly createdAt: string;
  readonly itemCount: number;
  readonly standardVersionIds: readonly string[];
  readonly sections: readonly DatasheetSection[];
}

/** The canonical datasheet object (schema `pantheons.datasheet/v<n>`), ready to hash and store. */
export function buildDatasheet(input: DatasheetInput): Record<string, unknown> {
  return {
    schema: `pantheons.datasheet/v${input.datasheetSchemaVersion}`,
    export_schema_version: input.schemaVersion,
    batch_ref: input.batchRef,
    project: input.projectName,
    created_at: input.createdAt,
    item_count: input.itemCount,
    standard_version_ids: [...input.standardVersionIds].sort(),
    sections: input.sections.map((s) => ({
      key: s.key,
      title: s.title,
      ...(s.text !== undefined ? { text: s.text } : {}),
      figures: s.figures.map((f) => ({
        key: f.key,
        label: f.label,
        value: f.suppressed ? null : f.value,
        n: f.n,
        ...(f.ciLow !== undefined ? { ci_low: f.suppressed ? null : f.ciLow } : {}),
        ...(f.ciHigh !== undefined ? { ci_high: f.suppressed ? null : f.ciHigh } : {}),
        definition_ref: f.definitionRef,
        suppressed: f.suppressed,
      })),
    })),
  };
}

/** The human-readable DATASHEET.md rendered from the canonical JSON (21 §2.3). */
export function datasheetMarkdown(doc: Record<string, unknown>): string {
  const lines: string[] = [];
  lines.push(`# Datasheet — ${doc.batch_ref as string}`, '');
  lines.push(`Project: ${doc.project as string}`, `Items: ${doc.item_count as number}`, `Created: ${doc.created_at as string}`, '');
  for (const section of (doc.sections as { key: string; title: string; text?: string; figures: { label: string; value: unknown; n: number | null; suppressed: boolean; definition_ref: string }[] }[])) {
    lines.push(`## ${section.title}`, '');
    if (section.text) lines.push(section.text, '');
    for (const f of section.figures) {
      const v = f.suppressed ? 'fewer than k' : f.value === null ? '—' : String(f.value);
      lines.push(`- ${f.label}: ${v}${f.n !== null && !f.suppressed ? ` (n=${f.n})` : ''}  _[${f.definition_ref}]_`);
    }
    lines.push('');
  }
  return lines.join('\n');
}
