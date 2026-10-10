/**
 * Press desk and Open Door (23 §3.10, §5.1; C21; invariant CNT-11).
 *
 * Open Door forwards the request summary to practitioners who hold an active `open_door_press` consent in the
 * field; **they** decide whether to contact the journalist. We never attend, never review quotes and never record
 * who replied — the data model has no reply column, and `ForwardOpenDoorRequest` records only how many people the
 * summary went to.
 */
import { defineCommand, newRefCode, ok, webCryptoRandom } from '@pantheons/kernel';
import { ContentOpenDoorForwarded, ContentPressRequestSubmitted } from '@pantheons/contracts/content';
import { z } from 'zod';
import { listActiveConsentsOfType } from '../infra/consents-repo';
import { findPressRequest, insertPressRequest, listUnacknowledgedPress, setPressStatus } from '../infra/diligence-repo';
import { staffMemberForUser } from '../infra/staff';
import { addBusinessDays } from './diligence';
import { CONTENT_ERRORS, fail, isStaffWith, param, typed } from './_support';

const civilDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const SubmitPressRequest = defineCommand({
  name: 'content.SubmitPressRequest',
  input: z.object({
    requestKind: z.enum(['press_desk', 'open_door']),
    name: z.string().trim().min(1).max(200),
    outlet: z.string().trim().min(1).max(200),
    beat: z.string().trim().max(200).nullable().default(null),
    email: z.string().trim().min(3).max(320),
    topic: z.string().trim().min(1).max(2000),
    fieldId: z.uuid().nullable().default(null),
    deadlineOn: civilDate.nullable().default(null),
    botCheckPassed: z.boolean().default(false),
  }),
  output: z.object({ pressRequestId: z.uuid(), ref: z.string(), ackDueAt: z.iso.datetime({ offset: true }) }),
  consequential: false,
  errors: ['CONTENT.BOT_CHECK_FAILED', 'CONTENT.RATE_LIMITED'],
  authorize: () => true,
  handler: async (ctx, input) => {
    if (!input.botCheckPassed) return fail(CONTENT_ERRORS.botCheckFailed);
    const ackDays = await param(ctx, 'content.press_ack_business_days');
    if (!ackDays.ok) return ackDays;
    const ackDueAt = addBusinessDays(ctx.now, ackDays.value);
    const ref = newRefCode('OD', webCryptoRandom);
    return ctx.asWriter('content', async (w) => {
      const pressRequestId = await insertPressRequest(w, { ...input, ref, ackDueAt });
      await ctx.recordAudit({
        action: 'create', objectType: 'press_request', objectId: pressRequestId,
        actorKind: ctx.actor.kind, actorUserId: ctx.actor.userId,
        details: { ref, request_kind: input.requestKind },
      });
      const emitted = await ctx.emit(
        ContentPressRequestSubmitted,
        {
          press_request_id: typed.pressRequest(pressRequestId),
          request_kind: input.requestKind,
          ...(input.fieldId ? { field_id: typed.field(input.fieldId) } : {}),
          ...(input.deadlineOn ? { deadline_on: input.deadlineOn } : {}),
        },
        { aggregateId: pressRequestId },
      );
      if (!emitted.ok) return emitted;
      return ok({ pressRequestId, ref, ackDueAt });
    });
  },
});

export const AcknowledgePressRequest = defineCommand({
  name: 'content.AcknowledgePressRequest',
  input: z.object({ pressRequestId: z.uuid() }),
  output: z.object({ pressRequestId: z.uuid(), status: z.enum(['acknowledged', 'matching']) }),
  consequential: false,
  errors: ['CONTENT.NOT_FOUND', 'CONTENT.CONFLICT', 'CONTENT.FORBIDDEN'],
  authorize: (actor) => isStaffWith(actor, ['comms_editor', 'content_designer']),
  handler: async (ctx, input) => {
    const request = await findPressRequest(ctx.tx, input.pressRequestId);
    if (!request) return fail(CONTENT_ERRORS.notFound);
    if (request.status !== 'submitted') return fail(CONTENT_ERRORS.conflict);
    const assignedStaffId = await staffMemberForUser(ctx.tx, ctx.actor.userId as string);
    if (assignedStaffId === null) return fail(CONTENT_ERRORS.forbidden);
    return ctx.asWriter('content', async (w) => {
      if (!(await setPressStatus(w, request.id, { status: 'acknowledged', from: ['submitted'], assignedStaffId }))) {
        return fail(CONTENT_ERRORS.conflict);
      }
      // An Open Door request moves straight on to matching (§3.10).
      const status = request.requestKind === 'open_door' ? 'matching' as const : 'acknowledged' as const;
      if (status === 'matching') await setPressStatus(w, request.id, { status: 'matching', from: ['acknowledged'] });
      await ctx.recordAudit({ action: 'edit', objectType: 'press_request', objectId: request.id, details: { status, ref: request.ref } });
      return ok({ pressRequestId: request.id, status });
    });
  },
});

export const ForwardOpenDoorRequest = defineCommand({
  name: 'content.ForwardOpenDoorRequest',
  input: z.object({ pressRequestId: z.uuid() }),
  output: z.object({ pressRequestId: z.uuid(), forwardedCount: z.number().int().nonnegative() }),
  consequential: false,
  errors: ['CONTENT.NO_OPTED_IN_PRACTITIONER', 'CONTENT.NOT_FOUND', 'CONTENT.CONFLICT'],
  authorize: (actor) => isStaffWith(actor, ['comms_editor', 'content_designer']),
  handler: async (ctx, input) => {
    const request = await findPressRequest(ctx.tx, input.pressRequestId);
    if (!request) return fail(CONTENT_ERRORS.notFound);
    if (request.status !== 'matching' || request.requestKind !== 'open_door') return fail(CONTENT_ERRORS.conflict);
    // C21: the opt-in is checked at forward time, so an opted-out practitioner is never forwarded (Q-CNT-13).
    const consents = await listActiveConsentsOfType(ctx.tx, 'open_door_press', request.fieldId);
    const practitionerIds = [...new Set(consents.map((c) => c.practitionerId).filter((id): id is string => id !== null))];
    if (practitionerIds.length === 0) return fail(CONTENT_ERRORS.noOptedInPractitioner);
    return ctx.asWriter('content', async (w) => {
      if (!(await setPressStatus(w, request.id, { status: 'forwarded', from: ['matching'], forwardedCount: practitionerIds.length }))) {
        return fail(CONTENT_ERRORS.conflict);
      }
      await ctx.recordAudit({ action: 'edit', objectType: 'press_request', objectId: request.id, details: { status: 'forwarded', forwarded_count: practitionerIds.length } });
      const emitted = await ctx.emit(
        ContentOpenDoorForwarded,
        { press_request_id: typed.pressRequest(request.id), practitioner_ids: practitionerIds.map((id) => typed.practitioner(id)) },
        { aggregateId: request.id },
      );
      if (!emitted.ok) return emitted;
      return ok({ pressRequestId: request.id, forwardedCount: practitionerIds.length });
    });
  },
});

export const ClosePressRequest = defineCommand({
  name: 'content.ClosePressRequest',
  input: z.object({ pressRequestId: z.uuid(), note: z.string().trim().max(500).nullable().default(null) }),
  output: z.object({ pressRequestId: z.uuid() }),
  consequential: false,
  errors: ['CONTENT.NOT_FOUND', 'CONTENT.CONFLICT'],
  authorize: (actor) => isStaffWith(actor, ['comms_editor', 'content_designer']),
  handler: async (ctx, input) => {
    const request = await findPressRequest(ctx.tx, input.pressRequestId);
    if (!request) return fail(CONTENT_ERRORS.notFound);
    return ctx.asWriter('content', async (w) => {
      if (!(await setPressStatus(w, request.id, { status: 'closed', from: ['acknowledged', 'matching', 'forwarded'] }))) {
        return fail(CONTENT_ERRORS.conflict);
      }
      await ctx.recordAudit({ action: 'edit', objectType: 'press_request', objectId: request.id, details: { status: 'closed' } });
      return ok({ pressRequestId: request.id });
    });
  },
});

export const DeclinePressRequest = defineCommand({
  name: 'content.DeclinePressRequest',
  // C21: a fixed list; never "unfavourable outlet".
  input: z.object({ pressRequestId: z.uuid(), reason: z.enum(['out_of_scope', 'duplicate', 'spam']) }),
  output: z.object({ pressRequestId: z.uuid() }),
  consequential: false,
  errors: ['CONTENT.NOT_FOUND', 'CONTENT.CONFLICT'],
  authorize: (actor) => isStaffWith(actor, ['comms_editor', 'content_designer']),
  handler: async (ctx, input) => {
    const request = await findPressRequest(ctx.tx, input.pressRequestId);
    if (!request) return fail(CONTENT_ERRORS.notFound);
    return ctx.asWriter('content', async (w) => {
      if (!(await setPressStatus(w, request.id, { status: 'declined', from: ['submitted', 'acknowledged'], declineReason: input.reason }))) {
        return fail(CONTENT_ERRORS.conflict);
      }
      await ctx.recordAudit({ action: 'edit', objectType: 'press_request', objectId: request.id, details: { status: 'declined', reason: input.reason } });
      return ok({ pressRequestId: request.id });
    });
  },
});

/** `content.press_ack_watch` (§7, hourly): unacknowledged past `ack_due_at` → the A-01 tile. */
export const WatchPressAcknowledgements = defineCommand({
  name: 'content.WatchPressAcknowledgements',
  input: z.object({ batchSize: z.number().int().min(1).max(500).default(100) }),
  output: z.object({ overdue: z.number().int().nonnegative() }),
  consequential: false,
  errors: [],
  authorize: (actor) => actor.kind === 'system' && actor.job === 'content.press_ack_watch',
  handler: async (ctx, input) => {
    const overdue = await listUnacknowledgedPress(ctx.tx, ctx.now, input.batchSize);
    for (const request of overdue) {
      await ctx.recordAudit({ action: 'view', objectType: 'press_request', objectId: request.id, details: { overdue: true, ack_due_at: request.ackDueAt, ref: request.ref } });
    }
    return ok({ overdue: overdue.length });
  },
});
