/**
 * comms.Notify (22 §5.1): system only (`comms.notify_from_catalogue`). Idempotent per recipient, channel and dedupe
 * key (COM-6) on top of the consumer receipt.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { COMMS_ERRORS } from '../domain/errors';
import { isCommsSystem } from './authorize';
import { notifyCore } from './notify-core';

export const catalogueEventSchema = z.object({
  id: z.uuid(),
  type: z.string(),
  occurredAt: z.string(),
  aggregate: z.object({ type: z.string(), id: z.string() }),
  tenantId: z.string().nullable(),
  subjectPractitionerId: z.string().nullable(),
  decisionRecordId: z.string().nullable(),
  payload: z.record(z.string(), z.unknown()),
});

export const Notify = defineCommand({
  name: 'comms.Notify',
  input: z.object({ typeKey: z.string(), event: catalogueEventSchema }),
  output: z.object({ messages: z.number().int(), inApp: z.number().int(), queuedEmails: z.number().int(), suppressed: z.number().int(), skipped: z.string().nullable(), messageIds: z.array(z.uuid()) }),
  consequential: false,
  errors: [COMMS_ERRORS.templateMissing.code, COMMS_ERRORS.factsUnavailable.code, COMMS_ERRORS.recipientsUnavailable.code],
  authorize: (actor) => isCommsSystem(actor),
  handler: async (ctx, input) => {
    const r = await notifyCore(ctx, { typeKey: input.typeKey, event: input.event });
    return r.ok ? ok({ ...r.value, messageIds: [...r.value.messageIds] }) : r;
  },
});
