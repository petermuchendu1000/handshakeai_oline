/**
 * The body of `comms.Notify` (22 §4.1, §3.2, §3.3), shared with the scheduled-notification job: one type, one event
 * (or one scheduled subject) → recipients × channels → rendered messages, in-app items and queued emails, all in the
 * command's transaction. No provider is called here (00 §10): emails are queued for `comms.deliver_messages`.
 */
import { CommsMessageSent } from '@pantheons/contracts/comms';
import { GetDecisionRecord } from '@pantheons/contracts/standing';
import { fail, formatTypedId, ok, type CommandContext, type Result } from '@pantheons/kernel';
import { conditionHolds, isRightsType, resolveKeyFor, type CatalogueEvent, type Channel } from '../domain/catalogue';
import { audienceHostFor, chooseChannels, dedupeKey as defaultDedupeKey, toneFor } from '../domain/channels';
import { COMMS_ERRORS } from '../domain/errors';
import { bodyHash, inAppCard, MissingFactError, renderMessage, type FactValue } from '../domain/render';
import { typeByKey, type TypeRow } from '../infra/catalogue-repo';
import { insertBody, insertInApp, insertMessage, recentlySent, visitorMessageExists } from '../infra/messages-repo';
import { callFactsQuery, resolveRecipients, type Recipient } from '../infra/recipients';
import { preferencesOf } from '../infra/settings-repo';
import { publishedVersion, type VersionRow } from '../infra/templates-repo';
import { GetContactPointConsents } from '../infra/upstream';

export const APP_ORIGINS = { app: 'https://app.pantheonsai.com', labs: 'https://labs.pantheonsai.com', ops: 'https://ops.pantheonsai.com', public: 'https://pantheonsai.com' } as const;

/** Support ticket messages carry a reply route (22 §2.2 `reply_routes`; E-54 at MVP "email replies carry the thread"). */
export const REPLYABLE_TYPES: ReadonlySet<string> = new Set(['support.ticket_acknowledged', 'support.ticket_reply', 'support.ticket_resolved', 'support.ticket_overdue', 'support.privacy_request_received', 'support.privacy_request_decided']);

export interface NotifyRequest {
  readonly typeKey: string;
  readonly event: CatalogueEvent | null;
  /** Scheduled sends: the subject, its recipient and the dedupe key `<type>:<subject>:<due_at>` (22 §3.6). */
  readonly scheduled?: { readonly subjectType: string; readonly subjectId: string; readonly recipientUserId: string; readonly dedupeKey: string } | null;
}

export interface NotifyOutcome {
  readonly messages: number;
  readonly inApp: number;
  readonly queuedEmails: number;
  readonly suppressed: number;
  readonly skipped: string | null;
  readonly messageIds: readonly string[];
}

const SKIP = (reason: string): NotifyOutcome => ({ messages: 0, inApp: 0, queuedEmails: 0, suppressed: 0, skipped: reason, messageIds: [] });

function originFor(kind: Recipient['kind']): string {
  return kind === 'lab_member' ? APP_ORIGINS.labs : kind === 'staff' ? APP_ORIGINS.ops : kind === 'visitor' ? APP_ORIGINS.public : APP_ORIGINS.app;
}

export async function notifyCore(ctx: CommandContext, request: NotifyRequest): Promise<Result<NotifyOutcome>> {
  const type = await typeByKey(ctx.tx, request.typeKey);
  if (type === null) return fail({ ...COMMS_ERRORS.notFound, details: { typeKey: request.typeKey } });
  if (type.status !== 'active') return ok(SKIP('type_not_active'));
  const event = request.event;
  if (event !== null && !conditionHolds(type, event)) return ok(SKIP('condition_false'));

  const subject = request.scheduled
    ? { type: request.scheduled.subjectType, id: request.scheduled.subjectId }
    : event !== null && /^[0-9a-f-]{36}$/i.test(event.aggregate.id)
      ? { type: event.aggregate.type, id: event.aggregate.id }
      : null;
  const baseInput = {
    typeKey: type.key,
    event: event === null ? null : { id: event.id, type: event.type, occurredAt: event.occurredAt, aggregate: event.aggregate, tenantId: event.tenantId, subjectPractitionerId: event.subjectPractitionerId, payload: { ...event.payload } },
    subject,
    recipientUserId: request.scheduled?.recipientUserId ?? null,
  };

  if (type.conditionQuery !== null) {
    const cond = await callFactsQuery(ctx.query, ctx.tx, type.conditionQuery, { ...baseInput, purpose: 'condition' });
    if (!cond.ok) return cond;
    if (cond.value.stillRelevant === false) return ok(SKIP('condition_no_longer_true'));
  }

  let recipients: Recipient[];
  if (request.scheduled) {
    const r = await resolveRecipients(ctx.query, ctx.tx, { ...type, recipientRule: 'event_user:recipient_user_id' }, { ...(event ?? emptyEvent(ctx)), payload: { recipient_user_id: request.scheduled.recipientUserId } }, { ...baseInput, purpose: 'recipients' });
    if (!r.ok) return r;
    recipients = r.value;
  } else if (event !== null) {
    const r = await resolveRecipients(ctx.query, ctx.tx, type, event, { ...baseInput, purpose: 'recipients' });
    if (!r.ok) return r;
    recipients = r.value;
  } else {
    return ok(SKIP('no_event'));
  }
  if (recipients.length === 0) return ok(SKIP('no_recipients'));

  const flags = await ctx.flags.evaluate(['comms.push', 'comms.sms']);
  const versions = new Map<Channel, VersionRow | null>();
  const versionFor = async (channel: Channel): Promise<VersionRow | null> => {
    if (!versions.has(channel)) versions.set(channel, await publishedVersion(ctx.tx, type.id, channel));
    return versions.get(channel) ?? null;
  };

  // A message linked to a Decision Record is checked against the DR's snapshot hash (COM-3, 22 §4.2).
  let snapshotSha: string | null = null;
  const decisionRecordId = event?.decisionRecordId ?? null;
  if (decisionRecordId !== null && isRightsType(type)) {
    const dr = await ctx.query(GetDecisionRecord, ctx.tx, { decisionRecord: decisionRecordId });
    if (!dr.ok) return fail({ ...COMMS_ERRORS.factsUnavailable, details: { query: GetDecisionRecord.name, cause: dr.error.code } });
    snapshotSha = dr.value?.snapshotSha256 ?? null;
  }

  let messages = 0;
  let inAppCount = 0;
  let queuedEmails = 0;
  let suppressed = 0;
  const messageIds: string[] = [];
  const resolveKey = event !== null && type.isActionNeeded ? resolveKeyFor(type.key, event) : request.scheduled ? `${type.key}:${request.scheduled.subjectType}:${request.scheduled.subjectId}` : null;

  for (const recipient of recipients) {
    const facts = await callFactsQuery(ctx.query, ctx.tx, type.factsQuery, { ...baseInput, purpose: 'facts', recipientUserId: recipient.userId });
    if (!facts.ok) return facts;
    const factValues = facts.value.facts as Record<string, FactValue>;
    const messageSubject = facts.value.subject ?? (facts.value.replyTarget ? { type: 'ticket', id: facts.value.replyTarget.ticketId } : subject);
    const asOf = facts.value.asOf ?? ctx.now;

    let channels: Channel[];
    if (recipient.userId === null) {
      channels = type.allowedChannels.includes('email') ? ['email'] : [];
    } else {
      const prefs = await preferencesOf(ctx.tx, recipient.userId);
      let sms = false;
      if (flags['comms.sms'] === true && type.allowedChannels.includes('sms')) {
        const consents = await ctx.query(GetContactPointConsents, ctx.tx, { userId: recipient.userId });
        sms = consents.ok && consents.value.smsVerified;
      }
      // Push needs a live subscription; the v1 provider is not contracted, so only the flag gates it here.
      const push = flags['comms.push'] === true;
      channels = chooseChannels(type, prefs, { in_app: true, email: true, sms, push }, typeof event?.payload['project_id'] === 'string' ? (event.payload['project_id'] as string) : null);
    }
    // Rights types always reach an account holder in-app as well (COM-2, S-29 two-channel rule).
    if (recipient.userId !== null && isRightsType(type) && !channels.includes('in_app') && type.allowedChannels.includes('in_app')) channels.unshift('in_app');

    const dedupe = request.scheduled?.dedupeKey ?? (event ? defaultDedupeKey(event.id, type.key, dedupeOverride(type, event)) : `${type.key}:${ctx.now}`);
    for (const channel of channels) {
      if (channel === 'sms' || channel === 'push') continue; // v1 senders: created only once a provider is contracted (S-29, D-52).
      const version = await versionFor(channel);
      if (version === null) {
        if (channel === 'in_app' && !type.defaultChannels.includes('in_app') && !isRightsType(type)) continue;
        return fail({ ...COMMS_ERRORS.templateMissing, details: { typeKey: type.key, channel } });
      }
      if (type.dedupeWindowSeconds > 0 && recipient.userId !== null) {
        const since = new Date(Date.parse(ctx.now) - type.dedupeWindowSeconds * 1000).toISOString();
        if (await recentlySent(ctx.tx, type.id, recipient.userId, channel, since, dedupe)) continue;
      }
      let rendered;
      try {
        rendered = renderMessage({
          version: { channel, subject: version.subject, preheader: version.preheader, headline: version.headline, bodySource: version.bodySource, factsSpec: version.factsSpec, ctaLabel: version.ctaLabel, ctaRoute: version.ctaRoute },
          facts: factValues,
          locale: recipient.locale,
          timeZone: recipient.timeZone,
          origin: originFor(recipient.kind),
          factsAsOf: asOf,
        });
      } catch (error) {
        if (error instanceof MissingFactError) return fail({ ...COMMS_ERRORS.factsUnavailable, details: { typeKey: type.key, variable: error.variable } });
        throw error;
      }
      const sha = await bodyHash(rendered);
      const written = await ctx.asWriter('comms', async (w) => {
        const bodyId = await insertBody(w, { bodySha256: sha, subject: rendered.subject, preheader: rendered.preheader, textBody: rendered.textBody, htmlBody: rendered.htmlBody, facts: rendered.facts, factsAsOf: rendered.factsAsOf, renderedAt: ctx.now });
        if (channel === 'email' && recipient.userId === null && recipient.emailSha256 !== null && (await visitorMessageExists(w, recipient.emailSha256, dedupe))) return null;
        let status: 'queued' | 'suppressed' | 'delivered' = channel === 'in_app' ? 'delivered' : 'queued';
        let reason: string | null = null;
        if (channel === 'email' && recipient.userId === null && recipient.emailSha256 === null) {
          status = 'suppressed';
          reason = 'no_verified_address';
        }
        const message = await insertMessage(w, {
          notificationTypeId: type.id,
          templateVersionId: version.id,
          channel,
          priorityClass: type.priorityClass,
          recipientUserId: recipient.userId,
          recipientKind: recipient.kind,
          recipientPractitionerId: recipient.practitionerId,
          recipientLabOrgId: recipient.kind === 'lab_member' ? recipient.labOrgId : null,
          contactPointId: null,
          toAddressSha256: recipient.userId === null ? recipient.emailSha256 : null,
          locale: recipient.locale,
          timeZone: recipient.timeZone,
          triggeringEventId: event?.id ?? null,
          triggeringEventType: event?.type ?? null,
          subjectType: messageSubject?.type ?? null,
          subjectId: messageSubject?.id ?? null,
          decisionRecordId,
          dedupeKey: dedupe,
          targetRoute: rendered.targetRoute,
          bodyId,
          status,
          statusReason: reason,
          scheduledFor: null,
          provider: channel === 'in_app' ? 'internal' : null,
        });
        if (message === null) return null;
        if (channel === 'in_app' && recipient.userId !== null) {
          const card = inAppCard(rendered);
          await insertInApp(w, {
            messageId: message.id,
            recipientUserId: recipient.userId,
            audienceHost: audienceHostFor(recipient.kind),
            inAppGroup: type.inAppGroup ?? 'other',
            title: card.title,
            summary: card.summary,
            targetRoute: rendered.targetRoute ?? '/notifications',
            tone: toneFor(type),
            resolveKey,
          });
          const sent = await ctx.emit(
            CommsMessageSent,
            {
              message_id: formatTypedId('msg', message.id),
              channel,
              type_key: type.key,
              recipient_user_id: recipient.userId,
              subject_type: messageSubject?.type ?? null,
              subject_id: messageSubject?.id ?? message.id,
              ...(decisionRecordId ? { decision_record_id: decisionRecordId } : {}),
            },
            { aggregateId: message.id, subjectPractitionerId: recipient.practitionerId, tenantId: recipient.kind === 'lab_member' ? recipient.labOrgId : null, decisionRecordId },
          );
          if (!sent.ok) throw new EmitError(sent.error.code);
        }
        if (snapshotSha !== null && channel === 'email' && sha !== snapshotSha) {
          await ctx.recordAudit({ action: 'create', objectType: 'message', objectId: message.id, objectRef: message.ref, decisionRecordId, details: { snapshot_drift: true, type_key: type.key } });
        }
        return { id: message.id, status };
      });
      if (written === null) continue;
      messages += 1;
      messageIds.push(written.id);
      if (channel === 'in_app') inAppCount += 1;
      else if (written.status === 'queued') queuedEmails += 1;
      else suppressed += 1;
    }
  }
  return ok({ messages, inApp: inAppCount, queuedEmails, suppressed, skipped: null, messageIds });
}

class EmitError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

/** Dedupe families 22 names: account reviews and their restrictions within the hour (35 R-042). */
function dedupeOverride(type: TypeRow, event: CatalogueEvent): string | undefined {
  if (type.key === 'standing.account_review_opened' || type.key === 'standing.restriction_imposed') {
    const id = typeof event.payload['account_review_id'] === 'string' ? event.payload['account_review_id'] : event.aggregate.id;
    return `account_review:${id as string}`;
  }
  if (type.key === 'standing.standing_restored') return `standing_restored:${event.subjectPractitionerId ?? event.aggregate.id}`;
  if (type.key === 'lab.quality_alert') return `quality_alert:${String(event.payload['project_id'] ?? '')}:${String(event.payload['metric_kind'] ?? '')}:${event.occurredAt.slice(0, 10)}:${event.type}`;
  return undefined;
}

function emptyEvent(ctx: CommandContext): CatalogueEvent {
  return { id: '00000000-0000-0000-0000-000000000000', type: 'comms.scheduled.fired', occurredAt: ctx.now, aggregate: { type: 'scheduled', id: '00000000-0000-0000-0000-000000000000' }, tenantId: null, subjectPractitionerId: null, decisionRecordId: null, payload: {} };
}
