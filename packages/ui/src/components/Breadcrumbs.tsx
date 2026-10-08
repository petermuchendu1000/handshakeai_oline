import type { ElementType, ReactNode } from 'react';
import { Icon } from '../icons/Icon';
import { cx } from '../internal/cx';
import { msg } from '../messages';

export type Crumb = { label: ReactNode; href?: string };

/** Breadcrumb trail; the last item is the current page. */
export function Breadcrumbs({
  items,
  linkAs,
  label,
  className,
}: {
  items: readonly Crumb[];
  linkAs?: ElementType;
  label?: string;
  className?: string;
}) {
  const A: ElementType = linkAs ?? 'a';
  return (
    <nav
      aria-label={label ?? msg('component.breadcrumbs.label')}
      className={cx('pa-breadcrumbs', className)}
    >
      <ol className="pa-breadcrumbs__list">
        {items.map((item, i) => {
          const last = i === items.length - 1;
          return (
            <li key={i} className="pa-breadcrumbs__item">
              {last || item.href === undefined ? (
                <span aria-current={last ? 'page' : undefined}>{item.label}</span>
              ) : (
                <A href={item.href} className="pa-link pa-link--quiet">
                  {item.label}
                </A>
              )}
              {last ? null : (
                <Icon name="chevron-right" size={16} className="pa-breadcrumbs__sep" />
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
