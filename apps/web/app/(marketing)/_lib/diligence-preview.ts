/**
 * The seeded diligence library, in the shape `content.ListDiligenceDocuments` returns.
 *
 * M-31 and M-32 both read that one query, and both 500ed for the familiar reason: `runQuery` throws when there
 * is no database to reach, so neither page could get to the "library unavailable" state it was written for.
 * In a preview build they answer from `content/diligence.json` instead.
 *
 * Only reachable under `COMMITMENT_GATES=claimed`, refused when `ENVIRONMENT=production`.
 *
 * No seeded row offers a file. `isFileReadable` is false throughout and `fileId` is null, because a file id
 * here would be a link to a document that does not exist. The rows say how each one is reached instead, which
 * is what the market's trust centres do.
 */
import type { ListDiligenceDocuments, DiligenceCategory } from '@pantheons/contracts/content';
import type { z } from 'zod';
import seedJson from '../../../content/diligence.json';
import { DiligenceSeedSchema, type DiligenceSeed } from '../../../content/schema';
import { previewBuild } from './commitments';

export type DiligenceDocuments = z.output<typeof ListDiligenceDocuments.output>;

export const diligenceSeed: DiligenceSeed = DiligenceSeedSchema.parse(seedJson);

/** A stable uuid per seeded row, so nothing moves between builds and nothing looks like a real row id. */
function seededId(index: number): string {
  return `00000000-0000-4000-8000-${String(900 + index).padStart(12, '0')}`;
}

/**
 * The published rows in the categories a page asks for, or null outside a preview build. An empty category list
 * means every row, which is what the query itself does.
 */
export function previewDiligence(categories: readonly DiligenceCategory[]): DiligenceDocuments | null {
  if (!previewBuild()) return null;
  const wanted = new Set<string>(categories);
  return {
    items: diligenceSeed.rows
      .map((row, i) => ({
        diligenceDocumentId: seededId(i),
        seriesKey: row.seriesKey,
        category: row.category as DiligenceCategory,
        title: row.title,
        versionLabel: row.versionLabel,
        documentOn: row.documentOn,
        statusLine: row.statusLine,
        accessMode: row.accessMode,
        jurisdiction: row.jurisdiction,
        expectedOn: row.expectedOn,
        status: row.status,
        isFileReadable: false,
        fileId: null,
      }))
      .filter((row) => wanted.size === 0 || wanted.has(row.category)),
  };
}
