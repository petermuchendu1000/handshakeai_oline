import type { Metadata } from 'next';
import Link from 'next/link';
import { Banner, Button, Card, Field, Gate, Heading, PageHeader, Select, Table, Td, Textarea, Th, formatCount, formatDate } from '@pantheons/ui';
import { GetStandardChangeImpact, GetStandardDiff, GetStandardVersion, ListStandardVersions } from '@pantheons/contracts/labs';
import { runQuery } from '@/server/composition';
import { LabSurfaceShell } from '@/shells/surface-shells';
import { requireLabActor, stepUpHref } from '../../../_labs/server';
import { approveStandardVersionAction, commentOnStandardClauseAction } from '../../../_labs/actions';
import { t, tDynamic } from '../../../_labs/messages';
import { Clause, Comments, DiffRow, Outcome, Status, Unavailable, clauseBodyLines, type Search } from '../../../_labs/parts';

/**
 * L-05 Standards, `/projects/:id/standards` (13 §4.6). The lab reads and comments on the clause tree, approves a
 * version by its content hash, and sees the change impact for a draft: clauses changed, practitioners who would
 * be notified (small-n suppressed) and the earliest effective date the grace minimum allows. Publishing is A-09:
 * the practitioner notice is always issued by us, so this page never offers it.
 */
export const pageId = 'L-05';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('L-05.header.title') };

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) {
  const { id } = await params;
  const sp = await searchParams;
  const path = `/projects/${id}/standards`;
  const { actor, view } = await requireLabActor(path);
  const listResult = await runQuery(ListStandardVersions, actor, { projectId: id });
  const title = t('L-05.header.title');

  if (!listResult.ok) {
    return (
      <LabSurfaceShell title={title} currentHref="/">
        <PageHeader title={title} />
        <Unavailable
          stepUp={stepUpHref(view, path)}
          title={t('L-05.unavailable.title')}
          primary={<Button href={`/projects/${id}`}>{t('L-04.header.title')}</Button>}
          secondary={<Link href="/">{t('L-01.header.title')}</Link>}
        />
      </LabSurfaceShell>
    );
  }

  const standards = listResult.value.standards;
  const allVersions = standards.flatMap((s) => s.versions.map((v) => ({ ...v, standardId: s.standardId, standardTitle: s.title })));
  const requested = typeof sp['version'] === 'string' ? sp['version'] : null;
  const selected =
    allVersions.find((v) => v.standardVersionId === requested) ??
    allVersions.find((v) => v.status === 'draft' || v.status === 'in_review') ??
    allVersions.find((v) => v.status === 'live') ??
    allVersions[0] ??
    null;

  const [versionResult, diffResult, impactResult] = await Promise.all([
    selected ? runQuery(GetStandardVersion, actor, { standardVersionId: selected.standardVersionId, headerOnly: false }) : Promise.resolve(null),
    selected ? runQuery(GetStandardDiff, actor, { standardVersionId: selected.standardVersionId }) : Promise.resolve(null),
    selected && (selected.status === 'draft' || selected.status === 'in_review')
      ? runQuery(GetStandardChangeImpact, actor, { standardVersionId: selected.standardVersionId })
      : Promise.resolve(null),
  ]);

  const version = versionResult !== null && versionResult.ok ? versionResult.value : null;
  const diff = diffResult !== null && diffResult.ok ? diffResult.value : null;
  const impact = impactResult !== null && impactResult.ok ? impactResult.value : null;

  return (
    <LabSurfaceShell title={title} currentHref="/">
      <PageHeader
        title={selected?.standardTitle ?? title}
        eyebrow={title}
        lede={t('L-05.header.deck')}
        breadcrumbs={[{ label: t('L-01.header.title'), href: '/' }, { label: t('L-04.header.title'), href: `/projects/${id}` }, { label: title }]}
      />
      <Outcome sp={sp} />

      {standards.length === 0 ? (
        <Card title={title} headingLevel={2}>
          <p>{t('L-05.empty.body')}</p>
        </Card>
      ) : (
        <div className="pa-labs-layout pa-labs-layout--rail">
          <div className="pa-labs-main">
            {version !== null && version.release !== null ? (
              <Banner tone="notice" title={t('L-05.release.title', { label: version.versionLabel })}>
                {t('L-05.release.body', {
                  effective: formatDate(version.release.effectiveAt),
                  grace: formatDate(version.release.graceEndsAt),
                  reason: version.release.reasonForPractitioners,
                })}
              </Banner>
            ) : null}

            <Card title={t('L-05.clauses.title')} headingLevel={2}>
              {version === null ? (
                <p className="pa-labs-meta">{t('L-05.clauses.unavailable')}</p>
              ) : version.contentDeleted ? (
                <p className="pa-labs-meta">{t('L-05.clauses.deleted')}</p>
              ) : version.clauses.length === 0 ? (
                <p className="pa-labs-meta">{t('L-05.clauses.empty')}</p>
              ) : (
                <div className="pa-labs-doc">
                  {version.clauses.map((c) => (
                    <div key={c.clauseId}>
                      <Clause number={c.number} title={c.title} body={c.body} anchor={`clause-${c.clauseKey}`} />
                      <p className="pa-labs-meta">
                        {tDynamic(`component.clauseKind.${c.kind}`, 'component.clauseKind.other')} ·{' '}
                        {tDynamic(`component.changeMarker.${c.changeMarker}`, 'component.changeMarker.unchanged')}
                        {c.appliesToBriefTypes.length > 0
                          ? ` · ${t('L-05.clauses.applies', { types: c.appliesToBriefTypes.map((b) => tDynamic(`component.briefType.${b}`, 'component.briefType.other')).join(', ') })}`
                          : ''}
                      </p>
                      <details>
                        <summary>{t('L-05.comment.add')}</summary>
                        <form action={commentOnStandardClauseAction} className="pa-labs-form">
                          <input type="hidden" name="projectId" value={id} />
                          <input type="hidden" name="standardVersionId" value={version.standardVersionId} />
                          <input type="hidden" name="clauseKey" value={c.clauseKey} />
                          <Field label={t('L-05.comment.kind')} required>
                            <Select
                              name="kind"
                              required
                              options={[
                                { value: 'comment', label: t('L-05.comment.kind.comment') },
                                { value: 'suggestion', label: t('L-05.comment.kind.suggestion') },
                                { value: 'clarification_request', label: t('L-05.comment.kind.clarification') },
                              ]}
                            />
                          </Field>
                          <Field label={t('L-05.comment.label')} required>
                            <Textarea name="body" rows={3} required maxLength={5000} />
                          </Field>
                          <Button type="submit" variant="secondary">
                            {t('L-05.comment.submit')}
                          </Button>
                        </form>
                      </details>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            {diff !== null && diff.rows.some((r) => r.change !== 'unchanged') ? (
              <Card title={t('L-05.diff.title', { from: diff.fromVersionLabel ?? t('L-05.diff.noBase'), to: diff.toVersionLabel })} headingLevel={2}>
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
            ) : null}

            {version !== null ? (
              <Card title={t('L-05.comments.title')} headingLevel={2}>
                <Comments
                  label={t('L-05.comments.title')}
                  comments={version.comments.map((c) => ({
                    commentId: c.commentId,
                    parentCommentId: null,
                    authorSide: c.authorActorKind,
                    body: c.body,
                    createdAt: c.createdAt,
                    resolvedAt: c.resolvedAt,
                    heading: c.clauseKey,
                  }))}
                />
              </Card>
            ) : null}
          </div>

          <aside className="pa-labs-side" aria-label={t('L-05.side.label')}>
            <Card title={t('L-05.versions.title')} headingLevel={2}>
              <Table caption={t('L-05.versions.title')} captionHidden density="compact">
                <thead>
                  <tr>
                    <Th>{t('L-05.versions.label')}</Th>
                    <Th>{t('L-05.versions.status')}</Th>
                    <Th>{t('L-05.versions.effective')}</Th>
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
                      <Td>{v.effectiveAt ? formatDate(v.effectiveAt) : '–'}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </Card>

            {selected !== null ? (
              <Card title={t('L-05.approvals.title')} headingLevel={2}>
                <ul>
                  <li>{selected.approvals.lab ? t('L-05.approvals.labDone') : t('L-05.approvals.labTodo')}</li>
                  <li>{selected.approvals.platform ? t('L-05.approvals.platformDone') : t('L-05.approvals.platformTodo')}</li>
                  <li>{selected.approvals.legal ? t('L-05.approvals.legalDone') : t('L-05.approvals.legalNotRequired')}</li>
                </ul>
                {selected.status === 'in_review' && version?.contentSha256 ? (
                  <form action={approveStandardVersionAction} className="pa-labs-form">
                    <input type="hidden" name="projectId" value={id} />
                    <input type="hidden" name="standardVersionId" value={selected.standardVersionId} />
                    <input type="hidden" name="contentSha256" value={version.contentSha256} />
                    <Field label={t('L-05.approvals.decision')} required>
                      <Select
                        name="decision"
                        required
                        options={[
                          { value: 'approved', label: t('L-05.approvals.approve') },
                          { value: 'changes_requested', label: t('L-05.approvals.requestChanges') },
                        ]}
                      />
                    </Field>
                    <Button type="submit" variant="primary">
                      {t('L-05.approvals.submit')}
                    </Button>
                  </form>
                ) : (
                  <p className="pa-labs-meta">{t('L-05.approvals.notInReview')}</p>
                )}
                <p className="pa-labs-meta">{t('L-05.approvals.note')}</p>
              </Card>
            ) : null}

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
                    <dt className="pa-labs-meta">{t('L-05.impact.inFlight')}</dt>
                    <dd>{impact.inFlightBriefs === null ? t('component.figure.suppressed') : formatCount(impact.inFlightBriefs)}</dd>
                  </div>
                  <div>
                    <dt className="pa-labs-meta">{t('L-05.impact.grace')}</dt>
                    <dd>
                      {impact.minimumGraceDays === null
                        ? t('component.figure.unavailable')
                        : t('L-05.impact.graceValue', { days: impact.minimumGraceDays })}
                    </dd>
                  </div>
                  <div>
                    <dt className="pa-labs-meta">{t('L-05.impact.earliest')}</dt>
                    <dd>{impact.earliestEffectiveAt ? formatDate(impact.earliestEffectiveAt) : t('component.figure.unavailable')}</dd>
                  </div>
                </dl>
                {impact.unavailable.length > 0 ? <p className="pa-labs-meta">{t('L-05.impact.missing', { items: impact.unavailable.length })}</p> : null}
              </Card>
            ) : null}

            <Card title={t('L-05.governance.title')} headingLevel={2}>
              <Heading level={3}>{t('L-05.governance.ruleLockTitle')}</Heading>
              <Gate
                commitment="C3"
                gateKey="c3.rule_lock"
                as="div"
                live={<p>{t('L-05.governance.ruleLockLive')}</p>}
                prelive={<p>{t('L-05.governance.ruleLockPrelive')}</p>}
              />
              <p className="pa-labs-meta">{t('L-05.governance.grandfathering')}</p>
            </Card>
          </aside>
        </div>
      )}
    </LabSurfaceShell>
  );
}
