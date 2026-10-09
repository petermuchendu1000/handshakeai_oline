/**
 * quality.FinaliseItemVerdict (16 §5.1, §4.4; L-13): system on `work.item.authored` (all required authorings
 * terminal) and after challenge or reference changes; or a Referee / Standards Author with the decided values of an
 * `item_adjudication` / escalation review. When consensus fails it queues an `item_adjudication` review need.
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isPractitioner } from '../infra/access';
import { decideReview, reviewById } from '../infra/reviews';
import { guarded } from '../infra/sql';
import { qfail } from './common';
import { finaliseItem } from './finalise-core';

export const FinaliseItemVerdict = defineCommand({
  name: 'quality.FinaliseItemVerdict',
  input: z.object({
    itemId: z.uuid(),
    reason: z.enum(['initial', 'challenge_outcome', 'reference_correction', 'lab_issue_rework']).default('initial'),
    adjudication: z.object({ reviewId: z.uuid(), values: z.record(z.string(), z.union([z.string(), z.number()])) }).optional(),
  }),
  output: z.object({ outcome: z.string(), itemVerdictId: z.string().nullable(), versionNo: z.number().int().nullable(), units: z.array(z.string()) }),
  consequential: false,
  authorize: (actor) => isSystem(actor) || isPractitioner(actor),
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      let decided: { values: Record<string, string | number>; howReached: 'referee' | 'escalated'; reviewId: string } | undefined;
      if (input.adjudication) {
        const r = await reviewById(w, input.adjudication.reviewId, true);
        if (!r || r.itemId !== input.itemId || r.refereePractitionerId !== ctx.actor.practitionerId || r.status !== 'in_progress' || !['item_adjudication', 'escalation'].includes(r.reviewKind)) return qfail('notFound');
        decided = { values: input.adjudication.values, howReached: r.reviewKind === 'escalation' ? 'escalated' : 'referee', reviewId: r.id };
      } else if (!isSystem(ctx.actor)) return qfail('notFound');
      return guarded(w, async (sql) => {
        if (decided) await decideReview(sql, decided.reviewId, { decision: 'approved', band: 'meets', outcomeType: 'approved', coverMessage: null, isExemplary: false, decidedAt: ctx.now });
        const out = await finaliseItem(ctx, sql, w, input.itemId, input.reason, decided);
        if (!out.ok) return out;
        const v = out.value;
        return ok({ outcome: v.kind, itemVerdictId: v.kind === 'finalised' ? v.itemVerdictId : null, versionNo: v.kind === 'finalised' ? v.versionNo : null, units: v.kind === 'needs_adjudication' ? v.units : [] });
      });
    }),
});
