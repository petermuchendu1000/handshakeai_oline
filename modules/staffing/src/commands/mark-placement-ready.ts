/** staffing.MarkPlacementReady (14 §3.10; E-20, E-23): system; production briefs follow `staffing.placement.ready` (R-040). */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isSystemActor } from '../domain/authz';
import { markReadyIfDue } from './_ready';

export const MarkPlacementReady = defineCommand({
  name: 'staffing.MarkPlacementReady',
  input: z.object({ placementId: z.uuid() }),
  output: z.object({ ready: z.boolean() }),
  consequential: false,
  authorize: isSystemActor,
  handler: async (ctx, input) => {
    const r = await markReadyIfDue(ctx, input.placementId);
    return r.ok ? ok(r.value) : r;
  },
});
