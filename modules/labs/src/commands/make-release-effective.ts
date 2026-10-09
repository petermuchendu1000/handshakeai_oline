/** `labs.MakeReleaseEffective` (13 §5.1.4; job `labs.make_release_effective`, every 5 minutes): every due `published` release, or one named release. */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { labsCodes } from '../domain/errors';
import { dueReleases } from '../infra/standards-repo';
import { isSystemActor } from './_shared';
import { makeEffectiveInTx } from './_release-effective';

export const MAKE_RELEASE_EFFECTIVE_JOB = 'labs.make_release_effective';

export const MakeReleaseEffective = defineCommand({
  name: 'labs.MakeReleaseEffective',
  input: z.object({ standardReleaseId: z.uuid().nullable().default(null), batchSize: z.number().int().min(1).max(200).default(50) }),
  output: z.object({ effective: z.number().int() }),
  consequential: false,
  errors: labsCodes(),
  authorize: (actor) => isSystemActor(actor, MAKE_RELEASE_EFFECTIVE_JOB),
  handler: async (ctx, input) =>
    ctx.asWriter('labs', async (w) => {
      const ids = input.standardReleaseId ? [input.standardReleaseId] : (await dueReleases(w, input.batchSize)).map((r) => r.id);
      let effective = 0;
      for (const id of ids) {
        const r = await makeEffectiveInTx(ctx, w, id);
        if (!r.ok) return r;
        if (r.value) effective += 1;
      }
      return ok({ effective });
    }),
});
