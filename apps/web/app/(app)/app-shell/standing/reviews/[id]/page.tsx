import type { Metadata } from 'next';
import { GetAccountReview } from '@pantheons/contracts/standing';
import { Banner, Button, Card, Field, StatusChip, Table, Td, Th, Textarea, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { AppSurfaceShell } from '@/shells/surface-shells';
import { EvidenceCard, StandingTimeline } from '../../_lib/components';
import { t, tDynamic } from '../../_lib/messages';
import { acceptFindingAction, addInformationAction } from './actions';

/**
 * E-41 Account review notice (`/standing/reviews/:id`): the specific category, the Standing timeline, what's
 * restricted and what isn't, an Evidence card per reason, the respond block (ask for a review / accept the
 * finding), and an "add information" thread. The owner sees visible citations only (18 §5.2).
 */
export const pageId = 'E-41';

export const metadata: Metadata = { title: t('E-41.header.title.review') };

type Params = Promise<{ id: string }>;
type Search = Promise<Record<string, string | string[] | undefined>>;
const RESTRICTABLE = ['engagement', 'new_briefs', 'referee', 'account'] as const;

export default async function Page({ params, searchParams }: { params: Params; searchParams: Search }) {
  const { id } = await params;
  const { actor } = await requireActor(`/standing/reviews/${id}`);
  await searchParams;
  const result = await runQuery(GetAccountReview, actor, { accountReviewId: id });
  const when = (iso: string) => formatDate(iso, { timeZone: actor.timeZone });

  if (!result.ok || !result.value) {
    return (
      <AppSurfaceShell title={t('E-41.header.title.review')} currentHref="/standing">
        <Banner tone="notice">{t('E-41.notFound')}</Banner>
      </AppSurfaceShell>
    );
  }

  const r = result.value;
  const title = r.kind === 'information_request' ? t('E-41.header.title.information_request') : t('E-41.header.title.review');
  const restrictedScopes = r.restrictions.filter((x) => x.status === 'active').map((x) => x.scope);
  const subjectKey = id;

  return (
    <AppSurfaceShell title={title} currentHref="/standing">
      <PageHeaderLike eyebrow={t('E-41.header.eyebrow', { ref: r.ref })} title={title} lede={t('E-41.header.lede', { date: when(r.openedAt), role: r.openedByRole, respondBy: when(r.respondByAt), decisionBy: r.decisionPromisedOn })} />

      <Card title={t('component.standing.timeline.title')}>
        <StandingTimeline nodes={r.timeline} timeZone={actor.timeZone} />
      </Card>

      <Card title={t('E-41.restricted.title')}>
        {restrictedScopes.length === 0 ? (
          <Banner tone="standing">{t('E-41.restricted.none')}</Banner>
        ) : (
          <div className="pa-two-col">
            <div>
              <h4>{t('E-41.restricted.yes')}</h4>
              <ul>{restrictedScopes.map((s) => <li key={s}><StatusChip tone="restricted">{t(`E-41.restricted.scope.${s}` as 'E-41.restricted.scope.account')}</StatusChip></li>)}</ul>
            </div>
            <div>
              <h4>{t('E-41.restricted.no')}</h4>
              <ul>
                <li><StatusChip tone="standing">{t('E-41.restricted.notAffected.pay')}</StatusChip></li>
                <li><StatusChip tone="standing">{t('E-41.restricted.notAffected.record')}</StatusChip></li>
                <li><StatusChip tone="standing">{t('E-41.restricted.notAffected.help')}</StatusChip></li>
              </ul>
            </div>
          </div>
        )}
      </Card>

      <h2 className="pa-h2">{t('E-41.reasons.title')}</h2>
      {r.reasons.map((reason) => (
        <EvidenceCard key={reason.position} reason={reason} />
      ))}

      {r.isPastWindow ? <Banner tone="notice">{t('E-41.pastWindow')}</Banner> : null}

      <Card title={t('E-41.respond.title')}>
        <div className="pa-respond">
          <Button href={`/standing/reviews/${subjectKey}/appeal`} variant="primary">{t('E-41.respond.ask')}</Button>
          {r.acceptedFindingAt ? (
            <p className="pa-muted">{t('E-39.open.openedOn', { date: when(r.acceptedFindingAt) })}</p>
          ) : (
            <form action={acceptFindingAction}>
              <input type="hidden" name="accountReviewId" value={subjectKey} />
              <Button type="submit" variant="secondary">{t('E-41.respond.accept')}</Button>
              <p className="pa-muted">{t('E-41.respond.acceptNote')}</p>
            </form>
          )}
          <p className="pa-muted">{t('E-41.respond.notSure')} <a href="/help">{t('component.standing.contact.action')}</a></p>
        </div>
      </Card>

      <Card title={t('E-41.thread.title')}>
        {r.thread.filter((m) => m.visibility === 'practitioner_visible').length === 0 ? (
          <p className="pa-muted">{t('E-41.thread.empty')}</p>
        ) : (
          <ul className="pa-thread">
            {r.thread.filter((m) => m.visibility === 'practitioner_visible').map((m) => (
              <li key={m.id}>
                <p className="pa-muted">{tDynamic(`component.standing.authorKind.${m.authorKind}`, 'E-41.thread.title')} · {when(m.at)}</p>
                {m.body ? <p>{m.body}</p> : null}
              </li>
            ))}
          </ul>
        )}
        {['decided', 'withdrawn', 'closed'].includes(r.status) ? null : (
          <form action={addInformationAction}>
            <input type="hidden" name="accountReviewId" value={subjectKey} />
            <Field label={t('E-41.thread.title')}>
              <Textarea name="body" rows={4} required placeholder={t('E-41.thread.placeholder')} />
            </Field>
            <Button type="submit" variant="secondary">{t('E-41.thread.send')}</Button>
          </form>
        )}
      </Card>

      <Card title={t('E-41.dates.title')}>
        <dl className="pa-evidence">
          <dt>{t('E-41.dates.respondBy')}</dt>
          <dd>{when(r.respondByAt)}</dd>
          <dt>{t('E-41.dates.decisionBy')}</dt>
          <dd>{r.decisionPromisedOn}</dd>
          <dt>{t('E-41.dates.reviewer')}</dt>
          <dd>{t('E-41.dates.reviewerBody')}</dd>
        </dl>
      </Card>
    </AppSurfaceShell>
  );
}

/** Inline header so this page can carry the account-review eyebrow and lede without the shared PageHeader import clash. */
function PageHeaderLike({ eyebrow, title, lede }: { eyebrow: string; title: string; lede: string }) {
  return (
    <div className="pa-page-header">
      <div className="pa-page-header__row">
        <div>
          <p className="pa-eyebrow">{eyebrow}</p>
          <h1 className="pa-h1">{title}</h1>
          <p className="pa-page-header__lede">{lede}</p>
        </div>
      </div>
    </div>
  );
}
