import { cx } from '../internal/cx';
import { formatMoney, parseMinor, type CurrencyCode } from './format';

export type MoneyUnit = 'hour' | 'brief' | 'item' | 'review' | 'module';
const unitText: Record<MoneyUnit, string> = {
  hour: '/h',
  brief: ' per brief',
  item: ' per item',
  review: ' per review',
  module: ' per module',
};
const unitSpoken: Record<MoneyUnit, string> = {
  hour: 'per hour',
  brief: 'per brief',
  item: 'per item',
  review: 'per review',
  module: 'per module',
};

export type MoneyAmountProps = {
  /** Integer minor units as bigint or the API's decimal string ("12345"). Never a float. */
  amountMinor: bigint | string;
  currency: CurrencyCode;
  /** Rates: rate_unit from 00 §7.1. */
  per?: MoneyUnit;
  locale?: string;
  currencyDisplay?: 'symbol' | 'narrowSymbol' | 'code';
  /** `mono` (tables, statements) is tabular JetBrains Mono; `inherit` follows surrounding type. */
  font?: 'mono' | 'inherit';
  className?: string;
};

/** Formats money from integer minor units with the currency's own minor digits (tabular). */
export function MoneyAmount({
  amountMinor,
  currency,
  per,
  locale,
  currencyDisplay,
  font = 'mono',
  className,
}: MoneyAmountProps) {
  const minor = parseMinor(amountMinor);
  const text = formatMoney(minor, currency, {
    ...(locale ? { locale } : {}),
    ...(currencyDisplay ? { currencyDisplay } : {}),
  });
  return (
    <data
      value={`${minor.toString()} ${currency}`}
      className={cx('pa-money', font === 'mono' ? 'pa-mono' : 'pa-tabular', className)}
      data-amount-minor={minor.toString()}
      data-currency={currency}
    >
      {text}
      {per ? (
        <>
          <span aria-hidden="true">{unitText[per]}</span>
          <span className="pa-visually-hidden"> {unitSpoken[per]}</span>
        </>
      ) : null}
    </data>
  );
}
