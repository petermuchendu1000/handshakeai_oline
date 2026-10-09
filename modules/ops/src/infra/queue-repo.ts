/** SQL for the A-01 queue projection, decision samples and moderation (25 §2.2.28–§2.2.31). */
import type { DbTransaction } from '@pantheons/kernel';
import type { QueueState } from '../domain/queue';
import { at, atReq, guarded, sql } from './db';

export interface QueueDefinition {
  readonly queueKey: string;
  readonly labelKey: string;
  readonly pageId: string;
  readonly owningModule: string;
  readonly slaDefinitionIds: string[];
  readonly permission: string;
  readonly assignRoute: string | null;
  readonly sortOrder: number;
}

export async function definitions(tx: DbTransaction): Promise<QueueDefinition[]> {
  const rows = await sql(tx)<{ queue_key: string; label_key: string; page_id: string; owning_module: string; sla_definition_ids: string[]; permission: string; assign_route: string | null; sort_order: number }[]>`
    select queue_key, label_key, page_id, owning_module, sla_definition_ids, permission, assign_route, sort_order from ops.queue_definitions order by sort_order, queue_key`;
  return rows.map((r) => ({ queueKey: r.queue_key, labelKey: r.label_key, pageId: r.page_id, owningModule: r.owning_module, slaDefinitionIds: r.sla_definition_ids, permission: r.permission, assignRoute: r.assign_route, sortOrder: r.sort_order }));
}

export interface QueueItemRow {
  readonly id: string;
  readonly queueKey: string;
  readonly clockId: string;
  readonly slaCode: string;
  readonly subjectType: string;
  readonly subjectId: string;
  readonly subjectRef: string | null;
  readonly subjectPractitionerId: string | null;
  readonly labOrgId: string | null;
  readonly state: QueueState;
  readonly openedAt: string;
  readonly dueAt: string;
  readonly paused: boolean;
  readonly assigneeId: string | null;
  readonly breachedAt: string | null;
  readonly breachExplained: boolean;
  readonly claimedPublicly: boolean;
  readonly lastEventId: string;
  readonly updatedAt: string;
}

type ItemSql = { id: string; queue_key: string; sla_clock_id: string; sla_definition_id: string; subject_type: string; subject_id: string; subject_ref: string | null; subject_practitioner_id: string | null; lab_org_id: string | null; state: QueueState; opened_at: Date; due_at: Date; paused: boolean; assignee_id: string | null; breached_at: Date | null; breach_explained: boolean; claimed_publicly: boolean; last_event_id: string; updated_at: Date };
const ITEM_COLS = `id, queue_key, sla_clock_id, sla_definition_id, subject_type, subject_id, subject_ref, subject_practitioner_id, lab_org_id, state, opened_at, due_at, paused, assignee_id, breached_at, breach_explained, claimed_publicly, last_event_id, updated_at`;
const toItem = (r: ItemSql): QueueItemRow => ({ id: r.id, queueKey: r.queue_key, clockId: r.sla_clock_id, slaCode: r.sla_definition_id, subjectType: r.subject_type, subjectId: r.subject_id, subjectRef: r.subject_ref, subjectPractitionerId: r.subject_practitioner_id, labOrgId: r.lab_org_id, state: r.state, openedAt: atReq(r.opened_at), dueAt: atReq(r.due_at), paused: r.paused, assigneeId: r.assignee_id, breachedAt: at(r.breached_at), breachExplained: r.breach_explained, claimedPublicly: r.claimed_publicly, lastEventId: r.last_event_id, updatedAt: atReq(r.updated_at) });

/** Items the reader may see (RLS: the queue's permission within client and field scope). */
export async function items(tx: DbTransaction, filter: { queueKey?: string; includeDone?: boolean; limit: number }): Promise<QueueItemRow[]> {
  const rows = await sql(tx).unsafe<ItemSql[]>(
    `select ${ITEM_COLS} from ops.queue_items where ($1::text is null or queue_key = $1) and ($2 or state <> 'done' or updated_at > now() - interval '7 days') order by due_at limit $3`,
    [filter.queueKey ?? null, filter.includeDone ?? false, filter.limit],
  );
  return rows.map(toItem);
}

export async function itemByClock(tx: DbTransaction, clockId: string): Promise<QueueItemRow | null> {
  const rows = await sql(tx).unsafe<ItemSql[]>(`select ${ITEM_COLS} from ops.queue_items where sla_clock_id = $1`, [clockId]);
  return rows[0] ? toItem(rows[0]) : null;
}

export async function insertItem(writer: DbTransaction, i: { queueKey: string; clockId: string; slaCode: string; subjectType: string; subjectId: string; subjectRef: string | null; subjectPractitionerId: string | null; labOrgId: string | null; state: QueueState; openedAt: string; dueAt: string; breachedAt: string | null; claimedPublicly: boolean; lastEventId: string }) {
  return guarded(writer, (s) => s<{ id: string }[]>`
    insert into ops.queue_items (queue_key, sla_clock_id, sla_definition_id, subject_type, subject_id, subject_ref, subject_practitioner_id, lab_org_id, state, opened_at, due_at, breached_at, claimed_publicly, last_event_id)
    values (${i.queueKey}, ${i.clockId}::uuid, ${i.slaCode}, ${i.subjectType}, ${i.subjectId}::uuid, ${i.subjectRef}, ${i.subjectPractitionerId}::uuid, ${i.labOrgId}::uuid, ${i.state}, ${i.openedAt}::timestamptz, ${i.dueAt}::timestamptz, ${i.breachedAt}::timestamptz, ${i.claimedPublicly}, ${i.lastEventId}::uuid)
    on conflict (sla_clock_id) do nothing returning id`);
}

export async function updateItem(writer: DbTransaction, clockId: string, set: { state: QueueState; paused: boolean; breachedAt?: string | null; dueAt?: string | null; claimedPublicly?: boolean; breachExplained?: boolean; lastEventId: string }) {
  return guarded(writer, (s) => s<{ id: string }[]>`
    update ops.queue_items set state = ${set.state}, paused = ${set.paused}, breached_at = coalesce(${set.breachedAt ?? null}::timestamptz, breached_at),
      due_at = coalesce(${set.dueAt ?? null}::timestamptz, due_at), claimed_publicly = claimed_publicly or ${set.claimedPublicly ?? false},
      breach_explained = breach_explained or ${set.breachExplained ?? false}, last_event_id = ${set.lastEventId}::uuid, updated_at = now()
     where sla_clock_id = ${clockId}::uuid returning id`);
}

export async function deleteOldDone(writer: DbTransaction): Promise<number> {
  const rows = await sql(writer)<{ id: string }[]>`delete from ops.queue_items where state = 'done' and updated_at < now() - interval '30 days' returning id`;
  return rows.length;
}

// ---- Decision samples -----------------------------------------------------------------------------------------

export async function insertSample(writer: DbTransaction, s0: { scope: Record<string, unknown>; seed: number; size: number; drawnBy: string; decisionRecordIds: readonly string[] }) {
  return guarded(writer, async (s) => {
    const rows = await s<{ id: string }[]>`insert into ops.decision_samples (scope, seed, size, drawn_by) values (${s.json(s0.scope as never)}, ${s0.seed}, ${s0.size}, ${s0.drawnBy}::uuid) returning id`;
    const id = rows[0]?.id as string;
    for (const dr of s0.decisionRecordIds) await s`insert into ops.decision_sample_items (sample_id, decision_record_id) values (${id}::uuid, ${dr}::uuid) on conflict do nothing`;
    return id;
  });
}

export async function openSamples(tx: DbTransaction): Promise<{ sampleId: string; drawnAt: string; items: { itemId: string; decisionRecordId: string; verdict: string | null }[] }[]> {
  const rows = await sql(tx)<{ sample_id: string; recorded_at: Date; item_id: string; decision_record_id: string; verdict: string | null }[]>`
    select s.id as sample_id, s.recorded_at, i.id as item_id, i.decision_record_id, i.verdict
      from ops.decision_samples s join ops.decision_sample_items i on i.sample_id = s.id
     where s.recorded_at > now() - interval '14 days' order by s.recorded_at desc, i.id`;
  const out = new Map<string, { sampleId: string; drawnAt: string; items: { itemId: string; decisionRecordId: string; verdict: string | null }[] }>();
  for (const r of rows) {
    const s = out.get(r.sample_id) ?? { sampleId: r.sample_id, drawnAt: atReq(r.recorded_at), items: [] };
    s.items.push({ itemId: r.item_id, decisionRecordId: r.decision_record_id, verdict: r.verdict });
    out.set(r.sample_id, s);
  }
  return [...out.values()];
}

export async function sampleItem(tx: DbTransaction, itemId: string): Promise<{ id: string; decisionRecordId: string; verdict: string | null } | null> {
  const rows = await sql(tx)<{ id: string; decision_record_id: string; verdict: string | null }[]>`select id, decision_record_id, verdict from ops.decision_sample_items where id = ${itemId}`;
  return rows[0] ? { id: rows[0].id, decisionRecordId: rows[0].decision_record_id, verdict: rows[0].verdict } : null;
}

export async function reviewSampleItem(writer: DbTransaction, itemId: string, reviewerId: string, verdict: string, noteSha: string | null) {
  return guarded(writer, (s) => s<{ id: string }[]>`
    update ops.decision_sample_items set reviewer_id = ${reviewerId}::uuid, verdict = ${verdict}, note_sha256 = ${noteSha}, reviewed_at = now()
     where id = ${itemId}::uuid and verdict is null returning id`);
}

// ---- Moderation (v2) --------------------------------------------------------------------------------------------

export async function moderationReport(tx: DbTransaction, id: string): Promise<{ id: string; status: string; ruleCited: string } | null> {
  const rows = await sql(tx)<{ id: string; status: string; rule_cited: string }[]>`select id, status, rule_cited from ops.moderation_reports where id = ${id}`;
  return rows[0] ? { id: rows[0].id, status: rows[0].status, ruleCited: rows[0].rule_cited } : null;
}

export async function decideModeration(writer: DbTransaction, d: { reportId: string; action: string; rule: string | null; publicSummaryKey: string; decidedBy: string; drId: string }) {
  return guarded(writer, async (s) => {
    const u = await s<{ id: string }[]>`update ops.moderation_reports set status = 'decided' where id = ${d.reportId}::uuid and status = 'open' returning id`;
    if (u.length === 0) return null;
    const rows = await s<{ id: string }[]>`
      insert into ops.moderation_actions (report_id, action, rule, public_summary_key, decided_by, dr_id, published_at)
      values (${d.reportId}::uuid, ${d.action}, ${d.rule}, ${d.publicSummaryKey}, ${d.decidedBy}::uuid, ${d.drId}::uuid, now()) returning id`;
    return rows[0]?.id ?? null;
  });
}

export async function moderationLog(tx: DbTransaction): Promise<{ id: string; action: string; rule: string | null; publicSummaryKey: string; publishedAt: string }[]> {
  const rows = await sql(tx)<{ id: string; action: string; rule: string | null; public_summary_key: string; published_at: Date }[]>`
    select id, action, rule, public_summary_key, published_at from ops.moderation_actions where published_at is not null order by published_at desc limit 200`;
  return rows.map((r) => ({ id: r.id, action: r.action, rule: r.rule, publicSummaryKey: r.public_summary_key, publishedAt: atReq(r.published_at) }));
}

export async function moderationQueue(tx: DbTransaction): Promise<{ id: string; floorPostId: string; ruleCited: string; status: string; openedAt: string }[]> {
  const rows = await sql(tx)<{ id: string; floor_post_id: string; rule_cited: string; status: string; created_at: Date }[]>`
    select id, floor_post_id, rule_cited, status, created_at from ops.moderation_reports where status = 'open' order by created_at limit 200`;
  return rows.map((r) => ({ id: r.id, floorPostId: r.floor_post_id, ruleCited: r.rule_cited, status: r.status, openedAt: atReq(r.created_at) }));
}
