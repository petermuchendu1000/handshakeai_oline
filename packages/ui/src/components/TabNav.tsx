import type { ElementType, ReactNode } from 'react';
import { cx } from '../internal/cx';

export type TabNavItem = { href: string; label: ReactNode; current?: boolean; count?: number };

/**
 * Link-based tabs for page sections (URL-driven, deep-linkable, works without JS).
 * Use this for page-level sub-navigation; use <Tabs> only for in-page panels.
 */
export function TabNav({
  items,
  label,
  linkAs,
  className,
}: {
  items: readonly TabNavItem[];
  label: string;
  linkAs?: ElementType;
  className?: string;
}) {
  const A: ElementType = linkAs ?? 'a';
  return (
    <nav aria-label={label} className={cx('pa-tabnav', className)}>
      <ul className="pa-tabnav__list">
        {items.map((item, i) => (
          <li key={`${i}-${item.href}`}>
            <A
              href={item.href}
              className="pa-tabnav__link"
              aria-current={item.current ? 'page' : undefined}
            >
              {item.label}
              {item.count !== undefined ? (
                <span className="pa-tabnav__count">{item.count}</span>
              ) : null}
            </A>
          </li>
        ))}
      </ul>
    </nav>
  );
}
