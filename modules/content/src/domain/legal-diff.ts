/**
 * The version-to-version diff artefact behind `content.GetLegalDocumentDiff` (23 §4.4, S §0.3 diff view). Pure.
 *
 * 23 §4.4 says the diff is computed from the two sources and shipped as a static artefact, and that the database
 * stores only hashes. Sections carry stable anchors (`s7-pay`), so the comparison is by anchor rather than by
 * position: moving a section is not a change to its terms, and renaming an anchor is an added section plus a
 * removed one, which is the honest reading — a deep link to the old anchor no longer resolves.
 */
import { canonicalLegalText, plainText, type LegalSource } from './legal-render';

export type SectionChange = 'added' | 'removed' | 'changed' | 'unchanged';

export interface DiffSection {
  readonly anchor: string;
  readonly title: string;
  readonly change: SectionChange;
}

export interface LegalDiff {
  readonly fromVersionLabel: string;
  readonly toVersionLabel: string;
  readonly sections: readonly DiffSection[];
  /** True when nothing a reader is bound by changed, so the page can say so instead of showing an empty diff. */
  readonly isIdentical: boolean;
}

/** One section's comparable content: its title, its plain-language aside and its blocks, normalised. */
function sectionFingerprint(section: LegalSource['sections'][number]): string {
  const single = { ...section } as LegalSource['sections'][number];
  const doc: LegalSource = {
    key: '', title: '', versionLabel: '', plainSummary: [], changeSummary: '',
    sections: [single], contact: { role: '', email: '' },
  };
  return canonicalLegalText(doc);
}

export function diffLegalDocuments(from: LegalSource, to: LegalSource): LegalDiff {
  const fromByAnchor = new Map(from.sections.map((s) => [s.id, s]));
  const toByAnchor = new Map(to.sections.map((s) => [s.id, s]));
  const sections: DiffSection[] = [];

  // The new version's order is the order a reader sees, so it drives the artefact.
  for (const section of to.sections) {
    const previous = fromByAnchor.get(section.id);
    if (previous === undefined) {
      sections.push({ anchor: section.id, title: section.title, change: 'added' });
      continue;
    }
    const change = sectionFingerprint(previous) === sectionFingerprint(section) ? 'unchanged' : 'changed';
    sections.push({ anchor: section.id, title: section.title, change });
  }
  // Anything only the old version had was removed; it keeps its old title so the entry is readable.
  for (const section of from.sections) {
    if (!toByAnchor.has(section.id)) sections.push({ anchor: section.id, title: section.title, change: 'removed' });
  }

  const summaryChanged = from.plainSummary.map(plainText).join('\n') !== to.plainSummary.map(plainText).join('\n');
  return {
    fromVersionLabel: from.versionLabel,
    toVersionLabel: to.versionLabel,
    sections,
    isIdentical: !summaryChanged && sections.every((s) => s.change === 'unchanged'),
  };
}
