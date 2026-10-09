/**
 * record.UpdateRecordSettings (19 §5.1, E-36): the owner's Record defaults. The masthead is always a public section;
 * hidden credentials must be the owner's own verified credentials (11 keeps using them for matching, D-18).
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { RECORD_ERRORS } from '../domain/errors';
import { normaliseSections, PUBLIC_SECTIONS, VISIBILITIES } from '../domain/sharing';
import { ensureSettings, updateSettings } from '../infra/entries';
import { ProfileListRecordCredentials } from '../infra/upstream';
import { emitHandleChanged } from './_ops/handles';
import { fail, isPractitioner, ownPractitionerId } from './_support';

export const UpdateRecordSettings = defineCommand({
  name: 'record.UpdateRecordSettings',
  input: z.object({
    defaultVisibility: z.enum(VISIBILITIES).optional(),
    publicSections: z.array(z.enum(PUBLIC_SECTIONS)).optional(),
    showHours: z.boolean().optional(),
    showReviewSummariesPublicly: z.boolean().optional(),
    hiddenCredentialIds: z.array(z.uuid()).max(50).optional(),
    lockVersion: z.number().int().nonnegative(),
  }),
  output: z.object({ updated: z.boolean() }),
  consequential: false,
  errors: ['RECORD.CONFLICT', 'RECORD.CREDENTIAL_NOT_OWN'],
  authorize: isPractitioner,
  handler: async (ctx, input) => {
    const practitionerId = ownPractitionerId(ctx);
    if (input.hiddenCredentialIds && input.hiddenCredentialIds.length > 0) {
      const creds = await ctx.query(ProfileListRecordCredentials, ctx.tx, { practitionerId });
      if (!creds.ok) return fail({ ...RECORD_ERRORS.upstreamUnavailable, details: { cause: creds.error.code } });
      const own = new Set(creds.value.map((c) => c.credentialId));
      if (input.hiddenCredentialIds.some((id) => !own.has(id))) return fail(RECORD_ERRORS.credentialNotOwn);
    }
    return ctx.asWriter('record', async (w) => {
      await ensureSettings(w, practitionerId);
      const updated = await updateSettings(w, practitionerId, input.lockVersion, {
        ...(input.defaultVisibility ? { default_visibility: input.defaultVisibility } : {}),
        ...(input.publicSections ? { public_sections: normaliseSections(input.publicSections) } : {}),
        ...(input.showHours !== undefined ? { show_hours: input.showHours } : {}),
        ...(input.showReviewSummariesPublicly !== undefined ? { show_review_summaries_publicly: input.showReviewSummariesPublicly } : {}),
        ...(input.hiddenCredentialIds ? { hidden_credential_ids: input.hiddenCredentialIds } : {}),
      });
      if (!updated) return fail(RECORD_ERRORS.conflict);
      const changed = await emitHandleChanged(ctx, w, practitionerId);
      if (!changed.ok) return changed;
      return ok({ updated: true });
    });
  },
});
