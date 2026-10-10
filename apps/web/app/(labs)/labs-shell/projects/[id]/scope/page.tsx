import type { Metadata } from 'next';
import Link from 'next/link';
import { Banner, Button, Card, Heading, PageHeader, formatBps, formatCount, formatDate } from '@pantheons/ui';
import { GetProjectScope, GetScopeImpact } from '@pantheons/contracts/labs';
import { GetTaxonomy } from '@pantheons/contracts/profile';
import { runQuery } from '@/server/composition';
import { LabSurfaceShell } from '@/shells/surface-shells';
import { requireLabActor, stepUpHref } from '../../../_labs/server';
import { saveScopeStepAction, submitScopeAction, withdrawScopeAction } from '../../../_labs/actions';
import { t, tDynamic } from '../../../_labs/messages';
import { Outcome, Status, Unavailable, type Search } from '../../../_labs/parts';
import { SCOPE_STEPS, ScopeStepFields, stepEstimate, stepLabel, type Answers, type ScopeStep } from '../../../_labs/scope-steps';

/**
 * L-02 Scoping wizard, `/projects/:id/scope` (13 §4.2). Step rail, one step card and the "What this means" panel
 * from `labs.GetScopeImpact`: pool counts, ceiling and typical minutes come from 11 and 20, and anything those
 * modules have not published yet is named as not available rather than guessed. Each step posts its own form.
 */
export const pageId = 'L-02';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('L-02.header.title') };

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) {
  const { id } = await params;
  const sp = await searchParams;
  const path = `/projects/${id}/scope`;
  const { actor, view } = await requireLabActor(path);

  const [scopeResult, impactResult, taxonomyResult] = await Promise.all([
    runQuery(GetProjectScope, actor, { projectId: id }),
    runQuery(GetScopeImpact, actor, { projectId: id }),
    runQuery(GetTaxonomy, actor, {}),
  ]);
  const title = t('L-02.header.title');

  if (!scopeResult.ok) {
    return (
      <LabSurfaceShell title={title} currentHref="/">
        <PageHeader title={title} />
        <Unavailable
          stepUp={stepUpHref(view, path)}
          title={t('L-02.unavailable.title')}
          primary={<Button href={path}>{t('component.unavailable.retry')}</Button>}
          secondary={<Link href="/">{t('L-01.header.title')}</Link>}
        />
      </LabSurfaceShell>
    );
  }

  const scope = scopeResult.value;
  const impact = impactResult.ok ? impactResult.value : null;
  const fields = taxonomyResult.ok ? taxonomyResult.value.fields.filter((f) => f.status === 'active').slice(0, 40).map((f) => ({ id: f.id, label: f.label, depth: f.depth })) : [];

  const requested = typeof sp['step'] === 'string' ? sp['step'] : null;
  const current: ScopeStep = (SCOPE_STEPS as readonly string[]).includes(requested ?? '') ? (requested as ScopeStep) : ((SCOPE_STEPS as readonly string[]).includes(scope.currentStep) ? (scope.currentStep as ScopeStep) : 'objective');
  const stepRow = scope.steps.find((s) => s.stepKey === current) ?? null;
  const index = SCOPE_STEPS.indexOf(current);
  const nextStep = SCOPE_STEPS[index + 1] ?? null;
  const previousStep = SCOPE_STEPS[index - 1] ?? null;
  const editable = scope.status === 'draft' || scope.status === 'returned';
  const allComplete = scope.steps.length > 0 && scope.steps.every((s) => s.isComplete);

  return (
    <LabSurfaceShell title={title} currentHref="/">
      <PageHeader
        title={scope.projectName}
        eyebrow={title}
        lede={t('L-02.header.progress', { percent: formatBps(scope.completionBps), step: String(index + 1), total: String(SCOPE_STEPS.length) })}
        breadcrumbs={[{ label: t('L-01.header.title'), href: '/' }, { label: scope.projectName, href: `/projects/${id}` }, { label: title }]}
      />
      <Outcome sp={sp} />

      {scope.status === 'returned' ? (
        <Banner tone="notice" title={t('L-02.returned.title')}>
          {scope.returnedReason ?? t('L-02.returned.noReason')}
        </Banner>
      ) : null}
      {scope.status === 'submitted' || scope.status === 'in_review' ? (
        <Banner tone="review" title={t('L-02.submitted.title')}>
          {t('L-02.submitted.body', { date: scope.replyByAt ? formatDate(scope.replyByAt) : t('L-02.submitted.noDate') })}
        </Banner>
      ) : null}

      <div className="pa-labs-layout pa-labs-layout--wizard">
        <nav aria-label={t('L-02.rail.label')}>
          <ol className="pa-labs-timeline">
            {SCOPE_STEPS.map((step, i) => {
              const row = scope.steps.find((s) => s.stepKey === step);
              return (
                <li key={step} className="pa-labs-timeline__item" {...(step === current ? { 'aria-current': 'step' as const } : {})}>
                  <Link href={`${path}?step=${step}`}>{`${i + 1}. ${stepLabel(step)}`}</Link>
                  <p className="pa-labs-meta">
                    {stepEstimate(step)} · {row?.isComplete ? t('L-02.rail.done') : t('L-02.rail.todo')}
                  </p>
                </li>
              );
            })}
          </ol>
        </nav>

        <div className="pa-labs-main">
          <Card title={stepLabel(current)} headingLevel={2}>
            {stepRow === null ? (
              <p className="pa-labs-meta">{t('L-02.step.missing')}</p>
            ) : (
              <form action={saveScopeStepAction} className="pa-labs-form">
                <input type="hidden" name="projectId" value={id} />
                <input type="hidden" name="scopeId" value={scope.scopeId} />
                <input type="hidden" name="stepKey" value={current} />
                <input type="hidden" name="lockVersion" value={stepRow.lockVersion} />
                <ScopeStepFields step={current} answers={stepRow.answers as Answers} fields={fields} />
                {stepRow.missing.length > 0 ? (
                  <p className="pa-labs-meta">
                    {t('L-02.step.missingFields', { fields: stepRow.missing.map((m) => tDynamic(`L-02.missing.${m}`, 'L-02.missing.other')).join(', ') })}
                  </p>
                ) : null}
                {editable ? (
                  <div className="pa-labs-actions">
                    <Button type="submit" variant="primary">
                      {t('L-02.step.save')}
                    </Button>
                    {nextStep ? (
                      <Button type="submit" name="nextStep" value={nextStep} variant="secondary">
                        {t('L-02.step.saveNext')}
                      </Button>
                    ) : null}
                    {previousStep ? (
                      <Button href={`${path}?step=${previousStep}`} variant="tertiary">
                        {t('L-02.step.back')}
                      </Button>
                    ) : null}
                  </div>
                ) : (
                  <p className="pa-labs-meta">{t('L-02.step.locked')}</p>
                )}
              </form>
            )}
          </Card>

          <Card title={t('L-02.review.title')} headingLevel={2}>
            <p>{t('L-02.review.body')}</p>
            <dl className="pa-labs-notice">
              <div>
                <dt className="pa-labs-meta">{t('L-02.review.status')}</dt>
                <dd>
                  <Status value={scope.status} />
                </dd>
              </div>
              <div>
                <dt className="pa-labs-meta">{t('L-02.review.completion')}</dt>
                <dd>{formatBps(scope.completionBps)}</dd>
              </div>
              <div>
                <dt className="pa-labs-meta">{t('L-02.review.dpa')}</dt>
                <dd>{scope.dpaAccepted ? t('L-02.review.dpaAccepted') : t('L-02.review.dpaPending')}</dd>
              </div>
            </dl>
            {editable ? (
              <div className="pa-labs-actions">
                <form action={submitScopeAction}>
                  <input type="hidden" name="projectId" value={id} />
                  <input type="hidden" name="scopeId" value={scope.scopeId} />
                  <Button type="submit" variant="primary" disabled={!allComplete}>
                    {t('L-02.review.submit')}
                  </Button>
                </form>
                <form action={withdrawScopeAction}>
                  <input type="hidden" name="projectId" value={id} />
                  <input type="hidden" name="scopeId" value={scope.scopeId} />
                  <Button type="submit" variant="tertiary">
                    {t('L-02.review.withdraw')}
                  </Button>
                </form>
              </div>
            ) : null}
            {!allComplete ? <p className="pa-labs-meta">{t('L-02.review.incomplete')}</p> : null}
          </Card>
        </div>

        <aside className="pa-labs-side" aria-label={t('L-02.impact.title')}>
          <Card title={t('L-02.impact.title')} headingLevel={2}>
            {impact === null ? (
              <p className="pa-labs-meta">{t('L-02.impact.unavailable')}</p>
            ) : (
              <>
                <Heading level={3}>{t('L-02.impact.pool')}</Heading>
                {impact.pool === null ? (
                  <p className="pa-labs-meta">{t('L-02.impact.poolUnavailable')}</p>
                ) : (
                  <dl className="pa-labs-notice">
                    <div>
                      <dt className="pa-labs-meta">{t('L-02.impact.verified')}</dt>
                      <dd>{impact.pool.verified === null ? t('component.figure.suppressed') : formatCount(impact.pool.verified)}</dd>
                    </div>
                    <div>
                      <dt className="pa-labs-meta">{t('L-02.impact.active')}</dt>
                      <dd>{impact.pool.activeLast30Days === null ? t('component.figure.suppressed') : formatCount(impact.pool.activeLast30Days)}</dd>
                    </div>
                    <div>
                      <dt className="pa-labs-meta">{t('L-02.impact.available')}</dt>
                      <dd>{impact.pool.available === null ? t('component.figure.suppressed') : formatCount(impact.pool.available)}</dd>
                    </div>
                    {impact.pool.asOf ? (
                      <div>
                        <dt className="pa-labs-meta">{t('component.figure.asOf')}</dt>
                        <dd>{formatDate(impact.pool.asOf)}</dd>
                      </div>
                    ) : null}
                  </dl>
                )}
                <Heading level={3}>{t('L-02.impact.advisories')}</Heading>
                {impact.advisories.length === 0 ? (
                  <p className="pa-labs-meta">{t('L-02.impact.noAdvisories')}</p>
                ) : (
                  <ul>
                    {impact.advisories.map((a) => (
                      <li key={a}>{tDynamic(`L-02.impact.advisory.${a}`, 'L-02.impact.advisory.other')}</li>
                    ))}
                  </ul>
                )}
                {impact.unavailable.length > 0 ? (
                  <p className="pa-labs-meta">{t('L-02.impact.missing', { items: impact.unavailable.length })}</p>
                ) : null}
                {impact.priceBandShown ? null : <p className="pa-labs-meta">{t('L-02.impact.noPriceBand')}</p>}
              </>
            )}
          </Card>
        </aside>
      </div>
    </LabSurfaceShell>
  );
}
