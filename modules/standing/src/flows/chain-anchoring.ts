/**
 * `standing.anchor_chain_day` (18 §4.7 steps 1–2; 31 §6.4): the anchoring Workflow as a flow. Each step is its own
 * transaction; the provider calls happen between them, never inside one (00 §10, 26 §4.6).
 *
 *   1. RequestChainAnchors: sealed days → anchor_pending, `requested` rows per provider attempt
 *   2. FreeTSA and OpenTimestamps requests for each day root (in parallel)
 *   3. RecordChainAnchorResults: receipts stored, day anchored (or anchor_failed for the next run to retry)
 *   4. For anchored days with a pending OTS proof: upgrade and UpgradeOtsReceipt (confirmed when Bitcoin-attested)
 *
 * Per-day failure isolation (00 §10): steps 2–4 run once PER CHAIN DAY, so a day whose results could not be
 * recorded no longer takes the rest of the run down with it. Each day that did record stays recorded — its
 * transaction committed — and the run ends with the first failure's code so an operator sees a cause
 * (`docs/runbooks/RB-05-dr-chain-mismatch.md`). A day left `anchor_pending` is picked up again by the next run
 * after `STALE_PENDING_MS`, and a day left `anchor_failed` on the next attempt number: the chain is never reported
 * as anchored without a receipt (C21), and never silently left unanchored either (C6 reproducibility).
 */
import { fail, ok, systemActor, type ActorContext, type AppError, type Result } from '@pantheons/kernel';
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
  /** Days whose own step refused; each stays pending or failed for the next run. Empty on a clean pass. */
  readonly unrecorded: string[];
}

export async function runChainAnchoring(rt: StandingRuntime, correlationId: string, actor: ActorContext = systemActor(ANCHOR_CHAIN_DAY_JOB, correlationId)): Promise<Result<AnchoringSummary>> {
  // Step 1 is the whole run's claim on the work: if it refuses, nothing was attempted and there is nothing to isolate.
  const requested = await rt.command(RequestChainAnchors, actor, {});
  if (!requested.ok) return requested;

  const anchored: string[] = [];
  const failed: string[] = [];
  const unrecorded: string[] = [];
  let firstFailure: AppError | null = null;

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
    if (!recorded.ok) {
      // This day's receipts are lost and it stays `anchor_pending`; every other day still gets its own attempt.
      unrecorded.push(req.chainDay);
      firstFailure ??= recorded.error;
      continue;
    }
    (recorded.value.status === 'anchored' ? anchored : failed).push(req.chainDay);
  }

  const upgraded: string[] = [];
  const confirmed: string[] = [];
  const pending = await rt.query(ListPendingOtsUpgrades, actor, {});
  if (!pending.ok) firstFailure ??= pending.error;
  const ots = rt.anchors.opentimestamps;
  for (const p of pending.ok ? pending.value : []) {
    if (!ots.upgrade) break;
    const outcome = await ots.upgrade(hexToBytes(p.dayRootSha256), fromBase64(p.receiptBase64));
    if (!outcome?.ok) continue;
    const saved = await rt.command(RecordOtsUpgrade, actor, { chainDayId: p.chainDayId, receiptBase64: toBase64(outcome.receipt) });
    if (!saved.ok) {
      // The proof stays pending_confirmation; the six-hourly run upgrades it again. The next day still gets its turn.
      unrecorded.push(p.chainDay);
      firstFailure ??= saved.error;
      continue;
    }
    upgraded.push(p.chainDay);
    if (saved.value.dayStatus === 'confirmed') confirmed.push(p.chainDay);
  }

  const summary: AnchoringSummary = { requested: requested.value.requests.length, anchored, failed, upgraded, confirmed, unrecorded };
  /*
   * The run fails on a step that refused, but only after every other day has had its own transaction: the work is
   * isolated, the report is not. The counts travel in `details` so the run record names what the pass did manage.
   */
  if (firstFailure !== null) return fail({ ...firstFailure, details: { ...firstFailure.details, ...summary } });
  return ok(summary);
}
