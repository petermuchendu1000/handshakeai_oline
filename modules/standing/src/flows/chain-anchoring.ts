/**
 * `standing.anchor_chain_day` (18 §4.7 steps 1–2; 31 §6.4): the anchoring Workflow as a flow. Each step is its own
 * transaction; the provider calls happen between them, never inside one (00 §10).
 *
 *   1. RequestChainAnchors: sealed days → anchor_pending, `requested` rows per provider attempt
 *   2. FreeTSA and OpenTimestamps requests for each day root (in parallel)
 *   3. RecordChainAnchorResults: receipts stored, day anchored (or anchor_failed for the next run to retry)
 *   4. For anchored days with a pending OTS proof: upgrade and UpgradeOtsReceipt (confirmed when Bitcoin-attested)
 */
import { ok, systemActor, type ActorContext, type Result } from '@pantheons/kernel';
import { fromBase64, toBase64 } from '../domain/anchoring';
import { hexToBytes } from '../domain/timestamping';
import { RecordChainAnchorResults } from '../commands/record-chain-anchor-results';
import { RecordOtsUpgrade } from '../commands/record-ots-upgrade';
import { ANCHOR_CHAIN_DAY_JOB, RequestChainAnchors } from '../commands/request-chain-anchors';
import { ListPendingOtsUpgrades } from '../queries/descriptors';
import type { StandingRuntime } from './runtime';

export interface AnchoringSummary {
  readonly requested: number;
  readonly anchored: string[];
  readonly failed: string[];
  readonly upgraded: string[];
  readonly confirmed: string[];
}

export async function runChainAnchoring(rt: StandingRuntime, correlationId: string, actor: ActorContext = systemActor(ANCHOR_CHAIN_DAY_JOB, correlationId)): Promise<Result<AnchoringSummary>> {
  const requested = await rt.command(RequestChainAnchors, actor, {});
  if (!requested.ok) return requested;
  const anchored: string[] = [];
  const failed: string[] = [];
  for (const req of requested.value.requests) {
    const digest = hexToBytes(req.dayRootSha256);
    const results = await Promise.all(
      req.attempts.map(async (a) => {
        const outcome = await (a.provider === 'freetsa_rfc3161' ? rt.anchors.freetsa : rt.anchors.opentimestamps).requestToken(digest);
        return outcome.ok
          ? { provider: a.provider, attemptNo: a.attemptNo, ok: true, status: outcome.status, receiptBase64: toBase64(outcome.receipt), providerTime: outcome.providerTime }
          : { provider: a.provider, attemptNo: a.attemptNo, ok: false, failureReason: outcome.failureReason };
      }),
    );
    const recorded = await rt.command(RecordChainAnchorResults, actor, { chainDayId: req.chainDayId, results });
    if (!recorded.ok) return recorded;
    (recorded.value.status === 'anchored' ? anchored : failed).push(req.chainDay);
  }
  const upgraded: string[] = [];
  const confirmed: string[] = [];
  const pending = await rt.query(ListPendingOtsUpgrades, actor, {});
  if (!pending.ok) return pending;
  const ots = rt.anchors.opentimestamps;
  for (const p of pending.value) {
    if (!ots.upgrade) break;
    const outcome = await ots.upgrade(hexToBytes(p.dayRootSha256), fromBase64(p.receiptBase64));
    if (!outcome?.ok) continue;
    const saved = await rt.command(RecordOtsUpgrade, actor, { chainDayId: p.chainDayId, receiptBase64: toBase64(outcome.receipt) });
    if (!saved.ok) return saved;
    upgraded.push(p.chainDay);
    if (saved.value.dayStatus === 'confirmed') confirmed.push(p.chainDay);
  }
  return ok({ requested: requested.value.requests.length, anchored, failed, upgraded, confirmed });
}
