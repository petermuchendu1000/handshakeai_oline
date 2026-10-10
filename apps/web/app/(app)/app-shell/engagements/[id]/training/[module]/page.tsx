import type { Metadata } from 'next';
import Link from 'next/link';
import { Banner, Button, Card, Gate, Heading, PageHeader, formatDuration, formatEstimate } from '@pantheons/ui';
import { GetTrainingModule } from '@pantheons/contracts/labs';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { AppSurfaceShell } from '@/shells/surface-shells';
import { t, tDynamic } from '../../../../../../(labs)/labs-shell/_labs/messages';
import { Outcome, Unavailable, type Search } from '../../../../../../(labs)/labs-shell/_labs/parts';

/**
 * E-21 Standards training, `/engagements/:id/training/:module` (13 §4.11). One lesson per screen (`?lesson=`), the
 * knowledge check with its explanations, and the estimate range the time is paid against. The check is formative:
 * there is no pass mark in the data by design, so the page never shows a score.
 */
export const pageId = 'E-21';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('E-21.header.title') };

interface Block {
  readonly kind?: unknown;
  readonly text?: unknown;
  readonly clauseKey?: unknown;
  readonly fromVersionLabel?: unknown;
  readonly toVersionLabel?: unknown;
}
interface LessonLike {
  readonly key?: unknown;
  readonly title?: unknown;
  readonly estimateSeconds?: unknown;
  readonly blocks?: unknown;
}
interface QuestionLike {
  readonly prompt?: unknown;
  readonly options?: unknown;
  readonly explanation?: unknown;
  readonly clauseKey?: unknown;
}

const lessonsOf = (value: unknown): LessonLike[] =>
  Array.isArray(value) ? (value as LessonLike[]).filter((l) => typeof l.key === 'string' && typeof l.title === 'string') : [];
const blocksOf = (value: unknown): Block[] => (Array.isArray(value) ? (value as Block[]) : []);
const questionsOf = (value: unknown): QuestionLike[] =>
  Array.isArray(value) ? (value as QuestionLike[]).filter((q) => typeof q.prompt === 'string') : [];

export default async function Page({ params, searchParams }: { params: Promise<{ id: string; module: string }>; searchParams: Promise<Search> }) {
  const { id, module } = await params;
  const sp = await searchParams;
  const path = `/engagements/${id}/training/${module}`;
  const { actor } = await requireActor(path);
  const result = await runQuery(GetTrainingModule, actor, { trainingModuleId: module });
  const title = t('E-21.header.title');

  const trainingModule = result.ok ? result.value.modules.find((m) => m.trainingModuleId === module) ?? result.value.modules[0] ?? null : null;

  if (!result.ok || trainingModule === null) {
    return (
      <AppSurfaceShell title={title} currentHref="/home">
        <PageHeader title={title} />
        <Unavailable
          title={t('E-21.unavailable.title')}
          primary={<Button href={`/engagements/${id}`}>{t('E-25.header.backEngagement')}</Button>}
          secondary={<Link href="/home">{t('E-25.header.backHome')}</Link>}
        />
      </AppSurfaceShell>
    );
  }

  const lessons = lessonsOf(trainingModule.lessons);
  const questions = questionsOf(trainingModule.knowledgeCheck);
  const requested = typeof sp['lesson'] === 'string' ? sp['lesson'] : null;
  const index = Math.max(0, lessons.findIndex((l) => String(l.key) === requested));
  const lesson = lessons[index] ?? null;
  const next = lessons[index + 1] ?? null;
  const onCheck = sp['lesson'] === 'check' || (lessons.length === 0 && questions.length > 0);

  return (
    <AppSurfaceShell title={title} currentHref="/home">
      <PageHeader
        title={trainingModule.title}
        eyebrow={t('E-21.header.eyebrow', { standard: trainingModule.standardTitle, label: trainingModule.versionLabel })}
        lede={t('E-21.header.deck', { estimate: formatEstimate(trainingModule.estimateMinSeconds, trainingModule.estimateMaxSeconds) })}
      />
      <Outcome sp={sp} />

      <Banner tone="standing" title={t('E-21.paid.title')}>
        <Gate
          commitment="C1"
          gateKey="c1.training_is_paid"
          live={t('E-21.paid.live', { cap: formatDuration(trainingModule.capSeconds) })}
          prelive={t('E-21.paid.prelive', { cap: formatDuration(trainingModule.capSeconds) })}
        />
      </Banner>

      <div className="pa-labs-layout pa-labs-layout--rail">
        <div className="pa-labs-main">
          {onCheck ? (
            <Card title={t('E-21.check.title')} headingLevel={2}>
              <p>{t('E-21.check.note')}</p>
              {questions.length === 0 ? (
                <p className="pa-labs-meta">{t('E-21.check.empty')}</p>
              ) : (
                questions.map((q, i) => (
                  <section key={i}>
                    <Heading level={3}>{t('E-21.check.question', { number: i + 1 })}</Heading>
                    <p>{String(q.prompt)}</p>
                    <ul>
                      {(Array.isArray(q.options) ? (q.options as unknown[]) : []).map((o, j) => (
                        <li key={j}>{String(o)}</li>
                      ))}
                    </ul>
                    <details>
                      <summary>{t('E-21.check.explain')}</summary>
                      <p>{String(q.explanation ?? '')}</p>
                      {typeof q.clauseKey === 'string' && q.clauseKey.length > 0 ? (
                        <p>
                          <Link href={`/engagements/${id}/standards#clause-${q.clauseKey}`}>{t('E-21.check.clause', { clause: q.clauseKey })}</Link>
                        </p>
                      ) : null}
                    </details>
                  </section>
                ))
              )}
            </Card>
          ) : lesson === null ? (
            <Card title={title} headingLevel={2}>
              <p className="pa-labs-meta">{t('E-21.lesson.empty')}</p>
            </Card>
          ) : (
            <Card title={String(lesson.title)} headingLevel={2}>
              <p className="pa-labs-meta">
                {t('E-21.lesson.position', { number: index + 1, total: lessons.length })}
                {typeof lesson.estimateSeconds === 'number' ? ` · ${formatDuration(lesson.estimateSeconds)}` : ''}
              </p>
              {blocksOf(lesson.blocks).map((b, i) => {
                if (b.kind === 'what_changed') {
                  return (
                    <Banner key={i} tone="notice" title={t('E-21.lesson.whatChanged')}>
                      {t('E-21.lesson.whatChangedBody', { from: String(b.fromVersionLabel ?? ''), to: String(b.toVersionLabel ?? '') })}
                    </Banner>
                  );
                }
                if (b.kind === 'worked_example') {
                  return (
                    <Card key={i} variant="sunk" title={t('E-21.lesson.workedExample')} headingLevel={3}>
                      <p>{String(b.text ?? '')}</p>
                      {typeof b.clauseKey === 'string' && b.clauseKey.length > 0 ? (
                        <p>
                          <Link href={`/engagements/${id}/standards#clause-${b.clauseKey}`}>{t('E-21.check.clause', { clause: b.clauseKey })}</Link>
                        </p>
                      ) : null}
                    </Card>
                  );
                }
                return <p key={i}>{String(b.text ?? '')}</p>;
              })}
              <div className="pa-labs-actions">
                {next !== null ? (
                  <Button href={`${path}?lesson=${String(next.key)}`} variant="primary">
                    {t('E-21.lesson.continue')}
                  </Button>
                ) : (
                  <Button href={`${path}?lesson=check`} variant="primary">
                    {t('E-21.lesson.toCheck')}
                  </Button>
                )}
                <Button href={`/engagements/${id}`} variant="tertiary">
                  {t('E-21.lesson.saveExit')}
                </Button>
              </div>
            </Card>
          )}
        </div>

        <aside className="pa-labs-side" aria-label={t('E-21.rail.title')}>
          <Card title={t('E-21.rail.title')} headingLevel={2}>
            <ol className="pa-labs-timeline">
              {lessons.map((l, i) => (
                <li key={String(l.key)} className="pa-labs-timeline__item" {...(i === index && !onCheck ? { 'aria-current': 'step' as const } : {})}>
                  <Link href={`${path}?lesson=${String(l.key)}`}>{String(l.title)}</Link>
                  {typeof l.estimateSeconds === 'number' ? <p className="pa-labs-meta">{formatDuration(l.estimateSeconds)}</p> : null}
                </li>
              ))}
              {questions.length > 0 ? (
                <li className="pa-labs-timeline__item" {...(onCheck ? { 'aria-current': 'step' as const } : {})}>
                  <Link href={`${path}?lesson=check`}>{t('E-21.check.title')}</Link>
                </li>
              ) : null}
            </ol>
          </Card>

          <Card title={t('E-21.standard.title')} headingLevel={2}>
            <p>{t('E-21.standard.body', { label: trainingModule.versionLabel })}</p>
            <Button href={`/engagements/${id}/standards`} variant="tertiary">
              {t('E-21.standard.link')}
            </Button>
            <p className="pa-labs-meta">
              {tDynamic(`component.trainingKind.${trainingModule.kind}`, 'component.trainingKind.other')} ·{' '}
              {trainingModule.isRequired ? t('E-21.standard.required') : t('E-21.standard.optional')}
            </p>
          </Card>
        </aside>
      </div>
    </AppSurfaceShell>
  );
}
