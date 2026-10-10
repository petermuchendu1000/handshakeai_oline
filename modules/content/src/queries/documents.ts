/**
 * Document queries (23 §5.2): `GetPageByRoute`, `ListDocuments`, `GetSitemap` and the build addition
 * `GetPublishedEntry` (14 `PublishMatchingPolicy` checks its public summary is published).
 *
 * Visibility is RLS: `documents__select__public` restricts anonymous and signed-in readers to published rows, so
 * none of these queries filters by audience for permission reasons — only for the listing the page asked for.
 */
import { defineQuery, ok } from '@pantheons/kernel';
import { GetPageByRoute, GetPublishedEntry, GetSitemap, ListDocuments } from '@pantheons/contracts/content';
import {
  findCurrentVersion, findDocumentByRoute, findPublishedEntryByKey, listPublishedDocuments, listSitemapEntries,
  type DocumentRow, type VersionRow,
} from '../infra/documents-repo';

export function summaryOf(document: DocumentRow, version: VersionRow, today: string) {
  return {
    documentId: document.id,
    type: document.type,
    pageId: document.pageId,
    route: document.route,
    slug: document.slug,
    audience: document.audience,
    fieldId: document.fieldId,
    helpCategory: document.helpCategory,
    faqSection: document.faqSection,
    isCandid: document.isCandid,
    contextPageIds: document.contextPageIds,
    title: version.title,
    summary: version.summary,
    readingMinutes: version.readingMinutes,
    reviewByOn: document.reviewByOn,
    isReviewOverdue: document.reviewByOn < today,
    updatedAt: version.publishedAt > document.updatedAt ? version.publishedAt : document.updatedAt,
  };
}

export const getPageByRoute = defineQuery(GetPageByRoute, {
  authorize: () => true,
  handler: async (ctx, input) => {
    const document = await findDocumentByRoute(ctx.tx, input.route, input.locale);
    if (!document || document.status !== 'published') return ok(null);
    const version = await findCurrentVersion(ctx.tx, document.id);
    if (!version || version.status !== 'published') return ok(null);
    const today = ctx.now.slice(0, 10);
    return ok({
      document: summaryOf(document, version, today),
      versionId: version.id,
      versionNo: version.versionNo,
      bodyText: version.bodyText,
      frontmatter: version.frontmatter,
      ledgerMetricKeys: version.ledgerMetricKeys,
      figureDefinitionRefs: version.figureDefinitionRefs,
      benchmarkVersionIds: version.benchmarkVersionIds,
      copyGateKeys: version.copyGateKeys,
      accountPanels: version.accountPanels,
      mediaAssetIds: version.mediaAssetIds,
      authors: version.authors,
      correctionNote: version.correctionNote,
      publishedAt: version.publishedAt,
      isIndexable: document.isIndexable,
    });
  },
});

export const listDocuments = defineQuery(ListDocuments, {
  authorize: () => true,
  handler: async (ctx, input) => {
    const types = input.type === null ? input.types : [...new Set([input.type, ...input.types])];
    const rows = await listPublishedDocuments(ctx.tx, {
      types,
      audience: input.audience,
      fieldId: input.fieldId,
      helpCategory: input.helpCategory,
      contextPageId: input.contextPageId,
      isCandid: input.isCandid,
      limit: input.limit + 1,
      cursor: input.cursor,
    });
    const today = ctx.now.slice(0, 10);
    const page = rows.slice(0, input.limit);
    const last = page.at(-1);
    return ok({
      items: page.map((r) => summaryOf(r.document, r.version, today)),
      nextCursor: rows.length > input.limit && last ? `${last.version.publishedAt}|${last.version.id}` : null,
    });
  },
});

export const getSitemap = defineQuery(GetSitemap, {
  authorize: () => true,
  handler: async (ctx) => ok({ entries: await listSitemapEntries(ctx.tx) }),
});

export const getPublishedEntry = defineQuery(GetPublishedEntry, {
  authorize: () => true,
  handler: async (ctx, input) => {
    const found = await findPublishedEntryByKey(ctx.tx, input.key);
    return ok({ key: input.key, published: found !== null, versionRef: found?.version.id ?? null });
  },
});
