import type { Metadata } from 'next';
import { Banner, Button, Card, EmptyState, PageHeader, StatusChip, formatEstimate } from '@pantheons/ui';
import { GetQualificationRun } from '@pantheons/contracts/work';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { t } from '@/i18n/messages';
import { AppSurfaceShell } from '@/shells/surface-shells';

/** E-12 Paid qualification run: the attempt's briefs, opened in the real W-01 workspace. */
export const pageId = 'E-12';
export const metadata: Metadata = { title: t('E-12.run.title') };

type Params = Promise<{ id: string }>;

export default async function Page({ params }: { params: Params }) {
  const { id } = await params;
  const { actor } = await requireActor(`/qualifications/${id}/run`);
  const r = await runQuery(GetQualificationRun, actor, { attemptId: id });
  const title = t('E-12.run.title');
  if (!r.ok || r.value.briefs.length === 0) {
    return (
      <AppSurfaceShell title={title} currentHref="/home">
        <PageHeader title={title} />
        <EmptyState title={t('E-12.notStarted')} icon="info" />
      </AppSurfaceShell>
    );
  }
  const run = r.value;
  const next = run.briefs.find((b) => b.status === 'reserved' || b.status === 'in_progress' || b.status === 'rework_requested');
  const submitted = run.briefs.filter((b) => b.status === 'submitted' || b.status === 'accepted' || b.status === 'in_review').length;
  return (
    <AppSurfaceShell title={title} currentHref="/home">
      <PageHeader title={title} />
      {run.estimate ? <Banner tone="review">{t('E-12.banner', { range: formatEstimate(run.estimate.minSeconds, run.estimate.maxSeconds) })}</Banner> : null}

      <Card title={t('E-12.intro.title')}>
        <p>{t('E-12.intro.body')}</p>
      </Card>

      <Card title={t('E-12.position', { n: submitted, total: run.briefs.length })}>
        <ol>
          {run.briefs.map((b) => (
            <li key={b.briefId}>
              <code className="pa-mono">{b.ref}</code>{' '}
              <StatusChip tone={b.status === 'submitted' || b.status === 'accepted' ? 'standing' : 'review'}>{b.status}</StatusChip>{' '}
              {b.status === 'reserved' || b.status === 'in_progress' ? <Button href={`/w/${b.briefId}`} variant="tertiary" size="sm">{t('E-12.intro.start')}</Button> : null}
            </li>
          ))}
        </ol>
      </Card>

      {run.allDone ? (
        <Banner tone="standing">{t('E-12.allDone')}</Banner>
      ) : next ? (
        <Button href={`/w/${next.briefId}`} variant="primary">{t('E-12.intro.start')}</Button>
      ) : (
        <Banner tone="review" live="polite">{t('E-12.pending')}</Banner>
      )}
    </AppSurfaceShell>
  );
}
