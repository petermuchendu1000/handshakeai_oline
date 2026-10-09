/**
 * work.SaveDraftAnswer and work.SyncDraft (15 §4.2, §4.3; W-01–W-04, E-12, S-09). Per-answer autosave with a
 * single-writer lease, optimistic concurrency per answer and idempotent client operations, without an op log: each
 * answer row keeps its `last_client_op_id`. Drafts are validated leniently (shape and size); completeness and
 * Standard rules are the submit's. A conflict is reported with the server value, never a silent overwrite (I16).
 */
import { defineCommand, fail, instantSchema, ok, type CommandContext, type DbTransaction, type Result } from '@pantheons/kernel';
import { z } from 'zod';
import { pluginByKey } from '../domain/brief-types/registry';
import { WORK_ERRORS } from '../domain/errors';
import { slideReservation } from '../domain/reservation';
import { bumpDraftRev, casAnswer, draftAnswer, findBrief, findDraft, slideBriefReservation } from '../infra/briefs';
import { findConfig } from '../infra/catalogue';
import { readNumbers } from '../infra/parameters';
import type { BriefRow } from '../infra/rows';
import { openSessionOf, findSession } from '../infra/sessions';
import { clientEventSchema, recordClientEvent } from './work-log';
import { failNotFound, isPractitioner, jsonBytes, practitionerIdOf } from './_shared';

const opSchema = z.object({
  opId: z.uuid(),
  questionKey: z.string().regex(/^[a-z0-9_.-]{1,64}$/),
  baseRev: z.number().int().nonnegative(),
  value: z.unknown(),
  clientSavedAt: instantSchema.nullable().default(null),
  /** Audit only: the practitioner chose their device's value in the conflict UI (§4.3 step 3). */
  resolution: z.enum(['keep_local']).optional(),
});
type Op = z.infer<typeof opSchema>;

export type OpResult =
  | { status: 'applied' | 'duplicate' | 'superseded'; rev: number; draftRev: number; savedAt: string }
  | { status: 'conflict'; serverValue: unknown; serverRev: number; serverWriter: 'this_tab' | 'other_tab'; serverSavedAt: string }
  | { status: 'invalid'; code: string; issues?: unknown };

/** Saves one answer on a locked, in-progress brief whose lease the tab holds. */
async function saveOne(ctx: CommandContext, w: DbTransaction, brief: BriefRow, draftId: string, tabId: string, op: Op, maxBytes: number, windowMinutes: number): Promise<OpResult> {
  const config = await findConfig(w, brief.briefConfigVersionId);
  const plugin = config ? pluginByKey(config.validatorKey) : null;
  if (!config || !plugin) return { status: 'invalid', code: WORK_ERRORS.rendererUnresolved.code };
  const parsedConfig = plugin.configSchema.safeParse(config.config);
  if (!parsedConfig.success) return { status: 'invalid', code: WORK_ERRORS.configInvalid.code };
  const schema = plugin.partialAnswerSchema(parsedConfig.data, op.questionKey);
  if (!schema) return { status: 'invalid', code: WORK_ERRORS.answerInvalid.code, issues: [{ path: 'questionKey', code: 'unknown_question' }] };
  if (jsonBytes(op.value) > maxBytes) return { status: 'invalid', code: WORK_ERRORS.answerTooLarge.code };
  const valid = schema.safeParse(op.value);
  if (!valid.success) return { status: 'invalid', code: WORK_ERRORS.answerInvalid.code, issues: valid.error.issues.map((i) => ({ path: i.path.join('.'), code: i.code })) };

  const current = await draftAnswer(w, brief.id, op.questionKey, true);
  if (current && current.lastClientOpId === op.opId) {
    return { status: 'duplicate', rev: current.rev, draftRev: (await findDraft(w, brief.id))?.draftRev ?? 0, savedAt: current.savedAt };
  }
  // An older op from the same tab arriving after a newer one (a retry): acknowledged, not a conflict (§4.2 rule 3).
  if (current && current.rev > op.baseRev && current.lastWriterTabId === tabId && op.resolution === undefined) {
    return { status: 'superseded', rev: current.rev, draftRev: (await findDraft(w, brief.id))?.draftRev ?? 0, savedAt: current.savedAt };
  }
  const saved = await casAnswer(w, { draftId, briefId: brief.id, questionKey: op.questionKey, baseRev: op.baseRev, value: valid.data, schemaVersion: plugin.major, opId: op.opId, tabId, clientSavedAt: op.clientSavedAt, now: ctx.now });
  if (!saved) {
    const server = await draftAnswer(w, brief.id, op.questionKey);
    return {
      status: 'conflict',
      serverValue: server?.value ?? null,
      serverRev: server?.rev ?? 0,
      serverWriter: server?.lastWriterTabId === tabId ? 'this_tab' : 'other_tab',
      serverSavedAt: server?.savedAt ?? ctx.now,
    };
  }
  const draftRev = await bumpDraftRev(w, brief.id, tabId, ctx.now);
  await slideBriefReservation(w, brief.id, ctx.now, slideReservation(ctx.now, windowMinutes));
  return { status: 'applied', rev: saved.rev, draftRev, savedAt: saved.savedAt };
}

async function lockedOwnBrief(ctx: CommandContext, w: DbTransaction, briefId: string, tabId: string): Promise<Result<{ brief: BriefRow; draftId: string }>> {
  const visible = await findBrief(ctx.tx, briefId);
  if (!visible || visible.practitionerId !== practitionerIdOf(ctx)) return failNotFound();
  const brief = await findBrief(w, briefId, true);
  if (!brief) return failNotFound();
  if (brief.status !== 'in_progress') return fail({ ...WORK_ERRORS.briefNotOpen, details: { status: brief.status } });
  const draft = await findDraft(w, briefId, true);
  if (!draft || draft.leaseTabId !== tabId) return fail(WORK_ERRORS.leaseLost);
  return ok({ brief, draftId: draft.id });
}

export const SaveDraftAnswer = defineCommand({
  name: 'work.SaveDraftAnswer',
  input: opSchema.extend({ briefId: z.uuid(), tabId: z.uuid() }),
  output: z.object({ status: z.enum(['applied', 'duplicate', 'superseded']), rev: z.number().int(), draftRev: z.number().int(), savedAt: z.string() }),
  consequential: false,
  errors: [WORK_ERRORS.draftConflict.code, WORK_ERRORS.leaseLost.code, WORK_ERRORS.answerInvalid.code, WORK_ERRORS.answerTooLarge.code, WORK_ERRORS.briefNotOpen.code],
  authorize: isPractitioner,
  handler: async (ctx, input) => {
    const p = await readNumbers(ctx, ['work.max_answer_bytes', 'work.reservation_window_minutes']);
    if (!p.ok) return p;
    return ctx.asWriter('work', async (w) => {
      const own = await lockedOwnBrief(ctx, w, input.briefId, input.tabId);
      if (!own.ok) return own;
      const r = await saveOne(ctx, w, own.value.brief, own.value.draftId, input.tabId, input, p.value['work.max_answer_bytes'], p.value['work.reservation_window_minutes']);
      if (r.status === 'conflict') {
        return fail({ ...WORK_ERRORS.draftConflict, details: { server_value: r.serverValue as never, server_rev: r.serverRev, server_writer: r.serverWriter, server_saved_at: r.serverSavedAt } });
      }
      if (r.status === 'invalid') {
        const base = r.code === WORK_ERRORS.answerTooLarge.code ? WORK_ERRORS.answerTooLarge : WORK_ERRORS.answerInvalid;
        return fail({ ...base, details: { issues: (r.issues ?? []) as never } });
      }
      return ok(r);
    });
  },
});

/**
 * Offline flush (§4.3 step 2): Work log events first, so the server closes the counting interval at the offline
 * instant, then the coalesced answer ops. Each entry gets its own result; one conflict does not block the rest.
 */
export const SyncDraft = defineCommand({
  name: 'work.SyncDraft',
  input: z
    .object({ briefId: z.uuid(), tabId: z.uuid(), sessionId: z.uuid().nullable().default(null), ops: z.array(opSchema).max(200).default([]), events: z.array(clientEventSchema).max(200).default([]) })
    .refine((v) => v.ops.length + v.events.length <= 200, { message: 'at most 200 entries' }),
  output: z.object({
    results: z.array(z.object({ opId: z.uuid(), status: z.enum(['applied', 'duplicate', 'superseded', 'conflict', 'invalid']), detail: z.record(z.string(), z.unknown()) })),
    events: z.array(z.object({ clientEventId: z.uuid(), status: z.enum(['applied', 'duplicate', 'refused']), code: z.string().nullable() })),
  }),
  consequential: false,
  errors: [WORK_ERRORS.leaseLost.code, WORK_ERRORS.briefNotOpen.code],
  authorize: isPractitioner,
  handler: async (ctx, input) => {
    const p = await readNumbers(ctx, ['work.max_answer_bytes', 'work.reservation_window_minutes']);
    if (!p.ok) return p;
    return ctx.asWriter('work', async (w) => {
      const events: { clientEventId: string; status: 'applied' | 'duplicate' | 'refused'; code: string | null }[] = [];
      let session = input.sessionId ? await findSession(w, input.sessionId, true) : await openSessionOf(w, 'brief', input.briefId, true);
      for (const e of input.events) {
        if (!session || session.practitionerId !== practitionerIdOf(ctx) || session.briefId !== input.briefId) {
          events.push({ clientEventId: e.clientEventId, status: 'refused', code: WORK_ERRORS.sessionClosed.code });
          continue;
        }
        const r = await recordClientEvent(ctx, w, session, input.tabId, e, true);
        if (!r.ok) events.push({ clientEventId: e.clientEventId, status: 'refused', code: r.error.code });
        else {
          session = r.value.session;
          events.push({ clientEventId: e.clientEventId, status: r.value.outcome === 'duplicate' ? 'duplicate' : 'applied', code: null });
        }
      }
      const results: { opId: string; status: OpResult['status']; detail: Record<string, unknown> }[] = [];
      if (input.ops.length > 0) {
        const own = await lockedOwnBrief(ctx, w, input.briefId, input.tabId);
        if (!own.ok) return own;
        for (const op of input.ops) {
          const r = await saveOne(ctx, w, own.value.brief, own.value.draftId, input.tabId, op, p.value['work.max_answer_bytes'], p.value['work.reservation_window_minutes']);
          const { status, ...detail } = r;
          results.push({ opId: op.opId, status, detail });
        }
      }
      return ok({ results, events });
    });
  },
});
