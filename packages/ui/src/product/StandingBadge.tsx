import { Icon } from '../icons/Icon';
import { cx } from '../internal/cx';
import { msg } from '../messages';

/** `standing.standing_statuses.status` (18 §3.8); precedence restricted > review > notice > good_standing. */
export type StandingStatus = 'good_standing' | 'notice' | 'review' | 'restricted';

export const standingTone: Record<StandingStatus, 'standing' | 'notice' | 'review' | 'restricted'> =
  {
    good_standing: 'standing',
    notice: 'notice',
    review: 'review',
    restricted: 'restricted',
  };

const precedence: readonly StandingStatus[] = ['restricted', 'review', 'notice', 'good_standing'];

/** The most severe of several states (the E-39 hero states the most severe). */
export function mostSevereStanding(states: readonly StandingStatus[]): StandingStatus {
  return precedence.find((p) => states.includes(p)) ?? 'good_standing';
}

export type StandingBadgeProps = {
  status: StandingStatus;
  /** `chip` (text + glyph), `dot` (rail status dot, label for screen readers only), `hero` (E-39 status glyph). */
  variant?: 'chip' | 'dot' | 'hero';
  label?: string;
  className?: string;
};

/**
 * The four Standing states, each with its own glyph and colour, learned once and read
 * everywhere (home, Standing centre, emails). Never colour alone.
 */
export function StandingBadge({ status, variant = 'chip', label, className }: StandingBadgeProps) {
  const text = label ?? msg(`component.standing.${status}`);
  const tone = standingTone[status];
  if (variant === 'dot') {
    return (
      <span
        className={cx('pa-standing-dot', `pa-standing-dot--${tone}`, className)}
        data-standing={status}
      >
        <Icon name={`standing-${status}`} size={16} />
        <span className="pa-visually-hidden">{text}</span>
      </span>
    );
  }
  return (
    <span
      className={cx(
        variant === 'hero' ? 'pa-standing-hero' : 'pa-chip',
        `pa-chip--${tone}`,
        className,
      )}
      data-standing={status}
    >
      <Icon name={`standing-${status}`} size={variant === 'hero' ? 24 : 16} />
      <span>{text}</span>
    </span>
  );
}
