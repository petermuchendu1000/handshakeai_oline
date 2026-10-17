import type { Metadata } from 'next';
import Link from 'next/link';
import { Banner, Button, Card, Field, Gate, Heading, Input, PageHeader, Table, Td, Textarea, Th, formatBps, formatDate } from '@pantheons/ui';
import { GetSow, GetSowDiff } from '@pantheons/contracts/labs';
import { runQuery } from '@/server/composition';
import { LabSurfaceShell } from '@/shells/surface-shells';
import { requireLabActor, stepUpHref } from '../../../_labs/server';
import { commentOnSowClauseAction, requestSowChangesAction, resolveSowCommentAction, signSowAction } from '../../../_labs/actions';
import { t, tDynamic } from '../../../_labs/messages';
import { Comments, DiffRow, Money, Outcome, Status, Unavailable, type Search } from '../../../_labs/parts';

/**
 * L-03 Statement of work, `/projects/:id/sow` (13 §4.3). The document with a plain-language summary beside each
 * clause, the sticky terms rail, clause comments, a redline between versions and the typed signature. The
 * signature posts the hash of the version the signer was shown, so `labs.SignSow` refuses a stale document.
 */
export const pageId = 'L-03';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('L-03.header.title') };

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) {
  const { id } = await params;
  const sp = await searchParams;
  const path = `/projects/${id}/sow`;
  const { actor, view } = await requireLabActor(path);

  const requestedVersion = typeof sp['version'] === 'string' ? sp['version'] : null;
  const result = await runQuery(GetSow, actor, requestedVersion ? { sowVersionId: requestedVersion } : { projectId: id });
  const title = t('L-03.header.title');

  if (!result.ok) {
    return (
      <LabSurfaceShell title={title} currentHref="/">
        <PageHeader title={title} />
        <Unavailable
          stepUp={stepUpHref(view, path)}
          title={t('L-03.unavailable.title')}
          primary={<Button href={`/projects/${id}`}>{t('L-04.header.title')}</Button>}
          secondary={<Link href="/">{t('L-01.header.title')}</Link>}
        />
      </LabSurfaceShell>
    );
  }

  const sow = result.value;
  const v = sow.version;
  const compareFrom = typeof sp['from'] === 'string' ? sp['from'] : null;
  const diff = compareFrom !== null ? await runQuery(GetSowDiff, actor, { fromVersionId: compareFrom, toVersionId: v.sowVersionId }) : null;
  const currency = typeof v.terms['currency'] === 'string' ? (v.terms['currency'] as string) : null;
  const priceTotal = typeof v.terms['price_total_minor'] === 'string' ? (v.terms['price_total_minor'] as string) : null;
  const ownSignature = sow.signatures.some((s) => s.isOwn);
  const canSign = v.status === 'sent' && v.contentSha256 !== null && !ownSignature;

  return (
    <LabSurfaceShell title={title} currentHref="/">
      <PageHeader
        title={sow.title}
        eyebrow={t('L-03.header.version', { number: v.versionNo })}
        lede={t('L-03.header.deck')}
        breadcrumbs={[{ label: t('L-01.header.title'), href: '/' }, { label: sow.title, href: `/projects/${id}` }, { label: title }]}
      />
      <Outcome sp={sp} />

      {v.status === 'signed' ? <Banner tone="standing" title={t('L-03.signed.title')}>{t('L-03.signed.body')}</Banner> : null}
      {v.status === 'changes_requested' ? <Banner tone="notice" title={t('L-03.changes.title')}>{t('L-03.changes.body')}</Banner> : null}
      {sow.countersignaturePending ? <Banner tone="review">{t('L-03.countersign.pending')}</Banner> : null}

      <div className="pa-labs-layout pa-labs-layout--rail">
        <div className="pa-labs-main">
          <Card title={t('L-03.document.title')} headingLevel={2}>
            {v.clauses.length === 0 ? (
              <p className="pa-labs-meta">{t('L-03.document.empty')}</p>
            ) : (
              <div className="pa-labs-doc">
                {v.clauses.map((c) => (
                  <section key={c.clauseKey} className="pa-labs-clause" id={`clause-${c.clauseKey}`}>
                    <Heading level={3}>{c.heading}</Heading>
                    <p className="pa-labs-meta">{tDynamic(`component.sowSection.${c.section}`, 'component.sowSection.other')}</p>
                    <p>{c.legalText}</p>
                    <p className="pa-labs-clause__plain">
                      <span className="pa-labs-meta">{t('L-03.document.plain')}</span> {c.plainSummary}
                    </p>
                    <details>
                      <summary>{t('L-03.comment.add')}</summary>
                      <form action={commentOnSowClauseAction} className="pa-labs-form">
                        <input type="hidden" name="projectId" value={id} />
                        <input type="hidden" name="sowVersionId" value={v.sowVersionId} />
                        <input type="hidden" name="clauseKey" value={c.clauseKey} />
                        <Field label={t('L-03.comment.label')} required>
                          <Textarea name="body" rows={3} required maxLength={5000} />
                        </Field>
                        <Button type="submit" variant="secondary">
                          {t('L-03.comment.submit')}
                        </Button>
                      </form>
                    </details>
                  </section>
                ))}
              </div>
            )}
          </Card>

          <Card title={t('L-03.comments.title')} headingLevel={2}>
            <Comments
              label={t('L-03.comments.title')}
              comments={sow.comments.map((c) => ({
                commentId: c.commentId,
                parentCommentId: c.parentCommentId,
                authorSide: c.authorSide,
                body: c.body,
                createdAt: c.createdAt,
                resolvedAt: c.resolvedAt,
                heading: c.isChangeRequest ? t('L-03.comments.changeRequest') : c.clauseKey,
              }))}
            />
            {sow.comments.some((c) => c.resolvedAt === null) ? (
              <form action={resolveSowCommentAction} className="pa-labs-form">
                <input type="hidden" name="projectId" value={id} />
                <Field label={t('L-03.comments.resolveLabel')} hint={t('L-03.comments.resolveHint')} required>
                  <Input name="commentId" required />
                </Field>
                <Button type="submit" variant="tertiary">
                  {t('L-03.comments.resolve')}
                </Button>
              </form>
            ) : null}
          </Card>

          {diff !== null ? (
            <Card title={t('L-03.diff.title')} headingLevel={2}>
              {!diff.ok ? (
                <p className="pa-labs-meta">{t('L-03.diff.unavailable')}</p>
              ) : (
                <ul className="pa-labs-diff">
                  {diff.value.rows
                    .filter((r) => r.change !== 'unchanged')
                    .map((r) => (
                      <DiffRow
                        key={r.clauseKey}
                        heading={r.heading}
                        change={r.change}
                        before={r.before?.legalText ?? null}
                        after={r.after?.legalText ?? null}
                      />
                    ))}
                </ul>
              )}
            </Card>
          ) : null}

          {sow.versions.length > 1 ? (
            <Card title={t('L-03.versions.title')} headingLevel={2}>
              <Table caption={t('L-03.versions.title')} captionHidden density="compact">
                <thead>
                  <tr>
                    <Th>{t('L-03.versions.number')}</Th>
                    <Th>{t('L-03.versions.status')}</Th>
                    <Th>{t('L-03.versions.sent')}</Th>
                    <Th>{t('L-03.versions.open')}</Th>
                  </tr>
                </thead>
                <tbody>
                  {sow.versions.map((row) => (
                    <tr key={row.sowVersionId}>
                      <Td>{row.versionNo}</Td>
                      <Td>
                        <Status value={row.status} />
                      </Td>
                      <Td>{row.sentAt ? formatDate(row.sentAt) : '–'}</Td>
                      <Td>
                        <Link href={`${path}?version=${row.sowVersionId}`}>{t('L-03.versions.view')}</Link>
                        {row.sowVersionId !== v.sowVersionId ? (
                          <>
                            {' · '}
                            <Link href={`${path}?version=${v.sowVersionId}&from=${row.sowVersionId}`}>{t('L-03.versions.compare')}</Link>
                          </>
                        ) : null}
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </Card>
          ) : null}
        </div>

        <aside className="pa-labs-side" aria-label={t('L-03.rail.title')}>
          <Card title={t('L-03.rail.title')} headingLevel={2}>
            <dl className="pa-labs-notice">
              <div>
                <dt className="pa-labs-meta">{t('L-03.rail.status')}</dt>
                <dd>
                  <Status value={v.status} />
                </dd>
              </div>
              <div>
                <dt className="pa-labs-meta">{t('L-03.rail.kind')}</dt>
                <dd>{tDynamic(`component.sowKind.${sow.kind}`, 'component.sowKind.other')}</dd>
              </div>
              <div>
                <dt className="pa-labs-meta">{t('L-03.rail.signaturesRequired')}</dt>
                <dd>{v.requiredLabSignatures}</dd>
              </div>
              {priceTotal !== null && currency !== null ? (
                <div>
                  <dt className="pa-labs-meta">{t('L-03.rail.price')}</dt>
                  <dd>
                    <Money minor={priceTotal} currency={currency} />
                  </dd>
                </div>
              ) : null}
              {v.windDownEstimateMinor !== null && currency !== null ? (
                <div>
                  <dt className="pa-labs-meta">{t('L-03.rail.windDown')}</dt>
                  <dd>
                    <Money minor={v.windDownEstimateMinor} currency={currency} />
                    {v.windDownEstimateAsOf ? <span className="pa-labs-meta"> · {formatDate(v.windDownEstimateAsOf)}</span> : null}
                  </dd>
                </div>
              ) : null}
            </dl>
            <Gate
              commitment="C2"
              gateKey="c2.wind_down_pay"
              as="div"
              className="pa-labs-meta"
              live={t('L-03.rail.windDownLive')}
              prelive={t('L-03.rail.windDownPrelive')}
            />
          </Card>

          <Card title={t('L-03.payShare.title')} headingLevel={2}>
            {v.payShare.bps === null && v.payShare.bandMinBps === null ? (
              <p className="pa-labs-meta">
                {v.payShare.mode === 'ledger_only' ? t('L-03.payShare.ledgerOnly') : t('L-03.payShare.pending')}
              </p>
            ) : (
              <p>
                {v.payShare.bps !== null
                  ? t('L-03.payShare.exact', { share: formatBps(v.payShare.bps) })
                  : t('L-03.payShare.band', { min: formatBps(v.payShare.bandMinBps ?? 0), max: formatBps(v.payShare.bandMaxBps ?? 0) })}
              </p>
            )}
            <p className="pa-labs-meta">{t('L-03.payShare.method')}</p>
          </Card>

          <Card title={t('L-03.signatures.title')} headingLevel={2}>
            {sow.signatures.length === 0 ? (
              <p className="pa-labs-meta">{t('L-03.signatures.none')}</p>
            ) : (
              <ul>
                {sow.signatures.map((s, i) => (
                  <li key={`${s.party}-${i}`}>
                    {tDynamic(`component.party.${s.party}`, 'component.party.other')} ·{' '}
                    {tDynamic(`component.signerRole.${s.signerRole}`, 'component.signerRole.other')} · <time dateTime={s.recordedAt}>{formatDate(s.recordedAt)}</time>
                  </li>
                ))}
              </ul>
            )}

            {canSign ? (
              <form action={signSowAction} className="pa-labs-form">
                <input type="hidden" name="projectId" value={id} />
                <input type="hidden" name="sowVersionId" value={v.sowVersionId} />
                <input type="hidden" name="displayedContentSha256" value={v.contentSha256 ?? ''} />
                <Field label={t('L-03.sign.name')} hint={t('L-03.sign.nameHint')} required>
                  <Input name="typedName" required minLength={2} maxLength={200} autoComplete="name" />
                </Field>
                <Field label={t('L-03.sign.title')} showOptional>
                  <Input name="signerTitle" maxLength={200} />
                </Field>
                <Button type="submit" variant="primary">
                  {t('L-03.sign.submit')}
                </Button>
                <p className="pa-labs-meta">{t('L-03.sign.note')}</p>
              </form>
            ) : (
              <p className="pa-labs-meta">{ownSignature ? t('L-03.sign.already') : t('L-03.sign.unavailable')}</p>
            )}
          </Card>

          {v.status === 'sent' ? (
            <Card title={t('L-03.request.title')} headingLevel={2}>
              <form action={requestSowChangesAction} className="pa-labs-form">
                <input type="hidden" name="projectId" value={id} />
                <input type="hidden" name="sowVersionId" value={v.sowVersionId} />
                <input type="hidden" name="clauseKey" value="general" />
                <Field label={t('L-03.request.summary')} hint={t('L-03.request.summaryHint')} required>
                  <Textarea name="summary" rows={4} required minLength={5} maxLength={5000} />
                </Field>
                <Button type="submit" variant="secondary">
                  {t('L-03.request.submit')}
                </Button>
              </form>
            </Card>
          ) : null}
        </aside>
      </div>
    </LabSurfaceShell>
  );
}
