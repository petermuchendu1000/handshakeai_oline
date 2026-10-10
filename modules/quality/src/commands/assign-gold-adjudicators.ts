/**
 * quality.AssignGoldAdjudicators (16 §5.1, §4.5 step 1; A-13): field-qualified Referees adjudicate independently,
 * each paid in a work session: one `quality.adjudication.assigned` per adjudicator (15 opens the session, R-038).
 * Re-adjudication needs fresh adjudicators who did not set the original reference.
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { QualityAdjudicationAssigned } from '@pantheons/contracts/quality';
import { z } from 'zod';
import { isQaLead } from '../infra/access';
import { adjudicationsOf, goldItemById, goldSetById, versionById } from '../infra/gold';
import { activeQualificationsInFields } from '../infra/referees';
import { guarded } from '../infra/sql';
import { qfail, tid } from './common';
import { canAuthorGold } from './gold-common';

export const AssignGoldAdjudicators = defineCommand({
  name: 'quality.AssignGoldAdjudicators',
  input: z.object({ goldItemId: z.uuid(), round: z.enum(['initial', 're_adjudication']), practitionerIds: z.array(z.uuid()).min(1).max(10) }),
  output: z.object({ assigned: z.number().int() }),
  consequential: false,
  errors: ['QUALITY.ADJUDICATOR_NOT_ELIGIBLE'],
  authorize: (a) => isSystem(a) || isQaLead(a),
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const item = await goldItemById(w, input.goldItemId);
      if (!item) return qfail('notFound');
      const version = await versionById(w, item.goldSetVersionId, true);
      const set = version ? await goldSetById(w, version.goldSetId) : null;
      if (!set) return qfail('notFound');
      if (!isSystem(ctx.actor) && !(await canAuthorGold(ctx, w, set))) return qfail('notFound');
      const eligible = new Set((await activeQualificationsInFields(w, [set.fieldId])).map((q) => q.practitionerId));
      const prior = new Set((await adjudicationsOf(w, [item.id])).map((a) => a.adjudicatorPractitionerId).filter((x): x is string => x !== null));
      for (const p of input.practitionerIds) {
        if (!eligible.has(p) || (input.round === 're_adjudication' && prior.has(p))) return qfail('adjudicatorNotEligible', { reason: !eligible.has(p) ? 'not_field_qualified' : 'set_original_reference' });
      }
      return guarded(w, async () => {
        for (const p of input.practitionerIds) {
          const e = await ctx.emit(QualityAdjudicationAssigned, { gold_item_id: tid('gld', item.id), round: input.round, adjudicator_practitioner_id: tid('prc', p), field_id: tid('fld', set.fieldId), ...(set.labOrgId ? { lab_org_id: tid('lab', set.labOrgId) } : {}) }, { aggregateId: item.id, tenantId: set.labOrgId, subjectPractitionerId: p });
          if (!e.ok) return e;
        }
        return ok({ assigned: input.practitionerIds.length });
      });
    }),
});
