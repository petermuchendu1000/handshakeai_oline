/**
 * The A-01 queue projection, QA-of-ops decision samples and (v2) Open Floor moderation (25 §2.2.28–§2.2.31, §3.12,
 * §3.14, §4.11). The projection never assigns work (AP9); it is fed only by 26's own clock events and rebuilt nightly
 * from 26's `ListAtRiskClocks` (35 R-035).
 */
import { OpsModerationActionPublished } from '@pantheons/contracts/ops';
import { defineCommand, ok, toUuid, type CommandContext, type Result } from '@pantheons/kernel';
import { z } from 'zod';
import { applyClockEvent, type ClockEventKind } from '../domain/queue';
import { drawSample } from '../domain/sampling';
import { numberConfig, putText, staffCan } from '../infra/db';
import * as queue from '../infra/queue-repo';
import * as register from '../infra/register-repo';
import { callUpstream, GetDecisionRecord, ListAtRiskClocks, ListRecentDecisions } from '../infra/upstream';
import { audit, errorsOf, isStaffWith, isSystemFor, LEAD_ROLES, ofail } from './support';

const uuid = z.uuid();

export const clockEventInput = z.object({
  eventId: uuid,
  kind: z.enum(['started', 'at_risk', 'breached', 'paused', 'resumed', 'stopped', 'breach_explained']),
  clockId: uuid,
  clockCode: z.string().regex(/^SLA-[A-Z0-9-]+$/),
  subjectType: z.string().default('subject'),
  subjectId: uuid.optional(),
  subjectRef: z.string().max(40).optional(),
  subjectPractitionerId: uuid.optional(),
  labOrgId: uuid.optional(),
  dueAt: z.iso.datetime({ offset: true }).optional(),
  occurredAt: z.iso.datetime({ offset: true }),
  breachedAt: z.iso.datetime({ offset: true }).optional(),
  commitmentIds: z.array(z.string()).default([]),
});

async function claimedPublicly(ctx: CommandContext, codes: readonly string[]): Promise<boolean> {
  if (codes.length === 0) return false;
  const all = await register.listCommitments(ctx.tx);
  return all.some((c) => codes.includes(c.code) && c.claimability === 'claimed');
}

export async function applyClock(ctx: CommandContext, input: z.output<typeof clockEventInput>): Promise<Result<{ applied: string }>> {
  const defs = await queue.definitions(ctx.tx);
  const def = defs.find((d) => d.slaDefinitionIds.includes(input.clockCode));
  if (!def) return ok({ applied: 'no_queue' });
  const row = await queue.itemByClock(ctx.tx, input.clockId);
  if (input.kind === 'breach_explained') {
    if (!row) return ok({ applied: 'no_row' });
    return ctx.asWriter('ops', async (w) => {
      const u = await queue.updateItem(w, input.clockId, { state: row.state, paused: row.paused, breachExplained: true, lastEventId: row.lastEventId > input.eventId ? row.lastEventId : input.eventId });
      return u.ok ? ok({ applied: 'explained' }) : u;
    });
  }
  const decision = applyClockEvent(row ? { state: row.state, paused: row.paused, lastEventId: row.lastEventId } : null, input.kind as ClockEventKind, input.eventId);
  if (decision.kind === 'ignore') return ok({ applied: `ignored_${decision.why}` });
  const claimed = input.kind === 'breached' || input.kind === 'at_risk' ? await claimedPublicly(ctx, input.commitmentIds) : false;
  return ctx.asWriter('ops', async (w) => {
    if (decision.kind === 'insert') {
      if (!input.subjectId || !input.dueAt) return ok({ applied: 'ignored_incomplete' });
      const r = await queue.insertItem(w, {
        queueKey: def.queueKey, clockId: input.clockId, slaCode: input.clockCode, subjectType: input.subjectType, subjectId: input.subjectId, subjectRef: input.subjectRef ?? null,
        subjectPractitionerId: input.subjectPractitionerId ?? null, labOrgId: input.labOrgId ?? null, state: decision.state, openedAt: input.occurredAt, dueAt: input.dueAt,
        breachedAt: decision.state === 'breached' ? (input.breachedAt ?? input.occurredAt) : null, claimedPublicly: claimed, lastEventId: input.eventId,
      });
      return r.ok ? ok({ applied: 'inserted' }) : r;
    }
    const u = await queue.updateItem(w, input.clockId, { state: decision.state, paused: decision.paused, breachedAt: decision.breached ? (input.breachedAt ?? input.occurredAt) : null, dueAt: input.dueAt ?? null, claimedPublicly: claimed, lastEventId: input.eventId });
    return u.ok ? ok({ applied: decision.state }) : u;
  });
}

export const ApplyClockEventToQueue = defineCommand({
  name: 'ops.ApplyClockEventToQueue',
  consequential: false,
  input: clockEventInput,
  output: z.object({ applied: z.string() }),
  authorize: (actor) => isSystemFor(actor, ['ops.on_sla_clock_event', 'ops.on_break_glass']),
  handler: async (ctx, input) => applyClock(ctx, input),
});

/** Nightly rebuild from 26 `ListAtRiskClocks`; on failure A-01 keeps the last good projection (25 §7). */
export const RebuildQueueItems = defineCommand({
  name: 'ops.RebuildQueueItems',
  consequential: false,
  input: z.object({}),
  output: z.object({ upserted: z.number().int(), deletedDone: z.number().int() }),
  errors: errorsOf('dependencyUnavailable'),
  authorize: (actor) => isSystemFor(actor, ['ops.rebuild_queue_items']),
  handler: async (ctx) => {
    // 26's input takes a row limit, not an open flag, and defaults to 50: the nightly rebuild asks for the maximum,
    // or the projection silently loses every clock past the fiftieth.
    const clocks = await callUpstream(ctx.query, ctx.tx, ListAtRiskClocks, { limit: 200 });
    if (!clocks.available) return ofail('dependencyUnavailable', { query: 'platform.ListAtRiskClocks' });
    let upserted = 0;
    for (const c of clocks.value) {
      // `at_risk` is not one of 26's clock statuses (`running`, `paused`, `breached`, `stopped`); it is `isAtRisk`.
      const kind: ClockEventKind = c.status === 'breached' ? 'breached' : c.status === 'stopped' ? 'stopped' : c.isAtRisk ? 'at_risk' : 'started';
      const r = await applyClock(ctx, { eventId: '00000000-0000-7000-8000-000000000000', kind, clockId: c.clockId, clockCode: c.clockCode, subjectType: c.subjectType, subjectId: c.subjectId, ...(c.subjectPractitionerId ? { subjectPractitionerId: c.subjectPractitionerId } : {}), ...(c.labOrgId ? { labOrgId: c.labOrgId } : {}), dueAt: c.dueAt, occurredAt: c.startedAt, ...(c.breachedAt ? { breachedAt: c.breachedAt } : {}), commitmentIds: c.commitmentIds });
      if (!r.ok) return r;
      if (r.value.applied === 'inserted') upserted += 1;
    }
    const deletedDone = await ctx.asWriter('ops', (w) => queue.deleteOldDone(w));
    return ok({ upserted, deletedDone });
  },
});

// ---- QA-of-ops samples ----------------------------------------------------------------------------------------

export const drawSampleInput = z.object({ size: z.number().int().min(1).max(100).optional(), sinceDays: z.number().int().min(1).max(90).default(7), seed: z.number().int().nonnegative().max(2_147_483_647).optional() });

export async function drawDecisionSample(ctx: CommandContext, input: z.output<typeof drawSampleInput>, drawnBy: string): Promise<Result<{ sampleId: string; drawn: number }>> {
  const size = input.size ?? (await numberConfig(ctx.tx, 'ops.decision_sample_size', ctx.now)) ?? 5;
  const recent = await callUpstream(ctx.query, ctx.tx, ListRecentDecisions, { sinceDays: input.sinceDays, limit: 100 });
  if (!recent.available) return ofail('dependencyUnavailable', { query: 'standing.ListRecentDecisions' });
  const seed = input.seed ?? (Date.parse(ctx.now) % 2_147_483_647);
  const refs = drawSample(recent.value.recent.map((r) => r.ref), size, seed);
  const ids: string[] = [];
  for (const ref of refs) {
    const dr = await callUpstream(ctx.query, ctx.tx, GetDecisionRecord, { decisionRecord: ref });
    if (!dr.available || dr.value === null) return ofail('dependencyUnavailable', { query: 'standing.GetDecisionRecord' });
    ids.push(toUuid(dr.value.decisionRecordId));
  }
  return ctx.asWriter('ops', async (w) => {
    const s = await queue.insertSample(w, { scope: { since_days: input.sinceDays, families: 'all' }, seed, size, drawnBy, decisionRecordIds: ids });
    if (!s.ok) return s;
    await audit(ctx, 'draw_sample', 'decision_sample', s.value, { size: ids.length, seed });
    return ok({ sampleId: s.value, drawn: ids.length });
  });
}

export const DrawDecisionSample = defineCommand({
  name: 'ops.DrawDecisionSample',
  consequential: false,
  input: drawSampleInput,
  output: z.object({ sampleId: uuid, drawn: z.number().int() }),
  errors: errorsOf('dependencyUnavailable'),
  authorize: (actor) => isStaffWith(actor, LEAD_ROLES),
  handler: async (ctx, input) => drawDecisionSample(ctx, input, ctx.actor.userId as string),
});

export const RecordSampleReview = defineCommand({
  name: 'ops.RecordSampleReview',
  consequential: false,
  input: z.object({ itemId: uuid, verdict: z.enum(['sound', 'concern', 'reversal_recommended']), note: z.string().trim().max(4000).optional() }),
  output: z.object({ itemId: uuid }),
  errors: errorsOf('actorExcluded', 'conflict', 'notFound'),
  authorize: (actor) => isStaffWith(actor, LEAD_ROLES),
  handler: async (ctx, input) => {
    const item = await queue.sampleItem(ctx.tx, input.itemId);
    if (!item) return ofail('notFound');
    if (item.verdict !== null) return ofail('conflict');
    return ctx.asWriter('ops', async (w) => {
      const sha = input.note ? await putText(w, input.note) : null;
      // The database refuses a reviewer who made or approved the DR (OPS.ACTOR_EXCLUDED, trigger decision_sample_items__set_once).
      const u = await queue.reviewSampleItem(w, item.id, ctx.actor.userId as string, input.verdict, sha);
      if (!u.ok) return u;
      if (u.value.length === 0) return ofail('conflict');
      // `reversal_recommended` reverses nothing by itself (25 §2.2.30); it is recorded for the owning module's lead.
      await audit(ctx, 'sample_review', 'decision_sample_item', item.id, { verdict: input.verdict, decision_record: item.decisionRecordId });
      return ok({ itemId: item.id });
    });
  },
});

// ---- Open Floor moderation (v2, C12) ----------------------------------------------------------------------------

export const DecideModerationReport = defineCommand({
  name: 'ops.DecideModerationReport',
  consequential: true,
  reasonFamily: 'MODERATE',
  commitments: ['C12'],
  input: z.object({
    reportId: uuid,
    action: z.enum(['keep', 'keep_and_respond', 'remove', 'redact']),
    rule: z.enum(['legal', 'safety', 'confidentiality', 'harassment']).optional(),
    publicSummaryKey: z.string().regex(/^[a-z0-9_.]+$/).max(200),
    reasoning: z.string().trim().min(40).max(4000),
    /** The moderator is mentioned in the reported post (conflict check, A-28). */
    moderatorMentioned: z.boolean().default(false),
  }),
  output: z.object({ actionId: uuid, decisionRecordId: z.string() }),
  errors: errorsOf('removalRequiresRule', 'actorExcluded', 'conflict', 'forbidden'),
  authorize: (actor) => actor.kind === 'staff' && actor.userId !== null,
  handler: async (ctx, input) => {
    if (!(await staffCan(ctx.tx, 'moderation:decide'))) return ofail('forbidden');
    if ((input.action === 'remove' || input.action === 'redact') && !input.rule) return ofail('removalRequiresRule');
    if (input.rule === 'legal' && !(ctx.actor.staffRoles ?? []).includes('legal_approver')) return ofail('forbidden', { reason: 'legal removals are decided by Legal' });
    if (input.moderatorMentioned) return ofail('actorExcluded');
    const r = await queue.moderationReport(ctx.tx, input.reportId);
    if (!r) return ofail('notFound');
    if (r.status !== 'open') return ofail('conflict');
    return ctx.asWriter('ops', async (w) => {
      const dr = await ctx.recordDecision({ action: `MODERATE/${input.action}` as `MODERATE/${string}`, reasonCode: `MODERATE/${input.rule ?? 'kept'}`, reasoning: input.reasoning, subject: { type: 'moderation_report', id: r.id }, commitments: ['C12'] });
      if (!dr.ok) return dr;
      const d = await queue.decideModeration(w, { reportId: r.id, action: input.action, rule: input.rule ?? null, publicSummaryKey: input.publicSummaryKey, decidedBy: ctx.actor.userId as string, drId: toUuid(dr.value.decisionRecordId) });
      if (!d.ok) return d;
      if (d.value === null) return ofail('conflict');
      const e = await ctx.emit(OpsModerationActionPublished, { report_id: r.id, action: input.action, rule: input.rule ?? null }, { aggregateId: r.id });
      if (!e.ok) return e;
      return ok({ actionId: d.value, decisionRecordId: dr.value.decisionRecordId });
    });
  },
});
