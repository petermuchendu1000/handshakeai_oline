/**
 * Presentational pieces shared by module 16's practitioner, ops and lab pages: the "could not be read" state,
 * the figure renderer that puts every quality number through `<LedgerFigure>` (so each one carries its
 * definition, n, as-of date and suppression rule), review issue lists and small label helpers.
 *
 * Server Components only. Every string comes from `apps/web/messages/en/quality.json` through `./messages`.
 * Lab-facing output here never renders a practitioner id, name or per-person time (C9, C20): pages pass only
 * the pseudonyms and aggregates their queries return.
 */
import type { ReactNode } from 'react';
import type { QualityFigure } from '@pantheons/contracts/quality';
import type { LedgerFigureData } from '@pantheons/ui';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Heading,
  LedgerFigure,
  Link,
  StatusChip,
  formatDate,
  type StatusTone,
} from '@pantheons/ui';
import { t, tDynamic } from './messages';
import './quality.css';

export type Search = Record<string, string | string[] | undefined>;

/** The single `?param` value, or null when it is absent or repeated. */
export function one(sp: Search, name: string): string | null {
  const v = sp[name];
  return typeof v === 'string' && v.length > 0 ? v : null;
}

/**
 * The state when a query could not be read (S §0.1): what happened, whether the work is safe, what to do, who
 * to ask, and two exits. Rendered instead of a half page built from a failed query.
 */
export function Unavailable({
  title,
  retryHref,
  supportHref,
  reference,
}: {
  title: string;
  retryHref: string;
  supportHref: string;
  reference?: string;
}) {
  return (
    <ErrorState
      title={title}
      safety={t('component.unavailable.safety')}
      nextSteps={t('component.unavailable.next')}
      contact={t('component.unavailable.contact')}
      primaryAction={<Button href={retryHref}>{t('component.unavailable.retry')}</Button>}
      secondaryAction={<Link href={supportHref}>{t('component.unavailable.support')}</Link>}
      {...(reference ? { reference } : {})}
    />
  );
}

const TONES: Record<string, StatusTone> = {
  active: 'standing',
  qualified: 'standing',
  decided: 'standing',
  released: 'standing',
  met: 'standing',
  accepted: 'standing',
  meets: 'standing',
  exceeds: 'standing',
  approaching: 'notice',
  below: 'restricted',
  below_threshold: 'notice',
  calibrated: 'standing',
  submitted: 'review',
  assigned: 'review',
  in_progress: 'review',
  in_review: 'review',
  draft: 'review',
  preliminary: 'review',
  open: 'notice',
  at_risk: 'notice',
  disputed: 'notice',
  not_met: 'restricted',
  breached: 'restricted',
  voided: 'restricted',
  withdrawn: 'restricted',
  expired: 'restricted',
  retired: 'review',
};

/** A status chip whose text comes from the catalogue when a key exists, and never relies on colour alone. */
export function Status({ value, labelKey }: { value: string; labelKey?: string }) {
  const text = labelKey !== undefined ? tDynamic(labelKey, 'component.qualityFigure.preliminary') : value;
  return <StatusChip tone={TONES[value] ?? 'review'}>{labelKey !== undefined ? text : value.replace(/_/g, ' ')}</StatusChip>;
}

/** Band label from the catalogue (E-26 keys are the canonical wording for the four bands). */
export function bandLabel(band: string | null, min: number): string {
  if (band === null) return t('E-26.band.pending', { min });
  return tDynamic(`E-26.band.${band}`, 'E-26.band.pending', { min });
}

const dec = (n: number): string => (Number.isInteger(n) ? String(n) : n.toFixed(4).replace(/0+$/, '').replace(/\.$/, ''));

function definitionFor(metricKind: string): string {
  const k = metricKind.toLowerCase();
  if (k.includes('ceiling')) return t('component.qualityFigure.kind.ceiling');
  if (k.includes('accuracy') || k.includes('gold') || k.includes('reference')) return t('component.qualityFigure.kind.accuracy');
  if (k.includes('agreement') || k.includes('agr') || k.includes('iaa')) return t('component.qualityFigure.kind.agreement');
  return t('component.qualityFigure.kind.unknown');
}

/**
 * One `quality.qualityFigure` as a Ledger figure (16 §4, Q-INV-5; 20 §4.7 `LedgerFigure`). The mapping is
 * mechanical: `reportingState` picks the figure state (`insufficient_n` suppresses, `not_computable` is "not
 * applicable"), `nUnits` is n, `periodEnd` is the as-of date, `methodVersion` identifies the definition, and
 * `minCellN` is the audience's k, so a cell below the minimum never renders a value even if one was returned.
 */
export function toLedgerFigure(
  figure: QualityFigure,
  options: { label: string; href: string; minCellN?: number },
): LedgerFigureData {
  const state: LedgerFigureData['state'] =
    figure.reportingState === 'insufficient_n'
      ? 'suppressed'
      : figure.reportingState === 'not_computable'
        ? 'not_applicable'
        : 'live';
  const key = `LG-Q-${figure.metricKind.toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '')}` as `LG-${string}`;
  return {
    key,
    slug: figure.metricKind,
    name: options.label,
    component: 'quality',
    state,
    ...(figure.value !== null && state === 'live'
      ? { value: { kind: 'coefficient' as const, dec: dec(figure.value) } }
      : {}),
    ...(figure.ciLow !== null && figure.ciHigh !== null && state === 'live'
      ? { ci: { low: dec(figure.ciLow), high: dec(figure.ciHigh) } }
      : {}),
    n: figure.nUnits,
    ...(options.minCellN !== undefined && options.minCellN > 0 ? { kThreshold: options.minCellN } : {}),
    isForecast: false,
    asOf: figure.periodEnd,
    period: { type: 'project_to_date' as const, start: figure.periodStart ?? figure.periodEnd, end: figure.periodEnd },
    definition: { versionId: figure.methodVersion, versionNo: 0, plain: definitionFor(figure.metricKind) },
    href: options.href,
  };
}

/**
 * A quality figure with its ceiling line. The ceiling is stated as a figure of its own when one was measured,
 * and as the honest "no ceiling measured yet" line when it was not — never implied.
 */
export function Figure({
  figure,
  label,
  href,
  minCellN,
  size = 'standard',
  inspectHref,
}: {
  figure: QualityFigure;
  label: string;
  href: string;
  minCellN?: number;
  size?: 'display' | 'standard' | 'inline' | 'table';
  inspectHref?: string;
}) {
  const data = toLedgerFigure(figure, { label, href, ...(minCellN !== undefined ? { minCellN } : {}) });
  const ceiling =
    figure.ceilingKind === 'none' || figure.ceilingValue === null
      ? t('L-11.figure.noCeiling')
      : t('component.qualityFigure.ceiling', { value: dec(figure.ceilingValue) });
  return (
    <div className="pa-q-stack">
      <LedgerFigure
        figure={data}
        size={size}
        {...(figure.reportingState === 'preliminary' ? { tag: t('component.qualityFigure.preliminary') } : {})}
        {...(inspectHref !== undefined ? { inspectHref } : {})}
      />
      <p className="pa-q-meta">
        {ceiling} · {t('component.qualityFigure.method', { version: figure.methodVersion })}
      </p>
    </div>
  );
}

/** A labelled count tile (ops queue counts). Counts are exact integers from the query, never estimates. */
export function CountTile({ label, value }: { label: string; value: number }) {
  return (
    <div className="pa-q-tile">
      <p className="pa-q-tile__label">{label}</p>
      <p className="pa-q-tile__value">{value}</p>
    </div>
  );
}

export type IssueView = {
  readonly issueId: string;
  readonly issueNo: number;
  readonly categoryKey: string;
  readonly clauseId: string;
  readonly severity: 'must_fix' | 'note';
  readonly comment: string;
  readonly suggestedCorrection: string | null;
  readonly status: string;
  readonly messages: readonly { readonly messageId: string; readonly authorKind: string; readonly body: string | null; readonly recordedAt: string }[];
};

/**
 * The issues a Referee raised, each with its severity, the clause it cites and its thread (E-27, E-28, A-14).
 * Authors appear as roles (`referee`, `author`, `qa_staff`), never as names.
 */
export function Issues({ issues, timeZone, emptyTitle }: { issues: readonly IssueView[]; timeZone: string; emptyTitle: string }) {
  if (issues.length === 0) return <EmptyState title={emptyTitle} icon="check" headingLevel={3} />;
  return (
    <ul className="pa-q-list">
      {issues.map((issue) => (
        <li key={issue.issueId}>
          <Heading level={4}>
            {issue.issueNo}. {issue.categoryKey}
          </Heading>
          <p className="pa-q-meta">
            <StatusChip tone={issue.severity === 'must_fix' ? 'restricted' : 'notice'}>
              {issue.severity === 'must_fix' ? t('E-27.issues.mustFix') : t('E-27.issues.note')}
            </StatusChip>{' '}
            {t('E-27.issues.clause')} <code className="pa-mono">{issue.clauseId}</code>
          </p>
          <p>{issue.comment}</p>
          {issue.suggestedCorrection !== null ? <p>{issue.suggestedCorrection}</p> : null}
          {issue.messages.length > 0 ? (
            <ul className="pa-q-list">
              {issue.messages.map((m) => (
                <li key={m.messageId}>
                  <p className="pa-q-meta">
                    {m.authorKind.replace(/_/g, ' ')} · <time dateTime={m.recordedAt}>{formatDate(m.recordedAt, { timeZone })}</time>
                  </p>
                  {m.body !== null ? <p>{m.body}</p> : null}
                </li>
              ))}
            </ul>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

/** A definition list of label/value rows; rows whose value is null or empty are left out entirely. */
export function MetaList({ rows, label }: { rows: readonly (readonly [string, ReactNode])[]; label?: string }) {
  const shown = rows.filter((r) => r[1] !== null && r[1] !== undefined && r[1] !== '');
  if (shown.length === 0) return null;
  return (
    <dl {...(label !== undefined ? { 'aria-label': label } : {})}>
      {shown.map(([k, v]) => (
        <div key={k}>
          <dt className="pa-q-tile__label">{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A card wrapper so pages read as one list of sections. */
export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card title={title} headingLevel={2}>
      {children}
    </Card>
  );
}
