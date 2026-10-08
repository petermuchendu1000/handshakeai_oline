/**
 * platform.FinishJobRun (26 §4.4 step 4 "finish job_runs row"): the `/api/jobs/<job>` handler records the outcome
 * of the run it executed. System actor only; writes through writer_platform. [decided in build: 26 §5.1 names the
 * effect but no command; the manifest generator should list it as a job command.]
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { finishJobRun } from '../infra/job-runs';

export const FinishJobRun = defineCommand({
  name: 'platform.FinishJobRun',
  input: z.object({
    runId: z.uuid(),
    status: z.enum(['succeeded', 'failed']),
    outputSummary: z.record(z.string(), z.unknown()).default({}),
    errorCode: z.string().max(80).nullable().default(null),
    errorRef: z.string().regex(/^ERR-[0-9A-HJKMNP-TV-Z]{6}$/).nullable().default(null),
  }),
  consequential: false,
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    await ctx.asWriter('platform', (w) => finishJobRun(w, input));
    return ok({ runId: input.runId });
  },
});
