/**
 * Pre-publication metric list (M §0.2 Ledger figure, pre-live state; `20` §4.7). No Open Ledger
 * has been published and no metric definition version exists in the database yet, so these are
 * not LedgerFigures: each row shows the metric's name, its draft plain definition and the state
 * "Not yet published". When `ledger.GetLedgerFigure` exists, rows become `<LedgerFigure>`.
 */
import metrics from '../../../content/metrics.json';
import { mt } from '../_lib/messages';

export type MetricKey = keyof typeof metrics.metrics;

export function MetricList({ keys, label }: { keys: readonly MetricKey[]; label?: string }) {
  return (
    <ul className="mk-panel__list" aria-label={label ?? mt('component.metric.listLabel')}>
      {keys.map((key) => {
        const m = metrics.metrics[key];
        return (
          <li key={key} data-ledger-key={key} data-state="pre_live">
            <span className="mk-metric__name">{m.name}</span>
            <span className="mk-metric__def">{m.definition}</span>
            <span className="mk-metric__state">{mt('component.metric.notPublished')}</span>
          </li>
        );
      })}
    </ul>
  );
}
