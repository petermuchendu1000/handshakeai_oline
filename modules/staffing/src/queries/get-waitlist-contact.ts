/**
 * staffing.GetWaitlistContact (14 §5.2; 22 system). The address at send time and the one-click links. The confirm
 * and unsubscribe tokens are keyed MACs of the subscription id (the pepper never leaves the server runtime), so a
 * token lives only in the email and the database keeps its hash (§2.2 `confirm_token_sha256`).
 */
import { defineQuery, fail, ok } from '@pantheons/kernel';
import { GetWaitlistContact } from '@pantheons/contracts/staffing';
import { isSystemActor } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import type { WaitlistTokens } from '../flows/ports';
import { sql } from '../infra/db';
import { contactFor } from '../infra/waitlist-repo';

export function makeGetWaitlistContact(tokens: () => WaitlistTokens) {
  return defineQuery(GetWaitlistContact, {
    authorize: isSystemActor,
    handler: async (ctx, input) => {
      const c = await contactFor(ctx.tx, input.subscriptionId);
      if (!c) return fail(STAFFING_ERRORS.notFound);
      const slug = c.panelId ? ((await sql(ctx.tx)<{ slug: string }[]>`select slug from staffing.panels where id = ${c.panelId}`)[0]?.slug ?? null) : null;
      const t = tokens();
      return ok({
        status: c.status,
        email: c.status === 'unsubscribed' || c.status === 'suppressed' ? null : c.email,
        confirmPath: c.status === 'pending_confirmation' ? `/waitlist/confirm?token=${encodeURIComponent(await t.confirmToken(input.subscriptionId))}` : null,
        unsubscribePath: `/waitlist/unsubscribe?token=${encodeURIComponent(await t.unsubscribeToken(input.subscriptionId))}`,
        panelSlug: slug,
      });
    },
  });
}
