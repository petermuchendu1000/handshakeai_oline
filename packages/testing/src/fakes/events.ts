import {
  ok,
  prepareEvent,
  type ActorContext,
  type AnyEventDescriptor,
  type Clock,
  type EmitFn,
  type EventBus,
  type IdGenerator,
  type OutboxWriter,
  type OutgoingEvent,
  type QueueName,
  type Result,
  type SchemaName,
} from '@pantheons/kernel';

export interface RecordedEvent extends OutgoingEvent {
  readonly aggregateSeq: number;
  readonly isUrgent: boolean;
}

/** In-memory outbox: allocates `aggregate.seq` per aggregate like `platform.append_outbox()` (26 §4.1 step 1). */
export class InMemoryOutbox implements OutboxWriter {
  readonly events: RecordedEvent[] = [];
  readonly #seq = new Map<string, number>();

  async append(event: OutgoingEvent, options: { isUrgent: boolean }): Promise<Result<{ id: string; aggregateSeq: number }>> {
    const key = `${event.aggregate.type}:${event.aggregate.id}`;
    const seq = (this.#seq.get(key) ?? 0) + 1;
    this.#seq.set(key, seq);
    this.events.push({ ...event, aggregateSeq: seq, isUrgent: options.isUrgent });
    return ok({ id: event.id, aggregateSeq: seq });
  }

  ofType(type: string): RecordedEvent[] {
    return this.events.filter((e) => e.type === type);
  }
}

/** Builds `ctx.emit` over an outbox: validates with the descriptor, fences the producer, appends. */
export function emitTo(outbox: OutboxWriter, options: { module: SchemaName; actor: ActorContext; clock: Clock; ids: IdGenerator; release?: string }): EmitFn {
  return async <D extends AnyEventDescriptor>(descriptor: D, payload: unknown, meta: Parameters<EmitFn>[2]) => {
    const prepared = prepareEvent(descriptor, payload, meta, {
      emittingModule: options.module,
      actor: options.actor,
      eventId: options.ids.newId(),
      occurredAt: options.clock.now(),
      release: options.release ?? 'test',
    });
    if (!prepared.ok) return prepared;
    const appended = await outbox.append(prepared.value, { isUrgent: descriptor.isUrgent });
    if (!appended.ok) return appended;
    return ok({ id: appended.value.id, type: descriptor.type, version: descriptor.version, aggregateSeq: appended.value.aggregateSeq });
  };
}

/** In-memory queues: records what the relay sends (event IDs only, ADR-0020). */
export class InMemoryEventBus implements EventBus {
  readonly sent: { queue: QueueName; ids: readonly string[]; delaySeconds?: number }[] = [];

  async sendIds(queue: QueueName, ids: readonly string[], options?: { delaySeconds?: number }): Promise<void> {
    this.sent.push({ queue, ids: [...ids], ...(options?.delaySeconds !== undefined ? { delaySeconds: options.delaySeconds } : {}) });
  }

  idsOn(queue: QueueName): string[] {
    return this.sent.filter((s) => s.queue === queue).flatMap((s) => s.ids);
  }
}
