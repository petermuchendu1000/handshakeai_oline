/**
 * Commitment claimability for copy gates (`23` §4.2, `35` R-116, AP11).
 *
 * The Commitment Register (A-27, module 25 `ops.GetCommitmentStatus`) is not built yet, and on
 * 8 Oct 2026 it records every commitment C1–C22 as not claimable. Until the module exists this
 * function answers `not_claimable` for every ID, so every gate renders its pre-live variant.
 * When 25 lands, this is the one place to replace with the cached `content.copy_gates` read.
 *
 * One exception, for building and reviewing the site before any of it is live: a build may set
 * `COMMITMENT_GATES=claimed` to render every live variant, so the pages can be seen whole rather
 * than as a page of "planned" prefixes. It is refused outright when `ENVIRONMENT=production`,
 * because a production page claiming a commitment the register has not claimed is the exact thing
 * the gate exists to prevent. Nothing else reads it, and the default is unchanged.
 */
import type { Claimability } from '@pantheons/ui';
import type { Commitment } from '../../../content/schema';

/**
 * True when this build is a preview of the finished site rather than the site itself.
 *
 * It turns the live side of every copy gate on, and it is what lets the Open Ledger band show
 * seeded figures instead of an empty frame. Production is refused outright, which is the whole
 * point: a fabricated median on a page about publishing real pay would be the exact lie the
 * Ledger exists to prevent.
 */
export function previewBuild(): boolean {
  return previewGatesOn();
}

function previewGatesOn(): boolean {
  if (process.env.COMMITMENT_GATES !== 'claimed') return false;
  return process.env.ENVIRONMENT !== 'production';
}

export function commitmentClaimability(_commitment: Commitment): Claimability {
  return previewGatesOn() ? 'claimed' : 'not_claimable';
}

/** A gate over several commitments is live only when every one of them is claimed. */
export function combinedClaimability(commitments: readonly Commitment[]): Claimability {
  return commitments.every((c) => commitmentClaimability(c) === 'claimed')
    ? 'claimed'
    : 'not_claimable';
}
