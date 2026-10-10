import type { Metadata } from 'next';
import Link from 'next/link';
import { Banner, Button, Card, Gate, Heading, PageHeader, StatusChip, formatDate } from '@pantheons/ui';
import { GetEngagementTerms, GetStandardDiff, GetStandardVersion, ListEngagementNotices } from '@pantheons/contracts/labs';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { AppSurfaceShell } from '@/shells/surface-shells';
import { acknowledgeNoticeAction } from '../../../../../(labs)/labs-shell/_labs/actions';
import { t, tDynamic } from '../../../../../(labs)/labs-shell/_labs/messages';
import { Clause, DiffRow, Outcome, Unavailable, clauseBodyLines, type Search } from '../../../../../(labs)/labs-shell/_labs/parts';

/**
 * E-24 Standards viewer, `/engagements/:id/standards` (13 §4.6, §4.7). The version the practitioner is judged by,
 * clause by clause with stable anchors, and — when a change is announced — the redline with the reason written for
 * practitioners, the notice date, the effective date and the grace period. Work already submitted is judged on the
 * version in force when it was submitted; that is a product rule, not a promise, so it is stated plainly, while
 * the Rule Lock claim itself stays behind its commitment gate until the Ledger metric is live.
 */
export const pageId = 'E-24';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('E-24.header.title') };

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) {
  const { id } = await params;
  const sp = await searchParams;
  const path = `/engagements/${id}/standards`;
  const { actor } = await requireActor(path);

  const termsResult = await runQuery(GetEngagementTerms, actor, { engagementId: id });
  const title = t('E-24.header.title');

  if (!termsResult.ok) {
    return (
      <AppSurfaceShell title={title} currentHref="/home">
        <PageHeader title={title} />
        <Unavailable
          title={t('E-24.unavailable.title')}
          primary={<Button href={`/engagements/${id}`}>{t('E-25.header.backEngagement')}</Button>}
          secondary={<Link href="/home">{t('E-25.header.backHome')}</Link>}
        />
      </AppSurfaceShell>
    );
  }

  const terms = termsResult.value;
  const requestedVersion = typeof sp['version'] === 'string' ? sp['version'] : null;
  const [versionResult, noticesResult] = await Promise.all([
    runQuery(GetStandardVersion, actor, requestedVersion ? { standardVersionId: requestedVersion, headerOnly: false } : { standardId: terms.standard.standardId, headerOnly: false }),
    runQuery(ListEngagementNotices, actor, { engagementId: id }),
  ]);

  if (!versionResult.ok) {
    return (
      <AppSurfaceShell title={title} currentHref="/home">
        <PageHeader title={title} />
        <Unavailable
          title={t('E-24.unavailable.title')}
          primary={<Button href={`/engagements/${id}`}>{t('E-25.header.backEngagement')}</Button>}
          secondary={<Link href="/home">{t('E-25.header.backHome')}</Link>}
        />
      </AppSurfaceShell>
    );
  }

  const version = versionResult.value;
  const diffResult = version.basedOnVersionId !== null || version.release !== null ? await runQuery(GetStandardDiff, actor, { standardVersionId: version.standardVersionId }) : null;
  const diff = diffResult !== null && diffResult.ok ? diffResult.value : null;
  const changedRows = diff ? diff.rows.filter((r) => r.change !== 'unchanged') : [];
  const standardNotice =
    noticesResult.ok
      ? noticesResult.value.notices.find((n) => n.noticeType === 'standard_release' && n.status === 'issued' && n.requiresAcknowledgement && n.acknowledgedAt === null) ?? null
      : null;
  const release = version.release;
  const urgent = release?.changeType === 'safety_urgent';

  return (
    <AppSurfaceShell title={title} currentHref="/home">
      <PageHeader
        title={version.title}
        eyebrow={t('E-24.header.eyebrow', { label: version.versionLabel })}
        lede={t('E-24.header.deck')}
      />
      <Outcome sp={sp} />

      {version.status === 'live' ? (
        <Banner tone="standing">{t('E-24.state.live', { label: version.versionLabel })}</Banner>
      ) : version.status === 'scheduled' && release !== null ? (
        <Banner tone="notice" title={t('E-24.state.announcedTitle')}>
          {t('E-24.state.announced', { label: version.versionLabel, effective: formatDate(release.effectiveAt), grace: formatDate(release.graceEndsAt) })}
        </Banner>
      ) : version.status === 'superseded' ? (
        <Banner tone="review">{t('E-24.state.superseded', { label: version.versionLabel })}</Banner>
      ) : version.status === 'withdrawn' ? (
        <Banner tone="review">{t('E-24.state.withdrawn')}</Banner>
      ) : null}

      {urgent ? (
        <Banner tone="restricted" title={t('E-24.urgent.title')}>
          {t('E-24.urgent.body')}
        </Banner>
      ) : null}

      {release !== null ? (
        <Card title={t('E-24.change.title')} headingLevel={2}>
          <p className="pa-labs-meta">
            <StatusChip tone="notice">{tDynamic(`component.changeType.${release.changeType}`, 'component.changeType.other')}</StatusChip>
          </p>
          <Heading level={3}>{t('E-24.change.why')}</Heading>
          <p>{release.reasonForPractitioners}</p>
          <Heading level={3}>{t('E-24.change.dates')}</Heading>
          <ul>
            <li>{t('E-24.change.noticed', { date: formatDate(release.publishedAt) })}</li>
            <li>{t('E-24.change.effective', { date: formatDate(release.effectiveAt) })}</li>
            <li>{t('E-24.change.grace', { date: formatDate(release.graceEndsAt) })}</li>
          </ul>
          <p>{t('E-24.change.grandfathering')}</p>
          <Gate commitment="C3" gateKey="c3.rule_lock" as="div" live={<p>{t('E-24.change.ruleLockLive')}</p>} prelive={<p>{t('E-24.change.ruleLockPrelive')}</p>} />
        </Card>
      ) : null}

      {standardNotice !== null ? (
        <Card title={t('E-24.ack.title')} headingLevel={2}>
          <p>{t('E-24.ack.body')}</p>
          <form action={acknowledgeNoticeAction}>
            <input type="hidden" name="engagementId" value={id} />
            <input type="hidden" name="engagementNoticeId" value={standardNotice.noticeId} />
            <Button type="submit" variant="primary">
              {t('E-24.ack.submit')}
            </Button>
          </form>
          <p className="pa-labs-meta">{t('E-24.ack.note')}</p>
        </Card>
      ) : null}

      {changedRows.length > 0 ? (
        <Card title={t('E-24.diff.title', { from: diff?.fromVersionLabel ?? t('L-05.diff.noBase'), to: diff?.toVersionLabel ?? version.versionLabel })} headingLevel={2}>
          <ul className="pa-labs-diff">
            {changedRows.map((r) => (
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

      <Card title={t('E-24.contents.title')} headingLevel={2}>
        {version.clauses.length === 0 ? (
          <p className="pa-labs-meta">{t('E-24.contents.empty')}</p>
        ) : (
          <nav aria-label={t('E-24.contents.title')}>
            <ol>
              {version.clauses.map((c) => (
                <li key={c.clauseId}>
                  <Link href={`#clause-${c.clauseKey}`}>{`${c.number} ${c.title}`}</Link>
                  {c.changeMarker !== 'unchanged' ? (
                    <> · {tDynamic(`component.changeMarker.${c.changeMarker}`, 'component.changeMarker.unchanged')}</>
                  ) : null}
                </li>
              ))}
            </ol>
          </nav>
        )}
      </Card>

      <Card title={version.title} headingLevel={2}>
        {version.contentDeleted ? (
          <p className="pa-labs-meta">{t('E-24.body.deleted')}</p>
        ) : (
          <div className="pa-labs-doc">
            {version.clauses.map((c) => (
              <div key={c.clauseId}>
                <Clause number={c.number} title={c.title} body={c.body} anchor={`clause-${c.clauseKey}`} />
                <p className="pa-labs-meta">{tDynamic(`component.clauseKind.${c.kind}`, 'component.clauseKind.other')}</p>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card title={t('E-24.links.title')} headingLevel={2}>
        <ul>
          <li>
            <Link href={`/engagements/${id}/notices`}>{t('E-24.links.notices')}</Link>
          </li>
          <li>
            <Link href={`/engagements/${id}`}>{t('E-25.header.backEngagement')}</Link>
          </li>
        </ul>
      </Card>
    </AppSurfaceShell>
  );
}
