/**
 * record.FinaliseRecordEntry (19 §3.1, §4.1 items 4–6): on `staffing.placement.ended` (and the nightly finalise
 * sweep) the in-progress engagement entry is frozen with facts gathered from 14, 13, 15 and 16 before the write,
 * bound to the effective description and, when that description is resolved, given its verify code. A pending
 * client proposal leaves the entry `pending_client` with no code until approval, decline or lapse supersedes it.
 */
import { RecordEntryFinalised } from '@pantheons/contracts/record';
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { RECORD_ERRORS } from '../domain/errors';
import { finaliseInProgress, findEntryBySource, findPendingProposal } from '../infra/entries';
import { holderName, issueVerifyCode } from '../infra/issue-code';
import { ensureSectorDefault } from './_ops/descriptions';
import { engagementTerms } from './_ops/terms';
import { gatherEngagementFacts } from './_ops/entries';
import { fail, isAnySystem, typed } from './_support';

export const FinaliseRecordEntry = defineCommand({
  name: 'record.FinaliseRecordEntry',
  input: z.object({ placementId: z.uuid() }),
  output: z.object({ entryId: z.uuid(), descriptionState: z.enum(['pending_client', 'resolved']), codeIssued: z.boolean(), alreadyFinal: z.boolean() }),
  consequential: false,
  errors: ['RECORD.ENTRY_NOT_IN_PROGRESS', 'RECORD.FACTS_SCHEMA_INVALID', 'RECORD.UPSTREAM_UNAVAILABLE'],
  authorize: isAnySystem,
  handler: async (ctx, input) => {
    const entry = await findEntryBySource(ctx.tx, 'placement', input.placementId);
    if (!entry) return fail({ ...RECORD_ERRORS.entryNotInProgress, details: { reason: 'no_entry_for_placement' } });
    if (entry.status !== 'in_progress') {
      return ok({ entryId: entry.id, descriptionState: entry.description_state ?? 'resolved', codeIssued: false, alreadyFinal: true });
    }
    const bundle = await gatherEngagementFacts(ctx, input.placementId);
    if (!bundle.ok) return bundle;
    if (!bundle.value.ended) return fail({ ...RECORD_ERRORS.entryNotInProgress, details: { reason: 'placement_not_ended' } });
    const terms = await engagementTerms(ctx, bundle.value.engagementId);
    if (!terms.ok) return terms;
    const name = await holderName(ctx, entry.practitioner_id);
    return ctx.asWriter('record', async (w) => {
      const effective = await ensureSectorDefault(w, bundle.value.engagementId, terms.value);
      const pending = await findPendingProposal(w, bundle.value.engagementId);
      const state = pending ? 'pending_client' : 'resolved';
      const final = await finaliseInProgress(w, entry.id, {
        facts: bundle.value.facts,
        endedOn: bundle.value.endedOn,
        recordDescriptionId: effective.id,
        descriptionState: state,
        role: bundle.value.role,
        startedOn: bundle.value.startedOn,
      });
      if (!final) return fail(RECORD_ERRORS.conflict);
      let codeIssued = false;
      if (state === 'resolved') {
        const code = await issueVerifyCode(w, { type: 'record_entry', id: final.id }, { now: ctx.now, holderName: name });
        if (!code.ok && code.error.code !== RECORD_ERRORS.noActiveSigningKey.code) return code;
        codeIssued = code.ok;
      }
      const emitted = await ctx.emit(
        RecordEntryFinalised,
        {
          entry_id: typed.entry(final.id),
          lineage_id: typed.entry(final.lineage_id),
          entry_type: 'engagement',
          engagement_id: typed.engagement(bundle.value.engagementId),
          description_state: state,
        },
        { aggregateId: final.id, subjectPractitionerId: final.practitioner_id },
      );
      if (!emitted.ok) return emitted;
      return ok({ entryId: final.id, descriptionState: state, codeIssued, alreadyFinal: false });
    });
  },
});
