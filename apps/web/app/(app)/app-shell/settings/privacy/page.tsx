import type { Metadata } from 'next';
import { ListPrivacyRequests } from '@pantheons/contracts/support';
import { Banner, Button, Card, Checkbox, ChoiceGroup, EmptyState, Field, Gate, PageHeader, Radio, StatusChip, Table, Td, Textarea, Th, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { errorReference } from '@/server/composition';
import { AppSurfaceShell } from '@/shells/surface-shells';
import '../../_comms/comms.css';
import { errorText, t, tDynamic } from '../../_support/messages';
import { runSupportQuery } from '../../_support/server';
import { openPrivacyRequestAction, withdrawPrivacyRequestAction } from './_actions';

/**
 * E-49 Settings: privacy and data, `/settings/privacy` (24 §4.10; C15).
 *
 * This build covers module 24's part of the page: the tracked **requests** — correct, restrict, object, access and
 * erase — each with its reference, status and the date a response is statutorily due, and the self-service routes
 * that come first for an account holder (export and deletion are 10's, so they are links, not buttons that would
 * do nothing).
 *
 * The retention table ("what we hold, why, who can see it, deleted on") is 26's published schedule and is not
 * wired yet, so the section says so rather than showing invented dates. The data promises are commitment-gated:
 * until C15 is claimable, the pre-live wording is what ships.
 */
export const pageId = 'E-49';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('E-49.header.title') };

const PATH = '/settings/privacy';
const TYPES = ['correct', 'restrict', 'object', 'access', 'erase'] as const;
/** Offered as tick boxes so a request names what it is about; the labels are catalogue copy, not data. */
const CATEGORIES = ['identity', 'credentials', 'work', 'pay', 'messages', 'standing'] as const;
const OPEN_STATUSES: readonly string[] = ['received', 'identity_pending', 'in_progress', 'extended'];

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { actor } = await requireActor(PATH);
  const sp = await searchParams;
  const notice = typeof sp['notice'] === 'string' ? sp['notice'] : null;
  const noticeRef = typeof sp['ref'] === 'string' ? sp['ref'] : null;
  const noticeDue = typeof sp['due'] === 'string' ? sp['due'] : null;
  const errorCode = typeof sp['error'] === 'string' ? sp['error'] : null;
  const errorRef = typeof sp['eref'] === 'string' ? sp['eref'] : null;

  const result = await runSupportQuery(ListPrivacyRequests, actor, { status: 'all' });
  const requests = result.ok ? result.value.requests : [];
  const loadRef = result.ok ? null : await errorReference(result.error, actor.correlationId, 'E-49');
  const title = t('E-49.header.title');
  const day = (iso: string) => formatDate(iso, { timeZone: actor.timeZone, long: true });

  return (
    <AppSurfaceShell title={title} currentHref="/settings/profile">
      <PageHeader title={title} lede={t('E-49.header.lede')} />

      {notice === 'submitted' && noticeRef !== null ? (
        <Banner tone="standing">{t('E-49.requests.submitted', { ref: noticeRef, when: noticeDue !== null ? day(noticeDue) : '—' })}</Banner>
      ) : null}
      {notice === 'withdrawn' ? <Banner tone="standing">{t('E-49.requests.withdrawn')}</Banner> : null}
      {errorCode !== null ? <Banner tone="restricted">{errorText(errorCode, errorRef)}</Banner> : null}
      {!result.ok ? <Banner tone="notice">{errorText(result.error.code, loadRef)}</Banner> : null}

      {/* Promises about the data, gated: never stated as live before the Commitment Register says so. */}
      <Card title={t('E-49.promises.title')} headingLevel={2}>
        <ul>
          <li>
            <Gate commitment="C15" gateKey="c15.data_never_sold" live={t('E-49.promises.neverSold')} prelive={t('E-49.promises.neverSoldPrelive')} />
          </li>
          <li>
            <Gate commitment="C15" gateKey="c15.data_never_trained" live={t('E-49.promises.neverTrained')} prelive={t('E-49.promises.neverTrainedPrelive')} />
          </li>
        </ul>
      </Card>

      {/* What we hold: 26's published retention schedule. Not wired, so the page says so. */}
      <Card title={t('E-49.hold.title')} headingLevel={2}>
        <p>{t('E-49.hold.body')}</p>
        <EmptyState title={t('E-49.hold.unavailable')} />
      </Card>

      {/* Self-service first (24 §4.10 item 1): both are 10's, so these are links. */}
      <Card title={t('E-49.selfService.title')} headingLevel={2}>
        <p>{t('E-49.requests.selfServiceExport')}</p>
        <p>{t('E-49.requests.selfServiceDelete')}</p>
        <Button href="/settings/security" variant="secondary">
          {t('E-49.selfService.action')}
        </Button>
      </Card>

      {/* Tracked requests. */}
      <Card title={t('E-49.requests.title')} headingLevel={2}>
        {requests.length === 0 ? (
          <EmptyState title={t('E-49.requests.empty')} />
        ) : (
          <Table caption={t('E-49.requests.title')} captionHidden density="compact">
            <thead>
              <tr>
                <Th>{t('E-49.requests.col.ref')}</Th>
                <Th>{t('E-49.requests.col.type')}</Th>
                <Th>{t('E-49.requests.status')}</Th>
                <Th>{t('E-49.requests.dueBy', { when: '' }).trim()}</Th>
                <Th>{t('E-49.requests.col.action')}</Th>
              </tr>
            </thead>
            <tbody>
              {requests.map((request) => (
                <tr key={request.id}>
                  <Td>{request.ref}</Td>
                  <Td>{tDynamic(`E-49.requests.type.${request.requestType}`, 'E-49.requests.title')}</Td>
                  <Td>
                    <StatusChip tone={request.status === 'refused' ? 'restricted' : request.status === 'fulfilled' ? 'standing' : 'notice'}>
                      {tDynamic(`E-49.requests.state.${request.status}`, 'E-49.requests.status')}
                    </StatusChip>
                  </Td>
                  <Td>{day(request.dueAt)}</Td>
                  <Td>
                    {OPEN_STATUSES.includes(request.status) ? (
                      <form action={withdrawPrivacyRequestAction}>
                        <input type="hidden" name="privacyRequestId" value={request.id} />
                        <Button type="submit" variant="tertiary" size="sm">
                          {t('E-49.requests.withdraw')}
                        </Button>
                      </form>
                    ) : (
                      '—'
                    )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      {/* New request. */}
      <Card title={t('E-49.requests.new')} headingLevel={2}>
        <p>{t('E-49.requests.newBody')}</p>
        <form action={openPrivacyRequestAction}>
          <ChoiceGroup legend={t('E-49.requests.typeLegend')} required>
            {TYPES.map((type) => (
              <Radio key={type} name="requestType" value={type} required label={tDynamic(`E-49.requests.type.${type}`, 'E-49.requests.title')} />
            ))}
          </ChoiceGroup>
          <ChoiceGroup legend={t('E-49.requests.categoriesLegend')} hint={t('E-49.requests.categoriesHint')}>
            {CATEGORIES.map((category) => (
              <Checkbox key={category} name="dataCategories" value={category} label={tDynamic(`E-49.requests.category.${category}`, 'E-49.requests.categoriesLegend')} />
            ))}
          </ChoiceGroup>
          <Field label={t('E-49.requests.description')} hint={t('E-49.requests.descriptionHint')} showOptional>
            <Textarea name="description" rows={5} maxLength={5000} />
          </Field>
          <Button type="submit">{t('E-49.requests.submit')}</Button>
        </form>
      </Card>
    </AppSurfaceShell>
  );
}
