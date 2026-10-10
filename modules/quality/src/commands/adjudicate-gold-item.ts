/**
 * quality.AdjudicateGoldItem (16 §5.1, §3.7, §4.5; A-13): one independent verdict on a candidate or a disputed
 * item. With ≥ `quality.min_adjudicators` identical Referee verdicts the item becomes `active`; otherwise a
 * Standards Author resolves with a rationale. For client sets, unanimous disagreement with the lab's value disputes
 * the item so practitioners are never measured against it (§4.5 step 2). `quality.gold_item.adjudicated` closes the
 * adjudicator's paid session (R-038).
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { QualityGoldItemAdjudicated, QualityGoldItemDisputed } from '@pantheons/contracts/quality';
import { z } from 'zod';
import { adjudicationOutcome } from '../domain/gold';
import { isPractitioner, practitionerIdOf } from '../infra/access';
import { activateGoldItem, adjudicationsOf, disputeGoldItem, goldItemById, goldSetById, insertAdjudication, reactivateGoldItem, setGoldItemCounts, versionById } from '../infra/gold';
import { qualificationsOf } from '../infra/referees';
import { guarded, storeText } from '../infra/sql';
import { param, qfail, tid } from './common';

export const AdjudicateGoldItem = defineCommand({
  name: 'quality.AdjudicateGoldItem',
  input: z.object({ goldItemId: z.uuid(), round: z.enum(['initial', 're_adjudication']), values: z.record(z.string(), z.union([z.string(), z.number()])), rationale: z.string().trim().min(1).max(5000), workSessionId: z.uuid().nullable().default(null) }),
  output: z.object({ adjudicationId: z.uuid(), itemStatus: z.string(), consensus: z.boolean() }),
  consequential: false,
  errors: ['QUALITY.ADJUDICATOR_NOT_ELIGIBLE'],
  authorize: isPractitioner,
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const me = practitionerIdOf(ctx.actor);
      const item = await goldItemById(w, input.goldItemId);
      if (!item || !['candidate', 'disputed'].includes(item.status)) return qfail('invalidTransition');
      const version = await versionById(w, item.goldSetVersionId, true);
      const set = version ? await goldSetById(w, version.goldSetId) : null;
      if (!set) return qfail('notFound');
      const qual = (await qualificationsOf(w, me)).find((q) => q.fieldId === set.fieldId && q.status === 'active');
      if (!qual) return qfail('adjudicatorNotEligible', { reason: 'not_field_qualified' });
      const prior = await adjudicationsOf(w, [item.id]);
      if (input.round === 're_adjudication' && prior.some((a) => a.adjudicatorPractitionerId === me && a.round === 'initial')) return qfail('adjudicatorNotEligible', { reason: 'set_original_reference' });
      if (prior.some((a) => a.adjudicatorPractitionerId === me && a.round === input.round)) return qfail('adjudicatorNotEligible', { reason: 'already_adjudicated' });
      const min = await param(ctx, 'quality.min_adjudicators');
      if (!min.ok) return min;
      const role: 'referee' | 'standards_author' = qual.levelSource === 'referee' ? 'referee' : prior.filter((a) => a.round === input.round && a.role === 'referee').length >= min.value ? 'standards_author' : 'referee';
      return guarded(w, async (sql) => {
        const hash = await storeText(sql, input.rationale, set.labOrgId);
        const id = await insertAdjudication(sql, { labOrgId: set.labOrgId, goldItemId: item.id, practitionerId: me, userId: ctx.actor.userId as string, role, round: input.round, values: input.values, rationaleSha256: hash, workSessionId: input.workSessionId });
        const all = [...prior.map((a) => ({ adjudicatorUserId: a.adjudicatorUserId, role: a.role, round: a.round, values: a.values })), { adjudicatorUserId: ctx.actor.userId as string, role, round: input.round, values: input.values }];
        const outcome = adjudicationOutcome(all, input.round, min.value);
        let status = item.status;
        const referees = all.filter((a) => a.round === input.round && a.role === 'referee').length;
        if (outcome.kind === 'consensus' || outcome.kind === 'resolved_by_standards_author' || outcome.kind === 'lab_reference_disputed') {
          if (item.status === 'disputed') {
            await reactivateGoldItem(sql, item.id);
            await setGoldItemCounts(sql, item.id, referees, outcome.agreementBps);
          } else {
            await activateGoldItem(sql, item.id, outcome.values, input.rationale, referees, outcome.agreementBps);
          }
          status = 'active';
          if (outcome.kind === 'lab_reference_disputed') {
            await disputeGoldItem(sql, item.id, ctx.now);
            status = 'disputed';
            const d = await ctx.emit(QualityGoldItemDisputed, { gold_item_id: tid('gld', item.id), source: 'lab_reference_disagreement' }, { aggregateId: item.id, tenantId: set.labOrgId });
            if (!d.ok) return d;
          }
        } else {
          await setGoldItemCounts(sql, item.id, referees, outcome.kind === 'needs_standards_author' ? outcome.agreementBps : null);
        }
        const e = await ctx.emit(QualityGoldItemAdjudicated, { gold_item_id: tid('gld', item.id), round: input.round, adjudicator_practitioner_id: tid('prc', me), consensus_reached: status === 'active' }, { aggregateId: item.id, tenantId: set.labOrgId, subjectPractitionerId: me });
        if (!e.ok) return e;
        return ok({ adjudicationId: id, itemStatus: status, consensus: status === 'active' });
      });
    }),
});
