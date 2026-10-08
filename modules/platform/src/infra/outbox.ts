/**
 * AppendOutbox (26 §5.1, ADR-0020) and the `emit` function the composition root hands to every command
 * (00 §9). `ctx.emit(descriptor, payload, meta)` → producer fence (kernel) → `prepareEvent` validates the payload
 * against the contract's zod schema → `platform.append_outbox()` inserts the event and its pending row in the
 * command's own transaction, as the command's writer role. Roll the transaction back and neither exists.
 */
import { sqlOf } from '@pantheons/db';
import {
  fail,
  ok,
  prepareEvent,
  toUuid,
  type ActorContext,
  type AnyEventDescriptor,
  type Clock,
  type DbTransaction,
  type EmitFn,
  type IdGenerator,
  type OutboxWriter,
  type OutgoingEvent,
  type Result,
} from '@pantheons/kernel';

function uuidOrNull(value: string | null | undefined): string | null {
  return value === null || value === undefined ? null : toUuid(value);
}

/** The outbox as seen from one transaction (the writer role is whatever the transaction is in now). */
export class PgOutboxWriter implements OutboxWriter {
  constructor(private readonly tx: () => DbTransaction) {}

  async append(event: OutgoingEvent, options: { isUrgent: boolean }): Promise<Result<{ id: string; aggregateSeq: number }>> {
    const sql = sqlOf(this.tx());
    // The database stores UUIDs; envelopes may carry typed IDs (00 §3.2), converted losslessly here.
    const envelope = {
      ...event,
      aggregate: { type: event.aggregate.type, id: toUuid(event.aggregate.id) },
      actor: { ...event.actor, id: uuidOrNull(event.actor.id) },
      tenant_id: uuidOrNull(event.tenant_id),
      subject_practitioner_id: uuidOrNull(event.subject_practitioner_id),
      decision_record_id: uuidOrNull(event.decision_record_id),
      causation_id: uuidOrNull(event.causation_id),
    };
    const rows = await sql<{ id: string; aggregate_seq: bigint }[]>`
      select id, aggregate_seq from platform.append_outbox_envelope(${sql.json(envelope as never)}, ${options.isUrgent})`;
    const row = rows[0];
    if (!row) return fail({ code: 'PLATFORM.OUTBOX_APPEND_FAILED', category: 'internal', details: { type: event.type } });
    return ok({ id: row.id, aggregateSeq: Number(row.aggregate_seq) });
  }
}

export interface EmitOptions {
  readonly actor: ActorContext;
  readonly clock: Clock;
  readonly ids: IdGenerator;
  readonly release: string;
  readonly outbox: OutboxWriter;
}

/**
 * The `emit` of a CommandEnvironment. The kernel has already fenced the producer (descriptor.producer equals
 * the command's module), so the descriptor's producer is the emitting module here.
 */
export function createEmit(options: EmitOptions): EmitFn {
  return async <D extends AnyEventDescriptor>(descriptor: D, payload: unknown, meta: Parameters<EmitFn>[2]) => {
    const prepared = prepareEvent(descriptor, payload, meta, {
      emittingModule: descriptor.producer,
      actor: options.actor,
      eventId: options.ids.newId(),
      occurredAt: options.clock.now(),
      release: options.release,
    });
    if (!prepared.ok) return prepared;
    const appended = await options.outbox.append(prepared.value, { isUrgent: descriptor.isUrgent });
    if (!appended.ok) return appended;
    return ok({ id: appended.value.id, type: descriptor.type, version: descriptor.version, aggregateSeq: appended.value.aggregateSeq });
  };
}
