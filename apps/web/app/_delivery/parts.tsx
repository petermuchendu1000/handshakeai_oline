/**
 * Presentational pieces shared by module 21's pages (L-15, L-16, L-20) and the A-07 Deliveries section:
 * the "could not be read" state, batch status chips, byte and checksum rendering.
 *
 * Server Components only; every string comes from `apps/web/messages/en/delivery.json` through `./messages`.
 * Nothing here renders a practitioner identity: a batch carries metadata, checksums and statuses only.
 */
import { Button, ErrorState, Link, StatusChip, type StatusTone } from '@pantheons/ui';
import { t, tDynamic } from './messages';
import '../_quality/quality.css';

export type Search = Record<string, string | string[] | undefined>;

export function one(sp: Search, name: string): string | null {
  const v = sp[name];
  return typeof v === 'string' && v.length > 0 ? v : null;
}

/** The state when a query could not be read (S §0.1): what happened, is it safe, what next, who to ask, two exits. */
export function Unavailable({
  title,
  retryHref,
  supportHref,
  reference,
}: {
  title: string;
  retryHref: string;
  supportHref: string;
  reference?: string;
}) {
  return (
    <ErrorState
      title={title}
      safety={t('component.deliveryUnavailable.safety')}
      nextSteps={t('component.deliveryUnavailable.next')}
      contact={t('component.deliveryUnavailable.contact')}
      primaryAction={<Button href={retryHref}>{t('component.deliveryUnavailable.retry')}</Button>}
      secondaryAction={<Link href={supportHref}>{t('component.deliveryUnavailable.support')}</Link>}
      {...(reference ? { reference } : {})}
    />
  );
}

const BATCH_TONES: Record<string, StatusTone> = {
  preparing: 'review',
  ready: 'notice',
  delivered: 'notice',
  accepted: 'standing',
  rework_requested: 'restricted',
  superseded: 'review',
  cancelled: 'restricted',
};

/** A batch status with catalogue text (L-15 keys), never colour alone. */
export function BatchStatus({ value }: { value: string }) {
  return (
    <StatusChip tone={BATCH_TONES[value] ?? 'review'}>
      {tDynamic(`L-15.status.${value}`, 'L-15.status.preparing')}
    </StatusChip>
  );
}

const DESTINATION_TONES: Record<string, StatusTone> = {
  pending_verification: 'notice',
  verified: 'standing',
  failed: 'restricted',
  disabled: 'review',
};

export function DestinationStatus({ value }: { value: string }) {
  return (
    <StatusChip tone={DESTINATION_TONES[value] ?? 'review'}>
      {tDynamic(`L-15.destination.status.${value}`, 'L-15.destination.status.pending_verification')}
    </StatusChip>
  );
}

export function securityTierLabel(tier: string): string {
  return tDynamic(`L-15.securityTier.${tier}`, 'L-15.securityTier.standard');
}

/** Binary units, so a manifest size reads the same as the file system reports it. */
export function formatBytes(bytes: number, locale = 'en-GB'): string {
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const formatted = new Intl.NumberFormat(locale, { maximumFractionDigits: unit === 0 ? 0 : 1 }).format(value);
  return `${formatted} ${units[unit]}`;
}

/** A SHA-256 shown short but copyable in full: the first 12 characters, with the whole digest as the title. */
export function Checksum({ sha256 }: { sha256: string | null }) {
  if (sha256 === null) return <span>—</span>;
  return (
    <code className="pa-mono" title={sha256}>
      {sha256.slice(0, 12)}…
    </code>
  );
}
