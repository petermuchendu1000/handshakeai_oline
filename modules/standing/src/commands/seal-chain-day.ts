/**
 * `standing.SealChainDay` (18 §3.6, §4.7; 31 §6.4), job `standing.seal_chain_day` at 00:15 UTC: seals yesterday and
 * any unsealed earlier day, oldest first. A day with no DRs is still sealed so the day-root chain has no gaps.
 * The kernel SQL takes the DR insert's day lock before reading the last row (35 R-115(b)).
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { daysToSeal } from '../domain/chain';
import { earliestDrDay, lastSealedDay } from '../infra/chain-repo';
import { withKernelCall } from '../infra/kernel-sql';
import { readNumber } from '../infra/parameters';

export const SEAL_CHAIN_DAY_JOB = 'standing.seal_chain_day';

export const SealChainDay = defineCommand({
  name: 'standing.SealChainDay',
  consequential: false,
  input: z.object({ maxDays: z.number().int().min(1).max(366).default(31) }),
  output: z.object({ sealed: z.array(z.string()) }),
  errors: ['STANDING.CHAIN_DAY_NOT_ENDED', 'STANDING.PREVIOUS_DAY_NOT_SEALED'],
  authorize: (actor) => isSystem(actor, SEAL_CHAIN_DAY_JOB),
  handler: async (ctx, input) => {
    const grace = await readNumber(ctx, 'standing.chain_seal_grace_minutes');
    if (!grace.ok) return grace;
    const days = daysToSeal({
      lastSealed: await lastSealedDay(ctx.tx),
      earliestDrDay: await earliestDrDay(ctx.tx),
      nowMs: Date.parse(ctx.now),
      graceMinutes: grace.value,
      max: input.maxDays,
    });
    const sealed: string[] = [];
    for (const day of days) {
      const result = await withKernelCall(ctx.tx, 'standing', (sql) => sql`select standing.seal_chain_day(${day}::date, ${grace.value})`);
      if (!result.ok) return result;
      sealed.push(day);
    }
    return ok({ sealed });
  },
});

