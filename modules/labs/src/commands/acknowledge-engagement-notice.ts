/**
 * `labs.AcknowledgeEngagementNotice` (13 §5.1.5; E-25): the practitioner's own acknowledgement, inserted under the
 * self-service policy (engaged practitioner, own row; never lab-visible, C20); `labs.engagement_notice.acknowledged`
 * resolves the practitioner's "Action needed" item (22).
 */
import { LabsEngagementNoticeAcknowledged } from '@pantheons/contracts/labs';
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { labsCodes, labsFail } from '../domain/errors';
import { getNotice, insertAcknowledgement } from '../infra/engagements-repo';
import { guarded } from '../infra/sql';
import { isPractitioner, tid } from './_shared';

export const AcknowledgeEngagementNotice = defineCommand({
  name: 'labs.AcknowledgeEngagementNotice',
  input: z.object({ engagementNoticeId: z.uuid() }),
  output: z.object({ engagementNoticeId: z.uuid(), recorded: z.boolean() }),
  consequential: false,
  errors: labsCodes('NOTICE_NOT_ACKNOWLEDGEABLE'),
  authorize: (actor) => isPractitioner(actor),
  handler: async (ctx, input) => {
    // RLS: the practitioner sees the notice only while engaged on its engagement (app.is_engaged_on).
    const n = await getNotice(ctx.tx, input.engagementNoticeId);
    if (!n) return labsFail('NOT_FOUND');
    if (n.status !== 'issued' || !n.requiresAcknowledgement) return labsFail('NOTICE_NOT_ACKNOWLEDGEABLE');
    const practitionerId = ctx.actor.practitionerId as string;
    const inserted = await guarded(ctx.tx, async () => insertAcknowledgement(ctx.tx, n.labOrgId, n.id, practitionerId));
    if (!inserted.ok) return inserted;
    if (!inserted.value) return ok({ engagementNoticeId: n.id, recorded: false });
    return ctx.asWriter('labs', async () => {
      const emitted = await ctx.emit(LabsEngagementNoticeAcknowledged, { engagement_notice_id: tid('ntc', n.id), subject_practitioner_id: tid('prc', practitionerId) }, { aggregateId: n.id, tenantId: n.labOrgId, subjectPractitionerId: practitionerId });
      if (!emitted.ok) return emitted;
      return ok({ engagementNoticeId: n.id, recorded: true });
    });
  },
});
