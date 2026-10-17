import type { ElementType, ReactNode } from 'react';
import type {
  LedgerFigure as LedgerFigureData,
  LedgerFigureState,
  LedgerPeriodType,
  LedgerValueKind,
} from '@pantheons/contracts/ledger';
import { Icon } from '../icons/Icon';
import { cx } from '../internal/cx';
import { msg } from '../messages';
import { Skeleton } from '../components/Skeleton';
import {
  daysBetween,
  formatBps,
  formatCount,
  formatDate,
  formatDuration,
  formatMoney,
} from './format';

/**
 * The figure contract returned by `ledger.GetLedgerFigure` (20 §4.7). `@pantheons/contracts/ledger` owns it
 * (`ledgerFigureSchema`); this package re-exports it under the name the components and the gallery already use, so
 * there is one definition instead of a structural mirror that can drift. The import is types only, and nothing from
 * contracts (or `zod`) reaches the client bundle. `test/ledger-figure-contract.test.ts` keeps the two assignable.
 */
export type { LedgerFigureData, LedgerFigureState, LedgerPeriodType, LedgerValueKind };

/** Suppressed when the service says so, or defensively when n is below the audience's k. */
export function isSuppressed(f: Pick<LedgerFigureData, 'state' | 'n' | 'kThreshold'>): boolean {
  if (f.state === 'suppressed') return true;
  return f.n !== undefined && f.kThreshold !== undefined && f.n < f.kThreshold;
}

/** Stale when the service says so or when as-of is older than `staleAfterDays` (ledger.stale_after_days, 120). */
export function isStale(
  f: Pick<LedgerFigureData, 'state' | 'asOf'>,
  now: Date,
  staleAfterDays = 120,
): boolean {
  if (f.state === 'stale') return true;
  return f.asOf !== undefined && daysBetween(f.asOf, now) > staleAfterDays;
}

/** Formats a figure value by kind. Returns null when there is nothing safe to show. */
export function formatLedgerValue(
  value: LedgerFigureData['value'],
  locale = 'en-GB',
): { text: string; unit?: string } | null {
  if (!value) return null;
  const raw = value.int ?? value.dec;
  if (raw === undefined) return null;
  switch (value.kind) {
    case 'count':
      return { text: formatCount(raw, locale) };
    case 'ratio_bps':
      return { text: formatBps(raw, locale) };
    case 'money_minor':
      return value.currency && value.int
        ? { text: formatMoney(value.int, value.currency, { locale }) }
        : null;
    case 'money_minor_per_hour':
      return value.currency && value.int
        ? { text: formatMoney(value.int, value.currency, { locale }), unit: 'per hour' }
        : null;
    case 'seconds':
      return { text: formatDuration(Number(raw)) };
    case 'days':
      return {
        text: new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(Number(raw)),
        unit: Number(raw) === 1 ? 'day' : 'days',
      };
    case 'coefficient':
      return {
        text: new Intl.NumberFormat(locale, {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        }).format(Number(raw)),
      };
  }
}

export type LedgerFigureProps = {
  figure: LedgerFigureData;
  /** `display` serif headline (M-20, E-30 net), `standard` serif 24, `inline` in text, `table` mono. */
  size?: 'display' | 'standard' | 'inline' | 'table';
  /** Visible label; defaults to the metric name. */
  label?: ReactNode;
  /** Unit text after the value, when the kind does not imply one ("practitioners"). */
  unit?: string;
  locale?: string;
  /** Reference instant for the stale check; defaults to now. */
  now?: Date;
  staleAfterDays?: number;
  /** Lab portal: "Inspect" drill-down to the items behind the figure. */
  inspectHref?: string;
  linkAs?: ElementType;
  className?: string;
  /** Prefix tag such as "Sample" for documentation and the gallery. */
  tag?: ReactNode;
};

/**
 * Every number rendered anywhere (P3, AP7): value + unit + label + definition (keyboard and
 * tap reachable via <details>, works without JS) + as-of date + n + link to the method.
 * States: live/published, pre-live, suppressed, not applicable, restated, stale, retired,
 * unavailable. A suppressed figure never renders a value, even if one was passed.
 */
export function LedgerFigure({
  figure,
  size = 'standard',
  label,
  unit,
  locale = 'en-GB',
  now,
  staleAfterDays = 120,
  inspectHref,
  linkAs,
  className,
  tag,
}: LedgerFigureProps) {
  const A: ElementType = linkAs ?? 'a';
  const suppressed = isSuppressed(figure);
  const stale = !suppressed && isStale(figure, now ?? new Date(), staleAfterDays);
  const showsValue =
    !suppressed && ['live', 'published', 'restated', 'stale', 'retired'].includes(figure.state);
  const formatted = showsValue ? formatLedgerValue(figure.value, locale) : null;
  const effectiveState: LedgerFigureState = suppressed
    ? 'suppressed'
    : formatted === null && showsValue
      ? 'unavailable'
      : figure.state;

  let valueNode: ReactNode;
  switch (effectiveState) {
    case 'pre_live':
      valueNode = (
        <span className="pa-lf__status">
          {figure.firstPublicationQuarter
            ? msg('component.ledgerFigure.preLive', { quarter: figure.firstPublicationQuarter })
            : msg('component.ledgerFigure.preLiveNoQuarter')}
        </span>
      );
      break;
    case 'suppressed':
      valueNode = (
        <span className="pa-lf__status">
          {figure.kThreshold !== undefined
            ? msg('component.ledgerFigure.suppressed', { k: figure.kThreshold })
            : msg('component.ledgerFigure.suppressedNoK')}
        </span>
      );
      break;
    case 'not_applicable':
      valueNode = (
        <span className="pa-lf__status">{msg('component.ledgerFigure.notApplicable')}</span>
      );
      break;
    case 'unavailable':
      valueNode = (
        <span className="pa-lf__status pa-lf__status--error">
          <Icon name="alert" size={16} /> {msg('component.ledgerFigure.unavailable')}
        </span>
      );
      break;
    default:
      valueNode = (
        <>
          <span className="pa-lf__number">{formatted?.text}</span>
          {formatted?.unit || unit ? (
            <span className="pa-lf__unit">
              {' '}
              {[formatted?.unit, unit].filter(Boolean).join(' ')}
            </span>
          ) : null}
        </>
      );
  }

  const meta: ReactNode[] = [];
  if (figure.asOf && effectiveState !== 'pre_live')
    meta.push(msg('component.ledgerFigure.asOf', { date: formatDate(figure.asOf, { locale }) }));
  if (showsValue && figure.n !== undefined)
    meta.push(msg('component.ledgerFigure.n', { n: formatCount(figure.n, locale) }));
  if (showsValue && figure.ci)
    // The level comes from the figure, never from an assumption: a 90% interval captioned "95% CI" would
    // overstate what the number says. Without a stated level the caption stays "CI low–high".
    meta.push(
      figure.ci.confidenceBps === undefined
        ? msg('component.ledgerFigure.ci', { low: figure.ci.low, high: figure.ci.high })
        : msg('component.ledgerFigure.ciLevel', {
            // formatBps, not a hand-rolled /100: Math.round would caption a 97.5% interval "98% CI", which is
            // the overstatement the comment above warns about, one decimal place smaller. The unit also comes
            // from the locale formatter rather than a typed "%" in the copy.
            level: formatBps(figure.ci.confidenceBps, locale),
            low: figure.ci.low,
            high: figure.ci.high,
          }),
    );

  // Inline figures sit inside sentences, so they use phrasing content only (span, a).
  const inline = size === 'inline';
  const Box: ElementType = inline ? 'span' : 'div';
  const hasMeta =
    meta.length > 0 ||
    stale ||
    figure.isForecast ||
    effectiveState === 'restated' ||
    effectiveState === 'retired';

  return (
    <Box
      className={cx('pa-lf', `pa-lf--${size}`, `pa-lf--${effectiveState}`, className)}
      data-ledger-key={figure.key}
      data-definition-ref={figure.definition.versionId}
      data-state={effectiveState}
    >
      <Box className="pa-lf__label">
        {tag ? <span className="pa-badge pa-badge--outline pa-lf__tag">{tag}</span> : null}
        {label ?? figure.name}
      </Box>
      <Box className="pa-lf__value">{valueNode}</Box>
      {hasMeta ? (
        <Box className="pa-lf__meta">
          {meta.map((m, i) => (
            <span key={i}>{m}</span>
          ))}
          {figure.isForecast ? (
            <span className="pa-chip pa-chip--review pa-chip--sm">
              {msg('component.ledgerFigure.forecast')}
            </span>
          ) : null}
          {stale ? (
            <span className="pa-chip pa-chip--notice pa-chip--sm">
              <Icon name="clock" size={16} />
              {msg('component.ledgerFigure.stale')}
            </span>
          ) : null}
          {effectiveState === 'restated' ? (
            <span className="pa-chip pa-chip--review pa-chip--sm">
              <Icon name="info" size={16} />
              {msg('component.ledgerFigure.restated')}
              {figure.restatement ? `: ${figure.restatement.reason}` : null}
            </span>
          ) : null}
          {effectiveState === 'retired' ? (
            <span className="pa-chip pa-chip--neutral pa-chip--sm">
              {msg('component.ledgerFigure.retired')}
            </span>
          ) : null}
        </Box>
      ) : null}
      {inline ? (
        <A href={figure.href} className="pa-link pa-lf__inline-def">
          {msg('component.ledgerFigure.definition')}
          <span className="pa-visually-hidden">: {figure.name}</span>
        </A>
      ) : effectiveState === 'pre_live' ? (
        <p className="pa-lf__definition-open">
          {figure.definition.plain}{' '}
          <A href={figure.href} className="pa-link">
            {msg('component.ledgerFigure.source')}
          </A>
        </p>
      ) : (
        <details className="pa-lf__definition">
          <summary>
            <Icon name="info" size={16} />
            {msg('component.ledgerFigure.definition')}
            <span className="pa-visually-hidden">: {figure.name}</span>
          </summary>
          <div className="pa-lf__popover">
            <p>{figure.definition.plain}</p>
            <p className="pa-meta">
              {figure.key} · v{figure.definition.versionNo}
            </p>
            <A href={figure.href} className="pa-link">
              {msg('component.ledgerFigure.source')}
            </A>
          </div>
        </details>
      )}
      {inspectHref && showsValue && !inline ? (
        <A href={inspectHref} className="pa-link pa-link--arrow pa-lf__inspect">
          {msg('component.ledgerFigure.inspect')}
          <Icon name="arrow-right" size={16} />
        </A>
      ) : null}
    </Box>
  );
}

/** Loading state: a skeleton bar the width of the value, label visible (M §0.2). */
export function LedgerFigureSkeleton({
  label,
  size = 'standard',
}: {
  label: ReactNode;
  size?: LedgerFigureProps['size'];
}) {
  return (
    <div className={cx('pa-lf', `pa-lf--${size}`, 'pa-lf--loading')} aria-busy="true">
      <div className="pa-lf__label">{label}</div>
      <div className="pa-lf__value">
        <Skeleton width="6ch" label={msg('component.ledgerFigure.loading')} />
      </div>
    </div>
  );
}
