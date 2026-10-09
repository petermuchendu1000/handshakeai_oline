/**
 * `standing.UpgradeOtsReceipt` (18 §3.6; 31 §6.4): records an upgraded OpenTimestamps proof as a new anchor row. When
 * the proof carries a Bitcoin attestation and the day also holds a granted RFC 3161 token for the same root, the day
 * becomes `confirmed` and `standing.chain.anchored` is emitted.
 */
import { StandingChainAnchored } from '@pantheons/contracts/standing';
import { defineCommand, fail, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { fromBase64, otsIsAttested, receiptCommitsTo } from '../domain/anchoring';
import { STANDING_ERRORS } from '../domain/errors';
import { anchorsFor, bytesSha256, chainDaysByStatus, insertAnchor, insertReceipt, latestReceipt, setDayStatus } from '../infra/chain-repo';
import { ANCHOR_CHAIN_DAY_JOB } from './request-chain-anchors';

export const RecordOtsUpgrade = defineCommand({
  name: 'standing.UpgradeOtsReceipt',
  consequential: false,
  input: z.object({ chainDayId: z.uuid(), receiptBase64: z.string().max(90_000) }),
  output: z.object({ dayStatus: z.string(), attested: z.boolean() }),
  authorize: (actor) => isSystem(actor, ANCHOR_CHAIN_DAY_JOB),
  handler: async (ctx, input) => {
    const day = (await chainDaysByStatus(ctx.tx, ['anchored'], 1000)).find((d) => d.id === input.chainDayId);
    if (!day) return fail({ ...STANDING_ERRORS.conflict, details: { reason: 'chain day is not anchored' } });
    const receipt = fromBase64(input.receiptBase64);
    if (!receiptCommitsTo('opentimestamps', receipt, day.day_root_sha256)) return fail({ ...STANDING_ERRORS.conflict, details: { reason: 'receipt does not commit to the day root' } });
    const previous = await latestReceipt(ctx.tx, day.id, 'opentimestamps');
    const attested = otsIsAttested(receipt);
    const tsaGranted = (await anchorsFor(ctx.tx, day.id)).some((a) => a.provider === 'freetsa_rfc3161' && a.status === 'granted');
    let dayStatus = day.status;
    await ctx.asWriter('standing', async (w) => {
      const anchorId = await insertAnchor(w, {
        chainDayId: day.id, provider: 'opentimestamps', attemptNo: previous?.attemptNo ?? 1, status: attested ? 'confirmed' : 'pending_confirmation',
        receiptSha256: await bytesSha256(w, receipt), providerTime: null, failureReason: null, recordedBy: null,
      });
      await insertReceipt(w, anchorId, receipt);
      if (attested && tsaGranted && (await setDayStatus(w, day.id, 'anchored', 'confirmed'))) {
        dayStatus = 'confirmed';
        const emitted = await ctx.emit(StandingChainAnchored, { chain_day: day.chain_day, day_root_sha256: day.day_root_sha256, providers: ['freetsa_rfc3161', 'opentimestamps'] }, { aggregateId: day.id });
        if (!emitted.ok) throw new Error(emitted.error.code);
      }
    });
    return ok({ dayStatus, attested });
  },
});
