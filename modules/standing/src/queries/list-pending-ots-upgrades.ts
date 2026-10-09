import { defineQuery, isSystem, ok } from '@pantheons/kernel';
import { toBase64 } from '../domain/anchoring';
import { chainDaysByStatus, latestReceipt } from '../infra/chain-repo';
import { ANCHOR_CHAIN_DAY_JOB } from '../commands/request-chain-anchors';
import { ListPendingOtsUpgrades } from './descriptors';

export const listPendingOtsUpgrades = defineQuery(ListPendingOtsUpgrades, {
  authorize: (actor) => isSystem(actor, ANCHOR_CHAIN_DAY_JOB),
  handler: async (ctx, input) => {
    const out: { chainDayId: string; chainDay: string; dayRootSha256: string; receiptBase64: string }[] = [];
    for (const day of await chainDaysByStatus(ctx.tx, ['anchored'], input.limit)) {
      const r = await latestReceipt(ctx.tx, day.id, 'opentimestamps');
      if (r && r.status === 'pending_confirmation') out.push({ chainDayId: day.id, chainDay: day.chain_day, dayRootSha256: day.day_root_sha256, receiptBase64: toBase64(r.receipt) });
    }
    return ok(out);
  },
});
