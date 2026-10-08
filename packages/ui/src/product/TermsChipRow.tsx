import type { ElementType, ReactNode } from 'react';
import { Icon } from '../icons/Icon';
import { cx } from '../internal/cx';

export type TermChip = {
  id: string;
  label: ReactNode;
  /** Plain definition shown in the chip's disclosure. */
  definition?: ReactNode;
  /** Policy page (M-07, M-10, M-11). */
  href?: string;
  /** `notice` when a term is weaker than standard ("Notice: 7 days (shorter than standard)"); never hidden. */
  tone?: 'default' | 'notice';
};

/**
 * Terms chip row (P1, terms before pay): notice days · Rate Lock · paid qualification ·
 * Work log policy · client sector. Same visual weight as the rate. Each chip opens its
 * definition with <details>, so it works by keyboard, tap and without JS.
 */
export function TermsChipRow({
  terms,
  label = 'Terms',
  linkAs,
  className,
}: {
  terms: readonly TermChip[];
  label?: string;
  linkAs?: ElementType;
  className?: string;
}) {
  const A: ElementType = linkAs ?? 'a';
  return (
    <ul className={cx('pa-terms', className)} aria-label={label}>
      {terms.map((t) => (
        <li key={t.id} className={cx('pa-term', t.tone === 'notice' && 'pa-term--notice')}>
          {t.definition ? (
            <details className="pa-term__details">
              <summary className="pa-term__chip">
                {t.tone === 'notice' ? <Icon name="clock" size={16} /> : null}
                {t.label}
              </summary>
              <div className="pa-term__popover">
                <p>{t.definition}</p>
                {t.href ? (
                  <A href={t.href} className="pa-link">
                    Read the policy
                  </A>
                ) : null}
              </div>
            </details>
          ) : (
            <span className="pa-term__chip">{t.label}</span>
          )}
        </li>
      ))}
    </ul>
  );
}
