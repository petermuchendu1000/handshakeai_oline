import type { ElementType, ReactNode } from 'react';
import { Icon } from '../icons/Icon';
import { cx } from '../internal/cx';
import { msg } from '../messages';
import { Table, Td, Th } from '../components/Table';
import { formatDate, formatDuration, formatEstimate, type CurrencyCode } from './format';
import { MoneyAmount, type MoneyUnit } from './MoneyAmount';

/** `pay.pay_lines.line_type` (17 §2.2). */
export type PayLineType =
  | 'brief_time'
  | 'brief_unit'
  | 'overrun_top_up'
  | 'qualification_time'
  | 'training_time'
  | 'calibration_time'
  | 'review_time'
  | 'screening_time'
  | 'standby_time'
  | 'outage_credit'
  | 'fixed_unit'
  | 'protected_premium'
  | 'wind_down'
  | 'late_credit'
  | 'referral_bonus'
  | 'adjustment_credit'
  | 'adjustment_debit';

/**
 * Statement pill label per line type (E-30 pill list). [decided in build] for types the
 * blueprint list does not name: review_time → "Referee review", screening_time → "Paid
 * qualification", standby_time → "Standby", outage_credit → "Outage credit",
 * protected_premium → "Protected premium", referral_bonus → "Referral".
 */
export const payLineTypeLabel: Record<PayLineType, string> = {
  brief_time: 'Brief',
  brief_unit: 'Brief',
  overrun_top_up: 'Brief',
  fixed_unit: 'Brief',
  qualification_time: 'Paid qualification',
  screening_time: 'Paid qualification',
  training_time: 'Standards training',
  calibration_time: 'Calibration',
  review_time: 'Referee review',
  standby_time: 'Standby',
  outage_credit: 'Outage credit',
  protected_premium: 'Protected premium',
  wind_down: 'Wind-down',
  late_credit: 'Late-pay credit',
  referral_bonus: 'Referral',
  adjustment_credit: 'Adjustment',
  adjustment_debit: 'Adjustment',
};

export type PayLine = {
  id: string;
  /** Civil date of the work (ISO yyyy-mm-dd). */
  date: string;
  lineType: PayLineType;
  /** Held aside pending a review or dispute (styled `review`, C5). */
  held?: boolean;
  item: { ref?: string; title: ReactNode; href?: string };
  estimate?: { minSeconds: number; maxSeconds: number };
  loggedSeconds?: number;
  paidSeconds?: number;
  rate?: { amountMinor: bigint | string; currency: CurrencyCode; unit: MoneyUnit };
  amount: { amountMinor: bigint | string; currency: CurrencyCode };
  /** Rule annotation, adjustment reason (who and why), or held-aside link. */
  note?: ReactNode;
  queryHref?: string;
};

export type PayLineRowProps = {
  line: PayLine;
  locale?: string;
  linkAs?: ElementType;
  queryLabel?: string;
};

/** One statement line (E-30): Date · Line type · Item · Estimate · Logged · Paid time · Rate · Amount · Query. */
export function PayLineRow({ line, locale = 'en-GB', linkAs, queryLabel }: PayLineRowProps) {
  const A: ElementType = linkAs ?? 'a';
  // An en dash, not an em dash: the em dash is banned house-wide (lexicon `em_dash`), and an
  // empty numeric cell still needs a glyph. The accessible name carries the meaning.
  const dash = <span aria-label="not applicable">–</span>;
  return (
    <>
      <tr
        className={cx('pa-payline', line.held && 'pa-payline--held')}
        data-line-type={line.lineType}
      >
        <Td className="pa-payline__date">{formatDate(line.date, { locale })}</Td>
        <Td>
          {line.held ? (
            <span className="pa-chip pa-chip--review pa-chip--sm">
              <Icon name="info" size={16} />
              Held aside
            </span>
          ) : (
            <span className="pa-badge pa-badge--neutral">{payLineTypeLabel[line.lineType]}</span>
          )}
        </Td>
        <Td>
          {line.item.ref ? <code className="pa-mono pa-payline__ref">{line.item.ref}</code> : null}{' '}
          {line.item.href ? (
            <A href={line.item.href} className="pa-link">
              {line.item.title}
            </A>
          ) : (
            line.item.title
          )}
        </Td>
        <Td numeric>
          {line.estimate
            ? formatEstimate(line.estimate.minSeconds, line.estimate.maxSeconds)
            : dash}
        </Td>
        <Td numeric>
          {line.loggedSeconds !== undefined ? formatDuration(line.loggedSeconds) : dash}
        </Td>
        <Td numeric>{line.paidSeconds !== undefined ? formatDuration(line.paidSeconds) : dash}</Td>
        <Td numeric>
          {line.rate ? (
            <MoneyAmount
              amountMinor={line.rate.amountMinor}
              currency={line.rate.currency}
              per={line.rate.unit}
              locale={locale}
            />
          ) : (
            dash
          )}
        </Td>
        <Td numeric>
          <MoneyAmount
            amountMinor={line.amount.amountMinor}
            currency={line.amount.currency}
            locale={locale}
          />
        </Td>
        <Td>
          {line.queryHref ? (
            <A href={line.queryHref} className="pa-link pa-payline__query">
              {queryLabel ?? msg('component.payLine.query')}
              <span className="pa-visually-hidden">: {line.item.ref ?? line.id}</span>
            </A>
          ) : null}
        </Td>
      </tr>
      {line.note ? (
        <tr className={cx('pa-payline-note', line.held && 'pa-payline--held')}>
          <td colSpan={9}>{line.note}</td>
        </tr>
      ) : null}
    </>
  );
}

export type PayLineTableProps = {
  caption: ReactNode;
  lines: readonly PayLine[];
  /** Group subtotal row (sum computed by the server from rounded lines; 00 §7.1). */
  subtotal?: { label: ReactNode; amountMinor: bigint | string; currency: CurrencyCode };
  locale?: string;
  linkAs?: ElementType;
  density?: 'comfortable' | 'compact';
};

/** Statement line table for one engagement group. */
export function PayLineTable({
  caption,
  lines,
  subtotal,
  locale,
  linkAs,
  density,
}: PayLineTableProps) {
  return (
    <Table caption={caption} className="pa-paytable" {...(density ? { density } : {})}>
      <thead>
        <tr>
          <Th>Date</Th>
          <Th>Line type</Th>
          <Th>Item</Th>
          <Th numeric>Estimate</Th>
          <Th numeric>Logged</Th>
          <Th numeric>Paid time</Th>
          <Th numeric>Rate</Th>
          <Th numeric>Amount</Th>
          <Th>
            <span className="pa-visually-hidden">Actions</span>
          </Th>
        </tr>
      </thead>
      <tbody>
        {lines.map((l) => (
          <PayLineRow
            key={l.id}
            line={l}
            {...(locale ? { locale } : {})}
            {...(linkAs ? { linkAs } : {})}
          />
        ))}
      </tbody>
      {subtotal ? (
        <tfoot>
          <tr>
            <Th scope="row" colSpan={7}>
              {subtotal.label}
            </Th>
            <Td numeric>
              <MoneyAmount
                amountMinor={subtotal.amountMinor}
                currency={subtotal.currency}
                {...(locale ? { locale } : {})}
              />
            </Td>
            <Td />
          </tr>
        </tfoot>
      ) : null}
    </Table>
  );
}
