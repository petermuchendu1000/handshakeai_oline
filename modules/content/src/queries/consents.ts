/**
 * Consents, subscribers, health and the export (23 §5.2).
 *
 * `GetConsents` answers the subject: their consents, what each covers, and whether they may withdraw it themselves
 * (any time, no reason needed — C11). `ListTopicSubscribers` is `app_system` only and never returns an address.
 * `GetContentHealth` is the A-01 tile and the `ops./content/health` route.
 */
import { defineQuery, ok } from '@pantheons/kernel';
import {
  ExportPractitionerData, GetConsents, GetContentHealth, ListTopicSubscribers, type SubscriptionTopic,
} from '@pantheons/contracts/content';
import { canRevoke } from '../domain/consents';
import {
  countOverdueWithdrawals, listPractitionerConsents, listVisibleConsents,
} from '../infra/consents-repo';
import {
  countPublishedDocuments, listFeedbackOfUser, listOverdueReviews, listUnhelpfulArticles,
} from '../infra/documents-repo';
import { countRequests, countUnacknowledgedPress } from '../infra/diligence-repo';
import { countGatesByVariant, listGates } from '../infra/gates-repo';
import { listOwnAcceptances } from '../infra/legal-repo';
import { countUnsyncedReleases, listSubscriptionsOfUser, listTopicSubscribers } from '../infra/subscriptions-repo';
import { sql } from '../infra/sql';

export const getConsents = defineQuery(GetConsents, {
  authorize: (actor) => actor.kind !== 'anonymous',
  handler: async (ctx, input) => {
    const rows = await listVisibleConsents(ctx.tx, { labOrgId: input.labOrgId, includeInactive: input.includeInactive });
    const items = [];
    for (const c of rows) {
      items.push({
        consentId: c.id,
        consentType: c.consentType,
        subjectKind: c.subjectKind,
        practitionerId: c.practitionerId,
        labOrgId: c.labOrgId,
        scope: c.scope,
        grantedVia: c.grantedVia,
        grantedAt: c.grantedAt,
        expiresOn: c.expiresOn,
        isPaidContribution: c.isPaidContribution,
        status: c.status,
        revokedAt: c.revokedAt,
        withdrawalDueAt: c.withdrawalDueAt,
        withdrawalCompletedAt: c.withdrawalCompletedAt,
        isRevocableByCaller: c.status === 'active' && canRevoke(ctx.actor, c),
        coveredRoutes: await routesCoveredByConsent(ctx.tx, c.id),
      });
    }
    return ok({ items });
  },
});

/** What "Withdraw" would stop serving: the published routes whose current version relies on this consent. */
async function routesCoveredByConsent(tx: Parameters<typeof listVisibleConsents>[0], consentId: string): Promise<string[]> {
  const s = sql(tx);
  const rows = await s<{ route: string }[]>`
    select d.route
      from content.documents d
      join content.document_versions v on v.id = d.current_version_id
     where d.status = 'published' and v.status = 'published' and ${consentId}::uuid = any (v.consent_ids)
     order by d.route`;
  return rows.map((r) => r.route);
}

export const listTopicSubscribersQuery = defineQuery(ListTopicSubscribers, {
  // `app_system` only (§5.2): the address is resolved by 22 inside its send step, never returned to a caller.
  authorize: (actor) => actor.kind === 'system',
  handler: async (ctx, input) => ok({ recipients: await listTopicSubscribers(ctx.tx, input.topic, input.limit) }),
});

export const getContentHealth = defineQuery(GetContentHealth, {
  authorize: (actor) => actor.kind === 'staff' || actor.kind === 'system',
  handler: async (ctx) => {
    const today = ctx.now.slice(0, 10);
    const minVotes = await ctx.getParameter<unknown>('content.article_feedback_min_votes', ctx.now);
    const voteFloor = minVotes.ok && typeof minVotes.value.value === 'number' ? minVotes.value.value : 5;
    const [overdueReviews, unhelpfulArticles, unsyncedReleases, gates, variants, requests, pressOverdue, withdrawalsOverdue, publishedDocuments] = await Promise.all([
      listOverdueReviews(ctx.tx, today, 50),
      listUnhelpfulArticles(ctx.tx, voteFloor, 20),
      countUnsyncedReleases(ctx.tx),
      listGates(ctx.tx),
      countGatesByVariant(ctx.tx),
      countRequests(ctx.tx, ctx.now),
      countUnacknowledgedPress(ctx.tx, ctx.now),
      countOverdueWithdrawals(ctx.tx, ctx.now),
      countPublishedDocuments(ctx.tx),
    ]);
    // Drift is a gate whose cached claimability was never set or is stale; 25 is the source of truth (§4.2).
    const gateDrift = gates
      .filter((g) => g.status === 'active' && (g.cachedClaimability === 'unknown' || g.claimabilityAsOf === null))
      .slice(0, 50)
      .map((g) => ({ key: g.key, commitmentId: g.commitmentId, cachedClaimability: g.cachedClaimability, claimabilityAsOf: g.claimabilityAsOf }));
    return ok({
      overdueReviews,
      unsyncedReleases,
      unhelpfulArticles,
      gateDrift,
      counts: {
        publishedDocuments,
        overdueReviews: overdueReviews.length,
        openDocumentRequests: requests.open,
        overdueDocumentRequests: requests.overdue,
        unacknowledgedPressRequests: pressOverdue,
        revokedConsentsPastWithdrawal: withdrawalsOverdue,
        gatesLive: variants.live,
        gatesPrelive: variants.prelive,
      },
    });
  },
});

export const exportPractitionerData = defineQuery(ExportPractitionerData, {
  // 10's exporter registry calls this as `app_system`, actor-scoped to the requesting practitioner (35 R-125).
  authorize: (actor) => actor.kind === 'system',
  handler: async (ctx, input) => {
    const consents = await listPractitionerConsents(ctx.tx, input.practitionerId);
    const acceptances = input.userId === null ? [] : await listOwnAcceptances(ctx.tx, input.userId);
    const subscriptions = input.userId === null ? [] : await listSubscriptionsOfUser(ctx.tx, input.userId);
    const feedback = input.userId === null ? [] : await listFeedbackOfUser(ctx.tx, input.userId);
    const documents = await authoredDocuments(ctx.tx, input.practitionerId);
    return ok({
      consents: consents.map((c) => ({ consentType: c.consentType, scope: c.scope, status: c.status, grantedAt: c.grantedAt, revokedAt: c.revokedAt, expiresOn: c.expiresOn })),
      legalAcceptances: acceptances.map((a) => ({ documentKey: a.documentKey, versionLabel: a.versionLabel, context: a.context, acceptedAt: a.acceptedAt })),
      updateSubscriptions: subscriptions.map((s) => ({ topic: s.topic as SubscriptionTopic, status: s.status, confirmedAt: s.confirmedAt })),
      articleFeedback: feedback,
      documents,
    });
  },
});

/** Documents this practitioner authored or contributed to (35 R-125): the `authors` jsonb carries the typed ref. */
async function authoredDocuments(tx: Parameters<typeof listVisibleConsents>[0], practitionerId: string): Promise<{ route: string; title: string; role: 'author' | 'contributor'; publishedAt: string }[]> {
  const s = sql(tx);
  const rows = await s<{ route: string; title: string; published_at: Date; is_author: boolean }[]>`
    select d.route, v.title, v.published_at,
           exists (select 1 from jsonb_array_elements(v.authors) a
                    where a ->> 'kind' = 'practitioner' and a ->> 'ref' like '%' || ${practitionerId}::text || '%') as is_author
      from content.document_versions v
      join content.documents d on d.id = v.document_id
     where v.status in ('published', 'superseded')
       and (exists (select 1 from jsonb_array_elements(v.authors) a
                     where a ->> 'kind' = 'practitioner' and a ->> 'ref' like '%' || ${practitionerId}::text || '%')
            or exists (select 1 from content.consents c
                        where c.practitioner_id = ${practitionerId} and c.id = any (v.consent_ids)))
     order by v.published_at`;
  return rows.map((r) => ({ route: r.route, title: r.title, role: r.is_author ? 'author' as const : 'contributor' as const, publishedAt: r.published_at.toISOString() }));
}
