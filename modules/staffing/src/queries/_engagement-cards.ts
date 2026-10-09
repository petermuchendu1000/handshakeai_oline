/** Engagement cards from the practitioner's own placements and their locked revisions (E-15, E-35). */
import type { DbTransaction } from '@pantheons/kernel';
import { sql } from '../infra/db';

export async function engagementCards(tx: DbTransaction, practitionerId: string) {
  const rows = await sql(tx)<{ id: string; offer_id: string; engagement_id: string; status: 'onboarding' | 'active' | 'ending' | 'ended'; locked_rate_minor: string; currency: string; rate_unit: 'hour' | 'brief' | 'item' | 'review' | 'module'; notice_days: number; start_on: string; planned_end_on: string | null; ended_on: string | null; title: string | null; sector: string | null; monitoring: string | null; done: number; total: number }[]>`
    select p.id, p.offer_id, p.engagement_id, p.status, p.locked_rate_minor::text, p.currency, p.rate_unit, p.notice_days, p.start_on::text, p.planned_end_on::text, p.ended_on::text,
           r.terms #>> '{engagement,title}' as title, r.terms #>> '{engagement,sectorLabel}' as sector, r.terms #>> '{monitoring,policy}' as monitoring,
           (select count(*)::int from staffing.placement_onboarding_steps s where s.placement_id = p.id and s.status in ('done','reused')) as done,
           (select count(*)::int from staffing.placement_onboarding_steps s where s.placement_id = p.id and s.status <> 'not_required') as total
      from staffing.placements p join staffing.offer_revisions r on r.id = p.accepted_revision_id
     where p.practitioner_id = ${practitionerId} order by p.start_on desc`;
  return rows.map((r) => ({
    placementId: r.id, offerId: r.offer_id, engagementId: r.engagement_id, title: r.title ?? '', sectorLabel: r.sector ?? '', status: r.status,
    lockedRate: { amountMinor: r.locked_rate_minor, currency: r.currency }, rateUnit: r.rate_unit, noticeDays: r.notice_days, startOn: r.start_on, plannedEndOn: r.planned_end_on,
    endedOn: r.ended_on, monitoringPolicy: r.monitoring ?? '', stepsDone: r.done, stepsTotal: r.total,
  }));
}
