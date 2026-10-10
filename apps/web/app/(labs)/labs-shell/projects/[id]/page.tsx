import type { Metadata } from 'next';
import Link from 'next/link';
import { Banner, Button, Card, Field, Gate, Heading, Input, PageHeader, Select, StatusChip, Table, Td, Textarea, Th, TermsChipRow, formatDate } from '@pantheons/ui';
import { GetProject } from '@pantheons/contracts/labs';
import { runQuery } from '@/server/composition';
import { LabSurfaceShell } from '@/shells/surface-shells';
import { requireLabActor, stepUpHref } from '../../_labs/server';
import { pauseProjectAction, resumeProjectAction } from '../../_labs/actions';
import { t, tDynamic } from '../../_labs/messages';
import { Money, Outcome, PhaseTrack, Status, Unavailable, phaseLabel, type Search } from '../../_labs/parts';

/**
 * L-04 Project overview, `/projects/:id` (13 §5.2 `labs.GetProject`). Phase track with its history, the setup
 * checklist, the engagements the lab is buying into with the terms its practitioners work under, and pending
 * Standard changes with their effective and grace dates (C3). Pausing states what it costs (C2).
 */
export const pageId = 'L-04';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('L-04.header.title') };

const PAUSE_REASONS = ['client_request', 'budget_review', 'data_issue', 'legal_hold', 'safety_review'] as const;

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) {
  const { id } = await params;
  const sp = await searchParams;
  const path = `/projects/${id}`;
  const { actor, view } = await requireLabActor(path);
  const result = await runQuery(GetProject, actor, { projectId: id });
  const title = t('L-04.header.title');

  if (!result.ok) {
    return (
      <LabSurfaceShell title={title} currentHref="/">
        <PageHeader title={title} />
        <Unavailable
          stepUp={stepUpHref(view, path)}
          title={t('L-04.unavailable.title')}
          primary={<Button href={path}>{t('component.unavailable.retry')}</Button>}
          secondary={<Link href="/">{t('L-01.header.title')}</Link>}
        />
      </LabSurfaceShell>
    );
  }

  const { project, setup, standards, engagements, currentSow, phaseHistory } = result.value;
  const inSetup = project.phase === 'scoping' || project.phase === 'contracting' || project.phase === 'panel_forming';
  const firstEngagement = engagements[0] ?? null;

  return (
    <LabSurfaceShell title={title} currentHref="/">
      <PageHeader
        title={project.name}
        eyebrow={phaseLabel(project.phase)}
        lede={t('L-04.header.deck')}
        breadcrumbs={[{ label: t('L-01.header.title'), href: '/' }, { label: project.name }]}
        action={currentSow ? <Button href={`${path}/sow`} variant="secondary">{t('L-04.header.sow')}</Button> : undefined}
      />
      <Outcome sp={sp} />

      {project.isPaused ? (
        <Banner tone="notice" title={t('L-04.paused.title')}>
          {t('L-04.paused.body', {
            reason: tDynamic(`component.pauseReason.${project.pauseReason ?? 'client_request'}`, 'component.pauseReason.other'),
            date: project.pauseDecideByAt ? formatDate(project.pauseDecideByAt) : t('L-04.paused.noDate'),
          })}
        </Banner>
      ) : null}

      <Card title={t('L-04.phase.title')} headingLevel={2}>
        <PhaseTrack current={project.phase} label={t('L-04.phase.title')} />
        <p className="pa-labs-meta">{t('L-04.phase.entered', { date: formatDate(project.phaseEnteredAt) })}</p>
      </Card>

      {firstEngagement ? (
        <Card title={t('L-04.terms.title')} headingLevel={2}>
          <TermsChipRow
            label={t('L-04.terms.title')}
            terms={[
              { id: 'notice', label: t('L-04.terms.notice', { days: firstEngagement.noticeDays }) },
              { id: 'monitoring', label: tDynamic(`component.monitoring.${firstEngagement.monitoringPolicy}`, 'component.monitoring.other') },
              { id: 'windDown', label: tDynamic(`component.windDown.${firstEngagement.windDownBilling}`, 'component.windDown.other') },
              {
                id: 'rateLock',
                label: <Gate commitment="C3" gateKey="c3.rate_lock" live={t('L-04.terms.rateLockLive')} prelive={t('L-04.terms.rateLockPrelive')} />,
              },
            ]}
          />
          <p className="pa-labs-meta">{t('L-04.terms.note')}</p>
        </Card>
      ) : null}

      <div className="pa-labs-layout pa-labs-layout--rail">
        <div className="pa-labs-main">
          {inSetup ? (
            <Card title={t('L-04.setup.title')} headingLevel={2}>
              <ul className="pa-labs-timeline">
                <li className="pa-labs-timeline__item">
                  {setup.sowSigned ? t('L-04.setup.sowDone') : t('L-04.setup.sowTodo')} · <Link href={`${path}/sow`}>{t('L-04.setup.openSow')}</Link>
                </li>
                <li className="pa-labs-timeline__item">
                  {setup.standardLive ? t('L-04.setup.standardDone') : t('L-04.setup.standardTodo')} ·{' '}
                  <Link href={`${path}/standards`}>{t('L-04.setup.openStandards')}</Link>
                </li>
                <li className="pa-labs-timeline__item">
                  {setup.workflowActive ? t('L-04.setup.workflowDone') : t('L-04.setup.workflowTodo')} ·{' '}
                  <Link href={`${path}/workflow`}>{t('L-04.setup.openWorkflow')}</Link>
                </li>
                <li className="pa-labs-timeline__item">{setup.panelSpecConfirmed ? t('L-04.setup.panelDone') : t('L-04.setup.panelTodo')}</li>
                <li className="pa-labs-timeline__item">
                  {t('L-04.setup.scope', { status: tDynamic(`component.status.${setup.scopeStatus ?? 'draft'}`, 'component.status.unknown') })} ·{' '}
                  <Link href={`${path}/scope`}>{t('L-04.setup.openScope')}</Link>
                </li>
              </ul>
            </Card>
          ) : null}

          <Card title={t('L-04.engagements.title')} headingLevel={2}>
            {engagements.length === 0 ? (
              <p className="pa-labs-meta">{t('L-04.engagements.empty')}</p>
            ) : (
              <Table caption={t('L-04.engagements.title')} captionHidden>
                <thead>
                  <tr>
                    <Th>{t('L-04.engagements.name')}</Th>
                    <Th>{t('L-04.engagements.status')}</Th>
                    <Th>{t('L-04.engagements.rate')}</Th>
                    <Th>{t('L-04.engagements.notice')}</Th>
                  </tr>
                </thead>
                <tbody>
                  {engagements.map((e) => (
                    <tr key={e.engagementId}>
                      <Td>{e.title}</Td>
                      <Td>
                        <Status value={e.status} />
                      </Td>
                      <Td>
                        <Money minor={e.rateMinor} currency={e.currency} />{' '}
                        <span className="pa-labs-meta">{tDynamic(`component.rateUnit.${e.rateUnit}`, 'component.rateUnit.other')}</span>
                      </Td>
                      <Td>{t('L-04.engagements.noticeDays', { days: e.noticeDays })}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
            <p className="pa-labs-meta">{t('L-04.engagements.pseudonymous')}</p>
          </Card>

          <Card title={t('L-04.history.title')} headingLevel={2}>
            {phaseHistory.length === 0 ? (
              <p className="pa-labs-meta">{t('L-04.history.empty')}</p>
            ) : (
              <ul className="pa-labs-timeline">
                {phaseHistory.map((h, i) => (
                  <li key={`${h.recordedAt}-${i}`} className="pa-labs-timeline__item">
                    <p>
                      <time dateTime={h.recordedAt}>{formatDate(h.recordedAt)}</time> ·{' '}
                      {h.fromPhase && h.toPhase
                        ? t('L-04.history.moved', { from: phaseLabel(h.fromPhase), to: phaseLabel(h.toPhase) })
                        : tDynamic(`L-04.history.kind.${h.changeKind}`, 'L-04.history.kind.other')}
                    </p>
                    <p className="pa-labs-meta">
                      {tDynamic(`component.cause.${h.cause}`, 'component.cause.other')} ·{' '}
                      {tDynamic(`component.actorKind.${h.actorKind}`, 'component.actorKind.other')}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <aside className="pa-labs-side" aria-label={t('L-04.side.label')}>
          <Card title={t('L-04.standards.title')} headingLevel={2}>
            {standards.length === 0 ? (
              <p className="pa-labs-meta">{t('L-04.standards.empty')}</p>
            ) : (
              <ul className="pa-labs-timeline">
                {standards.map((s) => (
                  <li key={s.standardId} className="pa-labs-timeline__item">
                    <Heading level={3}>{s.title}</Heading>
                    <p>{s.liveVersionLabel ? t('L-04.standards.live', { label: s.liveVersionLabel }) : t('L-04.standards.noLive')}</p>
                    {s.pending.map((p) => (
                      <p key={p.releaseId}>
                        <StatusChip tone="notice">{tDynamic(`component.changeType.${p.changeType}`, 'component.changeType.other')}</StatusChip>{' '}
                        {t('L-04.standards.pending', { label: p.versionLabel, effective: formatDate(p.effectiveAt), grace: formatDate(p.graceEndsAt) })}
                      </p>
                    ))}
                    <Link href={`${path}/standards`}>{t('L-04.standards.open')}</Link>
                  </li>
                ))}
              </ul>
            )}
            <Gate
              commitment="C3"
              gateKey="c3.rule_lock"
              as="div"
              className="pa-labs-meta"
              live={t('L-04.standards.ruleLockLive')}
              prelive={t('L-04.standards.ruleLockPrelive')}
            />
          </Card>

          <Card title={t('L-04.security.title')} headingLevel={2}>
            <dl className="pa-labs-notice">
              <div>
                <dt className="pa-labs-meta">{t('L-04.security.tier')}</dt>
                <dd>{tDynamic(`component.tier.${project.securityTier}`, 'component.tier.standard')}</dd>
              </div>
              <div>
                <dt className="pa-labs-meta">{t('L-04.security.retention')}</dt>
                <dd>{t('L-04.security.retentionDays', { days: project.contentRetentionDays })}</dd>
              </div>
              {project.poNumber ? (
                <div>
                  <dt className="pa-labs-meta">{t('L-04.security.po')}</dt>
                  <dd>{project.poNumber}</dd>
                </div>
              ) : null}
            </dl>
          </Card>

          <Card title={project.isPaused ? t('L-04.resume.title') : t('L-04.pause.title')} headingLevel={2}>
            {project.isPaused ? (
              <form action={resumeProjectAction} className="pa-labs-form">
                <input type="hidden" name="projectId" value={id} />
                <Field label={t('L-04.resume.reasoning')} hint={t('L-04.resume.reasoningHint')} required>
                  <Textarea name="reasoning" rows={3} required minLength={10} maxLength={4000} />
                </Field>
                <Field label={t('L-04.resume.noticeWhy')} hint={t('L-04.resume.noticeWhyHint')} required>
                  <Textarea name="noticeWhy" rows={3} required minLength={10} maxLength={2000} />
                </Field>
                <Button type="submit" variant="primary">
                  {t('L-04.resume.submit')}
                </Button>
              </form>
            ) : (
              <form action={pauseProjectAction} className="pa-labs-form">
                <input type="hidden" name="projectId" value={id} />
                <Field label={t('L-04.pause.reason')} required>
                  <Select
                    name="pauseReason"
                    required
                    placeholder={t('component.choose')}
                    options={PAUSE_REASONS.map((r) => ({ value: r, label: tDynamic(`component.pauseReason.${r}`, 'component.pauseReason.other') }))}
                  />
                </Field>
                <Field label={t('L-04.pause.resumeOn')} showOptional>
                  <Input name="expectedResumeOn" type="date" />
                </Field>
                <Field label={t('L-04.pause.reasoning')} hint={t('L-04.pause.reasoningHint')} required>
                  <Textarea name="reasoning" rows={3} required minLength={10} maxLength={4000} />
                </Field>
                <Field label={t('L-04.pause.noticeWhy')} hint={t('L-04.pause.noticeWhyHint')} required>
                  <Textarea name="noticeWhy" rows={3} required minLength={10} maxLength={2000} />
                </Field>
                <Button type="submit" variant="secondary">
                  {t('L-04.pause.submit')}
                </Button>
                <Gate
                  commitment="C2"
                  gateKey="c2.wind_down_pay"
                  as="div"
                  className="pa-labs-meta"
                  live={t('L-04.pause.costLive')}
                  prelive={t('L-04.pause.costPrelive')}
                />
              </form>
            )}
          </Card>
        </aside>
      </div>
    </LabSurfaceShell>
  );
}
