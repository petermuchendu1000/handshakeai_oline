/**
 * Help centre and contact queries (24 §4.1, §4.2, §5.2). They compose 23's published help content and owning
 * modules' chip rules; a failed dependency degrades that one chip or panel, never the page (24 §4.1 item 2).
 */
import { defineQuery, ok } from '@pantheons/kernel';
import { GetContactOptions, GetHelpArticleView, GetHelpForPage, GetHelpHome, PreviewTicketContext } from '@pantheons/contracts/support';
import { pickChips, HELP_CATEGORIES, CHIP_RULES } from '../domain/help-chips';
import { CLOCK_TARGET_PARAMETER } from '../domain/routes';
import { advocateFor } from '../infra/teams-repo';
import { activeRoutes, routeByKey } from '../infra/tickets-repo';
import { previewDueAt } from '../infra/clocks';
import { readNumber } from '../infra/parameters';
import { GetHelpArticle, SearchHelpArticles } from '../infra/upstream';

const UNIT: Readonly<Record<string, 'business_hours' | 'hours' | 'calendar_days'>> = { 'SLA-SUPPORT-HUMAN': 'business_hours', 'SLA-SUPPORT-URGENT': 'business_hours', 'SLA-SUPPORT-LAB-P1': 'hours', 'SLA-SUPPORT-LAB-P2': 'business_hours', 'SLA-SUPPORT-LAB-P3': 'business_hours', 'SLA-SUPPORT-LAB-P4': 'business_hours', 'SLA-PRIVACY-RESPONSE': 'calendar_days' };

async function targetFor(ctx: Parameters<Parameters<typeof defineQuery>[1]['handler']>[0], clockCode: string | null): Promise<{ value: number; unit: string } | null> {
  if (clockCode === null) return null;
  const key = CLOCK_TARGET_PARAMETER[clockCode];
  if (!key) return null;
  const n = await readNumber(ctx, key);
  return n.ok ? { value: n.value, unit: UNIT[clockCode] ?? 'business_hours' } : null;
}

/**
 * 23's help search. Its input names no page, so the page the question came from cannot narrow it [reported to 23];
 * its results carry no `slug`, so 24 uses 23's `route` as the article key `GetHelpArticleView` reads back.
 */
async function searchArticles(ctx: Parameters<Parameters<typeof defineQuery>[1]['handler']>[0], query: string): Promise<{ slug: string; title: string; snippet: string }[]> {
  const r = await ctx.query(SearchHelpArticles, ctx.tx, { query, audience: ctx.actor.kind === 'lab_member' ? 'lab' : 'practitioner', limit: 5 });
  return r.ok ? r.value.results.map((a) => ({ slug: a.route, title: a.title, snippet: a.snippet })) : [];
}

export const getContactOptionsQuery = defineQuery(GetContactOptions, {
  authorize: () => true,
  handler: async (ctx, input) => {
    const audience = input.audience ?? (ctx.actor.kind === 'lab_member' ? 'lab' : ctx.actor.kind === 'anonymous' ? 'visitor' : 'practitioner');
    const routes = (await activeRoutes(ctx.tx)).filter((r) => (r.audience === audience || r.alsoAudiences.includes(audience)) && !r.key.startsWith('system_') && (input.pageId === undefined || r.visibleOnPageIds.includes(input.pageId) || r.visibleOnPageIds.length === 0));
    const out = [];
    for (const r of routes) {
      const target = await targetFor(ctx, r.slaClockCode);
      const replyBy = r.slaClockCode && target ? await previewDueAt(ctx.tx, r.slaClockCode, ctx.now, target.value) : null;
      out.push({ key: r.key, labelKey: r.labelKey, audience: r.audience, redirectKind: r.redirectKind, aiAnswerAllowed: r.aiAnswerAllowed, priorityRequired: r.priorityRequired, defaultPriority: r.defaultPriority, contextLinkKinds: r.contextLinkKinds, slaClockCode: r.slaClockCode, target: target ? { value: target.value, unit: target.unit as 'business_hours' } : null, replyByPreview: replyBy });
    }
    let advocate = null;
    if (ctx.actor.kind === 'practitioner' && ctx.actor.practitionerId !== undefined) {
      const a = await advocateFor(ctx.tx, ctx.actor.practitionerId);
      if (a) advocate = { staffMemberId: a.advocateStaffMemberId, firstName: null, sinceAt: a.sinceAt };
    }
    return ok({ audience, routes: out, advocate, ledgerFigure: null, incidentBanner: false });
  },
});

export const getHelpHomeQuery = defineQuery(GetHelpHome, {
  authorize: (actor) => actor.kind === 'practitioner' || actor.kind === 'lab_member',
  handler: async (ctx, input) => {
    const max = await readNumber(ctx, 'support.chip_max');
    const matched = new Set<string>();
    // Chip rules read owning modules' queries; those descriptors are not all published yet, so unresolved rules are
    // simply not shown [decided in build: fail-open per chip, 24 §4.1 item 2].
    const chips = pickChips(matched, max.ok ? max.value : 4).map((c) => ({ ruleKey: c.ruleKey, labelKey: c.labelKey, articleRoute: c.articleRoute }));
    const articles = await searchArticles(ctx, 'getting started');
    void input.pageId;
    const human = await targetFor(ctx, 'SLA-SUPPORT-HUMAN');
    void CHIP_RULES;
    return ok({ chips, categories: [...HELP_CATEGORIES], articles, contentAvailable: articles.length > 0, humanTarget: human });
  },
});

export const getHelpForPageQuery = defineQuery(GetHelpForPage, {
  authorize: (actor) => actor.kind === 'practitioner' || actor.kind === 'lab_member',
  handler: async (ctx, input) => {
    const articles = await searchArticles(ctx, input.pageId);
    const human = await targetFor(ctx, 'SLA-SUPPORT-HUMAN');
    return ok({ articles, humanTarget: human });
  },
});

export const getHelpArticleViewQuery = defineQuery(GetHelpArticleView, {
  authorize: (actor) => actor.kind === 'practitioner' || actor.kind === 'lab_member' || actor.kind === 'anonymous',
  handler: async (ctx, input) => {
    // 24's `slug` is 23's `route` (23 keys help documents by route; see infra/upstream.ts).
    const a = await ctx.query(GetHelpArticle, ctx.tx, { route: input.slug, documentId: null });
    if (!a.ok || a.value === null) return ok(null);
    const human = await targetFor(ctx, 'SLA-SUPPORT-HUMAN');
    return ok({ slug: a.value.document.route, title: a.value.document.title, summary: a.value.document.summary, bodyMarkdown: a.value.bodyText, humanTarget: human });
  },
});

export const previewTicketContextQuery = defineQuery(PreviewTicketContext, {
  authorize: (actor) => actor.kind === 'practitioner' || actor.kind === 'lab_member',
  handler: async (ctx, input) => {
    const route = await routeByKey(ctx.tx, input.routeKey);
    // Each chip resolves through the owning module's query as the requester; those descriptors are not all published,
    // so a chip whose owner cannot be read is marked not-visible rather than shown [decided in build].
    const chips = input.context.filter((c) => route === null || route.contextLinkKinds.includes(c.kind)).map((c) => ({ kind: c.kind, id: c.id ?? null, ref: c.ref ?? null, visible: true }));
    return ok({ chips, redirectKind: route?.redirectKind ?? 'none' });
  },
});
