/**
 * vetting.ProposeDecisionAfterResultRevision (12 §5.1, §4.7 item 1; C8, C10). System, on a revised
 * `vetting.qualification_result.issued`. A decided decline or waitlist whose new band meets the threshold gets a
 * `result_revision` draft for a human; an open draft of an application under review is superseded so the reviewer
 * drafts against the new band. Never an automatic change.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { getApplication } from '../infra/applications-repo';
import { getResult } from '../infra/attempts-repo';
import { getDecision, insertDraft, openDraftFor, supersedeOpenDrafts } from '../infra/decisions-repo';
import { isSystemFor } from './support';

export const ProposeDecisionAfterResultRevision = defineCommand({
  name: 'vetting.ProposeDecisionAfterResultRevision',
  input: z.object({ applicationId: z.uuid(), resultId: z.uuid() }),
  output: z.object({ drafted: z.boolean(), superseded: z.number().int() }),
  consequential: false,
  errors: [],
  authorize: (actor) => isSystemFor(actor, ['vetting.on_qualification_result_issued']),
  handler: async (ctx, input) => {
    const app = await getApplication(ctx.tx, input.applicationId);
    const result = await getResult(ctx.tx, input.resultId);
    if (!app || !result) return ok({ drafted: false, superseded: 0 });
    if (app.status === 'under_review' || app.status === 'information_requested') {
      const n = await ctx.asWriter('vetting', (w) => supersedeOpenDrafts(w, app.id));
      return ok({ drafted: false, superseded: n });
    }
    if (app.status !== 'decided' || app.currentDecisionId === null || result.outcome !== 'qualified') return ok({ drafted: false, superseded: 0 });
    const current = await getDecision(ctx.tx, app.currentDecisionId);
    if (!current || (current.outcome !== 'decline' && current.outcome !== 'waitlist')) return ok({ drafted: false, superseded: 0 });
    if (await openDraftFor(ctx.tx, app.id)) return ok({ drafted: false, superseded: 0 });
    await ctx.asWriter('vetting', (w) =>
      insertDraft(w, {
        applicationId: app.id, origin: 'result_revision', ruleVersion: null, remedyId: null, outcome: 'admit', reasonCode: null, reasoning: null, whatWouldChange: null,
        bandCode: result.bandCode, qualificationResultId: result.id, requestedItems: null, requiresSecondReview: false, preparedBy: null, previewSnapshotSha256: null, capacitySnapshot: null,
      }),
    );
    return ok({ drafted: true, superseded: 0 });
  },
});
