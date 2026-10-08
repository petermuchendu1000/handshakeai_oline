import type { ElementType } from 'react';
import { Icon } from '../icons/Icon';
import { cx } from '../internal/cx';
import { msg } from '../messages';

/** Page numbers to show: first, last, current ±1, with gaps marked as null. */
export function paginationRange(page: number, pageCount: number): Array<number | null> {
  if (pageCount <= 7) return Array.from({ length: pageCount }, (_, i) => i + 1);
  const set = new Set(
    [1, pageCount, page - 1, page, page + 1].filter((p) => p >= 1 && p <= pageCount),
  );
  const sorted = [...set].sort((a, b) => a - b);
  const out: Array<number | null> = [];
  sorted.forEach((p, i) => {
    const prev = sorted[i - 1];
    if (prev !== undefined && p - prev > 1) out.push(p - prev === 2 ? prev + 1 : null);
    out.push(p);
  });
  return out;
}

export type PaginationProps = {
  page: number;
  pageCount: number;
  /** URL with `{page}` where the number goes, e.g. "/pay/statements?page={page}". */
  hrefTemplate: string;
  linkAs?: ElementType;
  className?: string;
  labels?: { nav?: string; previous?: string; next?: string; page?: (n: number) => string };
};

/** Link-based pagination (server-rendered; each page is a URL). */
export function Pagination({
  page,
  pageCount,
  hrefTemplate,
  linkAs,
  className,
  labels,
}: PaginationProps) {
  if (pageCount <= 1) return null;
  const A: ElementType = linkAs ?? 'a';
  const href = (p: number) => hrefTemplate.replace('{page}', String(p));
  const pageLabel = labels?.page ?? ((n: number) => msg('component.pagination.page', { page: n }));
  return (
    <nav
      aria-label={labels?.nav ?? msg('component.pagination.label')}
      className={cx('pa-pagination', className)}
    >
      <ul className="pa-pagination__list">
        <li>
          {page > 1 ? (
            <A className="pa-pagination__step" href={href(page - 1)} rel="prev">
              <Icon name="chevron-left" size={16} />
              {labels?.previous ?? msg('component.pagination.previous')}
            </A>
          ) : null}
        </li>
        {paginationRange(page, pageCount).map((p, i) =>
          p === null ? (
            <li key={`gap-${i}`} className="pa-pagination__gap" aria-hidden="true">
              …
            </li>
          ) : (
            <li key={p}>
              <A
                className="pa-pagination__page"
                href={href(p)}
                aria-current={p === page ? 'page' : undefined}
                aria-label={pageLabel(p)}
              >
                {p}
              </A>
            </li>
          ),
        )}
        <li>
          {page < pageCount ? (
            <A className="pa-pagination__step" href={href(page + 1)} rel="next">
              {labels?.next ?? msg('component.pagination.next')}
              <Icon name="chevron-right" size={16} />
            </A>
          ) : null}
        </li>
      </ul>
    </nav>
  );
}
