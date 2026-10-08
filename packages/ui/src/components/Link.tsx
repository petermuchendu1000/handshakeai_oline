import type { AnchorHTMLAttributes, ElementType, ReactNode } from 'react';
import { Icon } from '../icons/Icon';
import { cx } from '../internal/cx';

export type LinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & {
  href: string;
  children: ReactNode;
  /** Tertiary action style: text followed by an arrow. */
  arrow?: boolean;
  /** Quiet links inherit the text colour and only underline on hover (nav, footers). */
  quiet?: boolean;
  /** Render through another link component (for example Next.js `Link`). */
  as?: ElementType;
  /** Text read after the link when it opens a new tab. */
  newTabLabel?: string;
};

export function Link({
  href,
  children,
  arrow = false,
  quiet = false,
  as,
  className,
  target,
  newTabLabel = '(opens in a new tab)',
  ...rest
}: LinkProps) {
  const Component: ElementType = as ?? 'a';
  const newTab = target === '_blank';
  return (
    <Component
      href={href}
      className={cx('pa-link', quiet && 'pa-link--quiet', arrow && 'pa-link--arrow', className)}
      target={target}
      rel={newTab ? 'noopener noreferrer' : undefined}
      {...rest}
    >
      {children}
      {arrow ? <Icon name="arrow-right" size={16} /> : null}
      {newTab ? (
        <>
          <Icon name="external" size={16} />
          <span className="pa-visually-hidden"> {newTabLabel}</span>
        </>
      ) : null}
    </Component>
  );
}
