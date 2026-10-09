/**
 * comms.SendDigest (job `comms.send_digests`, hourly; 22 §3.2 deferred → digested): for users whose local 07:30 fell
 * in the last hour (weekly digests on Mondays), digest-deferred messages become one `comms.digest` email.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { sqlOf } from '@pantheons/db';
import { z } from 'zod';
import { digestDueInLastHour } from '../domain/channels';
import { bodyHash, renderMessage } from '../domain/render';
import { typeByKey } from '../infra/catalogue-repo';
import { insertBody, insertMessage, setStatus } from '../infra/messages-repo';
import { publishedVersion } from '../infra/templates-repo';
import { isCommsSystem } from './authorize';
import { APP_ORIGINS } from './notify-core';

export const SEND_DIGESTS_JOB = 'comms.send_digests';

export const SendDigest = defineCommand({
  name: 'comms.SendDigest',
  input: z.object({}),
  output: z.object({ digests: z.number().int(), items: z.number().int() }),
  consequential: false,
  authorize: (actor) => isCommsSystem(actor, SEND_DIGESTS_JOB),
  handler: async (ctx) => {
    const type = await typeByKey(ctx.tx, 'comms.digest');
    const version = type ? await publishedVersion(ctx.tx, type.id, 'email') : null;
    if (type === null || version === null) return ok({ digests: 0, items: 0 });
    const rows = await sqlOf(ctx.tx)<{ id: string; userId: string; timeZone: string; locale: string; subject: string | null; kind: 'practitioner' | 'lab_member' | 'staff'; digest: string }[]>`
      select m.id, m.recipient_user_id as "userId", coalesce(q.time_zone, m.time_zone) as "timeZone", m.locale, b.subject, m.recipient_kind as kind,
             coalesce(p.digest, 'daily') as digest
        from comms.messages m
        join comms.notification_types nt on nt.id = m.notification_type_id
        left join comms.message_bodies b on b.id = m.body_id
        left join comms.quiet_hours q on q.user_id = m.recipient_user_id
        left join comms.notification_preferences p on p.user_id = m.recipient_user_id and p.category = nt.category and p.channel = 'email' and p.project_id is null
       where m.status = 'deferred' and m.status_reason = 'digest' and m.recipient_user_id is not null
       order by m.recipient_user_id, m.created_at`;
    type DigestRow = (typeof rows)[number];
    const byUser = new Map<string, DigestRow[]>();
    for (const r of rows) byUser.set(r.userId, [...(byUser.get(r.userId) ?? []), r]);
    let digests = 0;
    let items = 0;
    for (const [userId, list] of byUser) {
      const first = list[0];
      if (!first || !digestDueInLastHour(ctx.now, first.timeZone)) continue;
      const weekly = list.every((r) => r.digest === 'weekly');
      const weekday = new Intl.DateTimeFormat('en-GB', { timeZone: first.timeZone, weekday: 'short' }).format(new Date(ctx.now));
      if (weekly && weekday !== 'Mon') continue;
      const rendered = renderMessage({ version, facts: { item_count: list.length, digest_lines: list.map((r) => `- ${r.subject ?? 'Update'}`).join('\n') }, locale: first.locale, timeZone: first.timeZone, origin: APP_ORIGINS.app, factsAsOf: ctx.now });
      const sha = await bodyHash(rendered);
      await ctx.asWriter('comms', async (w) => {
        const bodyId = await insertBody(w, { bodySha256: sha, subject: rendered.subject, preheader: rendered.preheader, textBody: rendered.textBody, htmlBody: rendered.htmlBody, facts: rendered.facts, factsAsOf: ctx.now, renderedAt: ctx.now });
        const digest = await insertMessage(w, {
          notificationTypeId: type.id, templateVersionId: version.id, channel: 'email', priorityClass: type.priorityClass, recipientUserId: userId, recipientKind: first.kind,
          recipientPractitionerId: null, recipientLabOrgId: null, contactPointId: null, toAddressSha256: null, locale: first.locale, timeZone: first.timeZone,
          triggeringEventId: null, triggeringEventType: null, subjectType: null, subjectId: null, decisionRecordId: null, dedupeKey: `digest:${ctx.now.slice(0, 10)}`,
          targetRoute: '/notifications', bodyId, status: 'queued', statusReason: null, scheduledFor: null, provider: null,
        });
        if (digest === null) return;
        for (const r of list) {
          if (await setStatus(w, r.id, ['deferred'], 'digested', { reason: 'included_in_digest', digestMessageId: digest.id })) items += 1;
        }
        digests += 1;
      });
    }
    return ok({ digests, items });
  },
});
