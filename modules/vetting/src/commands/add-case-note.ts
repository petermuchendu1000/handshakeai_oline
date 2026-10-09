/** vetting.AddCaseNote (12 §5.1; A-03): an internal note on the application (staff only; audited). */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { getApplication } from '../infra/applications-repo';
import { insertCaseNote } from '../infra/decisions-repo';
import { errorsOf, isStaffWith, vfail } from './support';

export const AddCaseNote = defineCommand({
  name: 'vetting.AddCaseNote',
  input: z.object({ applicationId: z.uuid(), body: z.string().trim().min(1).max(2000), idempotencyKey: z.string().min(8).max(100) }),
  output: z.object({ noteId: z.uuid() }),
  consequential: false,
  errors: errorsOf('notFound'),
  authorize: (actor) => isStaffWith(actor, ['vetting_reviewer', 'qa_lead', 'ts_lead']),
  handler: async (ctx, input) => {
    // RLS: a staff member who cannot read the application (field scope) sees nothing.
    const app = await getApplication(ctx.tx, input.applicationId);
    if (!app) return vfail('notFound');
    return ctx.asWriter('vetting', async (w) => {
      const noteId = await insertCaseNote(w, { applicationId: app.id, authorId: ctx.actor.userId as string, body: input.body });
      await ctx.recordAudit({ action: 'create', objectType: 'case_note', objectId: noteId, subjectPractitionerId: app.practitionerId });
      return ok({ noteId });
    });
  },
});

