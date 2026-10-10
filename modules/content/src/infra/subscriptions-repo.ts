/** SQL for topic subscriptions (23 §2.2, §3.8) and the help-centre search (§4.5). */
import type { DbTransaction } from '@pantheons/kernel';
import type { ContentAudience, ContentHelpCategory, SubscriptionTopic } from '@pantheons/contracts/content';
import { int, iso, isoRequired, sql } from './sql';

export interface SubscriptionRow {
  id: string;
  topic: SubscriptionTopic;
  userId: string | null;
  labOrgId: string | null;
  emailSha256: string;
  status: 'pending_confirmation' | 'active' | 'unsubscribed';
  confirmedAt: string | null;
  unsubscribedAt: string | null;
  createdAt: string;
}

const COLS = 'id, topic, user_id, lab_org_id, email_sha256, status, confirmed_at, unsubscribed_at, created_at';

const toRow = (r: Record<string, unknown>): SubscriptionRow => ({
  id: String(r['id']), topic: r['topic'] as SubscriptionTopic, userId: (r['user_id'] as string | null) ?? null,
  labOrgId: (r['lab_org_id'] as string | null) ?? null, emailSha256: String(r['email_sha256']),
  status: r['status'] as SubscriptionRow['status'], confirmedAt: iso(r['confirmed_at'] as Date | null),
  unsubscribedAt: iso(r['unsubscribed_at'] as Date | null), createdAt: isoRequired(r['created_at'] as Date),
});

export async function findSubscription(tx: DbTransaction, id: string): Promise<SubscriptionRow | null> {
  const s = sql(tx);
  const rows = await s<Record<string, unknown>[]>`select ${s.unsafe(COLS)} from content.update_subscriptions where id = ${id}`;
  return rows[0] ? toRow(rows[0]) : null;
}

export async function findSubscriptionByTopicAndHash(tx: DbTransaction, topic: SubscriptionTopic, emailSha256: string): Promise<SubscriptionRow | null> {
  const s = sql(tx);
  const rows = await s<Record<string, unknown>[]>`
    select ${s.unsafe(COLS)} from content.update_subscriptions where topic = ${topic} and email_sha256 = ${emailSha256}`;
  return rows[0] ? toRow(rows[0]) : null;
}

export async function upsertSubscription(w: DbTransaction, sub: {
  topic: SubscriptionTopic; userId: string | null; labOrgId: string | null; email: string | null; emailSha256: string;
}): Promise<{ id: string; created: boolean }> {
  const s = sql(w);
  const rows = await s<{ id: string }[]>`
    insert into content.update_subscriptions (topic, user_id, lab_org_id, email, email_sha256, status)
    values (${sub.topic}, ${sub.userId}, ${sub.labOrgId}, ${sub.email}, ${sub.emailSha256}, 'pending_confirmation')
    on conflict (topic, email_sha256) do nothing
    returning id`;
  if (rows[0]) return { id: rows[0].id, created: true };
  const existing = await s<{ id: string }[]>`select id from content.update_subscriptions where topic = ${sub.topic} and email_sha256 = ${sub.emailSha256}`;
  return { id: existing[0]?.id as string, created: false };
}

export async function confirmSubscription(w: DbTransaction, id: string): Promise<boolean> {
  const s = sql(w);
  const rows = await s<{ id: string }[]>`
    update content.update_subscriptions set status = 'active', confirmed_at = now(), unsubscribed_at = null
     where id = ${id} and status = 'pending_confirmation'
    returning id`;
  return rows.length === 1;
}

export async function unsubscribe(w: DbTransaction, id: string): Promise<boolean> {
  const s = sql(w);
  const rows = await s<{ id: string }[]>`
    update content.update_subscriptions set status = 'unsubscribed', unsubscribed_at = now()
     where id = ${id} and status in ('pending_confirmation', 'active')
    returning id`;
  return rows.length === 1;
}

/**
 * `ListTopicSubscribers` (integration round 2): confirmed subscribers of one topic. The address itself never leaves
 * the module — a signed-in subscriber is a user id, anyone else a send handle 22 resolves inside its send step.
 */
export async function listTopicSubscribers(tx: DbTransaction, topic: SubscriptionTopic, limit: number): Promise<{ subscriptionId: string; userId: string | null; labOrgId: string | null; sendHandle: string | null; confirmedAt: string }[]> {
  const s = sql(tx);
  const rows = await s<{ id: string; user_id: string | null; lab_org_id: string | null; confirmed_at: Date }[]>`
    select id, user_id, lab_org_id, confirmed_at from content.update_subscriptions
     where topic = ${topic} and status = 'active' and confirmed_at is not null
     order by confirmed_at
     limit ${limit}`;
  return rows.map((r) => ({
    subscriptionId: r.id,
    userId: r.user_id,
    labOrgId: r.lab_org_id,
    sendHandle: r.user_id === null ? `content.update_subscriptions:${r.id}` : null,
    confirmedAt: isoRequired(r.confirmed_at),
  }));
}

export async function listSubscriptionsOfUser(tx: DbTransaction, userId: string): Promise<SubscriptionRow[]> {
  const s = sql(tx);
  const rows = await s<Record<string, unknown>[]>`select ${s.unsafe(COLS)} from content.update_subscriptions where user_id = ${userId} order by created_at`;
  return rows.map(toRow);
}

export async function clearSubscriptionsOfUser(w: DbTransaction, userId: string): Promise<number> {
  const s = sql(w);
  const rows = await s<{ id: string }[]>`
    update content.update_subscriptions set status = 'unsubscribed', unsubscribed_at = now(), email = null, user_id = null
     where user_id = ${userId} and status <> 'unsubscribed'
    returning id`;
  return rows.length;
}

// --- Help-centre search (§4.5) ----------------------------------------------------------------------------------

export interface HelpHit {
  documentId: string;
  versionId: string;
  route: string;
  title: string;
  snippet: string;
  helpCategory: ContentHelpCategory | null;
  audience: ContentAudience;
  rank: number;
}

/** Postgres FTS over published versions only (02 row 28): `websearch_to_tsquery` with a headline snippet. */
export async function searchHelpFullText(tx: DbTransaction, q: { query: string; audience: ContentAudience | null; helpCategory: ContentHelpCategory | null; limit: number }): Promise<HelpHit[]> {
  const s = sql(tx);
  const rows = await s<{ document_id: string; version_id: string; route: string; title: string; snippet: string; help_category: string | null; audience: string; rank: number }[]>`
    select d.id as document_id, v.id as version_id, d.route, v.title,
           ts_headline('english', v.body_text, websearch_to_tsquery('english', ${q.query}),
                       'MaxFragments=1, MaxWords=28, MinWords=10, StartSel=<mark>, StopSel=</mark>') as snippet,
           d.help_category, d.audience,
           ts_rank(v.search_tsv, websearch_to_tsquery('english', ${q.query})) as rank
      from content.document_versions v
      join content.documents d on d.id = v.document_id
     where d.status = 'published' and v.status = 'published'
       and d.type in ('help_article', 'faq_entry', 'guide')
       and (${q.audience}::text is null or d.audience = ${q.audience} or d.audience = 'everyone')
       and (${q.helpCategory}::text is null or d.help_category = ${q.helpCategory})
       and v.search_tsv @@ websearch_to_tsquery('english', ${q.query})
     order by rank desc, v.published_at desc
     limit ${q.limit}`;
  return rows.map((r) => ({
    documentId: r.document_id, versionId: r.version_id, route: r.route, title: r.title, snippet: r.snippet,
    helpCategory: (r.help_category as ContentHelpCategory | null) ?? null, audience: r.audience as ContentAudience,
    rank: Number(r.rank),
  }));
}

/** Typo tolerance: trigram similarity on titles when the full-text query found nothing (§4.5, §10.2). */
export async function searchHelpTrigram(tx: DbTransaction, q: { query: string; audience: ContentAudience | null; helpCategory: ContentHelpCategory | null; limit: number; minSimilarity: number }): Promise<HelpHit[]> {
  const s = sql(tx);
  const rows = await s<{ document_id: string; version_id: string; route: string; title: string; summary: string | null; help_category: string | null; audience: string; rank: number }[]>`
    select d.id as document_id, v.id as version_id, d.route, v.title, v.summary, d.help_category, d.audience,
           extensions.similarity(v.title, ${q.query}) as rank
      from content.document_versions v
      join content.documents d on d.id = v.document_id
     where d.status = 'published' and v.status = 'published'
       and d.type in ('help_article', 'faq_entry', 'guide')
       and (${q.audience}::text is null or d.audience = ${q.audience} or d.audience = 'everyone')
       and (${q.helpCategory}::text is null or d.help_category = ${q.helpCategory})
       and extensions.similarity(v.title, ${q.query}) >= ${q.minSimilarity}
     order by rank desc
     limit ${q.limit}`;
  return rows.map((r) => ({
    documentId: r.document_id, versionId: r.version_id, route: r.route, title: r.title,
    snippet: r.summary ?? r.title, helpCategory: (r.help_category as ContentHelpCategory | null) ?? null,
    audience: r.audience as ContentAudience, rank: Number(r.rank),
  }));
}

export async function countUnsyncedReleases(tx: DbTransaction): Promise<{ release: string; documentCount: number }[]> {
  const s = sql(tx);
  // A release whose newest document versions are not the release of any published current version is unsynced.
  const rows = await s<{ release: string; n: string }[]>`
    select v.release, count(*)::text as n
      from content.document_versions v
      join content.documents d on d.id = v.document_id
     where v.status = 'published' and d.current_version_id is distinct from v.id
     group by v.release
     order by v.release desc
     limit 10`;
  return rows.map((r) => ({ release: r.release, documentCount: int(r.n) }));
}
