/**
 * vetting.WithdrawApplication (12 §5.1, §3.1; E-05). The practitioner withdraws their own open application, or the
 * system does on `profile.practitioner.closed`. The clock stops (`withdrawn`), open drafts are superseded; open
 * qualification attempts stay open (paid, optional). Emits `vetting.application.withdrawn` (15 voids open
 * qualification briefs, time paid; 22 resolves schedules).
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { VettingApplicationWithdrawn } from '@pantheons/contracts/vetting';
import { z } from 'zod';
import { isOpenApplication } from '../domain/application';
import { appendEvent, getApplication, updateApplication } from '../infra/applications-repo';
import { supersedeOpenDrafts } from '../infra/decisions-repo';
import { readClock, stopClock } from '../infra/kernel';
import { errorsOf, isPractitioner, isSystemFor, vfail } from './support';

export const WithdrawApplication = defineCommand({
  name: 'vetting.WithdrawApplication',
  input: z.object({ applicationId: z.uuid(), reasonKey: z.string().regex(/^[a-z_]{1,40}$/).optional(), lockVersion: z.number().int().optional() }),
  output: z.object({ applicationId: z.uuid(), status: z.literal('withdrawn') }),
  consequential: false,
  errors: errorsOf('invalidState', 'notFound'),
  authorize: (actor) => isPractitioner(actor) || isSystemFor(actor, ['vetting.on_practitioner_closed', 'vetting.erase_applicant_texts']),
  handler: async (ctx, input) => {
    const app = await getApplication(ctx.tx, input.applicationId, { forUpdate: ctx.actor.kind === 'system' });
    if (!app || (ctx.actor.kind === 'practitioner' && app.practitionerId !== ctx.actor.practitionerId)) return vfail('notFound');
    if (!isOpenApplication(app.status)) return vfail('invalidState', { status: app.status });
    const by = ctx.actor.kind === 'system' ? 'system' : 'practitioner';
    return ctx.asWriter('vetting', async (w) => {
      if (app.slaClockId !== null) {
        const clock = await readClock(w, app.slaClockId);
        if (clock && clock.status !== 'stopped') await stopClock(w, app.slaClockId, 'withdrawn', ctx.actor);
      }
      const moved = await updateApplication(w, app.id, { status: 'withdrawn', withdrawnAt: ctx.now }, input.lockVersion);
      if (!moved) return vfail('invalidState', { reason: 'lock_version' });
      await supersedeOpenDrafts(w, app.id);
      await appendEvent(w, { applicationId: app.id, kind: 'withdrawn', occurredAt: ctx.now, facts: { by, ...(input.reasonKey ? { reason_key: input.reasonKey } : {}) } });
      const emitted = await ctx.emit(VettingApplicationWithdrawn, { application_id: app.id, by }, { aggregateId: app.id, subjectPractitionerId: app.practitionerId });
      if (!emitted.ok) return emitted;
      return ok({ applicationId: app.id, status: 'withdrawn' as const });
    });
  },
});
