import { GetStandingStatus } from '@pantheons/contracts/standing';
import { defineQuery, fail, ok } from '@pantheons/kernel';
import { statusOf } from '../infra/case-repo';
import { staffCan } from '../infra/staff-repo';
import { uuidOf } from '../commands/shared';

/** `GetStandingStatus` (18 §5.2): own status for practitioners; any for staff with `account_reviews:read` and jobs. No row yet = good standing. */
export const getStandingStatus = defineQuery(GetStandingStatus, {
  authorize: (actor) => actor.kind === 'practitioner' || actor.kind === 'staff' || actor.kind === 'system',
  handler: async (ctx, input) => {
    const target = ctx.actor.kind === 'practitioner' ? (ctx.actor.practitionerId as string) : input.practitionerId ? uuidOf(input.practitionerId) : null;
    if (!target) return fail({ code: 'STANDING.INPUT_INVALID', category: 'validation', details: { field: 'practitionerId' } });
    if (ctx.actor.kind === 'practitioner' && input.practitionerId && uuidOf(input.practitionerId) !== target) return fail({ code: 'STANDING.FORBIDDEN', category: 'forbidden' });
    if (ctx.actor.kind === 'staff' && !(await staffCan(ctx.tx, 'account_reviews:read'))) return fail({ code: 'STANDING.FORBIDDEN', category: 'forbidden' });
    const s = await statusOf(ctx.tx, target);
    return ok({
      practitionerId: target, status: (s?.status ?? 'good_standing') as 'good_standing', accessMode: (s?.access_mode ?? 'full') as 'full', activeScopes: s?.active_scopes ?? [],
      openAccountReviewCount: s?.open_account_review_count ?? 0, openAppealCount: s?.open_appeal_count ?? 0, activeNoticeCount: s?.active_notice_count ?? 0,
      nextNoticeEndOn: s?.next_notice_end_on ?? null, mostUrgent: s?.most_urgent_type && s.most_urgent_id ? { type: s.most_urgent_type as 'appeal', id: s.most_urgent_id } : null,
      computedAt: s?.computed_at ?? null,
    });
  },
});
