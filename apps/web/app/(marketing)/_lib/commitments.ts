/**
 * Commitment claimability for copy gates (`23` §4.2, `35` R-116, AP11).
 *
 * The Commitment Register (A-27, module 25 `ops.GetCommitmentStatus`) is not built yet, and on
 * 8 Oct 2026 it records every commitment C1–C22 as not claimable. Until the module exists this
 * function answers `not_claimable` for every ID, so every gate renders its pre-live variant.
 * When 25 lands, this is the one place to replace with the cached `content.copy_gates` read.
 */
import type { Claimability } from '@pantheons/ui';
import type { Commitment } from '../../../content/schema';

export function commitmentClaimability(_commitment: Commitment): Claimability {
  return 'not_claimable';
}

/** A gate over several commitments is live only when every one of them is claimed. */
export function combinedClaimability(commitments: readonly Commitment[]): Claimability {
  return commitments.every((c) => commitmentClaimability(c) === 'claimed')
    ? 'claimed'
    : 'not_claimable';
}
