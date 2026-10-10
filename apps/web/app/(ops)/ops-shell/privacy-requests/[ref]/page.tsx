import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { GetPrivacyRequest } from '@pantheons/contracts/support';
import { Banner, Breadcrumbs, Button, Card, Field, Input, PageHeader, Select, StatusChip, Table, Td, Textarea, Th, daysBetween, formatDate } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { errorReference } from '@/server/composition';
import { getServerEnv } from '@/server/env';
import { OpsSurfaceShell } from '@/shells/surface-shells';
import '../../../../(app)/app-shell/_comms/comms.css';
import { dateTime } from '../../../../(app)/app-shell/_support/format';
import { errorText, t, tDynamic } from '../../../../(app)/app-shell/_support/messages';
import { runSupportQuery } from '../../../../(app)/app-shell/_support/server';
import {
  decideRequestAction,
  extendRequestAction,
  recordFulfilmentAction,
  requestIdentityCheckAction,
  startRequestAction,
  verifyRequesterAction,
} from '../_actions';

/**
 * A-32 privacy request, `/privacy-requests/:ref` (24 §3.2, §4.10; C15).
 *
 * The statutory clock is the spine of this page: when the request arrived, the date a response is due, whether it
 * was extended and on what ground, and what the outcome was. Each stage is its own command, so the clock can only
 * move in the ways the regime allows.
 *
 * Refusing or partly fulfilling is two-person — the data owner plus a Legal second approver, named in the form —
 * and the outcome is a Decision Record whose response text is what the person is told, including how to complain
 * to the supervisory authority. Correction is never done here: the owning module corrects its own data and the
 * reference is recorded (24 §4.10 item 4).
 */
export const pageId = 'A-32';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('A-32.header.title') };

const DESK = '/privacy-requests';
const METHODS = ['email_code', 'idv_reuse', 'agent_authorisation'] as const;
const EXTEND_REASONS = ['complexity', 'number_of_requests'] as const;
const REFUSE_REASONS = ['legal_obligation_to_retain', 'manifestly_unfounded', 'identity_not_verified', 'third_party_rights', 'not_our_data'] as const;
const NOTICES: Readonly<Record<string, string>> = {
  identity_requested: 'A-32.notice.identityRequested',
  identity_recorded: 'A-32.notice.identityRecorded',
  started: 'A-32.notice.started',
  extended: 'A-32.notice.extended',
  fulfilled: 'A-32.notice.fulfilled',
  decided: 'A-32.notice.decided',
};
const OPEN: readonly string[] = ['received', 'identity_pending', 'in_progress', 'extended'];

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ ref: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { ref } = await params;
  const path = `${DESK}/${ref}`;
  const { actor, view } = await requireActor(path);
  if (view.aal !== 'aal2') redirect(`/auth/mfa${view.mfaEnrolled ? '' : '/setup'}?next=${encodeURIComponent(path)}`);
  const sp = await searchParams;
  const notice = typeof sp['notice'] === 'string' ? sp['notice'] : null;
  const errorCode = typeof sp['error'] === 'string' ? sp['error'] : null;
  const errorRef = typeof sp['eref'] === 'string' ? sp['eref'] : null;

  const result = await runSupportQuery(GetPrivacyRequest, actor, { ref });
  const request = result.ok ? result.value : null;
  const loadRef = result.ok ? null : await errorReference(result.error, actor.correlationId, 'A-32');
  if (result.ok && request === null) notFound();

  const noticeKey = notice !== null ? NOTICES[notice] : undefined;
  const title = request !== null ? `${request.ref} · ${tDynamic(`E-49.requests.type.${request.requestType}`, 'E-49.requests.col.type')}` : t('A-32.header.title');
  const daysLeft = request !== null ? daysBetween(new Date().toISOString(), request.dueAt) : 0;
  const isOpen = request !== null && OPEN.includes(request.status);

  return (
    <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/">
      <Breadcrumbs items={[{ href: DESK, label: t('A-32.header.title') }, { label: request?.ref ?? ref }]} />
      <PageHeader title={title} lede={t('A-32.header.lede')} />

      {noticeKey !== undefined ? <Banner tone="standing">{tDynamic(noticeKey, 'A-32.notice.started')}</Banner> : null}
      {errorCode !== null ? <Banner tone="restricted">{errorText(errorCode, errorRef)}</Banner> : null}
      {!result.ok ? <Banner tone="notice">{errorText(result.error.code, loadRef)}</Banner> : null}

      {request === null ? null : (
        <div className="pa-support-layout pa-support-layout--rail">
          <div className="pa-support-main">
            {/* The clock. */}
            <Card title={t('A-32.clock.title')} headingLevel={2}>
              <p>{t('A-32.clock.received', { when: dateTime(request.receivedAt, actor.timeZone) })}</p>
              <p>{t('E-49.requests.dueBy', { when: formatDate(request.dueAt, { timeZone: actor.timeZone, long: true }) })}</p>
              <p>
                {request.closedAt !== null ? (
                  <StatusChip tone="standing">{t('A-32.clock.stoppedOn', { when: formatDate(request.closedAt, { timeZone: actor.timeZone, long: true }) })}</StatusChip>
                ) : daysLeft < 0 ? (
                  <StatusChip tone="restricted">{t('A-32.clock.past', { days: Math.abs(daysLeft) })}</StatusChip>
                ) : (
                  <StatusChip tone={daysLeft <= 5 ? 'notice' : 'neutral'}>{t('A-32.clock.left', { days: daysLeft })}</StatusChip>
                )}
                <StatusChip tone="neutral">{tDynamic(`A-32.regime.${request.regime}`, 'A-32.col.regime')}</StatusChip>
                <StatusChip tone="neutral">{tDynamic(`A-32.identity.${request.identityStatus}`, 'A-32.col.identity')}</StatusChip>
              </p>
              {request.extensionReasonCode !== null ? (
                <p>{t('A-32.clock.extendedOn', { reason: tDynamic(`A-32.extendReason.${request.extensionReasonCode}`, 'A-32.extend') })}</p>
              ) : null}
              {request.decisionRecordId !== null ? <p>{t('A-32.decisionRecord', { id: request.decisionRecordId })}</p> : null}
            </Card>

            <Card title={t('A-32.request.title')} headingLevel={2}>
              <p>{tDynamic(`A-32.requesterKind.${request.requesterKind}`, 'A-32.request.title')}</p>
              <p>{request.description ?? t('A-32.request.noDescription')}</p>
              <p>
                {request.dataCategories.length === 0
                  ? t('A-32.request.allCategories')
                  : request.dataCategories.map((category) => tDynamic(`E-49.requests.category.${category}`, 'E-49.requests.categoriesLegend')).join(', ')}
              </p>
              {request.ticketRef !== null ? <p>{t('A-32.request.ticket', { ref: request.ticketRef })}</p> : null}
            </Card>

            <Card title={t('A-32.timeline.title')} headingLevel={2}>
              {request.timeline.length === 0 ? (
                <p>{t('A-32.timeline.empty')}</p>
              ) : (
                <Table caption={t('A-32.timeline.title')} captionHidden density="compact">
                  <thead>
                    <tr>
                      <Th>{t('A-32.timeline.event')}</Th>
                      <Th>{t('E-49.requests.status')}</Th>
                      <Th>{t('A-31.health.asOf', { when: '' }).trim()}</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {request.timeline.map((entry, index) => (
                      <tr key={`${entry.eventType}-${index}`}>
                        <Td>{tDynamic(`A-32.event.${entry.eventType}`, 'A-32.timeline.event')}</Td>
                        <Td>{entry.toStatus !== null ? tDynamic(`E-49.requests.state.${entry.toStatus}`, 'E-49.requests.status') : '—'}</Td>
                        <Td>{dateTime(entry.recordedAt, actor.timeZone)}</Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              )}
            </Card>

            <Card title={t('A-32.fulfilment.title')} headingLevel={2}>
              {request.fulfilmentRefs.length === 0 ? (
                <p>{t('A-32.fulfilment.empty')}</p>
              ) : (
                <ul>
                  {request.fulfilmentRefs.map((fulfilment, index) => (
                    <li key={`${fulfilment.module}-${fulfilment.id}-${index}`}>
                      {fulfilment.module} · {fulfilment.kind} · {fulfilment.id}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          <aside className="pa-support-main">
            {isOpen ? (
              <>
                {/* Identity: checked against the address on file, never a new one. */}
                <Card title={t('A-32.identity.title')} headingLevel={2}>
                  <p>{t('A-32.identity.body')}</p>
                  <form action={requestIdentityCheckAction}>
                    <input type="hidden" name="ref" value={request.ref} />
                    <input type="hidden" name="privacyRequestId" value={request.id} />
                    <Field label={t('A-32.identity.method')} required>
                      <Select name="method" required options={METHODS.map((method) => ({ value: method, label: tDynamic(`A-32.method.${method}`, 'A-32.identity.method') }))} />
                    </Field>
                    <Button type="submit" variant="tertiary">
                      {t('A-32.identity.request')}
                    </Button>
                  </form>
                  <form action={verifyRequesterAction}>
                    <input type="hidden" name="ref" value={request.ref} />
                    <input type="hidden" name="privacyRequestId" value={request.id} />
                    <Field label={t('A-32.identity.outcome')} required>
                      <Select
                        name="outcome"
                        required
                        options={[
                          { value: 'verified', label: t('A-32.identity.verified') },
                          { value: 'failed', label: t('A-32.identity.failed') },
                        ]}
                      />
                    </Field>
                    <Button type="submit" variant="tertiary">
                      {t('A-32.identity.record')}
                    </Button>
                  </form>
                </Card>

                <Card title={t('A-32.start.title')} headingLevel={2}>
                  <p>{t('A-32.start.body')}</p>
                  <form action={startRequestAction}>
                    <input type="hidden" name="ref" value={request.ref} />
                    <input type="hidden" name="privacyRequestId" value={request.id} />
                    <Button type="submit" variant="secondary">
                      {t('A-32.start.action')}
                    </Button>
                  </form>
                </Card>

                <Card title={t('A-32.extend')} headingLevel={2}>
                  <p>{t('A-32.extend.body')}</p>
                  <form action={extendRequestAction}>
                    <input type="hidden" name="ref" value={request.ref} />
                    <input type="hidden" name="privacyRequestId" value={request.id} />
                    <Field label={t('A-32.extend.reason')} required>
                      <Select name="reasonCode" required options={EXTEND_REASONS.map((reason) => ({ value: reason, label: tDynamic(`A-32.extendReason.${reason}`, 'A-32.extend.reason') }))} />
                    </Field>
                    <Field label={t('A-32.extend.reasoning')} hint={t('A-32.reasoning.hint')} required>
                      <Textarea name="reasoning" required rows={4} minLength={40} maxLength={4000} />
                    </Field>
                    <Button type="submit" variant="tertiary">
                      {t('A-32.extend')}
                    </Button>
                  </form>
                </Card>

                <Card title={t('A-32.fulfil')} headingLevel={2}>
                  <p>{t('A-32.fulfil.body')}</p>
                  <form action={recordFulfilmentAction}>
                    <input type="hidden" name="ref" value={request.ref} />
                    <input type="hidden" name="privacyRequestId" value={request.id} />
                    <Field label={t('A-32.fulfil.refs')} hint={t('A-32.fulfil.refsHint')} showOptional>
                      <Textarea name="refs" rows={3} />
                    </Field>
                    <Field label={t('A-32.fulfil.response')} hint={t('A-32.fulfil.responseHint')} required>
                      <Textarea name="responseText" required rows={6} maxLength={10000} />
                    </Field>
                    <Button type="submit">{t('A-32.fulfil')}</Button>
                  </form>
                </Card>

                {/* Two-person: refusing or partly fulfilling needs a Legal second approver. */}
                <Card title={t('A-32.refuse')} headingLevel={2}>
                  <Banner tone="notice">{t('A-32.refuse.twoPerson')}</Banner>
                  <form action={decideRequestAction}>
                    <input type="hidden" name="ref" value={request.ref} />
                    <input type="hidden" name="privacyRequestId" value={request.id} />
                    <Field label={t('A-32.refuse.outcome')} required>
                      <Select
                        name="outcome"
                        required
                        options={[
                          { value: 'partial', label: t('A-32.refuse.partial') },
                          { value: 'refuse', label: t('A-32.refuse.full') },
                        ]}
                      />
                    </Field>
                    <Field label={t('A-32.refuse.reason')} required>
                      <Select name="reasonCode" required options={REFUSE_REASONS.map((reason) => ({ value: reason, label: tDynamic(`A-32.refuseReason.${reason}`, 'A-32.refuse.reason') }))} />
                    </Field>
                    <Field label={t('A-32.extend.reasoning')} hint={t('A-32.reasoning.hint')} required>
                      <Textarea name="reasoning" required rows={4} minLength={40} maxLength={4000} />
                    </Field>
                    <Field label={t('A-32.refuse.response')} hint={t('A-32.refuse.responseHint')} required>
                      <Textarea name="responseText" required rows={6} maxLength={10000} />
                    </Field>
                    <Field label={t('A-32.secondApprover')} hint={t('A-32.secondApprover.hint')} required>
                      <Input name="secondApproverUserId" required />
                    </Field>
                    <Button type="submit" variant="tertiary">
                      {t('A-32.refuse')}
                    </Button>
                  </form>
                </Card>
              </>
            ) : (
              <Card title={t('A-32.closed.title')} headingLevel={2}>
                <p>{t('A-32.closed.body', { status: tDynamic(`E-49.requests.state.${request.status}`, 'E-49.requests.status') })}</p>
              </Card>
            )}
          </aside>
        </div>
      )}
    </OpsSurfaceShell>
  );
}
