/**
 * vetting.ProvideRequestedInformation (12 §5.1, §4.6; E-05). The applicant answers the one named item (a short
 * response, optional files already registered), or the system does when the named step completes. The clock
 * resumes under the pausing DR; the application returns to `under_review`.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { VettingApplicationInformationProvided } from '@pantheons/contracts/vetting';
import { z } from 'zod';
import { appendEvent, getApplication, updateApplication } from '../infra/applications-repo';
import { readClock, resumeClock } from '../infra/kernel';
import { putText } from '../infra/texts';
import { lastPauseDecision } from './checklist';
import { errorsOf, isPractitioner, vfail } from './support';

export const ProvideRequestedInformation = defineCommand({
  name: 'vetting.ProvideRequestedInformation',
  input: z.object({ applicationId: z.uuid(), responseText: z.string().trim().max(2000).optional(), fileIds: z.array(z.uuid()).max(5).default([]), idempotencyKey: z.string().min(8).max(100) }),
  output: z.object({ applicationId: z.uuid(), status: z.literal('under_review') }),
  consequential: false,
  errors: errorsOf('requestedItemMissing', 'invalidState', 'notFound'),
  authorize: (actor) => isPractitioner(actor) || actor.kind === 'system',
  handler: async (ctx, input) => {
    const app = await getApplication(ctx.tx, input.applicationId, { forUpdate: ctx.actor.kind === 'system' });
    if (!app || (ctx.actor.kind === 'practitioner' && app.practitionerId !== ctx.actor.practitionerId)) return vfail('notFound');
    if (app.status !== 'information_requested') return vfail('invalidState', { status: app.status });
    if (ctx.actor.kind === 'practitioner' && (input.responseText ?? '').length === 0 && input.fileIds.length === 0) return vfail('requestedItemMissing');
    return ctx.asWriter('vetting', async (w) => {
      if (app.slaClockId !== null) {
        const clock = await readClock(w, app.slaClockId);
        if (clock?.status === 'paused') await resumeClock(w, app.slaClockId, (await lastPauseDecision(w, app.slaClockId)) ?? '', ctx.actor);
      }
      if (input.responseText) await putText(w, 'requested_item', input.responseText, app.practitionerId);
      await updateApplication(w, app.id, { status: 'under_review' });
      await appendEvent(w, { applicationId: app.id, kind: 'information_provided', occurredAt: ctx.now, facts: { files: input.fileIds.length, has_text: Boolean(input.responseText) } });
      const emitted = await ctx.emit(VettingApplicationInformationProvided, { application_id: app.id }, { aggregateId: app.id, subjectPractitionerId: app.practitionerId });
      if (!emitted.ok) return emitted;
      return ok({ applicationId: app.id, status: 'under_review' as const });
    });
  },
});
