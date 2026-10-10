/**
 * Help centre (23 §4.5, §5.2): one article source, two templates. `SearchHelpArticles` is Postgres FTS over
 * published versions with a trigram fallback on titles for typos; `GetHelpArticle` adds the account-panel kinds the
 * in-app template resolves through the owning module and the "Governed by" legal links.
 *
 * A zero-result query is recorded by the caller as the analytics event `marketing.faq_search.performed` (35 R-019):
 * page id and a result-count bucket, never the query text (34 §7.4).
 */
import { defineQuery, ok } from '@pantheons/kernel';
import { GetHelpArticle, LEGAL_DOCUMENT_KEYS, SearchHelpArticles, type LegalDocumentKey } from '@pantheons/contracts/content';
import { findCurrentVersion, findDocumentById, findDocumentByRoute } from '../infra/documents-repo';
import { listLegalDocuments } from '../infra/legal-repo';
import { searchHelpFullText, searchHelpTrigram } from '../infra/subscriptions-repo';
import { summaryOf } from './documents';

export const searchHelpArticles = defineQuery(SearchHelpArticles, {
  authorize: () => true,
  handler: async (ctx, input) => {
    const query = input.query.trim();
    if (query.length === 0) return ok({ results: [], matchKind: 'none' as const });
    const full = await searchHelpFullText(ctx.tx, { query, audience: input.audience, helpCategory: input.helpCategory, limit: input.limit });
    if (full.length > 0) return ok({ results: full, matchKind: 'full_text' as const });
    const similarity = await ctx.getParameter<unknown>('content.help_search_trigram_similarity_bps', ctx.now);
    const minSimilarity = similarity.ok && typeof similarity.value.value === 'number' ? similarity.value.value / 10_000 : 0.3;
    const trigram = await searchHelpTrigram(ctx.tx, { query, audience: input.audience, helpCategory: input.helpCategory, limit: input.limit, minSimilarity });
    return ok({ results: trigram, matchKind: trigram.length > 0 ? 'trigram' as const : 'none' as const });
  },
});

export const getHelpArticle = defineQuery(GetHelpArticle, {
  authorize: () => true,
  handler: async (ctx, input) => {
    const document = input.documentId !== null
      ? await findDocumentById(ctx.tx, input.documentId)
      : input.route !== null ? await findDocumentByRoute(ctx.tx, input.route, 'en') : null;
    if (!document || document.status !== 'published') return ok(null);
    const version = await findCurrentVersion(ctx.tx, document.id);
    if (!version || version.status !== 'published') return ok(null);
    // "Governed by": the legal documents the frontmatter names, resolved to their live routes.
    const declared = version.frontmatter['governed_by'];
    const keys = (Array.isArray(declared) ? declared.map((v) => String(v)) : []).filter((k): k is LegalDocumentKey => (LEGAL_DOCUMENT_KEYS as readonly string[]).includes(k));
    const legal = keys.length === 0 ? [] : await listLegalDocuments(ctx.tx);
    return ok({
      document: summaryOf(document, version, ctx.now.slice(0, 10)),
      versionId: version.id,
      bodyText: version.bodyText,
      frontmatter: version.frontmatter,
      accountPanels: version.accountPanels,
      governedBy: keys.flatMap((key) => {
        const doc = legal.find((d) => d.key === key);
        return doc === undefined ? [] : [{ documentKey: key, route: doc.route, label: doc.pageId }];
      }),
      copyGateKeys: version.copyGateKeys,
    });
  },
});
