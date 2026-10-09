/**
 * staffing.PublishExpectedWaits, job `staffing.publish_expected_waits` (14 §7): the computed wait of every panel
 * through PublishExpectedWait as the system (never shorter than computed, I-4); published values stay unchanged on
 * failure.
 */
import { defineCommand, executeCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isSystemActor } from '../domain/authz';
import { listPanels } from '../infra/panels-repo';
import { envOf } from './_env';
import { PublishExpectedWait } from './publish-expected-wait';

export const PublishExpectedWaits = defineCommand({
  name: 'staffing.PublishExpectedWaits',
  input: z.object({}),
  output: z.object({ published: z.number().int(), failed: z.number().int() }),
  consequential: false,
  authorize: isSystemActor,
  handler: async (ctx) => {
    let published = 0;
    let failed = 0;
    for (const panel of await listPanels(ctx.tx)) {
      const r = await executeCommand(PublishExpectedWait, envOf(ctx), { panelId: panel.id });
      if (r.ok) published += r.value.publicationId === null ? 0 : 1;
      else failed += 1;
    }
    return ok({ published, failed });
  },
});
