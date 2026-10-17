import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Banner, Button, Card, Checkbox, Field, Heading, Input, PageHeader, Select, Table, Td, Textarea, Th, formatCount, formatDate } from '@pantheons/ui';
import { GetStandardChangeImpact, GetStandardDiff, GetStandardVersion, ListStandardVersions } from '@pantheons/contracts/labs';
import { ListTemplates, PreviewTemplate } from '@pantheons/contracts/comms';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { getServerEnv } from '@/server/env';
import { OpsSurfaceShell } from '@/shells/surface-shells';
import { publishStandardReleaseAction, withdrawStandardReleaseAction } from '../../../../../(labs)/labs-shell/_labs/actions';
import { t, tDynamic } from '../../../../../(labs)/labs-shell/_labs/messages';
import { Clause, DiffRow, Outcome, Status, Unavailable, clauseBodyLines, type Search } from '../../../../../(labs)/labs-shell/_labs/parts';

/**
 * A-09 Standards release manager, `/projects/:id/standards` (ops) (13 §4.6). Version list, the redline, the change
 * impact, and the release form whose minimum grace the command enforces (C3) under the two-person rule. The S-26
 * preview renders the practitioner notice from 22's published template, so what we publish here is what is sent.
 */
export const pageId = 'A-09';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('A-09.header.title') };

const CHANGE_TYPES = ['initial', 'clarification', 'criterion_change', 'threshold_change', 'scope_change', 'safety_urgent'] as const;
const NOTICE_TEMPLATE_KEY = 'labs.standards_change_notice';

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) {
  const { id } = await params;
  const sp = await searchParams;
  const path = `/projects/${id}/standards`;
  const { actor, view } = await requireActor(path);
  if (view.aal !== 'aal2') redirect(`/auth/mfa${view.mfaEnrolled ? '' : '/setup'}?next=${encodeURIComponent(path)}`);

  const listResult = await runQuery(ListStandardVersions, actor, { projectId: id });
  const title = t('A-09.header.title');

  if (!listResult.ok) {
    return (
      <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/projects">
        <PageHeader title={title} />
        <Unavailable
          title={t('A-09.unavailable.title')}
          primary={<Button href={`/projects/${id}`}>{t('A-07.header.title')}</Button>}
          secondary={<Link href="/projects">{t('A-06.header.title')}</Link>}
        />
      </OpsSurfaceShell>
    );
  }

  const standards = listResult.value.standards;
  const allVersions = standards.flatMap((s) => s.versions.map((v) => ({ ...v, standardId: s.standardId, standardTitle: s.title })));
  const requested = typeof sp['version'] === 'string' ? sp['version'] : null;
  const selected =
    allVersions.find((v) => v.standardVersionId === requested) ??
    allVersions.find((v) => v.status === 'in_review') ??
    allVersions.find((v) => v.status === 'scheduled') ??
    allVersions.find((v) => v.status === 'live') ??
    allVersions[0] ??
    null;

  const [versionResult, diffResult, impactResult, templatesResult] = await Promise.all([
    selected ? runQuery(GetStandardVersion, actor, { standardVersionId: selected.standardVersionId, headerOnly: false }) : Promise.resolve(null),
    selected ? runQuery(GetStandardDiff, actor, { standardVersionId: selected.standardVersionId }) : Promise.resolve(null),
    selected ? runQuery(GetStandardChangeImpact, actor, { standardVersionId: selected.standardVersionId }) : Promise.resolve(null),
    runQuery(ListTemplates, actor, { filter: 'all' }),
  ]);

  const version = versionResult !== null && versionResult.ok ? versionResult.value : null;
  const diff = diffResult !== null && diffResult.ok ? diffResult.value : null;
  const impact = impactResult !== null && impactResult.ok ? impactResult.value : null;
  const noticeTemplate = templatesResult.ok ? templatesResult.value.find((x) => x.typeKey === NOTICE_TEMPLATE_KEY) ?? null : null;
  const preview =
    noticeTemplate?.latestVersionId != null ? await runQuery(PreviewTemplate, actor, { templateVersionId: noticeTemplate.latestVersionId, sampleDataSet: 'sample' }) : null;
  const rendered = preview !== null && preview.ok ? preview.value.rendered : null;

  const approvalsComplete = selected !== null && selected.approvals.lab && selected.approvals.platform;
  const canPublish = selected !== null && (selected.status === 'in_review' || selected.status === 'draft') && approvalsComplete;
  const activeRelease = selected?.release ?? null;

  return (
    <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/projects">
      <PageHeader
        title={selected?.standardTitle ?? title}
        eyebrow={title}
        lede={t('A-09.header.deck')}
        breadcrumbs={[{ label: t('A-06.header.title'), href: '/projects' }, { label: t('A-07.header.title'), href: `/projects/${id}` }, { label: title }]}
      />
      <Outcome sp={sp} />

      {standards.length === 0 ? (
        <Card title={title} headingLevel={2}>
          <p>{t('A-09.empty.body')}</p>
        </Card>
      ) : (
        <div className="pa-labs-layout pa-labs-layout--rail">
          <div className="pa-labs-main">
            <Card title={t('A-09.versions.title')} headingLevel={2}>
              <Table caption={t('A-09.versions.title')} captionHidden density="compact">
                <thead>
                  <tr>
                    <Th>{t('A-09.versions.label')}</Th>
                    <Th>{t('A-09.versions.status')}</Th>
                    <Th>{t('A-09.versions.author')}</Th>
                    <Th>{t('A-09.versions.effective')}</Th>
                    <Th>{t('A-09.versions.approvals')}</Th>
                  </tr>
                </thead>
                <tbody>
                  {allVersions.map((v) => (
                    <tr key={v.standardVersionId}>
                      <Td>
                        <Link href={`${path}?version=${v.standardVersionId}`}>{v.versionLabel}</Link>
                      </Td>
                      <Td>
                        <Status value={v.status} />
                      </Td>
                      <Td>{tDynamic(`component.actorKind.${v.authorActorKind}`, 'component.actorKind.other')}</Td>
                      <Td>{v.effectiveAt ? formatDate(v.effectiveAt) : '–'}</Td>
                      <Td>
                        {[v.approvals.lab ? t('A-09.versions.lab') : null, v.approvals.platform ? t('A-09.versions.platform') : null, v.approvals.legal ? t('A-09.versions.legal') : null]
                          .filter((x) => x !== null)
                          .join(', ') || t('A-09.versions.noApprovals')}
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </Card>

            {diff !== null && diff.rows.some((r) => r.change !== 'unchanged') ? (
              <Card title={t('A-09.diff.title', { from: diff.fromVersionLabel ?? t('L-05.diff.noBase'), to: diff.toVersionLabel })} headingLevel={2}>
                <ul className="pa-labs-diff">
                  {diff.rows
                    .filter((r) => r.change !== 'unchanged')
                    .map((r) => (
                      <DiffRow
                        key={r.clauseKey}
                        heading={`${r.number ?? ''} ${r.title ?? r.clauseKey}`.trim()}
                        change={r.change}
                        before={clauseBodyLines(r.before).normative.map((n) => n.text).join(' ') || null}
                        after={clauseBodyLines(r.after).normative.map((n) => n.text).join(' ') || null}
                      />
                    ))}
                </ul>
              </Card>
            ) : (
              <Card title={t('A-09.diff.none')} headingLevel={2}>
                <p className="pa-labs-meta">{t('A-09.diff.noneBody')}</p>
              </Card>
            )}

            {version !== null && !version.contentDeleted ? (
              <Card title={t('A-09.clauses.title')} headingLevel={2}>
                <div className="pa-labs-doc">
                  {version.clauses.map((c) => (
                    <Clause key={c.clauseId} number={c.number} title={c.title} body={c.body} anchor={`clause-${c.clauseKey}`} />
                  ))}
                </div>
              </Card>
            ) : null}

            <Card title={t('A-09.preview.title')} headingLevel={2}>
              {rendered === null ? (
                <p className="pa-labs-meta">{t('A-09.preview.unavailable')}</p>
              ) : (
                <>
                  <Heading level={3}>{rendered.subject ?? t('A-09.preview.noSubject')}</Heading>
                  {rendered.headline ? <p>{rendered.headline}</p> : null}
                  <p>{rendered.text}</p>
                  {rendered.facts.length > 0 ? (
                    <dl className="pa-labs-notice">
                      {rendered.facts.map((f) => (
                        <div key={f.label}>
                          <dt className="pa-labs-meta">{f.label}</dt>
                          <dd>{f.value}</dd>
                        </div>
                      ))}
                    </dl>
                  ) : null}
                  <p className="pa-labs-meta">{t('A-09.preview.note')}</p>
                </>
              )}
            </Card>
          </div>

          <aside className="pa-labs-side" aria-label={t('A-09.side.label')}>
            {impact !== null ? (
              <Card title={t('L-05.impact.title')} headingLevel={2}>
                <dl className="pa-labs-notice">
                  <div>
                    <dt className="pa-labs-meta">{t('L-05.impact.clauses')}</dt>
                    <dd>{t('L-05.impact.clausesValue', { changed: impact.clausesChanged, added: impact.added, removed: impact.removed, modified: impact.modified })}</dd>
                  </div>
                  <div>
                    <dt className="pa-labs-meta">{t('L-05.impact.engagements')}</dt>
                    <dd>{formatCount(impact.affectedEngagements)}</dd>
                  </div>
                  <div>
                    <dt className="pa-labs-meta">{t('L-05.impact.practitioners')}</dt>
                    <dd>{impact.practitionersToNotify === null ? t('component.figure.suppressed') : formatCount(impact.practitionersToNotify)}</dd>
                  </div>
                  <div>
                    <dt className="pa-labs-meta">{t('L-05.impact.grace')}</dt>
                    <dd>{impact.minimumGraceDays === null ? t('component.figure.unavailable') : t('L-05.impact.graceValue', { days: impact.minimumGraceDays })}</dd>
                  </div>
                  <div>
                    <dt className="pa-labs-meta">{t('L-05.impact.earliest')}</dt>
                    <dd>{impact.earliestEffectiveAt ? formatDate(impact.earliestEffectiveAt) : t('component.figure.unavailable')}</dd>
                  </div>
                </dl>
              </Card>
            ) : null}

            <Card title={t('A-09.release.title')} headingLevel={2}>
              {selected === null ? (
                <p className="pa-labs-meta">{t('A-09.release.noVersion')}</p>
              ) : !canPublish ? (
                <p className="pa-labs-meta">{approvalsComplete ? t('A-09.release.wrongStatus') : t('A-09.release.approvalsMissing')}</p>
              ) : (
                <form action={publishStandardReleaseAction} className="pa-labs-form">
                  <input type="hidden" name="projectId" value={id} />
                  <input type="hidden" name="standardVersionId" value={selected.standardVersionId} />
                  <Field label={t('A-09.release.changeType')} hint={t('A-09.release.changeTypeHint')} required>
                    <Select
                      name="changeType"
                      required
                      placeholder={t('component.choose')}
                      options={CHANGE_TYPES.map((c) => ({ value: c, label: tDynamic(`component.changeType.${c}`, 'component.changeType.other') }))}
                    />
                  </Field>
                  <Field label={t('A-09.release.reason')} hint={t('A-09.release.reasonHint')} required>
                    <Textarea name="reasonForPractitioners" rows={4} required maxLength={2000} />
                  </Field>
                  <Field label={t('A-09.release.effectiveAt')} hint={t('A-09.release.effectiveAtHint')} showOptional>
                    <Input name="effectiveAt" type="datetime-local" />
                  </Field>
                  <Field label={t('A-09.release.graceEndsAt')} hint={t('A-09.release.graceEndsAtHint')} showOptional>
                    <Input name="graceEndsAt" type="datetime-local" />
                  </Field>
                  <Checkbox name="requiresRetraining" label={t('A-09.release.retraining')} hint={t('A-09.release.retrainingHint')} />
                  <Field label={t('A-09.release.refresherModule')} showOptional>
                    <Input name="refresherTrainingModuleId" />
                  </Field>
                  <Checkbox name="recalibrationRequested" label={t('A-09.release.recalibration')} hint={t('A-09.release.recalibrationHint')} />
                  <Field label={t('A-09.release.goldSet')} required>
                    <Select
                      name="goldSetImpact"
                      required
                      defaultValue="none"
                      options={[
                        { value: 'none', label: t('A-09.release.goldSetNone') },
                        { value: 'update_required', label: t('A-09.release.goldSetUpdate') },
                      ]}
                    />
                  </Field>
                  <Field label={t('A-09.release.secondApprover')} hint={t('A-09.release.secondApproverHint')} required>
                    <Input name="secondApproverUserId" required />
                  </Field>
                  <Field label={t('A-09.release.legalApprover')} hint={t('A-09.release.legalApproverHint')} showOptional>
                    <Input name="legalApproverUserId" />
                  </Field>
                  <Field label={t('A-09.release.reasoning')} hint={t('A-09.release.reasoningHint')} required>
                    <Textarea name="reasoning" rows={3} required minLength={10} maxLength={4000} />
                  </Field>
                  <Button type="submit" variant="primary">
                    {t('A-09.release.submit')}
                  </Button>
                  <p className="pa-labs-meta">{t('A-09.release.graceNote')}</p>
                </form>
              )}
            </Card>

            {activeRelease !== null && activeRelease.status === 'published' ? (
              <Card title={t('A-09.withdraw.title')} headingLevel={2}>
                <Banner tone="notice">{t('A-09.withdraw.banner', { effective: formatDate(activeRelease.effectiveAt) })}</Banner>
                <form action={withdrawStandardReleaseAction} className="pa-labs-form">
                  <input type="hidden" name="projectId" value={id} />
                  <input type="hidden" name="standardReleaseId" value={activeRelease.releaseId} />
                  <Field label={t('A-09.withdraw.reason')} required>
                    <Textarea name="withdrawalReason" rows={3} required minLength={10} maxLength={2000} />
                  </Field>
                  <Field label={t('A-09.withdraw.secondApprover')} required>
                    <Input name="secondApproverUserId" required />
                  </Field>
                  <Field label={t('A-09.withdraw.reasoning')} required>
                    <Textarea name="reasoning" rows={3} required minLength={10} maxLength={4000} />
                  </Field>
                  <Button type="submit" variant="secondary">
                    {t('A-09.withdraw.submit')}
                  </Button>
                </form>
              </Card>
            ) : null}

            <Card title={t('A-09.rules.title')} headingLevel={2}>
              <ul>
                <li>{t('A-09.rules.grandfathering')}</li>
                <li>{t('A-09.rules.twoPerson')}</li>
                <li>{t('A-09.rules.urgent')}</li>
                <li>{t('A-09.rules.reason')}</li>
              </ul>
            </Card>
          </aside>
        </div>
      )}
    </OpsSurfaceShell>
  );
}
