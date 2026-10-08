import type { ReactNode } from 'react';
import { Icon, type IconName } from '../icons/Icon';
import { cx } from '../internal/cx';

export type StatusTone = 'standing' | 'notice' | 'review' | 'restricted';

/**
 * Neutral 4px chip for categories (pay line types, brief types, field tags). It never uses
 * a status colour, so status colour stays reserved for Standing meaning (E-30).
 */
export function Badge({
  children,
  variant = 'neutral',
  icon,
  className,
}: {
  children: ReactNode;
  /** `seal` is the brass outline for paid qualifications and verified credentials. */
  variant?: 'neutral' | 'outline' | 'seal';
  icon?: IconName;
  className?: string;
}) {
  return (
    <span className={cx('pa-badge', `pa-badge--${variant}`, className)}>
      {icon ? <Icon name={icon} size={16} /> : null}
      {children}
    </span>
  );
}

const toneIcon: Record<StatusTone | 'neutral', IconName> = {
  standing: 'check',
  notice: 'clock',
  review: 'info',
  restricted: 'alert',
  neutral: 'step-not-started',
};

export type StatusChipProps = {
  /** standing = safe/paid/verified · notice = pending/attention · review = open review/info · restricted = blocked/error. */
  tone: StatusTone | 'neutral';
  children: ReactNode;
  /** Override the glyph; every chip carries a glyph plus text, never colour alone. */
  icon?: IconName;
  className?: string;
};

/** Pill-shaped status tag (pills are reserved for status). */
export function StatusChip({ tone, children, icon, className }: StatusChipProps) {
  return (
    <span className={cx('pa-chip', `pa-chip--${tone}`, className)}>
      <Icon name={icon ?? toneIcon[tone]} size={16} />
      <span>{children}</span>
    </span>
  );
}
