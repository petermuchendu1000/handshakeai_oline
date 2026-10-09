/**
 * staffing.GetPractitionerHome (14 §5.2; E-15): Action needed (offers to answer, documents to sign, onboarding
 * steps, notices to read) and active engagements with their locked terms. Own rows only (RLS).
 */
import { defineQuery, ok } from '@pantheons/kernel';
import { GetPractitionerHome } from '@pantheons/contracts/staffing';
import { isPractitioner } from '../domain/authz';
import { sql } from '../infra/db';
import { engagementCards } from './_engagement-cards';

export const getPractitionerHome = defineQuery(GetPractitionerHome, {
  authorize: isPractitioner,
  handler: async (ctx) => {
    const me = ctx.actor.practitionerId as string;
    const s = sql(ctx.tx);
    const offers = await s<{ id: string; ref: string; status: string; expires_at: Date | null; title: string | null }[]>`
      select o.id, o.ref, o.status, o.expires_at, r.terms #>> '{engagement,title}' as title from staffing.offers o
        join staffing.offer_revisions r on r.offer_id = o.id and r.revision_no = o.current_revision_no
       where o.practitioner_id = ${me} and o.status in ('sent','accepted')
         and not exists (select 1 from staffing.placements p where p.offer_id = o.id) order by o.expires_at`;
    const notices = await s<{ id: string; ref: string; end_on: string }[]>`select id, ref, end_on::text from staffing.ending_notices where practitioner_id = ${me} and status = 'issued' and acknowledged_at is null`;
    const cards = await engagementCards(ctx.tx, me);
    const actionNeeded = [
      ...offers.map((o) => ({ kind: (o.status === 'sent' ? 'offer' : 'signature') as 'offer' | 'signature', id: o.id, ref: o.ref, title: o.title ?? '', dueAt: o.expires_at?.toISOString() ?? null })),
      ...cards.filter((c) => c.status === 'onboarding' && c.stepsDone < c.stepsTotal).map((c) => ({ kind: 'onboarding' as const, id: c.placementId, ref: null, title: c.title, dueAt: null })),
      ...notices.map((n) => ({ kind: 'notice' as const, id: n.id, ref: n.ref, title: n.ref, dueAt: null })),
    ];
    return ok({ actionNeeded, engagements: cards.filter((c) => c.status !== 'ended'), openOffers: offers.filter((o) => o.status === 'sent').length, asOf: ctx.now });
  },
});
