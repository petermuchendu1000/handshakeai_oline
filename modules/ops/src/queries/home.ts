/**
 * A-01 Ops home (25 §4.11, §5.2): tiles, queue table and right rail, all through queries (35 R-035). Queues are
 * shown by permission and items by client/field scope (RLS); a staff member with no queues (Legal) sees the tiles and
 * the register link only. The welfare queue also reads open welfare requests directly, so a request reaches the
 * Welfare lead at once even before 26's clock events are projected (C14: welfare bypasses every other queue).
 */
import { GetNextQueueItem, GetOpsHome, ListQueueItems, type QueueItemView } from '@pantheons/contracts/ops';
import { defineQuery, ok, type QueryContext } from '@pantheons/kernel';
import { practitionerPseudonym } from '../domain/pseudonym';
import { median, pickNext } from '../domain/queue';
import { sql, staffCan } from '../infra/db';
import * as queue from '../infra/queue-repo';
import * as register from '../infra/register-repo';
import { asUpstream, callUpstream, GetCommitmentHealthTiles, GetVettingQueueCounts, ListPayRuns, ListRecentDecisions } from '../infra/upstream';

const isStaff = (actor: QueryContext['actor']) => actor.kind === 'staff' && actor.userId !== null;

async function visibleDefinitions(ctx: QueryContext): Promise<queue.QueueDefinition[]> {
  const defs = await queue.definitions(ctx.tx);
  const out: queue.QueueDefinition[] = [];
  for (const d of defs) if (await staffCan(ctx.tx, d.permission)) out.push(d);
  return out;
}

function toView(i: queue.QueueItemRow, defs: readonly queue.QueueDefinition[], me: string | null): QueueItemView {
  const d = defs.find((x) => x.queueKey === i.queueKey);
  return {
    id: i.id, queueKey: i.queueKey, clockId: i.clockId, slaCode: i.slaCode, subjectType: i.subjectType, subjectId: i.subjectId, subjectRef: i.subjectRef,
    subjectPseudonym: i.subjectPractitionerId ? practitionerPseudonym(i.subjectPractitionerId) : null, state: i.state, openedAt: i.openedAt as never, dueAt: i.dueAt as never,
    paused: i.paused, assignedToMe: me !== null && i.assigneeId === me, unassigned: i.assigneeId === null, breachedAt: i.breachedAt as never, breachExplained: i.breachExplained,
    claimedPublicly: i.claimedPublicly, route: d?.assignRoute ?? null,
  };
}

export const getOpsHome = defineQuery(GetOpsHome, {
  authorize: isStaff,
  handler: async (ctx) => {
    const defs = await visibleDefinitions(ctx);
    const all = defs.length > 0 ? await queue.items(ctx.tx, { includeDone: true, limit: 2000 }) : [];
    const me = ctx.actor.userId;
    const endOfDay = `${ctx.now.slice(0, 10)}T23:59:59.999Z`;
    const weekAgo = new Date(Date.parse(ctx.now) - 7 * 86_400_000).toISOString();
    const queues = defs.map((d) => {
      const items = all.filter((i) => i.queueKey === d.queueKey);
      const open = items.filter((i) => i.state !== 'done');
      const done7 = items.filter((i) => i.state === 'done' && i.updatedAt >= weekAgo);
      return {
        queueKey: d.queueKey, labelKey: d.labelKey, pageId: d.pageId, route: d.assignRoute, open: open.length,
        mine: open.filter((i) => i.assigneeId === me).length, unassigned: open.filter((i) => i.assigneeId === null).length,
        dueToday: open.filter((i) => i.dueAt <= endOfDay).length, atRisk: open.filter((i) => i.state === 'at_risk').length, breached: open.filter((i) => i.state === 'breached').length,
        oldestOpenedAt: (open.map((i) => i.openedAt).sort()[0] ?? null) as never, medianDecisionSeconds7d: median(done7.map((i) => Math.round((Date.parse(i.updatedAt) - Date.parse(i.openedAt)) / 1000))),
        claimedPublicly: open.some((i) => i.claimedPublicly), lastDoneAt: (items.filter((i) => i.state === 'done').map((i) => i.updatedAt).sort().at(-1) ?? null) as never,
      };
    });
    queues.sort((a, b) => b.breached - a.breached || b.dueToday - a.dueToday);
    const openItems = all.filter((i) => i.state !== 'done');
    const next = pickNext(openItems);
    const [tiles, load, runs, recent] = await Promise.all([
      callUpstream(ctx.query, ctx.tx, GetCommitmentHealthTiles, {}),
      callUpstream(ctx.query, ctx.tx, GetVettingQueueCounts, {}),
      callUpstream(ctx.query, ctx.tx, ListPayRuns, {}),
      callUpstream(ctx.query, ctx.tx, ListRecentDecisions, { sinceDays: 7, limit: 20 }),
    ]);
    let welfareOpen: { open: number; oldestOpenedAt: string | null } | null = null;
    if (await staffCan(ctx.tx, 'welfare_individual:read')) {
      const w = await sql(ctx.tx)<{ n: number; oldest: Date | null }[]>`select count(*)::int as n, min(created_at) as oldest from ops.welfare_requests where status = 'open'`;
      welfareOpen = { open: w[0]?.n ?? 0, oldestOpenedAt: w[0]?.oldest ? w[0].oldest.toISOString() : null };
    }
    const isLead = (await sql(ctx.tx)<{ ok: boolean }[]>`select app.is_staff_lead() as ok`)[0]?.ok === true;
    const commitments = (await register.listCommitments(ctx.tx)).map((c) => ({ code: c.code, claimability: c.claimability }));
    return ok({
      asOf: ctx.now,
      tiles: asUpstream(
        tiles.available
          ? { available: true as const, value: tiles.value.map((t) => ({ metricKey: t.figure.key, name: t.figure.name, commitmentIds: t.commitmentIds, state: t.figure.state, value: t.figure.value ? (t.figure.value.dec ?? t.figure.value.int ?? null) : null, valueKind: t.figure.value?.kind ?? null, target: t.figure.target?.value ?? null, n: t.figure.n ?? null, asOf: t.figure.asOf ?? null, meetsTarget: t.meetsTarget })) }
          : { available: false as const, code: tiles.code },
        ctx.now,
      ),
      queues,
      breachesNeedingExplanation: openItems.filter((i) => i.state === 'breached' && !i.breachExplained).map((i) => toView(i, defs, me)),
      next: next ? toView(next, defs, me) : null,
      incomingLoad: asUpstream(load.available ? { available: true as const, value: load.value } : load, ctx.now),
      // A-01's upcoming irreversible events. 17's run summaries carry only `scheduledPayOn`, a civil date, so the
      // instant this strip needs is the cycle cutoff 17 publishes on the schedule — after it a run is prepared and
      // the money moves. [reported to 17: a run summary carries no instant.]
      upcoming: asUpstream(
        runs.available
          ? {
              available: true as const,
              value: runs.value.schedule.upcoming
                .filter((c) => c.status === 'open' && Date.parse(c.cutoffAt) >= Date.parse(ctx.now))
                .map((c) => ({ kind: 'pay_cycle_cutoff', at: c.cutoffAt, ref: null })),
            }
          : runs,
        ctx.now,
      ),
      recentDecisions: asUpstream(recent, ctx.now),
      welfareOpen,
      commitments,
      isLead,
      openSamples: isLead ? await queue.openSamples(ctx.tx) : [],
    } as never);
  },
});

export const listQueueItems = defineQuery(ListQueueItems, {
  authorize: isStaff,
  handler: async (ctx, input) => {
    const defs = await visibleDefinitions(ctx);
    if (!defs.some((d) => d.queueKey === input.queueKey)) return ok([]);
    const rows = await queue.items(ctx.tx, { queueKey: input.queueKey, limit: input.limit });
    return ok(rows.filter((i) => i.state !== 'done' && (input.state === 'all' || i.state === input.state)).map((i) => toView(i, defs, ctx.actor.userId)));
  },
});

export const getNextQueueItem = defineQuery(GetNextQueueItem, {
  authorize: isStaff,
  handler: async (ctx) => {
    const defs = await visibleDefinitions(ctx);
    if (defs.length === 0) return ok(null);
    const rows = await queue.items(ctx.tx, { limit: 2000 });
    const next = pickNext(rows.filter((i) => defs.some((d) => d.queueKey === i.queueKey)));
    return ok(next ? toView(next, defs, ctx.actor.userId) : null);
  },
});
