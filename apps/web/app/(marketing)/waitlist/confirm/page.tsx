import type { Metadata } from 'next';
import type { ActorContext } from '@pantheons/kernel';
import { confirmWaitlist } from '@pantheons/staffing';
import { t } from '@/i18n/messages';
import { CORRELATION_HEADER, uuidV7 } from '@/server/correlation';
import { staffingRuntime } from '@/server/staffing-runtime';
import { headers } from 'next/headers';
import { ListResultPage, one } from '../../_lib/lists';

/**
 * `/waitlist/confirm?token=…` — the double opt-in link in the M-19 confirmation email (14 §3.4, §4.3).
 *
 * This is the step that was missing: `staffing.ConfirmWaitlistSubscription` had no caller anywhere in `apps/`, and
 * the confirmation email's own button pointed at `/panels/:field/notify` — the form the person had just filled in.
 * So no subscription could ever leave `pending_confirmation`, and `staffing.purge_unconfirmed_waitlist` deleted
 * every one of them when its TTL ran out. `staffing.GetWaitlistContact` already mints the link as
 * `/waitlist/confirm?token=…`; this page is the other end of it.
 *
 * The token is `<subscription id>.<keyed MAC>`; the flow checks the MAC with the server pepper, and the command
 * then checks the stored SHA-256 and the expiry. Only the hash is ever stored, so a database reader cannot forge a
 * confirmation. Nothing here reads a session or sets a cookie.
 *
 * It acts on GET on purpose: the click is the confirmation. `ConfirmWaitlistSubscription` is idempotent — an
 * already-confirmed subscription answers `alreadyConfirmed` and changes nothing — so a second open, a prefetch or
 * a mail client that follows the link twice is harmless.
 */
export const pageId = 'M-19';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('component.listConfirm.title') };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const token = one(await searchParams, 'token');
  const correlationId = (await headers()).get(CORRELATION_HEADER) ?? uuidV7();
  const actor: ActorContext = { kind: 'anonymous', userId: null, correlationId, locale: 'en', timeZone: 'UTC' };
  const result = token === null ? null : await confirmWaitlist(staffingRuntime(), actor, token);

  if (result === null || !result.ok) {
    return (
      <ListResultPage
        title={t('component.listConfirm.invalid')}
        tone="review"
        action={{ href: '/practitioners', label: t('component.listConfirm.backToWaitlist') }}
      >
        <p>{t('component.listConfirm.invalidBody')}</p>
      </ListResultPage>
    );
  }
  const already = result.value.alreadyConfirmed;
  return (
    <ListResultPage
      title={already ? t('component.listConfirm.already') : t('component.listConfirm.done')}
      tone="standing"
      action={{ href: '/briefs', label: t('component.mshell.cta.practitioners') }}
    >
      <p>{already ? t('component.listConfirm.alreadyBody') : t('component.listConfirm.doneBody')}</p>
    </ListResultPage>
  );
}
