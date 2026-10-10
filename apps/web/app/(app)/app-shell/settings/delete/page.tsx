import type { Metadata } from 'next';
import { Banner, Button, Card, Field, Input, PageHeader, Radio, ChoiceGroup, StatusChip, Textarea, formatDate } from '@pantheons/ui';
import { GetAccountClosureStatus, GetDataExportStatus } from '@pantheons/contracts/iam';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { AppSurfaceShell } from '@/shells/surface-shells';
import { cancelAccountDeletionAction, scheduleAccountDeletionAction } from '../../_iam/_actions';
import { t, tError } from '../../_iam/messages';

/**
 * E-51 Delete account, `/settings/delete` (10 §3.11, §4.7, §9; C5, C15).
 *
 * The page exists to keep one promise visible: **we never delete an account while we still owe someone
 * money** (C5). So the blockers are shown as facts with amounts and dates — what is owed, what is held and
 * why, which engagement is still running — and the page says we will delete the account automatically once
 * the last pay lands, rather than asking the person to come back and try again.
 *
 * Everything is a plain `<form action>` on a Server Component, so it works with JavaScript off.
 */
export const pageId = 'E-51';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('E-51.header.title') };

const PATH = '/settings/delete';
const REASONS = ['not_enough_work', 'pay', 'found_other_work', 'privacy', 'experience', 'other'] as const;

type Blocker = Readonly<Record<string, unknown>>;

const amountOf = (blocker: Blocker): string => {
  const amount = blocker['amount'];
  if (amount === null || typeof amount !== 'object') return '';
  const { amountMinor, currency } = amount as { amountMinor?: string; currency?: string };
  if (amountMinor === undefined || currency === undefined) return '';
  // Minor units as a decimal string (00 §7.1): formatted here, never re-computed.
  const minor = Number(amountMinor);
  return Number.isFinite(minor) ? `${currency} ${(minor / 100).toFixed(2)}` : `${currency} ${amountMinor}`;
};

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { actor } = await requireActor(PATH);
  const sp = await searchParams;
  const error = typeof sp['error'] === 'string' ? sp['error'] : null;
  const [closureResult, exportResult] = await Promise.all([
    runQuery(GetAccountClosureStatus, actor, {}),
    runQuery(GetDataExportStatus, actor, {}),
  ]);
  const closure = closureResult.ok ? closureResult.value.closure : null;
  const coolingOffDays = closureResult.ok ? closureResult.value.coolingOffDays : 7;
  const canSchedule = closureResult.ok ? closureResult.value.canSchedule : false;
  const when = (iso: string) => formatDate(iso, { timeZone: actor.timeZone });
  const title = t('E-51.header.title');

  const blockerLine = (blocker: Blocker): string => {
    switch (blocker['kind']) {
      case 'pay_owed':
        return t('E-51.blockers.payOwed', {
          amount: amountOf(blocker),
          expected: typeof blocker['expectedOn'] === 'string' ? t('E-51.blockers.payOwed.expected', { date: when(blocker['expectedOn']) }) : '',
        });
      case 'pay_held':
        return t('E-51.blockers.payHeld', {
          ref: typeof blocker['accountReviewRef'] === 'string' ? blocker['accountReviewRef'] : '—',
          reviewBy: typeof blocker['reviewBy'] === 'string' ? t('E-51.blockers.payHeld.reviewBy', { date: when(blocker['reviewBy']) }) : '',
        });
      case 'pay_unknown':
        return t('E-51.blockers.payUnknown');
      case 'active_engagement':
        return t('E-51.blockers.activeEngagement', { count: typeof blocker['count'] === 'number' ? blocker['count'] : 1 });
      default:
        return t('E-51.blockers.engagementsUnknown');
    }
  };

  return (
    <AppSurfaceShell title={title} currentHref="/settings/privacy">
      <div className="pa-profile-layout">
        <PageHeader title={title} lede={t('E-51.header.lede')} />
        {error === null ? null : <Banner tone="review" title={title}>{tError(error)}</Banner>}

        {/* C5 said on the page, not only in the code. */}
        <Banner tone="info" title={t('E-51.notForfeit.title')}>{t('E-51.notForfeit')}</Banner>

        {closure !== null && closure.status === 'blocked' ? (
          <Card title={t('E-51.blockers.title')} headingLevel={2}>
            <ul className="pa-profile-list">
              {closure.blockers.map((blocker, index) => (
                <li key={`${String(blocker['kind'])}-${index}`}>{blockerLine(blocker)}</li>
              ))}
            </ul>
            <p>{t('E-51.blockers.recheck', { at: when(closure.lastCheckedAt) })}</p>
            <form action={cancelAccountDeletionAction}>
              <input type="hidden" name="closureId" value={closure.closureId} />
              <Button type="submit" variant="secondary">{t('E-51.cancel')}</Button>
            </form>
          </Card>
        ) : null}

        {closure !== null && closure.status === 'scheduled' ? (
          <Card title={t('E-51.scheduled.title', { date: when(closure.coolingOffEndsAt) })} headingLevel={2}>
            <p>{t('E-51.scheduled.body')}</p>
            <form action={cancelAccountDeletionAction}>
              <input type="hidden" name="closureId" value={closure.closureId} />
              <Button type="submit">{t('E-51.cancel')}</Button>
            </form>
          </Card>
        ) : null}

        {closure !== null && (closure.status === 'erasing' || closure.status === 'closed') ? (
          <Card title={t('E-51.receipt.title')} headingLevel={2}>
            {closure.deletionReceiptRef === null ? null : <p>{t('E-51.receipt.ref', { ref: closure.deletionReceiptRef })}</p>}
            <ul className="pa-profile-list">
              {closure.receipts.map((receipt) => (
                <li key={receipt.ref}>
                  {t('E-51.receipt.module', {
                    module: receipt.module,
                    status: receipt.status === 'held' ? t('E-51.receipt.status.held') : t('E-51.receipt.status.executed'),
                    date: when(receipt.executedAt),
                  })}
                </li>
              ))}
            </ul>
            {closure.outstandingErasers.length === 0 ? null : (
              <p>{t('E-51.receipt.pending', { modules: closure.outstandingErasers.join(', ') })}</p>
            )}
          </Card>
        ) : null}

        {/* Take your data with you first (E-49, C15). */}
        <Card title={t('E-51.exportFirst.title')} headingLevel={2}>
          <p>{t('E-51.exportFirst.body')}</p>
          {exportResult.ok && exportResult.value.request !== null ? (
            <p>
              <StatusChip tone={exportResult.value.request.overdue ? 'review' : 'neutral'}>{exportResult.value.request.status}</StatusChip>{' '}
              {when(exportResult.value.request.dueAt)}
            </p>
          ) : null}
          <Button href="/settings/privacy" variant="secondary">{t('E-51.exportFirst.action')}</Button>
        </Card>

        {canSchedule ? (
          <Card title={title} headingLevel={2}>
            <form action={scheduleAccountDeletionAction}>
              <ChoiceGroup legend={t('E-51.reason.label')} hint={t('E-51.reason.hint')}>
                {REASONS.map((reason) => (
                  <Radio key={reason} name="reasonChoice" value={reason} label={t(`E-51.reason.${reason}`)} />
                ))}
              </ChoiceGroup>
              <Field label={t('E-51.reasonText.label')} showOptional>
                <Textarea name="reasonText" rows={3} maxLength={2000} />
              </Field>
              <Field label={t('E-51.confirm.label')} hint={t('E-51.confirm.hint', { days: coolingOffDays })} required>
                <Input name="confirmText" autoComplete="off" required />
              </Field>
              <Button type="submit">{t('E-51.submit')}</Button>
            </form>
          </Card>
        ) : null}
      </div>
    </AppSurfaceShell>
  );
}
