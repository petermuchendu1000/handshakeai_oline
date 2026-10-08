/**
 * DeliverEvent (26 §4.1 steps 4–7, ADR-0020 decision 3): load the event by id, then run every subscriber
 * registered for its type and version in its OWN transaction as actor `system` with `job = <consumer>`. The
 * consumer receipt is the first statement of that transaction, so "processed" means "effects committed" and a
 * second delivery is a no-op. A failed handler rolls back; the failure is recorded in a separate transaction.
 *
 * Not yet here (recorded in the reference-vertical report): the per-aggregate ordering guard (step 6) and
 * `MarkConsumerDead` (step 8); the queue's own retry and DLQ bound the attempts meanwhile.
 */
import { sqlOf } from '@pantheons/db';
import {
  err,
  instantFromEpochMs,
  kernelError,
  ok,
  type AnyEventDescriptor,
  type CommandEnvironment,
  type DbTransaction,
  type DomainEvent,
  type Result,
  type Subscription,
} from '@pantheons/kernel';

export type SubscriberRegistration = Subscription<AnyEventDescriptor, CommandEnvironment>;

export async function loadOutboxEvent(tx: DbTransaction, eventId: string): Promise<DomainEvent | null> {
  const rows = await sqlOf(tx)<
    {
      id: string; type: string; version: number; occurred_at: Date; producer_module: string; producer_release: string;
      aggregate_type: string; aggregate_id: string; aggregate_seq: string; actor_kind: DomainEvent['actor']['kind'];
      actor_id: string | null; actor_role: string | null; actor_job: string | null; tenant_id: string | null;
      subject_practitioner_id: string | null; decision_record_id: string | null; correlation_id: string;
      causation_id: string | null; pii: DomainEvent['pii']; payload: unknown;
    }[]
  >`select id, type, version, occurred_at, producer_module, producer_release, aggregate_type, aggregate_id,
           aggregate_seq::text, actor_kind, actor_id, actor_role, actor_job, tenant_id, subject_practitioner_id,
           decision_record_id, correlation_id, causation_id, pii, payload
      from platform.outbox_events where id = ${eventId}`;
  const r = rows[0];
  if (!r) return null;
  return {
    id: r.id,
    type: r.type,
    version: r.version,
    occurred_at: instantFromEpochMs(r.occurred_at.getTime()),
    producer: { module: r.producer_module, release: r.producer_release },
    aggregate: { type: r.aggregate_type, id: r.aggregate_id, seq: Number(r.aggregate_seq) },
    actor: { kind: r.actor_kind, id: r.actor_id, ...(r.actor_role ? { role: r.actor_role } : {}), ...(r.actor_job ? { job: r.actor_job } : {}) },
    tenant_id: r.tenant_id,
    subject_practitioner_id: r.subject_practitioner_id,
    decision_record_id: r.decision_record_id,
    correlation_id: r.correlation_id,
    causation_id: r.causation_id,
    pii: r.pii,
    payload: r.payload,
  };
}

/** First statement of a subscriber transaction (26 §4.1 step 5). False: already processed, skip. */
export async function claimConsumerReceipt(tx: DbTransaction, consumer: string, eventId: string): Promise<boolean> {
  const rows = await sqlOf(tx)<{ claimed: boolean }[]>`select platform.claim_consumer_receipt(${consumer}, ${eventId}, 'outbox') as claimed`;
  return rows[0]?.claimed === true;
}

/** Separate short transaction as writer_platform (26 §4.1 step 7). */
export async function recordConsumerFailure(writer: DbTransaction, input: { consumer: string; event: DomainEvent; errorCode: string }): Promise<void> {
  await sqlOf(writer)`
    insert into platform.consumer_receipts as r (consumer, event_id, source, aggregate_type, aggregate_id, aggregate_seq,
                                                 status, attempts, last_error_code, first_failed_at)
    values (${input.consumer}, ${input.event.id}, 'outbox', ${input.event.aggregate.type}, ${input.event.aggregate.id},
            ${input.event.aggregate.seq}, 'failing', 1, ${input.errorCode}, now())
    on conflict (consumer, event_id) do update
      set attempts = r.attempts + 1, last_error_code = excluded.last_error_code,
          first_failed_at = coalesce(r.first_failed_at, excluded.first_failed_at)
      where r.status in ('failing', 'replay_requested')`;
}

export type ConsumerOutcome = 'processed' | 'skipped' | 'failed';

export interface DeliveryPorts {
  /** Opens a transaction as `systemActor(consumer)`; commits on ok, rolls back on an error result. */
  runAsConsumer(consumer: string, event: DomainEvent, fn: (env: CommandEnvironment) => Promise<Result<'processed' | 'skipped'>>): Promise<Result<'processed' | 'skipped'>>;
  recordFailure(consumer: string, event: DomainEvent, errorCode: string): Promise<void>;
}

/** Runs every matching subscriber once; returns the outcome per consumer for the job-run summary. */
export async function deliverEvent(
  event: DomainEvent,
  subscriptions: readonly SubscriberRegistration[],
  ports: DeliveryPorts,
): Promise<Record<string, ConsumerOutcome>> {
  const outcomes: Record<string, ConsumerOutcome> = {};
  for (const subscription of subscriptions) {
    if (subscription.descriptor.type !== event.type || subscription.options.version !== event.version) continue;
    const parsed = subscription.descriptor.payload.safeParse(event.payload);
    let result: Result<'processed' | 'skipped'>;
    try {
      result = await ports.runAsConsumer(subscription.consumer, event, async (env) => {
        if (!(await claimConsumerReceipt(env.tx, subscription.consumer, event.id))) return ok('skipped' as const);
        if (!parsed.success) return err(kernelError('platform', 'eventPayloadInvalid', { type: event.type, consumer: subscription.consumer }));
        const handled = await subscription.handle(env, { ...event, payload: parsed.data } as never);
        return handled.ok ? ok('processed' as const) : handled;
      });
    } catch {
      result = err(kernelError('platform', 'internal', { consumer: subscription.consumer }));
    }
    if (result.ok) {
      outcomes[subscription.consumer] = result.value;
    } else {
      outcomes[subscription.consumer] = 'failed';
      await ports.recordFailure(subscription.consumer, event, result.error.code);
    }
  }
  return outcomes;
}
