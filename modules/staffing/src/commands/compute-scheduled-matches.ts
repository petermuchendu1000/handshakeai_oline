/** staffing.ComputeScheduledMatches, job `staffing.compute_matches` (nightly, 14 §7): a run for every open listing (13); failures keep the previous run. */
import { defineCommand, executeCommand, fail, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isSystemActor } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { callExternal, LabsListEngagementListings } from '../infra/external';
import { envOf } from './_env';
import { ComputeMatches } from './compute-matches';

export const ComputeScheduledMatches = defineCommand({
  name: 'staffing.ComputeScheduledMatches',
  input: z.object({}),
  output: z.object({ completed: z.number().int(), failed: z.number().int() }),
  consequential: false,
  authorize: isSystemActor,
  handler: async (ctx) => {
    const listings = await callExternal(ctx, LabsListEngagementListings, {});
    if (!listings.ok) return fail(STAFFING_ERRORS.dependency);
    let completed = 0;
    let failed = 0;
    for (const l of listings.value.listings) {
      const r = await executeCommand(ComputeMatches, envOf(ctx), { engagementId: l.engagementId, trigger: 'scheduled' });
      if (r.ok && r.value.status === 'completed') completed += 1;
      else failed += 1;
    }
    return ok({ completed, failed });
  },
});
