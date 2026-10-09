/**
 * staffing.RebuildCandidateFeatures, job `staffing.rebuild_candidate_features` (nightly, 14 §7): every admitted or
 * waitlisted practitioner through RefreshCandidateFeatures; a partial failure keeps the previous rows.
 */
import { defineCommand, executeCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isSystemActor } from '../domain/authz';
import { practitionersToRebuild } from '../infra/features-repo';
import { envOf } from './_env';
import { RefreshCandidateFeatures } from './refresh-candidate-features';

export const RebuildCandidateFeatures = defineCommand({
  name: 'staffing.RebuildCandidateFeatures',
  input: z.object({ limit: z.number().int().min(1).max(5000).default(2000) }),
  output: z.object({ refreshed: z.number().int(), stale: z.number().int() }),
  consequential: false,
  authorize: isSystemActor,
  handler: async (ctx, input) => {
    let refreshed = 0;
    let stale = 0;
    for (const practitionerId of (await practitionersToRebuild(ctx.tx)).slice(0, input.limit)) {
      const r = await executeCommand(RefreshCandidateFeatures, envOf(ctx), { practitionerId });
      if (r.ok && r.value.refreshed) refreshed += 1;
      if (!r.ok || r.value.staleSources.length > 0) stale += 1;
    }
    return ok({ refreshed, stale });
  },
});
