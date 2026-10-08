import { cx } from '../internal/cx';
import { msg } from '../messages';

export type SkeletonWidth = '6ch' | '12ch' | '25%' | '40%' | '60%' | '75%' | '90%' | '100%';
export type SkeletonHeight = 'text' | 'heading' | 'block';

const widthClass: Record<SkeletonWidth, string> = {
  '6ch': 'pa-skeleton--w6ch',
  '12ch': 'pa-skeleton--w12ch',
  '25%': 'pa-skeleton--w25',
  '40%': 'pa-skeleton--w40',
  '60%': 'pa-skeleton--w60',
  '75%': 'pa-skeleton--w75',
  '90%': 'pa-skeleton--w90',
  '100%': 'pa-skeleton--w100',
};

/**
 * Placeholder bar for user-specific data only (never listings, pay or steps, which are
 * server-rendered). Hidden from assistive technology; pass `label` once per loading region.
 * Sizes are classes, not inline styles, so the strict style-src CSP (30 §3.5) holds.
 */
export function Skeleton({
  width = '100%',
  height = 'text',
  label,
  className,
}: {
  width?: SkeletonWidth;
  height?: SkeletonHeight;
  /** Screen-reader text for the region, e.g. "Loading your applications". */
  label?: string;
  className?: string;
}) {
  return (
    <span className={cx('pa-skeleton-wrap', className)}>
      <span
        className={cx('pa-skeleton', widthClass[width], `pa-skeleton--h-${height}`)}
        aria-hidden="true"
      />
      {label !== undefined ? (
        <span className="pa-visually-hidden">{label || msg('component.skeleton.loading')}</span>
      ) : null}
    </span>
  );
}
