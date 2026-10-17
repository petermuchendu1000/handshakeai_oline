import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { GetInvestigations } from '@pantheons/contracts/quality';
import { Banner, Card, EmptyState, Link, PageHeader, StatusChip, Table, Td, Th } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { getServerEnv } from '@/server/env';
import { OpsSurfaceShell } from '@/shells/surface-shells';
import { MetaList, Unavailable, one, type Search } from '../../../../_quality/parts';
import { signalClassTone } from '../../../../_quality/tones';
import { t } from '../../../../_quality/messages';

/**
 * A-15 Authenticity investigations, `/qa/authenticity` (16 §5.2 `quality.GetInvestigations`). Signals and the
 * investigations built on them, against the evidence standard the module enforces: detector output is never
 * sufficient on its own, so an investigation with only detector signals shows the "needs corroboration" line
 * and its checklist gap rather than an outcome.
 *
 * Subjects appear as the staff-facing pseudonym label the query returns. Work log totals only: no keystrokes,
 * screenshots or webcam exist to show (C9), and the page says so.
 */
export const pageId = 'A-15';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('A-15.header.title') };

const CLASS_LABEL: Record<string, 'A-15.signal.class.detector' | 'A-15.signal.class.process' | 'A-15.signal.class.human'> = {
  detector: 'A-15.signal.class.detector',
  process: 'A-15.signal.class.process',
  human: 'A-15.signal.class.human',
};

const OUTCOME_LABEL: Record<string, 'A-15.outcome.cleared' | 'A-15.outcome.coaching' | 'A-15.outcome.restriction_proposed'> = {
  cleared: 'A-15.outcome.cleared',
  coaching: 'A-15.outcome.coaching',
  coaching_offered: 'A-15.outcome.coaching',
  restriction_proposed: 'A-15.outcome.restriction_proposed',
};

export default async function Page({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const path = '/qa/authenticity';
  const { actor, view } = await requireActor(path);
  if (view.aal !== 'aal2') redirect(`/auth/mfa${view.mfaEnrolled ? '' : '/setup'}?next=${encodeURIComponent(path)}`);

  const investigationId = one(sp, 'investigation');
  const result = await runQuery(GetInvestigations, actor, {
    ...(investigationId !== null ? { investigationId } : {}),
  });
  const title = t('A-15.header.title');

  if (!result.ok) {
    return (
      <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/qa">
        <PageHeader title={title} />
        <Unavailable title={t('A-15.unavailable')} retryHref={path} supportHref="/qa" />
      </OpsSurfaceShell>
    );
  }

  const { signals, investigations, selected } = result.value;
  const onlyDetector =
    selected !== null && selected.signals.length > 0 && selected.signals.every((s) => s.signalClass === 'detector');

  return (
    <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/qa">
      <PageHeader title={title} lede={t('A-15.header.lede')} />

      <div className="pa-q-stack">
        <p className="pa-q-meta">{t('A-15.noTime')}</p>

        <Card title={t('A-15.signals.title')} headingLevel={2}>
          {signals.length === 0 ? (
            <EmptyState title={t('A-15.signals.empty')} headingLevel={3} icon="check" />
          ) : (
            <div className="pa-q-scroll">
              <Table caption={t('A-15.signals.title')} captionHidden density="compact">
                <thead>
                  <tr>
                    <Th>{t('A-15.signals.col.subject')}</Th>
                    <Th>{t('A-15.signals.col.type')}</Th>
                    <Th>{t('A-15.signals.col.class')}</Th>
                    <Th>{t('A-15.signals.col.strength')}</Th>
                    <Th>{t('A-14.col.status')}</Th>
                  </tr>
                </thead>
                <tbody>
                  {signals.map((s) => (
                    <tr key={s.signalId}>
                      <Td>
                        <code className="pa-mono">{s.subjectPractitionerId.slice(0, 8)}</code>
                      </Td>
                      <Td>{s.signalType.replace(/_/g, ' ')}</Td>
                      <Td>
                        <StatusChip tone={signalClassTone(s.signalClass)}>
                          {t(CLASS_LABEL[s.signalClass] ?? 'A-15.signal.class.process')}
                        </StatusChip>
                      </Td>
                      <Td>{s.strength.replace(/_/g, ' ')}</Td>
                      <Td>{s.status.replace(/_/g, ' ')}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          )}
        </Card>

        <Card title={t('A-15.investigations.title')} headingLevel={2}>
          {investigations.length === 0 ? (
            <EmptyState title={t('A-15.investigations.empty')} headingLevel={3} icon="check" />
          ) : (
            <div className="pa-q-scroll">
              <Table caption={t('A-15.investigations.title')} captionHidden density="compact">
                <thead>
                  <tr>
                    <Th>{t('A-15.investigations.col.subject')}</Th>
                    <Th>{t('A-15.investigations.col.status')}</Th>
                    <Th>{t('A-15.investigations.col.signals')}</Th>
                    <Th>{t('A-15.investigations.col.outcome')}</Th>
                  </tr>
                </thead>
                <tbody>
                  {investigations.map((inv) => (
                    <tr key={inv.investigationId}>
                      <Td>
                        <Link href={`${path}?investigation=${inv.investigationId}`}>
                          <code className="pa-mono">{inv.subjectPractitionerId.slice(0, 8)}</code>
                        </Link>
                      </Td>
                      <Td>{inv.status.replace(/_/g, ' ')}</Td>
                      <Td>
                        {inv.independentSignalCount}
                        {inv.hasNonDetectorSignal ? '' : ` · ${t('A-15.signal.class.detector')}`}
                      </Td>
                      <Td>{inv.outcome === null ? '–' : t(OUTCOME_LABEL[inv.outcome] ?? 'A-15.outcome.cleared')}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          )}
        </Card>

        <Card title={t('A-15.detail.title')} headingLevel={2}>
          {selected === null ? (
            <EmptyState title={t('A-15.detail.empty')} headingLevel={3} />
          ) : (
            <>
              {onlyDetector ? (
                <Banner tone="notice" live="polite">
                  {t('A-15.needsCorroboration')}
                </Banner>
              ) : null}
              <MetaList
                label={t('A-15.detail.title')}
                rows={[
                  [t('A-14.col.status'), selected.status.replace(/_/g, ' ')],
                  [
                    t('A-15.investigations.col.outcome'),
                    selected.outcome === null ? '' : t(OUTCOME_LABEL[selected.outcome] ?? 'A-15.outcome.cleared'),
                  ],
                ]}
              />

              <p className="pa-q-tile__label">{t('A-15.checklist.title')}</p>
              <ul className="pa-q-list">
                {selected.checklist.map((c) => (
                  <li key={c.key}>
                    {c.key.replace(/_/g, ' ')} ·{' '}
                    <StatusChip tone={c.met ? 'standing' : 'notice'}>
                      {c.met ? t('A-15.checklist.met') : t('A-15.checklist.gap')}
                    </StatusChip>
                  </li>
                ))}
              </ul>

              {selected.analysis === null ? null : (
                <>
                  <p className="pa-q-tile__label">{t('A-15.analysis.title')}</p>
                  <p>{selected.analysis}</p>
                </>
              )}

              <ul className="pa-q-list">
                {selected.signals.map((s) => (
                  <li key={s.signalId}>
                    {s.signalType.replace(/_/g, ' ')} · {t(CLASS_LABEL[s.signalClass] ?? 'A-15.signal.class.process')} ·{' '}
                    {s.strength.replace(/_/g, ' ')}
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>
      </div>
    </OpsSurfaceShell>
  );
}
