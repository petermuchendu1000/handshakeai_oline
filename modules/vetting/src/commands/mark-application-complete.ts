/**
 * vetting.MarkApplicationComplete (12 §5.1). System. Normally reached through RefreshApplicationChecklist; exposed on
 * its own for the reconcile job and for applications whose clock could not start earlier (26 had not defined
 * `SLA-APP-DECIDE` yet). Idempotent on (`application_id`, `checklist_version`).
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isApplicantWorkDone } from '../domain/application';
import { getApplication, listSteps } from '../infra/applications-repo';
import { clockDefinition } from '../infra/kernel';
import { completeApplication } from './checklist';
import { errorsOf, vfail } from './support';

export const MarkApplicationComplete = defineCommand({
  name: 'vetting.MarkApplicationComplete',
  input: z.object({ applicationId: z.uuid(), checklistVersion: z.number().int().min(1) }),
  output: z.object({ status: z.string(), blocked: z.string().nullable() }),
  consequential: false,
  errors: errorsOf('invalidState', 'notFound'),
  authorize: (actor) => actor.kind === 'system',
  handler: async (ctx, input) => {
    const app = await getApplication(ctx.tx, input.applicationId, { forUpdate: true });
    if (!app) return vfail('notFound');
    if (app.status === 'under_review') return ok({ status: app.status, blocked: null });
    if (app.status !== 'in_progress' || app.checklistVersion !== input.checklistVersion) return vfail('invalidState', { status: app.status, checklistVersion: app.checklistVersion });
    const steps = await listSteps(ctx.tx, [app.id]);
    if (!isApplicantWorkDone(steps)) return vfail('invalidState', { reason: 'steps_open' });
    const def = await clockDefinition(ctx.tx, 'SLA-APP-DECIDE');
    const done = await ctx.asWriter('vetting', (w) => completeApplication(ctx, w, app, def));
    if (!done.ok) return done;
    return ok({ status: done.value.completed ? 'under_review' : 'in_progress', blocked: done.value.blocked });
  },
});
