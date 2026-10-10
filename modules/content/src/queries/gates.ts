/**
 * `content.GetCopyGate` and the batch `content.GetCopyGates` (23 §5.2, §4.2; 00 §13; CNT-2).
 *
 * Every surface that renders a commitment-stating sentence asks here and passes the answer to `<Gate>`
 * (`@pantheons/ui`). The read is from the cached claimability (`copy_gates.cached_claimability`), which 25's
 * `ops.commitment.claimability_changed` handler maintains and the nightly `content.reconcile_gates` job repairs; it
 * fails closed to the pre-live variant, and an unknown or retired key answers `exists: false` so 22 can block a
 * template publish (`comms.PublishTemplateVersion`) instead of shipping an unregistered claim.
 */
import { defineQuery, ok } from '@pantheons/kernel';
import { GetCopyGate, GetCopyGates } from '@pantheons/contracts/content';
import { gateCacheTag, resolveVariant, unknownGate } from '../domain/gates';
import { findGateByKey, findGatesByKeys, type GateRow } from '../infra/gates-repo';

function answer(gate: GateRow) {
  const variant = resolveVariant({ claimability: gate.cachedClaimability, status: gate.status });
  return {
    key: gate.key,
    exists: true,
    variant,
    commitmentId: gate.commitmentId,
    messageKey: variant === 'live' ? gate.liveMessageKey : gate.preliveMessageKey,
    claimability: gate.cachedClaimability,
    claimabilityAsOf: gate.claimabilityAsOf,
    cacheTag: gateCacheTag(gate.key),
  };
}

export const getCopyGate = defineQuery(GetCopyGate, {
  authorize: () => true,
  handler: async (ctx, input) => {
    const gate = await findGateByKey(ctx.tx, input.key);
    return ok(gate === null ? unknownGate(input.key) : answer(gate));
  },
});

export const getCopyGates = defineQuery(GetCopyGates, {
  authorize: () => true,
  handler: async (ctx, input) => {
    const found = await findGatesByKeys(ctx.tx, input.keys);
    const byKey = new Map(found.map((g) => [g.key, g]));
    return ok({ gates: input.keys.map((k) => { const g = byKey.get(k); return g === undefined ? unknownGate(k) : answer(g); }) });
  },
});
