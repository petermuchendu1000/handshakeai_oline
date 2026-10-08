import type { HTMLAttributes, ReactNode, TdHTMLAttributes, ThHTMLAttributes } from 'react';
import { cx } from '../internal/cx';

export type TableProps = HTMLAttributes<HTMLTableElement> & {
  /** Every table has a caption; set `captionHidden` to keep it for screen readers only. */
  caption: ReactNode;
  captionHidden?: boolean;
  /** `compact` for Referees and ops; `comfortable` by default. */
  density?: 'comfortable' | 'compact';
  /** Accessible name of the scroll region on narrow screens. */
  regionLabel?: string;
};

/**
 * A server-rendered table in a keyboard-scrollable region (narrow screens scroll the
 * table, never the page).
 */
export function Table({
  caption,
  captionHidden = false,
  density = 'comfortable',
  regionLabel,
  className,
  children,
  ...rest
}: TableProps) {
  return (
    <div
      className="pa-table-wrap"
      role="region"
      aria-label={regionLabel ?? (typeof caption === 'string' ? caption : 'Table')}
      // Scrollable regions must be keyboard-focusable (WCAG 2.1.1).
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      tabIndex={0}
    >
      <table className={cx('pa-table', `pa-table--${density}`, className)} {...rest}>
        <caption className={captionHidden ? 'pa-visually-hidden' : 'pa-table__caption'}>
          {caption}
        </caption>
        {children}
      </table>
    </div>
  );
}

type Align = { numeric?: boolean };

export function Th({
  numeric = false,
  className,
  scope = 'col',
  ...rest
}: ThHTMLAttributes<HTMLTableCellElement> & Align) {
  return (
    <th scope={scope} className={cx('pa-th', numeric && 'pa-cell--numeric', className)} {...rest} />
  );
}

export function Td({
  numeric = false,
  className,
  ...rest
}: TdHTMLAttributes<HTMLTableCellElement> & Align) {
  return <td className={cx('pa-td', numeric && 'pa-cell--numeric', className)} {...rest} />;
}
