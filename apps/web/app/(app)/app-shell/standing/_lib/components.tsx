/**
 * Shared presentational pieces for module 18's practitioner pages: the Standing timeline (Notice → Reasons →
 * Review → Paid in full, an ordered list so the step order is read out), and an Evidence card (reason, clause,
 * method, what would resolve it, and the visible evidence only). No client JS: these render server-side.
 */
import { Card, StatusChip, formatDate } from '@pantheons/ui';
import './standing.css';
import { t, tDynamic } from './messages';

type TimelineNode = { node: 'notice' | 'reasons' | 'review' | 'paid'; date: string | null; state: 'done' | 'current' | 'upcoming' };

const NODE_KEY = { notice: 'component.standing.timeline.notice', reasons: 'component.standing.timeline.reasons', review: 'component.standing.timeline.review', paid: 'component.standing.timeline.paid' } as const;

export function StandingTimeline({ nodes, timeZone }: { nodes: readonly TimelineNode[]; timeZone: string }) {
  return (
    <nav aria-label={t('component.standing.timeline.title')}>
      <ol className="pa-standing-timeline">
        {nodes.map((n) => (
          <li key={n.node} aria-current={n.state === 'current' ? 'step' : undefined}>
            <span className="pa-standing-timeline__label">{t(NODE_KEY[n.node])}</span>
            <span className="pa-standing-timeline__meta">
              {n.date ? formatDate(n.date, { timeZone }) : n.state === 'current' ? t('component.standing.timeline.current') : '—'}
            </span>
          </li>
        ))}
      </ol>
    </nav>
  );
}

export type EvidenceReason = {
  position: number;
  reasonCode: string;
  sentence: string | null;
  clauseRef: string;
  method: string | null;
  resolutionHint: string | null;
  evidence: readonly { evidenceItemId: string; visible: boolean; redactionReasonCode: string | null; mediaKind: string | null; source: string | null; description: string | null }[];
};

/** P2 Evidence card: the reason, the clause, how we looked, what would resolve it, and the visible evidence. */
export function EvidenceCard({ reason }: { reason: EvidenceReason }) {
  return (
    <Card title={`${t('component.standing.evidence.reason')} ${reason.position}`}>
      {reason.sentence ? <p>{reason.sentence}</p> : null}
      <dl className="pa-evidence">
        <dt>{t('component.standing.evidence.clause')}</dt>
        <dd>{reason.clauseRef}</dd>
        {reason.method ? (
          <>
            <dt>{t('component.standing.evidence.method')}</dt>
            <dd>{reason.method}</dd>
          </>
        ) : null}
        {reason.resolutionHint ? (
          <>
            <dt>{t('component.standing.evidence.resolve')}</dt>
            <dd>{reason.resolutionHint}</dd>
          </>
        ) : null}
      </dl>
      <h4>{t('component.standing.evidence.items')}</h4>
      {reason.evidence.length === 0 ? (
        <p className="pa-muted">{t('component.standing.evidence.none')}</p>
      ) : (
        <ul>
          {reason.evidence.map((e) =>
            e.visible ? (
              <li key={e.evidenceItemId}>
                {e.description ?? tDynamic(`component.standing.mediaKind.${e.mediaKind}`, 'component.standing.evidence.items')}
                {e.source ? <span className="pa-muted"> · {e.source}</span> : null}
              </li>
            ) : (
              <li key={e.evidenceItemId}>
                <StatusChip tone="neutral">{t('component.standing.evidence.hidden', { reason: e.redactionReasonCode ?? '—' })}</StatusChip>
              </li>
            ),
          )}
        </ul>
      )}
    </Card>
  );
}
