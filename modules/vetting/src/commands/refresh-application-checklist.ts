/**
 * vetting.RefreshApplicationChecklist (12 §5.1, §4.2). System, on step events from 10, 11, 12, 13 and 15 and nightly.
 * Recomputes step statuses for the open applications of a practitioner (or one application), adds steps but never
 * removes a done one, reopens an `under_review` application on a new required step (clock paused, DR `CLOCK/pause`)
 * and completes it when every required step is done or blocked.
 *
 * [decided in build] Declared `consequential: false` although the manifest lists it under CLOCK: it records a DR
 * only when it pauses a clock, and the kernel's "consequential ⇒ DR on every success" rule would fail every refresh
 * that pauses nothing. The pause path records its DR itself (reported).
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isOpenApplication } from '../domain/application';
import { getApplication, listApplicationsOf, type ApplicationRow } from '../infra/applications-repo';
import { applyChecklist, checklistConfig } from './checklist';
import { errorsOf, vfail } from './support';

export const RefreshApplicationChecklist = defineCommand({
  name: 'vetting.RefreshApplicationChecklist',
  input: z
    .object({
      applicationId: z.uuid().optional(),
      practitionerId: z.uuid().optional(),
      causeEventId: z.string().min(1).max(100),
      hint: z.object({ kind: z.literal('phone'), status: z.literal('done') }).nullable().optional(),
    })
    .refine((v) => v.applicationId !== undefined || v.practitionerId !== undefined),
  output: z.object({ refreshed: z.number().int(), completed: z.number().int(), reopened: z.number().int(), blocked: z.array(z.string()) }),
  consequential: false,
  errors: errorsOf('c1UnpaidStepOverThreshold', 'notFound'),
  authorize: (actor) => actor.kind === 'system',
  handler: async (ctx, input) => {
    let apps: ApplicationRow[];
    if (input.applicationId !== undefined) {
      const app = await getApplication(ctx.tx, input.applicationId, { forUpdate: true });
      if (!app) return vfail('notFound');
      apps = [app];
    } else {
      apps = await listApplicationsOf(ctx.tx, input.practitionerId as string, true);
    }
    const config = await checklistConfig(ctx);
    if (!config.ok) return config;
    let completed = 0;
    let reopened = 0;
    const blocked: string[] = [];
    let refreshed = 0;
    for (const app of apps) {
      if (!isOpenApplication(app.status) || app.status === 'information_requested') continue;
      const outcome = await applyChecklist(ctx, app, { hint: input.hint ?? null, config: config.value });
      if (!outcome.ok) return outcome;
      refreshed += 1;
      if (outcome.value.completed) completed += 1;
      if (outcome.value.reopened) reopened += 1;
      if (outcome.value.completionBlocked) blocked.push(`${app.id}:${outcome.value.completionBlocked}`);
    }
    return ok({ refreshed, completed, reopened, blocked });
  },
});

