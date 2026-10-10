import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { ConfirmSubscription } from '@pantheons/content';
import type { ActorContext } from '@pantheons/kernel';
import { t } from '@/i18n/messages';
import { runCommand } from '@/server/composition';
import { CORRELATION_HEADER, uuidV7 } from '@/server/correlation';
import { ListResultPage, one } from '../../_lib/lists';

/**
 * `/updates/confirm?s=<subscription id>&t=<token>` — the double opt-in link for 23's topic subscriptions (23 §3.8;
 * M-31 ownership, S-18 subprocessors, M-41 research, legal changes).
 *
 * `content.ConfirmSubscription` had no caller anywhere in `apps/`, so a topic subscription could never leave
 * `pending_confirmation`: the form worked, the row was written, and nothing could ever turn it on. This page is
 * the other end of the link.
 *
 * The token is the keyed hash of the subscription id and its topic (`subscriptionToken` in 23), so it is derived,
 * not stored, and the command compares it itself; the id is a UUID that identifies no person. The command is
 * idempotent (an active subscription answers success) and expires the pending row itself when the confirm window
 * has passed, so there is no half state to explain.
 *
 * It acts on GET on purpose: the click is the confirmation, exactly as for the M-19 waitlist.
 */
export const pageId = 'M-41';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('component.listConfirm.title') };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const subscriptionId = one(sp, 's');
  const token = one(sp, 't');
  const correlationId = (await headers()).get(CORRELATION_HEADER) ?? uuidV7();
  const actor: ActorContext = { kind: 'anonymous', userId: null, correlationId, locale: 'en', timeZone: 'UTC' };
  const result =
    subscriptionId === null || token === null ? null : await runCommand(ConfirmSubscription, actor, { subscriptionId, token });

  if (result === null || !result.ok) {
    return (
      <ListResultPage
        title={t('component.listConfirm.invalid')}
        tone="review"
        action={{ href: '/trust', label: t('component.listConfirm.backToUpdates') }}
      >
        <p>{t('component.listConfirm.invalidBody')}</p>
      </ListResultPage>
    );
  }
  return (
    <ListResultPage title={t('component.listConfirm.done')} tone="standing" action={{ href: '/trust', label: t('component.listConfirm.backToUpdates') }}>
      <p>{t('component.listConfirm.doneBody')}</p>
    </ListResultPage>
  );
}
