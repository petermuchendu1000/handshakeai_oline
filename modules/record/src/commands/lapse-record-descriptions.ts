/**
 * record.LapseRecordDescriptions (job `record.lapse_record_descriptions`, 19 §3.2): proposals past approval_due_on
 * lapse and the sector default simply remains. Entries waiting on the proposal must still become verifiable, which
 * needs a new version; the schema requires a DR for every supersession, so the job records a system DR
 * `RECORD/supersede` with reason `RECORD/description_lapsed` [decided in build: 19 says the lapse itself is not a
 * decision; the DR records only the mechanical supersession; reported].
 */
import { RecordDescriptionLapsed } from '@pantheons/contracts/record';
import { defineCommand, isSystem, ok, toUuid } from '@pantheons/kernel';
import { z } from 'zod';
import { dayOf } from '../domain/calendar';
import { decideDescription, findEffectiveDescription, listLapsableProposals } from '../infra/entries';
import { decide } from './_ops/decisions';
import { affectedEntries, rebindEntries } from './_ops/descriptions';
import { typed } from './_support';

export const LAPSE_RECORD_DESCRIPTIONS_JOB = 'record.lapse_record_descriptions';

export const LapseRecordDescriptions = defineCommand({
  name: 'record.LapseRecordDescriptions',
  input: z.object({ batchSize: z.number().int().min(1).max(500).default(100) }),
  output: z.object({ lapsed: z.number().int() }),
  consequential: false,
  authorize: (actor) => isSystem(actor, LAPSE_RECORD_DESCRIPTIONS_JOB),
  handler: async (ctx, input) => {
    const due = await listLapsableProposals(ctx.tx, dayOf(ctx.now), input.batchSize);
    let lapsed = 0;
    for (const d of due) {
      const affected = await affectedEntries(ctx, d.engagement_id, (e) => e.description_state === 'pending_client');
      const result = await ctx.asWriter('record', async (w) => {
        if (!(await decideDescription(w, d.id, null, 'lapsed', { userId: null, drId: null }))) return ok(false);
        if (affected.entries.length > 0) {
          const effective = await findEffectiveDescription(w, d.engagement_id);
          if (effective) {
            const dr = await decide(ctx, {
              action: 'RECORD/supersede',
              reasonCode: 'RECORD/description_lapsed',
              reasoning: 'The client did not answer the Record description proposal in time; entries are resolved on the sector default.',
              subject: { type: 'record_description', id: d.id },
              labOrgId: d.lab_org_id,
              commitments: ['C11'],
              proposedByRule: LAPSE_RECORD_DESCRIPTIONS_JOB,
            });
            if (!dr.ok) return dr;
            const n = await rebindEntries(ctx, w, affected, { descriptionId: effective.id, reason: 'description_approved', drId: toUuid(dr.value.decisionRecordId) });
            if (!n.ok) return n;
          }
        }
        const emitted = await ctx.emit(
          RecordDescriptionLapsed,
          { description_id: typed.description(d.id), engagement_id: typed.engagement(d.engagement_id) },
          { aggregateId: d.id, tenantId: d.lab_org_id },
        );
        if (!emitted.ok) return emitted;
        return ok(true);
      });
      if (!result.ok) return result;
      if (result.value) lapsed += 1;
    }
    return ok({ lapsed });
  },
});
