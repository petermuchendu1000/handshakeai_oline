/**
 * Domain events (00 §9, ADR-0022). A descriptor lives in @pantheons/contracts/<schema>; producers emit
 * through `ctx.emit(descriptor, payload, meta)`, which validates and hands the envelope to the
 * platform kernel's outbox append in the same transaction.
 */
import { z } from 'zod';
import type { ActorContext, ActorKind } from './actor';
import { appError, err, kernelError, ok, type Result } from './result';
import { errorPrefix, isSchemaName, type SchemaName } from './schemas';
import type { Instant } from './time';

export const EVENT_TYPE_PATTERN = /^[a-z_]+\.[a-z_]+\.[a-z_]+$/;
export type PiiLevel = 'none' | 'pseudonymous';

export interface EventDescriptor<TType extends string = string, TPayload extends z.ZodType = z.ZodType> {
  readonly kind: 'event';
  readonly type: TType;
  readonly version: number;
  readonly producer: SchemaName;
  /** The aggregate named by the event type's second segment (31 §2.2 rule 2). */
  readonly aggregate: string;
  /** Payload field that equals `aggregate.id` (31 §3 "Ordering key"); null when the documents do not name one. */
  readonly orderingKey: string | null;
  readonly payload: TPayload;
  readonly pii: PiiLevel;
  /** False when the documents give no payload fields and the schema is an open object. */
  readonly payloadSpecified: boolean;
  /** Audit and analytics only: no subscriber (00 §16.1, 31 "a/a only"). */
  readonly auditOnly: boolean;
  /** After-commit relay nudge (26 §4.1 step 2). */
  readonly isUrgent: boolean;
}

export type AnyEventDescriptor = EventDescriptor<string, z.ZodType>;
export type EventPayload<D extends AnyEventDescriptor> = z.output<D['payload']>;

export interface EventSpec<TType extends string, TPayload extends z.ZodType> {
  type: TType;
  version?: number;
  orderingKey: string | null;
  payload: TPayload;
  pii?: PiiLevel;
  payloadSpecified?: boolean;
  auditOnly?: boolean;
  isUrgent?: boolean;
}

export function defineEvent<const TType extends string, TPayload extends z.ZodType>(
  spec: EventSpec<TType, TPayload>,
): EventDescriptor<TType, TPayload> {
  if (!EVENT_TYPE_PATTERN.test(spec.type)) throw new Error(`Event type ${spec.type} is not <schema>.<aggregate>.<verb> (00 §6)`);
  const [producer, aggregate] = spec.type.split('.') as [string, string, string];
  if (!isSchemaName(producer)) throw new Error(`Event ${spec.type} names no module schema`);
  const version = spec.version ?? 1;
  if (!Number.isInteger(version) || version < 1) throw new Error(`Event ${spec.type} version must be ≥ 1`);
  return {
    kind: 'event',
    type: spec.type,
    version,
    producer,
    aggregate,
    orderingKey: spec.orderingKey,
    payload: spec.payload,
    pii: spec.pii ?? 'pseudonymous',
    payloadSpecified: spec.payloadSpecified ?? true,
    auditOnly: spec.auditOnly ?? false,
    isUrgent: spec.isUrgent ?? false,
  };
}

/** 00 §9.1 envelope. */
export interface DomainEvent<TType extends string = string, TPayload = unknown> {
  id: string;
  type: TType;
  version: number;
  occurred_at: string;
  producer: { module: string; release: string };
  aggregate: { type: string; id: string; seq: number };
  actor: { kind: ActorKind; id: string | null; role?: string; job?: string };
  tenant_id: string | null;
  subject_practitioner_id: string | null;
  decision_record_id: string | null;
  correlation_id: string;
  causation_id: string | null;
  pii: PiiLevel;
  payload: TPayload;
}

/** An envelope before `platform.append_outbox()` allocates `aggregate.seq`. */
export type OutgoingEvent<TType extends string = string, TPayload = unknown> = Omit<DomainEvent<TType, TPayload>, 'aggregate'> & {
  aggregate: { type: string; id: string };
};

export const domainEventSchema = z.object({
  id: z.uuid(),
  type: z.string().regex(EVENT_TYPE_PATTERN),
  version: z.number().int().min(1),
  occurred_at: z.iso.datetime(),
  producer: z.object({ module: z.string(), release: z.string() }),
  aggregate: z.object({ type: z.string(), id: z.string().min(1), seq: z.number().int().min(1) }),
  actor: z.object({
    kind: z.enum(['anonymous', 'practitioner', 'lab_member', 'staff', 'api_key', 'system']),
    id: z.string().nullable(),
    role: z.string().optional(),
    job: z.string().optional(),
  }),
  tenant_id: z.string().nullable(),
  subject_practitioner_id: z.string().nullable(),
  decision_record_id: z.string().nullable(),
  correlation_id: z.string().min(1),
  causation_id: z.string().nullable(),
  pii: z.enum(['none', 'pseudonymous']),
  payload: z.unknown(),
});

export interface EmitMeta {
  /** The aggregate's ID (typed or UUID). Natural-key aggregates use `app.uuid_v5` (00 §3.1, R-020). */
  aggregateId: string;
  tenantId?: string | null;
  subjectPractitionerId?: string | null;
  /** Defaults to the Decision Record the command recorded, when there is one. */
  decisionRecordId?: string | null;
  causationId?: string | null;
  /** Actor role shown in the envelope (e.g. `finance_approver`). */
  actorRole?: string;
}

export interface EmittedEvent {
  readonly id: string;
  readonly type: string;
  readonly version: number;
  readonly aggregateSeq: number;
}

/** Port: the platform kernel's `AppendOutbox` (26 §5.1), inside the caller's transaction. */
export interface OutboxWriter {
  append(event: OutgoingEvent, options: { isUrgent: boolean }): Promise<Result<{ id: string; aggregateSeq: number }>>;
}

export type EmitFn = <D extends AnyEventDescriptor>(descriptor: D, payload: z.input<D['payload']>, meta: EmitMeta) => Promise<Result<EmittedEvent>>;

export interface PrepareEventContext {
  /** The module whose command is emitting; must equal the descriptor's producer (`events_schema_matches_producer`). */
  emittingModule: SchemaName;
  actor: ActorContext;
  eventId: string;
  occurredAt: Instant;
  release: string;
}

/** Validates the payload and builds the envelope. Pure: the ID and time are passed in. */
export function prepareEvent<D extends AnyEventDescriptor>(
  descriptor: D,
  payload: unknown,
  meta: EmitMeta,
  context: PrepareEventContext,
): Result<OutgoingEvent<D['type'], EventPayload<D>>> {
  if (descriptor.producer !== context.emittingModule) {
    return err(kernelError(context.emittingModule, 'eventProducerMismatch', { type: descriptor.type }));
  }
  const parsed = descriptor.payload.safeParse(payload);
  if (!parsed.success) {
    return err(
      appError({
        code: `${errorPrefix(context.emittingModule)}.EVENT_PAYLOAD_INVALID`,
        category: 'internal',
        details: { type: descriptor.type, version: descriptor.version, issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), code: i.code })) },
      }),
    );
  }
  const actor = context.actor;
  return ok({
    id: context.eventId,
    type: descriptor.type,
    version: descriptor.version,
    occurred_at: context.occurredAt,
    producer: { module: descriptor.producer, release: context.release },
    aggregate: { type: descriptor.aggregate, id: meta.aggregateId },
    actor: {
      kind: actor.kind,
      id: actor.userId ?? actor.apiKeyId ?? null,
      ...(meta.actorRole !== undefined ? { role: meta.actorRole } : {}),
      ...(actor.job !== undefined ? { job: actor.job } : {}),
    },
    tenant_id: meta.tenantId ?? null,
    subject_practitioner_id: meta.subjectPractitionerId ?? null,
    decision_record_id: meta.decisionRecordId ?? null,
    correlation_id: actor.correlationId,
    causation_id: meta.causationId ?? null,
    pii: descriptor.pii,
    payload: parsed.data as EventPayload<D>,
  });
}

/** Consumer declaration (33 §2.4 step 6; 26 §4.1 steps 4–7). */
export interface SubscriptionOptions {
  /** Event version this consumer reads. */
  version: number;
  /** Per-aggregate ordering guard (26 §4.1 step 6). */
  ordered: boolean;
  /** ≤ 10 (R-134). */
  maxAttempts?: number;
}

export interface Subscription<D extends AnyEventDescriptor = AnyEventDescriptor, Ctx = unknown> {
  readonly descriptor: D;
  readonly consumer: string;
  readonly options: SubscriptionOptions;
  handle(ctx: Ctx, event: DomainEvent<D['type'], EventPayload<D>>): Promise<Result<void>>;
}

export const MAX_CONSUMER_ATTEMPTS = 10;

export function subscribe<D extends AnyEventDescriptor, Ctx = unknown>(
  descriptor: D,
  consumer: string,
  options: SubscriptionOptions,
  handle: (ctx: Ctx, event: DomainEvent<D['type'], EventPayload<D>>) => Promise<Result<void>>,
): Subscription<D, Ctx> {
  if (options.version !== descriptor.version) {
    throw new Error(`${consumer} subscribes to ${descriptor.type} v${options.version}, but the descriptor is v${descriptor.version}`);
  }
  if (options.maxAttempts !== undefined && (options.maxAttempts < 1 || options.maxAttempts > MAX_CONSUMER_ATTEMPTS)) {
    throw new Error(`${consumer}: maxAttempts must be 1–${MAX_CONSUMER_ATTEMPTS} (R-134)`);
  }
  return { descriptor, consumer, options, handle };
}
