/** staffing.StartPlacement (14 §3.10; E-18, E-20, A-08): system, once every practitioner signature is present. */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isSystemActor } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { startPlacement } from './_placement-start';

export const StartPlacement = defineCommand({
  name: 'staffing.StartPlacement',
  input: z.object({ offerId: z.uuid() }),
  output: z.object({ placementId: z.uuid().nullable(), withdrawn: z.boolean() }),
  consequential: true,
  reasonFamily: 'PLACEMENT',
  commitments: ['C3', 'C19'],
  errors: [STAFFING_ERRORS.engagementClosed.code, STAFFING_ERRORS.documentChanged.code],
  authorize: isSystemActor,
  handler: async (ctx, input) => {
    const r = await startPlacement(ctx, input.offerId);
    return r.ok ? ok(r.value) : r;
  },
});
