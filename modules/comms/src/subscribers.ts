/**
 * Events 22 consumes (22 §5.4). Normative for the subscriber registry (35 R-032, R-034):
 *
 * - `comms.notify_from_catalogue`: ONE consumer subscribed to every event in the catalogue (trigger and resolving
 *   events of active types, plus the scheduled-nudge anchors and cancellers). Per event, in one transaction after the
 *   consumer receipt: withdraw superseded items, cancel nudges, resolve action items, Notify each triggered type,
 *   schedule nudges. A new notice is a catalogue row, not a new handler (ADR-0022). `maxAttempts` 8.
 * - `comms.on_auth_email_sent`: RecordAuthEmailDelivery (22 §4.7).
 * - `comms.on_account_deleted`: the registered eraser (35 R-122).
 * - `comms.webhook_fanout`: lab webhook deliveries for §5.3.1's source events.
 *
 * The receipt is per (consumer, event id), so each event type has exactly one subscription per consumer.
 * Events in the catalogue that no producer has registered yet are left out here and reported by
 * comms.SyncCatalogue / `comms.catalogue_gaps()` [decided in build: subscribe() needs the descriptor].
 */
import { allEvents } from '@pantheons/contracts';
import { IamAccountDeletionCompleted, IamAuthEmailSent, IamLabMemberRoleChanged, IamLabMemberSuspended } from '@pantheons/contracts/iam';
import { executeCommand, ok, subscribe, type AnyEventDescriptor, type CommandEnvironment, type DomainEvent, type Result, type Subscription } from '@pantheons/kernel';
import { RecordAuthEmailDelivery } from './commands/record-auth-email-delivery';
import { EraseAccountData, ERASER_CONSUMER } from './commands/erase-account';
import { FanOutWebhooks } from './commands/fan-out-webhooks';
import { Notify } from './commands/notify';
import { ResolveActionNotification } from './commands/resolve-action-notification';
import { CancelScheduledNotifications, ScheduleNotification } from './commands/schedule-notification';
import { WithdrawNotifications } from './commands/withdraw-notifications';
import { CATALOGUE_ROWS, resolveKeyFor, SCHEDULE_RULES, scheduleDueAt, subscribedEventTypes, type CatalogueEvent } from './domain/catalogue';
import { webhookSourceEvents } from './domain/webhooks';
import { GetDeliveryAddress } from './infra/upstream';

export const CATALOGUE_CONSUMER = 'comms.notify_from_catalogue';
export const AUTH_EMAIL_CONSUMER = 'comms.on_auth_email_sent';
export const WEBHOOK_FANOUT_CONSUMER = 'comms.webhook_fanout';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const done: Result<void> = ok(undefined);

export function catalogueEventOf(event: DomainEvent): CatalogueEvent {
  return {
    id: event.id,
    type: event.type,
    occurredAt: event.occurred_at,
    aggregate: { type: event.aggregate.type, id: event.aggregate.id },
    tenantId: event.tenant_id,
    subjectPractitionerId: event.subject_practitioner_id,
    decisionRecordId: event.decision_record_id,
    payload: (event.payload ?? {}) as Record<string, unknown>,
  };
}

/** UUIDs an event names: its aggregate and every `*_id` payload field (subjects of scheduled nudges). */
export function subjectIdsOf(e: CatalogueEvent): string[] {
  const out = new Set<string>();
  if (UUID.test(e.aggregate.id)) out.add(e.aggregate.id.toLowerCase());
  for (const [k, v] of Object.entries(e.payload)) if (k.endsWith('_id') && typeof v === 'string' && UUID.test(v)) out.add(v.toLowerCase());
  return [...out].slice(0, 20);
}

/** Withdraw rules that are not catalogue rows (22 §5.4: offer revised, lab member suspended or role changed). */
const SUPERSEDING: Readonly<Record<string, string>> = { 'staffing.offer.revised': 'staffing.offer' };

/** The whole per-event plan of the generic subscriber (exported for tests). */
export async function handleCatalogueEvent(env: CommandEnvironment, event: DomainEvent): Promise<Result<void>> {
  const e = catalogueEventOf(event);
  const superseded = SUPERSEDING[e.type];
  if (superseded !== undefined) {
    const r = await executeCommand(WithdrawNotifications, env, { resolveKey: resolveKeyFor(superseded, e), reason: 'superseded' });
    if (!r.ok) return r;
  }
  if (SCHEDULE_RULES.some((rule) => rule.cancelOnEvents.includes(e.type))) {
    const r = await executeCommand(CancelScheduledNotifications, env, { eventType: e.type, subjectIds: subjectIdsOf(e) });
    if (!r.ok) return r;
  }
  for (const t of CATALOGUE_ROWS) {
    if (t.status !== 'active' || !t.isActionNeeded || !t.resolveOnEvents.includes(e.type)) continue;
    const r = await executeCommand(ResolveActionNotification, env, { resolveKey: resolveKeyFor(t.key, e), eventId: e.id });
    if (!r.ok) return r;
  }
  for (const t of CATALOGUE_ROWS) {
    if (t.status !== 'active' || !t.triggerEvents.includes(e.type)) continue;
    const r = await executeCommand(Notify, env, { typeKey: t.key, event: { ...e, payload: { ...e.payload } } });
    if (!r.ok) return r;
  }
  for (const rule of SCHEDULE_RULES) {
    if (rule.onEvent !== e.type) continue;
    const type = CATALOGUE_ROWS.find((t) => t.key === rule.typeKey);
    const subjectId = e.payload[rule.subjectField];
    const dueAt = scheduleDueAt(rule, e);
    if (type === undefined || type.status !== 'active' || typeof subjectId !== 'string' || !UUID.test(subjectId) || dueAt === null || e.subjectPractitionerId === null) continue;
    const who = await env.query(GetDeliveryAddress, env.tx, { practitionerId: e.subjectPractitionerId, channel: 'in_app' });
    if (!who.ok) return who;
    if (who.value === null || who.value.closed) continue;
    const r = await executeCommand(ScheduleNotification, env, {
      typeKey: rule.typeKey,
      recipientUserId: who.value.userId,
      subject: { type: rule.subjectField.replace(/_id$/, ''), id: subjectId },
      dueAt,
      conditionQuery: type.conditionQuery ?? type.factsQuery,
      cancelOnEvents: [...rule.cancelOnEvents],
      repeatEverySeconds: rule.repeatEverySeconds ?? null,
    });
    if (!r.ok) return r;
  }
  return done;
}

async function handleLabMemberRemoved(env: CommandEnvironment, event: DomainEvent): Promise<Result<void>> {
  const p = (event.payload ?? {}) as Record<string, unknown>;
  const userId = typeof p['user_id'] === 'string' && UUID.test(p['user_id']) ? p['user_id'] : null;
  const labOrgId = typeof p['lab_org_id'] === 'string' ? p['lab_org_id'] : event.tenant_id;
  // The v1 payload names the membership, not the user; when 10 adds `user_id` the withdrawal applies (22 §10.2).
  if (userId === null || labOrgId === null) return done;
  const r = await executeCommand(WithdrawNotifications, env, { recipientUserId: userId, labOrgId, reason: 'recipient_role_removed' });
  return r.ok ? done : r;
}

const descriptorsByType = new Map<string, AnyEventDescriptor>();
for (const d of allEvents) {
  const known = descriptorsByType.get(d.type);
  if (known === undefined || d.version > known.version) descriptorsByType.set(d.type, d);
}

/** Catalogue event types with no registered descriptor (comms.catalogue_gaps reports them too). */
export const unregisteredCatalogueEvents: readonly string[] = subscribedEventTypes().filter((t) => !descriptorsByType.has(t));

const LAB_MEMBER_REMOVAL = new Set<string>([IamLabMemberSuspended.type, IamLabMemberRoleChanged.type]);

const catalogueSubscriptions: Subscription<AnyEventDescriptor, CommandEnvironment>[] = [
  ...new Set([...subscribedEventTypes(), ...LAB_MEMBER_REMOVAL]),
].flatMap((type) => {
  const d = descriptorsByType.get(type);
  if (d === undefined) return [];
  return [
    subscribe<AnyEventDescriptor, CommandEnvironment>(d, CATALOGUE_CONSUMER, { version: d.version, ordered: false, maxAttempts: 8 }, async (env, event) => {
      if (LAB_MEMBER_REMOVAL.has(event.type)) {
        const removed = await handleLabMemberRemoved(env, event as DomainEvent);
        if (!removed.ok) return removed;
      }
      return handleCatalogueEvent(env, event as DomainEvent);
    }),
  ];
});

export const onAuthEmailSent = subscribe<typeof IamAuthEmailSent, CommandEnvironment>(IamAuthEmailSent, AUTH_EMAIL_CONSUMER, { version: 1, ordered: false, maxAttempts: 8 }, async (env, event) => {
  const p = event.payload as Record<string, unknown>;
  const actionType = p['email_action_type'] === 'email_change' ? 'email_change' : p['email_action_type'] === 'reauthentication' ? 'reauthentication' : 'magic_link';
  const r = await executeCommand(RecordAuthEmailDelivery, env, {
    eventId: event.id,
    userId: typeof p['user_id'] === 'string' ? p['user_id'] : null,
    actionType,
    templateVersionId: typeof p['template_version_id'] === 'string' && UUID.test(p['template_version_id']) ? p['template_version_id'] : null,
    providerMessageId: String(p['provider_message_id'] ?? ''),
    attemptId: String(p['attempt_id'] ?? event.id),
  });
  return r.ok ? done : r;
});

export const onAccountDeleted = subscribe<typeof IamAccountDeletionCompleted, CommandEnvironment>(IamAccountDeletionCompleted, ERASER_CONSUMER, { version: 1, ordered: false, maxAttempts: 10 }, async (env, event) => {
  const p = event.payload as Record<string, unknown>;
  const r = await executeCommand(EraseAccountData, env, { closureId: String(p['closure_id']), userId: String(p['user_id']), practitionerId: typeof p['practitioner_id'] === 'string' ? p['practitioner_id'] : null });
  return r.ok ? done : r;
});

const webhookSubscriptions: Subscription<AnyEventDescriptor, CommandEnvironment>[] = webhookSourceEvents().flatMap((type) => {
  const d = descriptorsByType.get(type);
  if (d === undefined) return [];
  return [
    subscribe<AnyEventDescriptor, CommandEnvironment>(d, WEBHOOK_FANOUT_CONSUMER, { version: d.version, ordered: false, maxAttempts: 10 }, async (env, event) => {
      const r = await executeCommand(FanOutWebhooks, env, { event: catalogueEventOf(event as DomainEvent) });
      return r.ok ? done : r;
    }),
  ];
});

export const subscribers = [...catalogueSubscriptions, onAuthEmailSent, onAccountDeleted, ...webhookSubscriptions] as const;
