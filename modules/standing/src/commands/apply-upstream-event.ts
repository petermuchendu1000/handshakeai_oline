/**
 * `standing.ApplyUpstreamEvent` (18 §4.8, §5.4): what Standing does with other modules' events, one case per
 * subscriber. Every case is idempotent by the source event id (`standing_events.source_event_id` is unique; remedy
 * transitions are compare-and-set), runs as the subscriber's system actor and recomputes the Standing projection.
 */
import { RenderPractitionerNotice } from '@pantheons/contracts/comms';
import { CommsGetMessageSnapshot } from './upstream-comms';
import { defineCommand, fail, isSystem, ok } from '@pantheons/kernel';
import { sqlOf, PgTransaction } from '@pantheons/db';
import { z } from 'zod';
import { createCaseKernel } from '../infra/case-kernel';
import {
  accountReviewsOf, adjustNotice, appeal, appendStandingEvent, recomputeStatus, remediesByTarget, restrictionsForEngagement, restrictionsOfReview,
  setAppealDueAt, setAppealHeld, setRemedyStatus,
} from '../infra/case-repo';
import { noticeRoute, reviewRoute, uuidOf } from './shared';
import { WithdrawAccountReview } from './withdraw-account-review';

const id = z.string().min(1);
const base = { sourceEventId: z.uuid(), practitionerId: id.nullable() };

export const upstreamEventInput = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('ending_notice_issued'), ...base, endingNoticeId: id, placementId: id, endOn: z.string(), facts: z.record(z.string(), z.unknown()).default({}) }),
  z.object({ kind: z.literal('ending_notice_amended'), ...base, endingNoticeId: id, placementId: id }),
  z.object({ kind: z.literal('placement_ended'), ...base, placementId: id, endingNoticeId: id.nullable(), endedOn: z.string() }),
  z.object({ kind: z.literal('challenge_decided'), ...base, challengeId: id, outcome: z.string(), drId: id.nullable() }),
  z.object({ kind: z.literal('pay_dispute_decided'), ...base, payDisputeId: id, outcome: z.string(), level: z.unknown(), drId: id.nullable() }),
  z.object({ kind: z.literal('hold_created'), ...base, holdId: id, basisType: z.string(), basisId: id, amountMinor: z.string().nullable(), currency: z.string().nullable(), drId: id.nullable() }),
  z.object({ kind: z.literal('hold_released'), ...base, holdId: id }),
  z.object({ kind: z.literal('remedy_confirmed'), ...base, remedyId: id.nullable(), eventType: z.enum(['application_decided', 'level_changed', 'promotion_decided', 'record_entry_superseded', 'late_compensation']), subjectId: id, outcome: z.string().nullable(), drId: id.nullable() }),
  z.object({ kind: z.literal('case_closed'), ...base, caseId: id, outcome: z.string(), drId: id }),
  z.object({ kind: z.literal('appeal_clock'), ...base, clockId: id, clockCode: z.string(), event: z.enum(['at_risk', 'breached']), dueAt: z.string(), subjectId: id.nullable() }),
  z.object({ kind: z.literal('message_sent'), ...base, messageId: id, drId: id }),
  z.object({ kind: z.literal('account_deleted'), ...base, closureId: id }),
]);
export type UpstreamEventInput = z.input<typeof upstreamEventInput>;

const LINK = { challenge: '/reviews/challenges', pay: '/pay/disputes', application: '/standing', level: '/record/levels' } as const;

export const ApplyUpstreamEvent = defineCommand({
  name: 'standing.ApplyUpstreamEvent',
  consequential: false,
  input: upstreamEventInput,
  output: z.object({ applied: z.boolean() }),
  authorize: (actor) => isSystem(actor) && (actor.job ?? '').startsWith('standing.on_'),
  handler: async (ctx, input) => {
    const prc = input.practitionerId ? uuidOf(input.practitionerId) : null;
    const src = input.sourceEventId;
    const history = (eventType: string, subjectType: string, subjectId: string, linkRoute: string, extra: { drId?: string | null; outcome?: string | null; facts?: Record<string, unknown>; engagementId?: string | null } = {}) =>
      prc
        ? ctx.asWriter('standing', async (w) => {
            await appendStandingEvent(w, { practitionerId: prc, eventType, subjectType, subjectId, drId: extra.drId ? uuidOf(extra.drId) : null, linkRoute, outcomeCode: extra.outcome ?? null, facts: extra.facts ?? {}, engagementId: extra.engagementId ?? null, sourceEventId: src });
            await recomputeStatus(w, prc, src);
          })
        : Promise.resolve();

    switch (input.kind) {
      case 'ending_notice_issued': {
        if (!prc) return ok({ applied: false });
        const notice = uuidOf(input.endingNoticeId) as string;
        await ctx.asWriter('standing', async (w) => {
          const inserted = await appendStandingEvent(w, { practitionerId: prc, eventType: 'ending_notice_issued', subjectType: 'ending_notice', subjectId: notice, drId: null, linkRoute: noticeRoute(input.endingNoticeId), facts: { end_on: input.endOn, ...input.facts }, engagementId: uuidOf(input.placementId), sourceEventId: src });
          if (inserted) await adjustNotice(w, prc, 1, input.endOn);
          await recomputeStatus(w, prc, src);
        });
        return ok({ applied: true });
      }
      case 'ending_notice_amended':
        await history('ending_notice_amended', 'ending_notice', uuidOf(input.endingNoticeId) as string, noticeRoute(input.endingNoticeId), { engagementId: uuidOf(input.placementId) });
        return ok({ applied: prc !== null });
      case 'placement_ended': {
        const placement = uuidOf(input.placementId) as string;
        if (prc) {
          await ctx.asWriter('standing', async (w) => {
            const inserted = await appendStandingEvent(w, { practitionerId: prc, eventType: 'engagement_ended', subjectType: 'placement', subjectId: placement, drId: null, linkRoute: input.endingNoticeId ? noticeRoute(input.endingNoticeId) : '/standing', facts: { ended_on: input.endedOn }, engagementId: placement, sourceEventId: src });
            if (inserted && input.endingNoticeId) await adjustNotice(w, prc, -1, null);
          });
        }
        // An engagement-scoped restriction on an engagement that ended is moot (system, favourable, RESTRICT/lift_moot).
        const restrictions = await restrictionsForEngagement(ctx.tx, placement);
        if (restrictions.length > 0) {
          const lifted = await ctx.asWriter('standing', async (w) => {
            const kernel = createCaseKernel({ tx: w, actor: ctx.actor, module: 'standing', parameters: { getParameter: ctx.getParameter }, now: () => ctx.now });
            for (const r of restrictions) {
              const key = (await sqlOf(w)<{ id: string }[]>`select app.uuid_v5('standing.lift_moot', ${`${src}:${r.id}`}) as id`)[0]?.id as string;
              const res = await kernel.liftRestriction({ restrictionId: r.id, liftReason: 'moot', reasonCode: r.reason_code, reasoning: 'The engagement this restriction covered has ended, so the restriction no longer applies.', commandExecutionId: key });
              if (!res.ok) return res;
            }
            return ok(undefined);
          });
          if (!lifted.ok) return lifted;
        }
        if (prc) await ctx.asWriter('standing', (w) => recomputeStatus(w, prc, src));
        return ok({ applied: true });
      }
      case 'challenge_decided':
        await history('challenge_decided', 'challenge', uuidOf(input.challengeId) as string, LINK.challenge, { drId: input.drId, outcome: input.outcome.slice(0, 40) });
        return ok({ applied: prc !== null });
      case 'pay_dispute_decided':
        await history('pay_dispute_decided', 'pay_dispute', uuidOf(input.payDisputeId) as string, LINK.pay, { drId: input.drId, outcome: input.outcome.slice(0, 40) });
        return ok({ applied: prc !== null });
      case 'hold_created': {
        await history('pay_held', 'hold', uuidOf(input.holdId) as string, LINK.pay, { drId: input.drId, facts: { amount_minor: input.amountMinor, currency: input.currency } });
        if (input.basisType === 'account_review') await ctx.asWriter('standing', (w) => setAppealHeld(w, uuidOf(input.basisId) as string, input.amountMinor, input.currency));
        return ok({ applied: true });
      }
      case 'hold_released': {
        const hold = uuidOf(input.holdId) as string;
        await history('pay_released', 'hold', hold, LINK.pay);
        for (const r of await remediesByTarget(ctx.tx, ['release_pay'], hold)) await ctx.asWriter('standing', (w) => setRemedyStatus(w, r.id, 'ordered', 'fulfilled', src));
        return ok({ applied: true });
      }
      case 'remedy_confirmed': {
        const eventType = input.eventType === 'record_entry_superseded' || input.eventType === 'late_compensation' ? null : input.eventType;
        if (eventType) await history(eventType, eventType === 'application_decided' ? 'application' : eventType === 'level_changed' ? 'level_assignment' : 'promotion_application', uuidOf(input.subjectId) as string, eventType === 'application_decided' ? LINK.application : LINK.level, { drId: input.drId, outcome: input.outcome?.slice(0, 40) ?? null });
        const remedyId = input.remedyId ? uuidOf(input.remedyId) : null;
        if (remedyId) await ctx.asWriter('standing', (w) => setRemedyStatus(w, remedyId, 'ordered', 'fulfilled', src));
        return ok({ applied: true });
      }
      case 'case_closed': {
        if (input.outcome !== 'cleared' || !prc) return ok({ applied: false });
        const caseId = uuidOf(input.caseId) as string;
        const open = (await accountReviewsOf(ctx.tx, prc)).filter((r) => r.origin_ref_id === caseId && ['open', 'in_review', 'responded'].includes(r.status));
        for (const r of open) {
          const key = (await sqlOf(ctx.tx)<{ id: string }[]>`select app.uuid_v5('standing.withdraw_on_case_closed', ${`${src}:${r.id}`}) as id`)[0]?.id as string;
          const withdrawn = await WithdrawAccountReview.handler(ctx, { accountReviewId: r.id, reasonCode: 'REVIEW/withdrawn_in_favour', reasoning: 'The trust and safety case behind this review closed in the practitioner\'s favour.', authorisedByDrId: input.drId, commandExecutionId: key });
          if (!withdrawn.ok) return withdrawn;
        }
        return ok({ applied: open.length > 0 });
      }
      case 'appeal_clock': {
        if (input.clockCode !== 'SLA-APPEAL') return ok({ applied: false });
        const appealId = input.subjectId ? uuidOf(input.subjectId) : null;
        await ctx.asWriter('standing', (w) => setAppealDueAt(w, uuidOf(input.clockId) as string, input.dueAt));
        if (input.event !== 'breached' || !appealId) return ok({ applied: true });
        const a = await appeal(ctx.tx, appealId);
        if (!a) return ok({ applied: false });
        await ctx.asWriter('standing', async (w) => {
          await appendStandingEvent(w, { practitionerId: a.practitioner_id, eventType: 'sla_missed', subjectType: 'appeal', subjectId: a.id, drId: null, linkRoute: a.account_review_id ? reviewRoute(a.account_review_id) : '/standing', facts: { due_at: input.dueAt }, sourceEventId: src });
        });
        // 35 R-106: at an SLA-APPEAL breach an interim restriction lifts unless a ts_lead renewed it once with a DR.
        const breachAction = await ctx.getParameter<unknown>('C4.interim_breach_action', ctx.now);
        const autoLift = breachAction.ok && breachAction.value.value === 'auto_lift_unless_renewed';
        if (autoLift && a.account_review_id) {
          const interim = (await restrictionsOfReview(ctx.tx, a.account_review_id)).filter((r) => r.status === 'active' && r.kind === 'interim');
          // RESTRICT/lift notifies the practitioner (S-28.5); render the breach-lift notice once for the snapshot.
          const rendered = interim.length > 0 ? await ctx.query(RenderPractitionerNotice, ctx.tx, {
            typeKey: 'standing.review_outcome', locale: ctx.actor.locale, timeZone: ctx.actor.timeZone,
            facts: { outcome: 'interim_lifted', decided_on: ctx.now.slice(0, 10), reasoning: 'The review was not decided by its due date, so the interim restriction lifts (C4 interim breach rule).' },
          }) : null;
          if (rendered && !rendered.ok) return fail({ code: 'STANDING.SNAPSHOT_UNAVAILABLE', category: 'dependency', details: { cause: rendered.error.code } });
          const liftSnapshot = rendered?.ok ? { templateVersionId: rendered.value.templateVersionId, channel: 'page' as const, text: rendered.value.textBody, sha256: rendered.value.bodySha256 } : undefined;
          const lifted = await ctx.asWriter('standing', async (w) => {
            const kernel = createCaseKernel({ tx: w, actor: ctx.actor, module: 'standing', parameters: { getParameter: ctx.getParameter }, now: () => ctx.now });
            for (const r of interim) {
              const key = (await sqlOf(w)<{ id: string }[]>`select app.uuid_v5('standing.breach_lift', ${`${src}:${r.id}`}) as id`)[0]?.id as string;
              const res = await kernel.liftRestriction({ restrictionId: r.id, liftReason: 'decision', reasonCode: r.reason_code, reasoning: 'The review was not decided by its due date, so the interim restriction lifts (C4 interim breach rule).', ...(liftSnapshot ? { snapshot: liftSnapshot } : {}), commandExecutionId: key });
              if (!res.ok) return res;
            }
            return ok(undefined);
          });
          if (!lifted.ok) return lifted;
        }
        await ctx.asWriter('standing', (w) => recomputeStatus(w, a.practitioner_id, src));
        return ok({ applied: true });
      }
      case 'message_sent': {
        const snapshot = await ctx.query(CommsGetMessageSnapshot, ctx.tx, { messageId: uuidOf(input.messageId) as string });
        if (!snapshot.ok || !snapshot.value?.textBody) return ok({ applied: false });
        const rows = await sqlOf(ctx.tx)<{ m: boolean | null }[]>`select standing.snapshot_matches(${uuidOf(input.drId)}, ${snapshot.value.textBody}) as m`;
        if (rows[0]?.m === false) {
          // P2 alert: never re-sent automatically; the in-app page stays canonical (AP8, S-24).
          await ctx.recordAudit({ action: 'view', objectType: 'decision_record', objectId: uuidOf(input.drId), result: 'denied', denialCode: 'STANDING.SNAPSHOT_MISMATCH', details: { message_id: input.messageId } });
        }
        return ok({ applied: true });
      }
      case 'account_deleted': {
        if (!prc || !(ctx.tx instanceof PgTransaction)) return ok({ applied: false });
        // Drafts go now; texts are erased by the retention executor when D-08 allows; DRs, citations and events stay
        // (pseudonymous). Legal holds are honoured by the executor (35 R-122, R-123).
        await ctx.tx.asRetention((r) => sqlOf(r)`delete from standing.appeal_drafts where practitioner_id = ${prc}`);
        return ok({ applied: true });
      }
    }
  },
});
