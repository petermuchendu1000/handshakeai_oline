/**
 * record.CreateSectorDefault (19 §3.2, §5.1): on `labs.engagement.opened` the engagement gets an approved
 * `sector_default` description ("Expert evaluation engagement, [sector]"), so no entry is ever without an NDA-safe
 * title (C11, C13). No DR: nothing about a practitioner is decided yet.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { ensureSectorDefault } from './_ops/descriptions';
import { engagementTerms } from './_ops/terms';
import { isAnySystem } from './_support';

export const CreateSectorDefault = defineCommand({
  name: 'record.CreateSectorDefault',
  input: z.object({ engagementId: z.uuid() }),
  output: z.object({ descriptionId: z.uuid() }),
  consequential: false,
  errors: ['RECORD.UPSTREAM_UNAVAILABLE'],
  authorize: isAnySystem,
  handler: async (ctx, input) => {
    const terms = await engagementTerms(ctx, input.engagementId);
    if (!terms.ok) return terms;
    const d = await ctx.asWriter('record', (w) => ensureSectorDefault(w, input.engagementId, terms.value));
    return ok({ descriptionId: d.id });
  },
});
