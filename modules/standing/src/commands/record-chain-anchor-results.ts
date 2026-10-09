/**
 * `standing.AnchorChainDay`, step 2 (18 §3.6; 31 §6.4): records each provider's answer as a new anchor row (the
 * `requested` row stays: the table is append-only), stores the receipt, and moves the day to `anchored` when at
 * least one receipt commits to the day root, else to `anchor_failed` (the next run retries up to
 * `standing.anchor_max_attempts`). A receipt that does not commit to the day root is recorded as `failed`.
 */
import { defineCommand, fail, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { dayStatusAfterRound, fromBase64, receiptCommitsTo } from '../domain/anchoring';
import { STANDING_ERRORS } from '../domain/errors';
import { bytesSha256, chainDaysByStatus, insertAnchor, insertReceipt, setDayStatus } from '../infra/chain-repo';
import { ANCHOR_CHAIN_DAY_JOB, ANCHOR_PROVIDERS } from './request-chain-anchors';

const resultSchema = z.object({
  provider: z.enum(ANCHOR_PROVIDERS),
  attemptNo: z.number().int().min(1),
  ok: z.boolean(),
  status: z.enum(['granted', 'pending_confirmation', 'confirmed']).optional(),
  receiptBase64: z.string().max(90_000).optional(),
  providerTime: z.string().datetime({ offset: true }).nullable().optional(),
  failureReason: z.string().max(500).optional(),
});

export const RecordChainAnchorResults = defineCommand({
  name: 'standing.RecordChainAnchorResults',
  consequential: false,
  input: z.object({ chainDayId: z.uuid(), results: z.array(resultSchema).min(1).max(4) }),
  output: z.object({ status: z.enum(['anchored', 'anchor_failed']) }),
  authorize: (actor) => isSystem(actor, ANCHOR_CHAIN_DAY_JOB),
  handler: async (ctx, input) => {
    const day = (await chainDaysByStatus(ctx.tx, ['anchor_pending'], 1000)).find((d) => d.id === input.chainDayId);
    if (!day) return fail({ ...STANDING_ERRORS.conflict, details: { reason: 'chain day is not anchor_pending' } });
    const outcomes: { ok: boolean }[] = [];
    await ctx.asWriter('standing', async (w) => {
      for (const r of input.results) {
        const receipt = r.ok && r.receiptBase64 ? fromBase64(r.receiptBase64) : null;
        const commits = receipt !== null && receiptCommitsTo(r.provider, receipt, day.day_root_sha256);
        const status = commits ? (r.status ?? 'granted') : 'failed';
        const anchorId = await insertAnchor(w, {
          chainDayId: day.id, provider: r.provider, attemptNo: r.attemptNo, status, receiptSha256: commits && receipt ? await bytesSha256(w, receipt) : null,
          providerTime: commits ? (r.providerTime ?? null) : null,
          failureReason: commits ? null : (r.failureReason ?? (receipt ? 'receipt does not commit to the day root' : 'no receipt')).slice(0, 500),
          recordedBy: null,
        });
        if (commits && receipt) await insertReceipt(w, anchorId, receipt);
        outcomes.push({ ok: commits });
      }
      await setDayStatus(w, day.id, 'anchor_pending', dayStatusAfterRound(outcomes));
    });
    return ok({ status: dayStatusAfterRound(outcomes) });
  },
});
