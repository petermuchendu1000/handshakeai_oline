import { VerifyChainDay } from '@pantheons/contracts/standing';
import { defineQuery, ok } from '@pantheons/kernel';
import { anchorsFor, chainDay, latestVerification } from '../infra/chain-repo';
import { CHAIN_READERS, isStaffWith } from '../commands/authorize';

/** `VerifyChainDay` (18 §5.2; 35 R-115(c)): security_admin, legal_approver, external_auditor, appeals_lead, system. */
export const verifyChainDay = defineQuery(VerifyChainDay, {
  authorize: (actor) => actor.kind === 'system' || isStaffWith(actor, ...CHAIN_READERS),
  handler: async (ctx, input) => {
    const day = await chainDay(ctx.tx, input.chainDay);
    if (!day) return ok({ day: null, anchors: [], latestVerification: null });
    const v = await latestVerification(ctx.tx, day.id);
    return ok({
      day: { chainDay: day.chain_day, drCount: day.dr_count, lastRowSha256: day.last_row_sha256, prevDayRootSha256: day.prev_day_root_sha256, dayRootSha256: day.day_root_sha256, status: day.status, sealedAt: day.sealed_at as never },
      anchors: (await anchorsFor(ctx.tx, day.id)).map((a) => ({ provider: a.provider, attemptNo: a.attempt_no, status: a.status, receiptSha256: a.receipt_sha256, providerTime: a.provider_time as never, failureReason: a.failure_reason, recordedAt: a.recorded_at as never })),
      latestVerification: v ? { runKind: v.run_kind, result: v.result, firstBadDrId: v.first_bad_dr_id, checkedRows: v.checked_rows, recordedAt: v.recorded_at as never } : null,
    });
  },
});
