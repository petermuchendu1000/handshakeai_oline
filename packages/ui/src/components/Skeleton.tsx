import { cx } from '../internal/cx';
import { msg } from '../messages';

/**
 * Placeholder bar for user-specific data only (never listings, pay or steps, which are
 * server-rendered). Hidden from assistive technology; pass `label` once per loading region.
 */
export function Skeleton({
  width = '100%',
  height = '1em',
  label,
  className,
}: {
  width?: string;
  height?: string;
  /** Screen-reader text for the region, e.g. "Loading your applications". */
  label?: string;
  className?: string;
}) {
  return (
    <span className={cx('pa-skeleton-wrap', className)}>
      <span className="pa-skeleton" style={{ width, height }} aria-hidden="true" />
      {label !== undefined ? (
        <span className="pa-visually-hidden">{label || msg('component.skeleton.loading')}</span>
      ) : null}
    </span>
  );
}
