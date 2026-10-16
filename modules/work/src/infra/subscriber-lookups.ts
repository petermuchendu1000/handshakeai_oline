/**
 * Lookups event handlers need before they choose a command (15 §5.4 "VoidBrief (qualification briefs)").
 */
import { sqlOf } from '@pantheons/db';
import type { DbTransaction, QueryCaller } from '@pantheons/kernel';
import { eligibilityByEngagements } from './eligibility';
import { ceilingEligible } from './upstream';

/**
 * Open qualification briefs of an attempt or a practitioner (`vetting.qualification_attempt.expired`, `.withdrawn`,
 * `vetting.application.withdrawn`). Work holds no attempt → qualification mapping, so `vetting.qualification.retired`
 * resolves to no briefs here; 12 expires or withdraws the affected attempts, which arrive as their own events.
 */
export async function briefIdsOfQualificationTarget(tx: DbTransaction, t: { attemptId?: string | null; practitionerId?: string | null; qualificationId?: string | null }): Promise<string[]> {
  if (!t.attemptId && !t.practitionerId) return [];
  const rows = await sqlOf(tx)<{ id: string }[]>`
    select id from work.briefs
     where purpose = 'qualification' and status in ('reserved','in_progress','set_aside','submitted','in_review')
       and (${t.attemptId ?? null}::uuid is null or qualification_attempt_id = ${t.attemptId ?? null})
       and (${t.practitionerId ?? null}::uuid is null or practitioner_id = ${t.practitionerId ?? null})`;
  return rows.map((r) => r.id);
}

/** One item of a ceiling sample and the raters 15 issues `ceiling_rater` briefs to for it. */
export interface CeilingAssignment {
  readonly itemId: string;
  readonly practitionerIds: readonly string[];
}

/**
 * Who rates each item of a ceiling sample (`quality.ceiling_sample.requested` → `IssueCeilingBriefs`, `35` R-047).
 *
 * **Why 15 chooses.** 16 §5.3 declares the payload as `run_id, project_id, standard_version_id, item_ids,
 * raters_per_item, field_id` and names no practitioners: 16 tells 15 the field and how many raters each item
 * needs, and 16 §5.2 publishes `GetCeilingEligibility` ("whether a Referee may take a ceiling brief for an item")
 * with the caller named as "15 (ceiling brief reservation)". So the division is 15 proposes, 16 decides. The
 * subscriber used to gate on a `practitioner_ids` key no producer has ever sent, which is why
 * `work.IssueCeilingBriefs` had never run and no expert ceiling had ever been measured.
 *
 * **The population 15 proposes from** is its own: the practitioners with an active placement and a locked rate on
 * the item's engagement (`work.work_eligibility`), which is exactly what `IssueCeilingBriefs` requires before it
 * will issue a brief, so nobody is offered an item the command would then refuse. Every *quality* condition of
 * 16 §4.9.1 step 2 — an active Referee qualification in the field, not having authored, reviewed or adjudicated
 * the item, and the per-rater share cap — is 16's answer, asked per (practitioner, item) and failing closed.
 *
 * **Two orderings, neither of them a policy.** Raters already holding a `ceiling_rater` brief for an item keep it
 * and fill the item's quota first, so a redelivered event re-selects the same people instead of paying a second
 * set (the delivery guarantee is at-least-once, and `uq_briefs__item_practitioner` only stops the *same* pairing
 * twice). Beyond them, candidates are taken fewest-items-first within this sample, ties broken by id: that is
 * the mechanical way to spread one sample over as many raters as it has, which is what 16 §4.9.1 step 2's
 * "at least 5 distinct raters across the set, and no rater on more than `quality.ceiling_max_rater_share_bps` of
 * items" asks for. (16's own cap test counts submitted `rating_observations`, which are all zero at issue time,
 * so it cannot bind here — reported to 16; see the subscriber's note.)
 *
 * Items with no eligible rater are returned as nothing rather than as an empty rater list: the caller turns an
 * entirely empty answer into `WORK.NOT_ELIGIBLE` so the hand-off fails loudly instead of silently again.
 */
export async function ceilingRaterAssignments(
  query: QueryCaller,
  tx: DbTransaction,
  s: { readonly itemIds: readonly string[]; readonly fieldId: string; readonly ratersPerItem: number },
): Promise<CeilingAssignment[]> {
  if (s.itemIds.length === 0 || !Number.isInteger(s.ratersPerItem) || s.ratersPerItem < 1) return [];
  const sql = sqlOf(tx);
  const items = await sql<{ id: string; engagement_id: string }[]>`
    select id, engagement_id from work.items
     where id = any(${s.itemIds as string[]}) and engagement_id is not null and status in ('queued','in_work','authored','finalised')
     order by id`;
  if (items.length === 0) return [];
  const briefs = await sql<{ item_id: string; practitioner_id: string; is_ceiling: boolean }[]>`
    select item_id, practitioner_id, (role = 'ceiling_rater' and purpose = 'ceiling') as is_ceiling
      from work.briefs where item_id = any(${items.map((i) => i.id)})`;
  // Candidates per engagement: the facts IssueCeilingBriefs itself insists on (active placement, locked rate).
  const placed = new Map<string, string[]>();
  for (const e of await eligibilityByEngagements(tx, [...new Set(items.map((i) => i.engagement_id))])) {
    if (e.placementStatus !== 'active' || e.lockedRateMinor === null || e.rateUnit === null || e.currency === null) continue;
    placed.set(e.engagementId, [...(placed.get(e.engagementId) ?? []), e.practitionerId]);
  }
  const load = new Map<string, number>();
  const bump = (pid: string): void => void load.set(pid, (load.get(pid) ?? 0) + 1);
  const out: CeilingAssignment[] = [];
  for (const item of items) {
    const onItem = briefs.filter((b) => b.item_id === item.id);
    const chosen = onItem.filter((b) => b.is_ceiling).map((b) => b.practitioner_id).sort().slice(0, s.ratersPerItem);
    for (const pid of chosen) bump(pid);
    const blocked = new Set(onItem.filter((b) => !b.is_ceiling).map((b) => b.practitioner_id));
    const candidates = (placed.get(item.engagement_id) ?? [])
      .filter((p) => !blocked.has(p) && !chosen.includes(p))
      .sort((a, b) => (load.get(a) ?? 0) - (load.get(b) ?? 0) || (a < b ? -1 : a > b ? 1 : 0));
    for (const pid of candidates) {
      if (chosen.length >= s.ratersPerItem) break;
      if (!(await ceilingEligible(query, tx, { practitionerId: pid, itemId: item.id, fieldId: s.fieldId }))) continue;
      chosen.push(pid);
      bump(pid);
    }
    if (chosen.length > 0) out.push({ itemId: item.id, practitionerIds: chosen });
  }
  return out;
}
