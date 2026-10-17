import { isValidElement, type ReactNode } from 'react';
import { cx } from '../internal/cx';
import { isDevBuild } from '../internal/dev';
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

/**
 * The words a variant puts on the page, normalised for comparison: whitespace collapsed and
 * case folded. It walks `children`, so a variant wrapped in markup (`<p>{t('…')}</p>`) is
 * compared by what it says rather than by element identity. A variant whose words cannot be
 * read here, in a component that renders its own text, yields `''`, which the caller treats as
 * "cannot tell", never as "the same".
 */
export function gateVariantText(node: ReactNode): string {
  const parts: string[] = [];
  const walk = (n: ReactNode): void => {
    if (n === null || n === undefined || typeof n === 'boolean') return;
    if (typeof n === 'string' || typeof n === 'number') {
      parts.push(String(n));
      return;
    }
    if (Array.isArray(n)) {
      n.forEach(walk);
      return;
    }
    if (isValidElement(n)) walk((n.props as { children?: ReactNode }).children);
  };
  walk(node);
  return parts.join(' ').replace(/\s+/g, ' ').trim().toLowerCase();
}

/**
 * True when both variants say the same thing, so the gate decides nothing and the commitment is
 * stated whether or not A-27 has claimed it (ADR-0032; `23` CNT-GATE counts a gate without both
 * variants as an error, and two copies of one variant is that gate). Four gates on the
 * practitioner Standing centre shipped this way on 10 October 2026.
 */
export function gateVariantsIndistinct(live: ReactNode, prelive: ReactNode): boolean {
  const spoken = gateVariantText(live);
  return spoken.length > 0 && spoken === gateVariantText(prelive);
}

export type GateProps = {
  commitment: CommitmentId;
  /** Copy-gate key in the registry (23 `copy_gates.key`), for revalidation and CI. */
  gateKey?: string;
  /** From content.GetCopyGate. */
  variant?: GateVariant;
  /** From ops.GetCommitmentStatus, when that is what the caller holds. */
  claimability?: Claimability;
  /** Both variants are required, and they may not say the same thing (CNT-GATE). */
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
  // Refused whatever the claim state says: the defect is in the call site, so waiting until the
  // commitment is claimed to surface it would surface it only once the promise had already
  // shipped. Loud in development and CI; in production the gate falls to its pre-live branch
  // rather than throwing in front of a visitor (AP11).
  const indistinct = gateVariantsIndistinct(live, prelive);
  if (indistinct && isDevBuild()) {
    throw new Error(
      `<Gate commitment="${commitment}"${gateKey ? ` gateKey="${gateKey}"` : ''}>: the live and ` +
        'pre-live variants say the same thing, so the commitment is stated whether or not A-27 ' +
        'has claimed it. Give the pre-live variant its own wording (CNT-GATE, ADR-0032).',
    );
  }
  const resolved = indistinct ? 'prelive' : resolveGateVariant({ variant, claimability });
  return (
    <Tag
      className={cx('pa-gate', `pa-gate--${resolved}`, annotate && 'pa-gate--annotated', className)}
      data-gate-commitment={commitment}
      data-gate-key={gateKey}
      data-gate-variant={resolved}
      data-gate-refused={indistinct ? 'indistinct-variants' : undefined}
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
