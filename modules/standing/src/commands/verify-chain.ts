/**
 * `standing.VerifyChain` (18 §3.6, §4.7 step 3; 31 §6.5), jobs `standing.verify_chain` (02:30 UTC: yesterday plus
 * `standing.chain_verify_sample_days` random earlier days) and `standing.verify_chain_full` (Sundays 03:30 UTC: every
 * sealed day). Each day is checked twice, by the in-database verifier and by the TypeScript one over the same rows,
 * and its stored receipts must commit to the day root once the day is anchored. Never changes a day's status; writes
 * `decision_chain_verifications` and, on any non-`ok` result, emits `standing.chain.verification_failed` (26 opens
 * the P1 integrity incident, 35 R-050).
 */
import { StandingChainVerificationFailed } from '@pantheons/contracts/standing';
import { defineCommand, isSystem, ok, type ActorContext } from '@pantheons/kernel';
import { z } from 'zod';
import { receiptCommitsTo } from '../domain/anchoring';
import { addDays, daysToVerify, utcDay, verifyDay, ZERO_ROOT, type VerifyResultCode } from '../domain/chain';
import { chainDay, drRowsOfDay, insertVerification, latestReceipt, previousDayRoot, sealedDays, verifyDayInDb } from '../infra/chain-repo';
import { webSha256Hex } from '../infra/crypto';
import { readNumber } from '../infra/parameters';

export const VERIFY_CHAIN_JOB = 'standing.verify_chain';
export const VERIFY_CHAIN_FULL_JOB = 'standing.verify_chain_full';
/** Recorded on every verification row (`verifier_version`): the algorithm, not the release. */
export const VERIFIER_VERSION = 'standing-verify/hv1+db';

const dayResult = z.object({ chainDay: z.string(), runKind: z.enum(['daily', 'sample', 'full']), result: z.enum(['ok', 'row_mismatch', 'day_root_mismatch', 'anchor_mismatch', 'gap']), firstBadDrId: z.string().nullable(), checkedRows: z.number().int() });

/** Deterministic pick from the run instant (no Math.random in commands): a 32-bit LCG. */
function picker(seed: number): (n: number) => number {
  let s = seed >>> 0;
  return (n) => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s % n;
  };
}

export const VerifyChain = defineCommand({
  name: 'standing.VerifyChain',
  consequential: false,
  input: z.object({ mode: z.enum(['daily', 'full']).default('daily') }),
  output: z.object({ results: z.array(dayResult) }),
  authorize: (actor: ActorContext, input) => isSystem(actor, input.mode === 'full' ? VERIFY_CHAIN_FULL_JOB : VERIFY_CHAIN_JOB),
  handler: async (ctx, input) => {
    const sealed = await sealedDays(ctx.tx);
    let plan: { day: string; runKind: 'daily' | 'sample' | 'full' }[];
    if (input.mode === 'full') {
      plan = sealed.map((day) => ({ day, runKind: 'full' as const }));
    } else {
      const sample = await readNumber(ctx, 'standing.chain_verify_sample_days');
      if (!sample.ok) return sample;
      plan = daysToVerify({ sealedDays: sealed, yesterday: addDays(utcDay(Date.parse(ctx.now)), -1), sample: sample.value, pick: picker(Date.parse(ctx.now)) });
    }
    const results: z.infer<typeof dayResult>[] = [];
    for (const { day, runKind } of plan) {
      const row = await chainDay(ctx.tx, day);
      if (!row) continue;
      const db = await verifyDayInDb(ctx.tx, day);
      let result = db.result as VerifyResultCode;
      let firstBad = db.first_bad_dr_id;
      let checked = db.checked_rows;
      if (result === 'ok') {
        const ts = await verifyDay(webSha256Hex, row, await drRowsOfDay(ctx.tx, day), (await previousDayRoot(ctx.tx, day)) ?? ZERO_ROOT);
        result = ts.result;
        firstBad = ts.firstBadDrId;
        checked = ts.checkedRows;
      }
      if (result === 'ok' && (row.status === 'anchored' || row.status === 'confirmed')) {
        const receipts = await Promise.all((['freetsa_rfc3161', 'opentimestamps'] as const).map(async (p) => ({ p, r: await latestReceipt(ctx.tx, row.id, p) })));
        const any = receipts.filter((x) => x.r !== null);
        if (any.length === 0 || any.some((x) => !receiptCommitsTo(x.p, (x.r as { receipt: Uint8Array }).receipt, row.day_root_sha256))) result = 'anchor_mismatch';
      }
      await ctx.asWriter('standing', async (w) => {
        await insertVerification(w, { chainDayId: row.id, runKind, result, firstBadDrId: firstBad, checkedRows: checked, verifierVersion: VERIFIER_VERSION });
        if (result !== 'ok') {
          const emitted = await ctx.emit(StandingChainVerificationFailed, { chain_day: day, result, first_bad_dr_id: firstBad ?? row.last_dr_id ?? row.id }, { aggregateId: row.id });
          if (!emitted.ok) throw new Error(emitted.error.code);
        }
      });
      results.push({ chainDay: day, runKind, result, firstBadDrId: firstBad, checkedRows: checked });
    }
    return ok({ results });
  },
});
