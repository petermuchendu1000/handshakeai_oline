/**
 * Pre-publication metric list (M §0.2 Ledger figure, pre-live state; `20` §4.7). No Open Ledger
 * has been published and no metric definition version exists in the database yet, so these are
 * not LedgerFigures: each row shows the metric's name, its draft plain definition and the state
 * "Not yet published". When `ledger.GetLedgerFigure` exists, rows become `<LedgerFigure>`.
 */
import metrics from '../../../content/metrics.json';
import { t } from '@/i18n/messages';
import { previewBuild } from '../_lib/commitments';
import { edition } from '../_lib/ledger-preview';

/**
 * The published value of each metric, as a sentence a row can end with, or an empty map when no edition is
 * published. The primary component only: a row is one line, and LG-APPEALS has three.
 */
function publishedFigures(): Map<string, string> {
  const out = new Map<string, string>();
  if (!previewBuild()) return out;
  for (const f of edition.figures) {
    if (out.has(f.key)) continue;
    out.set(f.key, `${format(f)} · ${edition.quarter}`);
  }
  return out;
}

const SYMBOL: Record<string, string> = { USD: '$', GBP: '£', EUR: '€' };

function format(f: (typeof edition)['figures'][number]): string {
  const n = Number(f.value.int ?? f.value.dec ?? '0');
  switch (f.value.kind) {
    case 'money_minor_per_hour':
      return `${SYMBOL[f.value.currency ?? 'USD'] ?? ''}${(n / 100).toFixed(2)} an hour`;
    case 'money_minor':
      return `${SYMBOL[f.value.currency ?? 'USD'] ?? ''}${(n / 100).toFixed(2)}`;
    case 'ratio_bps':
      return `${(n / 100).toFixed(n % 100 === 0 ? 0 : 1)}%`;
    case 'seconds':
      return `${(n / 3600).toFixed(1)} hours`;
    case 'days':
      return `${n} days`;
    case 'count':
      return String(n);
    default:
      return f.value.dec ?? f.value.int ?? '';
  }
}

export type MetricKey = keyof typeof metrics.metrics;

export function MetricList({ keys, label }: { keys: readonly MetricKey[]; label?: string }) {
  // When an edition is published, a page that lists a metric should say what it came out at. Saying
  // "not yet published" on one page while the Ledger prints the figure on another is the site
  // contradicting itself, which is the one thing a page about honest numbers cannot do.
  const published = publishedFigures();
  return (
    <ul className="mk-panel__list" aria-label={label ?? t('component.metric.listLabel')}>
      {keys.map((key) => {
        const m = metrics.metrics[key];
        const figure = published.get(key);
        return (
          <li key={key} data-ledger-key={key} data-state={figure ? 'published' : 'pre_live'}>
            <span className="mk-metric__name">{m.name}</span>
            <span className="mk-metric__def">{m.definition}</span>
            <span className="mk-metric__state">
              {figure ? figure : t('component.metric.notPublished')}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
