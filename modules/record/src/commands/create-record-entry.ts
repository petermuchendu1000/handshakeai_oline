/**
 * record.CreateRecordEntry (19 §3.1, §5.1; REC-1 `record.entries_created_only_from_events`): system only, from
 * upstream facts. A placement start opens an `in_progress` engagement entry; a `qualified` qualification result
 * creates a `final` qualification entry with its verify code. Level and letter entries are written by the level and
 * letter commands in their own transaction through the same operation (`writeNewEntry`). Idempotent on the source.
 * There is no input for free-text facts: every fact is read from the owning module's query.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { findEntryBySource } from '../infra/entries';
import { holderName } from '../infra/issue-code';
import { VettingGetQualificationResult } from '../infra/upstream';
import { RECORD_ERRORS } from '../domain/errors';
import { ensureSectorDefault } from './_ops/descriptions';
import { engagementTerms } from './_ops/terms';
import { gatherEngagementFacts, writeNewEntry } from './_ops/entries';
import { fail, isAnySystem } from './_support';

const output = z.object({ entryId: z.uuid().nullable(), lineageId: z.uuid().nullable(), status: z.string(), created: z.boolean() });

export const CreateRecordEntry = defineCommand({
  name: 'record.CreateRecordEntry',
  input: z.discriminatedUnion('sourceType', [
    z.object({ sourceType: z.literal('placement'), sourceId: z.uuid() }),
    z.object({ sourceType: z.literal('qualification_result'), sourceId: z.uuid(), practitionerId: z.uuid().optional() }),
  ]),
  output,
  consequential: false,
  errors: ['RECORD.FACTS_SCHEMA_INVALID', 'RECORD.UPSTREAM_UNAVAILABLE'],
  authorize: isAnySystem,
  handler: async (ctx, input) => {
    const existing = await findEntryBySource(ctx.tx, input.sourceType, input.sourceId);
    if (existing) return ok({ entryId: existing.id, lineageId: existing.lineage_id, status: existing.status, created: false });

    if (input.sourceType === 'placement') {
      const bundle = await gatherEngagementFacts(ctx, input.sourceId);
      if (!bundle.ok) return bundle;
      const b = bundle.value;
      const terms = await engagementTerms(ctx, b.engagementId);
      if (!terms.ok) return terms;
      const written = await ctx.asWriter('record', async (w) => {
        const description = await ensureSectorDefault(w, b.engagementId, terms.value);
        return writeNewEntry(ctx, w, {
          entryType: 'engagement',
          status: 'in_progress',
          sourceType: 'placement',
          sourceId: input.sourceId,
          practitionerId: b.practitionerId,
          fieldId: b.fieldId,
          engagementId: b.engagementId,
          recordDescriptionId: description.id,
          descriptionState: null,
          role: b.role,
          startedOn: b.startedOn,
          endedOn: null,
          facts: { ...b.facts, outcome_category: null },
          holderName: null,
        });
      });
      if (!written.ok) return written;
      return ok({ entryId: written.value.entry.id, lineageId: written.value.entry.lineage_id, status: written.value.entry.status, created: true });
    }

    if (!input.practitionerId) return fail({ ...RECORD_ERRORS.upstreamUnavailable, details: { cause: 'practitioner_id_missing' } });
    const result = await ctx.query(VettingGetQualificationResult, ctx.tx, { resultId: input.sourceId });
    if (!result.ok) return fail({ ...RECORD_ERRORS.upstreamUnavailable, details: { cause: result.error.code } });
    const q = result.value;
    if (!q?.result) return fail({ ...RECORD_ERRORS.upstreamUnavailable, details: { cause: 'result_not_found' } });
    if (q.result.outcome !== 'qualified') return ok({ entryId: null, lineageId: null, status: 'not_qualified', created: false });
    const practitionerId = input.practitionerId;
    const issuedOn = q.result.issuedAt.slice(0, 10);
    const name = await holderName(ctx, practitionerId);
    const written = await ctx.asWriter('record', (w) =>
      writeNewEntry(ctx, w, {
        entryType: 'qualification',
        status: 'final',
        sourceType: 'qualification_result',
        sourceId: input.sourceId,
        practitionerId,
        fieldId: q.fieldId,
        engagementId: null,
        recordDescriptionId: null,
        descriptionState: null,
        role: null,
        startedOn: issuedOn,
        endedOn: null,
        facts: { qualification_label: q.qualificationName, band_label: q.result?.bandLabel ?? null, passed_on: issuedOn, used_by_engagements: 0 },
        holderName: name,
      }),
    );
    if (!written.ok) return written;
    return ok({ entryId: written.value.entry.id, lineageId: written.value.entry.lineage_id, status: written.value.entry.status, created: true });
  },
});
