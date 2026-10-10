/**
 * Presentational pieces shared by module 13's pages: the post/redirect outcome banner, Ledger-style figure
 * tiles, the phase track (L-04, A-07), clause documents and redlines (L-03, L-05, A-09, E-24), clause comment
 * threads, notice entries (E-25, L-04) and money that may be a credit. Server Components only; every string
 * comes from `apps/web/messages/en/labs.json` through `./messages`.
 */
import type { ReactNode } from 'react';
import {
  Banner,
  Card,
  ErrorState,
  Heading,
  MoneyAmount,
  StatusChip,
  formatDate,
  formatMoney,
  type CurrencyCode,
  type StatusTone,
} from '@pantheons/ui';
import { errorText, t, tDynamic, type LabsMessageKey } from './messages';
import './labs.css';

export type Search = Record<string, string | string[] | undefined>;

const PHASES = ['scoping', 'contracting', 'panel_forming', 'pilot', 'production', 'winding_down', 'complete'] as const;

/** The `?notice=` / `?error=CODE&ref=` outcome of a Server Action redirect (JS-off friendly). */
export function Outcome({ sp }: { sp: Search }) {
  const error = typeof sp['error'] === 'string' ? sp['error'] : null;
  const ref = typeof sp['ref'] === 'string' ? sp['ref'] : null;
  const notice = typeof sp['notice'] === 'string' ? sp['notice'] : null;
  if (error !== null) {
    return (
      <Banner tone="restricted" live="assertive" title={t('component.labsError.title')}>
        {errorText(error, ref)}
      </Banner>
    );
  }
  if (notice !== null) {
    return (
      <Banner tone="standing" live="polite">
        {tDynamic(`component.labsNotice.${notice}`, 'component.labsNotice.saved')}
      </Banner>
    );
  }
  return null;
}

/**
 * The state when a query could not be read (S §0.1): what happened, whether the work is safe, what to do, who to
 * ask, and two exits. Used instead of rendering a half page from a failed query.
 */
export function Unavailable({ title, primary, secondary, reference }: { title: string; primary: ReactNode; secondary: ReactNode; reference?: string }) {
  return (
    <ErrorState
      title={title}
      safety={t('component.unavailable.safety')}
      nextSteps={t('component.unavailable.next')}
      contact={t('component.unavailable.contact')}
      primaryAction={primary}
      secondaryAction={secondary}
      {...(reference ? { reference } : {})}
    />
  );
}

/** A figure tile: value, label and the as-of line. `null` renders the honest "not available yet" text. */
export function Figure({ label, value, meta }: { label: string; value: string | null; meta?: string | null }) {
  return (
    <Card title={label} headingLevel={3} padding="md">
      <p className="pa-labs-figure__value">{value ?? t('component.figure.unavailable')}</p>
      {meta ? <p className="pa-labs-figure__meta">{meta}</p> : null}
    </Card>
  );
}

export function Figures({ four = false, children }: { four?: boolean; children: ReactNode }) {
  return <div className={four ? 'pa-labs-figures pa-labs-figures--four' : 'pa-labs-figures'}>{children}</div>;
}

export function phaseLabel(phase: string): string {
  return tDynamic(`component.phase.${phase}`, 'component.phase.unknown');
}

/** The seven-phase track as an ordered list (L-04, A-07); `aria-current="step"` marks the current phase. */
export function PhaseTrack({ current, label }: { current: string; label: string }) {
  const index = PHASES.indexOf(current as (typeof PHASES)[number]);
  return (
    <ol className="pa-labs-phases" aria-label={label}>
      {PHASES.map((phase, i) => {
        const state = index < 0 ? 'future' : i < index ? 'done' : i === index ? 'current' : 'future';
        return (
          <li
            key={phase}
            className={`pa-labs-phase pa-labs-phase--${state}`}
            {...(state === 'current' ? { 'aria-current': 'step' as const } : {})}
          >
            {phaseLabel(phase)}
            {state === 'current' ? <span className="pa-visually-hidden"> {t('component.phase.currentSr')}</span> : null}
          </li>
        );
      })}
    </ol>
  );
}

/** A definition list of label/value rows; rows whose value is null are left out. */
export function MetaList({ rows, label }: { rows: readonly (readonly [string, ReactNode | null])[]; label?: string }) {
  const shown = rows.filter((r) => r[1] !== null && r[1] !== undefined && r[1] !== '');
  if (shown.length === 0) return null;
  return (
    <dl className="pa-labs-notice" {...(label ? { 'aria-label': label } : {})}>
      {shown.map(([k, v]) => (
        <div key={k}>
          <dt className="pa-labs-meta">{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Money from a minor-unit string; a negative amount renders as a credit, never a negative figure (00 §7.1). */
export function Money({ minor, currency }: { minor: string; currency: string }) {
  const code = currency as CurrencyCode;
  if (minor.startsWith('-')) {
    return <span>{t('component.money.credit', { amount: formatMoney(minor.slice(1), code) })}</span>;
  }
  return <MoneyAmount amountMinor={minor} currency={code} font="mono" />;
}

const TONES: Record<string, StatusTone> = {
  draft: 'review',
  sent: 'notice',
  in_review: 'review',
  submitted: 'review',
  changes_requested: 'notice',
  returned: 'notice',
  signed: 'standing',
  accepted: 'standing',
  live: 'standing',
  published: 'notice',
  scheduled: 'notice',
  effective: 'standing',
  superseded: 'review',
  withdrawn: 'restricted',
  void: 'restricted',
  overdue: 'restricted',
  paid: 'standing',
  issued: 'notice',
  open: 'standing',
  closed: 'review',
  active: 'standing',
  retired: 'review',
};

/** A status chip whose label comes from the catalogue (`component.status.<value>`) and never colour alone. */
export function Status({ value }: { value: string }) {
  return <StatusChip tone={TONES[value] ?? 'review'}>{tDynamic(`component.status.${value}`, 'component.status.unknown')}</StatusChip>;
}

interface BodyLike {
  readonly normative?: readonly { readonly level?: unknown; readonly text?: unknown }[];
  readonly scoreOptions?: readonly { readonly score?: unknown; readonly descriptor?: unknown }[];
}

/** Clause body v1 → readable lines; unknown shapes come back empty rather than rendering raw JSON. */
export function clauseBodyLines(body: unknown): { normative: { level: string; text: string }[]; scores: { score: string; descriptor: string }[] } {
  const b = (typeof body === 'object' && body !== null ? body : {}) as BodyLike;
  const normative = (b.normative ?? [])
    .filter((n) => typeof n.text === 'string')
    .map((n) => ({ level: typeof n.level === 'string' ? n.level : 'note', text: String(n.text) }));
  const scores = (b.scoreOptions ?? [])
    .filter((s) => typeof s.descriptor === 'string')
    .map((s) => ({ score: String(s.score ?? ''), descriptor: String(s.descriptor) }));
  return { normative, scores };
}

/** One Standard clause, as the practitioner reads it (E-24) and as the lab edits around it (L-05). */
export function Clause({ number, title, body, anchor }: { number: string; title: string; body: unknown; anchor?: string }) {
  const { normative, scores } = clauseBodyLines(body);
  return (
    <section className="pa-labs-clause" {...(anchor ? { id: anchor } : {})}>
      <Heading level={3}>
        {number} {title}
      </Heading>
      {normative.length === 0 ? <p className="pa-labs-meta">{t('component.clause.empty')}</p> : null}
      {normative.map((n, i) => (
        <p key={i}>
          <strong>{tDynamic(`component.clause.level.${n.level}`, 'component.clause.level.note')}</strong> {n.text}
        </p>
      ))}
      {scores.length > 0 ? (
        <dl className="pa-labs-clause__plain">
          {scores.map((s) => (
            <div key={s.score}>
              <dt>{t('component.clause.score', { score: s.score })}</dt>
              <dd>{s.descriptor}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </section>
  );
}

export type DiffChange = 'added' | 'removed' | 'modified' | 'unchanged';

/** A redline row: `<ins>`/`<del>` with visually hidden "Added"/"Removed" labels, never colour alone. */
export function DiffRow({ heading, change, before, after }: { heading: string; change: DiffChange; before: string | null; after: string | null }) {
  const key = `component.diff.${change}` as LabsMessageKey;
  return (
    <li className={`pa-labs-diff__row pa-labs-diff__row--${change}`}>
      <Heading level={4}>{heading}</Heading>
      <p className="pa-labs-meta">{tDynamic(key, 'component.diff.unchanged')}</p>
      {before !== null && (change === 'removed' || change === 'modified') ? (
        <del>
          <span className="pa-visually-hidden">{t('component.diff.removedSr')} </span>
          {before}
        </del>
      ) : null}
      {after !== null && (change === 'added' || change === 'modified') ? (
        <ins>
          <span className="pa-visually-hidden">{t('component.diff.addedSr')} </span>
          {after}
        </ins>
      ) : null}
      {change === 'unchanged' ? <p>{after ?? before ?? ''}</p> : null}
    </li>
  );
}

/** Clause comment threads (L-03, L-05): replies are indented, author is a role, never a personal name. */
export function Comments({
  comments,
  label,
}: {
  comments: readonly { commentId: string; parentCommentId: string | null; authorSide: string; body: string; createdAt: string; resolvedAt: string | null; heading?: string | null }[];
  label: string;
}) {
  if (comments.length === 0) return <p className="pa-labs-meta">{t('component.comments.empty')}</p>;
  return (
    <ul className="pa-labs-comments" aria-label={label}>
      {comments.map((c) => (
        <li key={c.commentId} className={c.parentCommentId ? 'pa-labs-comment pa-labs-comment--reply' : 'pa-labs-comment'}>
          <p className="pa-labs-meta">
            {tDynamic(`component.comments.side.${c.authorSide}`, 'component.comments.side.staff')} · <time dateTime={c.createdAt}>{formatDate(c.createdAt)}</time>
            {c.heading ? ` · ${c.heading}` : ''}
            {c.resolvedAt ? ` · ${t('component.comments.resolved')}` : ''}
          </p>
          <p>{c.body}</p>
        </li>
      ))}
    </ul>
  );
}
