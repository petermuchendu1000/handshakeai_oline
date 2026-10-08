import type { ReactNode } from 'react';
import { cx } from '../internal/cx';
import { msg } from '../messages';

/** Commitment IDs C1–C22 (playbook §3.4). */
export type CommitmentId = `C${number}`;
export type GateVariant = 'live' | 'prelive';
/** Commitment Register claimability (25 §3.9) plus `unknown` when the status could not be read. */
export type Claimability = 'not_claimable' | 'claimable' | 'claimed' | 'revoked' | 'unknown';

/**
 * Fails closed (AP11, 23 §4.2, 35 R-116): the live variant renders only when the gate says
 * `live` and, if claimability is also known, it is `claimed`. Anything else is pre-live.
 */
export function resolveGateVariant(state: {
  variant?: GateVariant | undefined;
  claimability?: Claimability | undefined;
}): GateVariant {
  const { variant, claimability } = state;
  if (claimability !== undefined && claimability !== 'claimed') return 'prelive';
  if (variant !== undefined) return variant === 'live' ? 'live' : 'prelive';
  return claimability === 'claimed' ? 'live' : 'prelive';
}

export type GateProps = {
  commitment: CommitmentId;
  /** Copy-gate key in the registry (23 `copy_gates.key`), for revalidation and CI. */
  gateKey?: string;
  /** From content.GetCopyGate. */
  variant?: GateVariant;
  /** From ops.GetCommitmentStatus, when that is what the caller holds. */
  claimability?: Claimability;
  /** Both variants are required (CNT-GATE). */
  live: ReactNode;
  prelive: ReactNode;
  /** Shows a small "Pre-live · C4" annotation (design review, staff previews, the gallery). */
  annotate?: boolean;
  /** `div` for block content; `span` (default) for a sentence inside a paragraph. */
  as?: 'span' | 'div';
  className?: string;
};

/**
 * Commitment-gated copy. Server-rendered: only the chosen variant reaches the HTML,
 * so a pre-live page never ships the live claim.
 */
export function Gate({
  commitment,
  gateKey,
  variant,
  claimability,
  live,
  prelive,
  annotate = false,
  as: Tag = 'span',
  className,
}: GateProps) {
  const resolved = resolveGateVariant({ variant, claimability });
  return (
    <Tag
      className={cx('pa-gate', `pa-gate--${resolved}`, annotate && 'pa-gate--annotated', className)}
      data-gate-commitment={commitment}
      data-gate-key={gateKey}
      data-gate-variant={resolved}
    >
      {resolved === 'live' ? live : prelive}
      {annotate ? (
        <span className="pa-gate__note">
          {resolved === 'live' ? msg('component.gate.live') : msg('component.gate.prelive')} ·{' '}
          {commitment}
        </span>
      ) : null}
    </Tag>
  );
}
