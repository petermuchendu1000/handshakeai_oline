/**
 * record.RefreshEntryFacts (19 §3.1, §4.1 item 3): re-reads the facts of an `in_progress` engagement entry through the
 * owners' queries so the owner view stays current. No event; stale facts show their as-of time on E-35.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { RECORD_ERRORS } from '../domain/errors';
import { findEntry, findEntryBySource, refreshInProgressFacts } from '../infra/entries';
import { gatherEngagementFacts } from './_ops/entries';
import { fail, isAnySystem } from './_support';

export const RefreshEntryFacts = defineCommand({
  name: 'record.RefreshEntryFacts',
  input: z.union([z.object({ entryId: z.uuid() }), z.object({ placementId: z.uuid() })]),
  output: z.object({ refreshed: z.boolean() }),
  consequential: false,
  errors: ['RECORD.CONFLICT', 'RECORD.UPSTREAM_UNAVAILABLE'],
  authorize: isAnySystem,
  handler: async (ctx, input) => {
    const entry = 'entryId' in input ? await findEntry(ctx.tx, input.entryId) : await findEntryBySource(ctx.tx, 'placement', input.placementId);
    if (!entry || entry.status !== 'in_progress') return ok({ refreshed: false });
    const bundle = await gatherEngagementFacts(ctx, entry.source_id);
    if (!bundle.ok) return bundle;
    const updated = await ctx.asWriter('record', (w) => refreshInProgressFacts(w, entry.id, entry.lock_version, { ...bundle.value.facts, outcome_category: null }));
    if (!updated) return fail(RECORD_ERRORS.conflict);
    return ok({ refreshed: true });
  },
});
