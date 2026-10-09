/**
 * record.SetEntryVisibility (19 §4.3 item 1; C13, C15): per-lineage visibility and display opt-ins. Only final
 * entries can be `link` or `public` (REC-16); the client name only where the bound description allows named credit
 * (REC-5); while an authenticity review pauses sharing, entries finalised after the pause stay private (§4.3 item 5).
 */
import { RecordEntryVisibilityChanged } from '@pantheons/contracts/record';
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { RECORD_ERRORS } from '../domain/errors';
import { mayShare, VISIBILITIES } from '../domain/sharing';
import { findCurrentVersion, findDescription, findSettings, findVisibility, updateVisibility } from '../infra/entries';
import { emitHandleChanged } from './_ops/handles';
import { fail, isPractitioner, ownPractitionerId, typed } from './_support';

export const SetEntryVisibility = defineCommand({
  name: 'record.SetEntryVisibility',
  input: z.object({
    lineageId: z.uuid(),
    visibility: z.enum(VISIBILITIES),
    showClientName: z.boolean().default(false),
    showOutcomeReason: z.boolean().default(false),
    showHours: z.boolean().default(false),
    lockVersion: z.number().int().nonnegative(),
  }),
  output: z.object({ lineageId: z.uuid(), visibility: z.enum(VISIBILITIES) }),
  consequential: false,
  errors: ['RECORD.ENTRY_NOT_SHAREABLE', 'RECORD.NAMED_CREDIT_NOT_PERMITTED', 'RECORD.VISIBILITY_PAUSED', 'RECORD.CONFLICT'],
  authorize: isPractitioner,
  handler: async (ctx, input) => {
    const practitionerId = ownPractitionerId(ctx);
    const entry = await findCurrentVersion(ctx.tx, input.lineageId);
    const current = await findVisibility(ctx.tx, input.lineageId);
    if (!entry || !current || entry.practitioner_id !== practitionerId) return fail(RECORD_ERRORS.notFound);
    if (input.visibility !== 'private') {
      const settings = await findSettings(ctx.tx, practitionerId);
      const verdict = mayShare(
        { status: entry.status, finalisedAt: entry.finalised_at },
        { paused: settings?.pause_new_public_sharing ?? false, pausedSince: settings?.pause_started_at ?? null },
      );
      if (verdict === 'not_shareable') return fail(RECORD_ERRORS.entryNotShareable);
      if (verdict === 'paused' && current.visibility === 'private') return fail(RECORD_ERRORS.visibilityPaused);
    }
    if (input.showClientName) {
      const d = entry.record_description_id ? await findDescription(ctx.tx, entry.record_description_id) : null;
      if (!d?.named_credit_allowed) return fail(RECORD_ERRORS.namedCreditNotPermitted);
    }
    return ctx.asWriter('record', async (w) => {
      const updated = await updateVisibility(w, input.lineageId, input.lockVersion, {
        visibility: input.visibility,
        showClientName: input.showClientName,
        showOutcomeReason: input.showOutcomeReason,
        showHours: input.showHours,
      });
      if (!updated) return fail(RECORD_ERRORS.conflict);
      const emitted = await ctx.emit(
        RecordEntryVisibilityChanged,
        { lineage_id: typed.entry(input.lineageId), from: current.visibility, to: input.visibility },
        { aggregateId: input.lineageId, subjectPractitionerId: practitionerId },
      );
      if (!emitted.ok) return emitted;
      const changed = await emitHandleChanged(ctx, w, practitionerId);
      if (!changed.ok) return changed;
      return ok({ lineageId: input.lineageId, visibility: input.visibility });
    });
  },
});
