/**
 * work.ClaimDraftLease, work.OpenBrief, work.ExtendReservation (15 §4.1 step 6, §4.2 rule 1, §4.7; W-01–W-04, E-12,
 * S-09, S-10). The single-writer lease decides which tab may save answers and count time (I5, I16); opening the brief
 * starts its round's Work log session from that tab; "Keep holding" extends the reservation (WCAG 2.2.1).
 */
import { addSeconds, compareInstants, defineCommand, fail, ok, secondsBetween } from '@pantheons/kernel';
import { z } from 'zod';
import { WORK_ERRORS } from '../domain/errors';
import { isReservationLapsed } from '../domain/reservation';
import { WorkBriefOpened } from '../events';
import { claimLease, draftAnswers, ensureDraft, findBrief, findDraft, seedDraftFromAnswers, submissionAnswers, updateBrief } from '../infra/briefs';
import { findConfig } from '../infra/catalogue';
import { readNumbers } from '../infra/parameters';
import { hasFixedContinueReport } from '../infra/records';
import { insertSession, latestSessionOf, openSessionOf, setLeadTab } from '../infra/sessions';
import { endOtherCounting, failNotFound, failTransition, isPractitioner, persistEvent, practitionerIdOf, typed, workLogParams } from './_shared';
import { pluginByKey } from '../domain/brief-types/registry';

const LEASE_STATUSES = ['reserved', 'in_progress', 'rework_requested', 'set_aside'] as const;

export const ClaimDraftLease = defineCommand({
  name: 'work.ClaimDraftLease',
  input: z.object({ briefId: z.uuid(), tabId: z.uuid(), force: z.boolean().default(false) }),
  output: z.object({
    lease: z.literal('granted'),
    draftRev: z.number().int().nonnegative(),
    answersRevs: z.record(z.string(), z.number().int().nonnegative()),
    sessionId: z.uuid().nullable(),
  }),
  consequential: false,
  errors: [WORK_ERRORS.leaseHeldElsewhere.code, WORK_ERRORS.notFound.code, WORK_ERRORS.invalidTransition.code],
  authorize: isPractitioner,
  handler: async (ctx, input) => {
    const brief = await findBrief(ctx.tx, input.briefId);
    if (!brief || brief.practitionerId !== practitionerIdOf(ctx)) return failNotFound();
    if (!(LEASE_STATUSES as readonly string[]).includes(brief.status)) return fail({ ...WORK_ERRORS.briefNotOpen, details: { status: brief.status } });
    const p = await readNumbers(ctx, ['work.draft_lease_ttl_seconds']);
    if (!p.ok) return p;
    const params = await workLogParams(ctx);
    if (!params.ok) return params;
    return ctx.asWriter('work', async (w) => {
      const draft = (await findDraft(w, brief.id, true)) ?? (await ensureDraft(w, brief));
      const heldByOther = draft.leaseTabId !== null && draft.leaseTabId !== input.tabId;
      const seenRecently = draft.leaseSeenAt !== null && secondsBetween(draft.leaseSeenAt, ctx.now) <= p.value['work.draft_lease_ttl_seconds'];
      if (heldByOther && seenRecently && !input.force) {
        return fail({ ...WORK_ERRORS.leaseHeldElsewhere, details: { held_since: draft.leaseClaimedAt, last_seen_at: draft.leaseSeenAt } });
      }
      await claimLease(w, brief.id, input.tabId, ctx.now);
      // The Work log follows the lease (§4.4): the old tab's counting interval ends before the new tab may count.
      const session = await openSessionOf(w, 'brief', brief.id, true);
      if (session && session.leadTabId !== input.tabId) {
        if (session.countingSince !== null) {
          const ended = await persistEvent(w, ctx.now, params.value, session, { type: 'focus_lost', cause: 'lease_lost', source: 'server', tabId: session.leadTabId, clientMonoMs: null, endAt: ctx.now });
          if (!ended.ok) return ended;
        }
        await setLeadTab(w, session.id, input.tabId);
      }
      const answers = await draftAnswers(w, brief.id);
      return ok({
        lease: 'granted' as const,
        draftRev: draft.draftRev,
        answersRevs: Object.fromEntries(answers.map((a) => [a.questionKey, a.rev])),
        sessionId: session?.id ?? null,
      });
    });
  },
});

export const OpenBrief = defineCommand({
  name: 'work.OpenBrief',
  input: z.object({ briefId: z.uuid(), tabId: z.uuid(), clientMonoMs: z.number().int().nonnegative().nullable().default(null), clientEventId: z.uuid().optional() }),
  output: z.object({ briefId: z.uuid(), sessionId: z.uuid(), seq: z.number().int().positive(), reopened: z.boolean() }),
  consequential: false,
  errors: [WORK_ERRORS.reservationExpired.code, WORK_ERRORS.invalidTransition.code, WORK_ERRORS.leaseLost.code, WORK_ERRORS.notFound.code],
  authorize: isPractitioner,
  handler: async (ctx, input) => {
    const pid = practitionerIdOf(ctx);
    const brief = await findBrief(ctx.tx, input.briefId);
    if (!brief || brief.practitionerId !== pid) return failNotFound();
    const params = await workLogParams(ctx);
    if (!params.ok) return params;
    return ctx.asWriter('work', async (w) => {
      const locked = await findBrief(w, brief.id, true);
      if (!locked) return failNotFound();
      const draft = await findDraft(w, locked.id, true);
      if (!draft || draft.leaseTabId !== input.tabId) return fail(WORK_ERRORS.leaseLost);

      if (locked.status === 'in_progress') {
        const open = await openSessionOf(w, 'brief', locked.id);
        if (open) return ok({ briefId: locked.id, sessionId: open.id, seq: open.seq, reopened: false });
      } else if (locked.status === 'reserved') {
        if (isReservationLapsed(locked, ctx.now)) return fail(WORK_ERRORS.reservationExpired);
      } else if (locked.status === 'set_aside') {
        // Reopened only after the report was resolved "fixed, you can continue" (§3.3).
        const fixed = await hasFixedContinueReport(w, locked.id);
        if (!fixed) return failTransition(locked.status, 'in_progress');
      } else if (locked.status !== 'rework_requested') {
        return failTransition(locked.status, 'in_progress');
      }

      const isRework = locked.status === 'rework_requested';
      const reworkRound = isRework ? locked.reworkRound + 1 : locked.reworkRound;
      const previous = await latestSessionOf(w, 'brief', locked.id);
      const seq = (previous?.seq ?? 0) + 1;

      const moved = await updateBrief(w, locked.id, [locked.status], {
        status: 'in_progress',
        first_opened_at: locked.firstOpenedAt ?? ctx.now,
        rework_round: reworkRound,
        last_activity_at: ctx.now,
      });
      if (!moved) return failTransition(locked.status, 'in_progress');

      if (isRework && locked.currentSubmissionId) {
        // §4.6 step 7: rework is editable and autosaved, seeded from the latest submission.
        const answers = await submissionAnswers(w, locked.currentSubmissionId);
        const config = await findConfig(w, locked.briefConfigVersionId);
        const plugin = config ? pluginByKey(config.validatorKey) : null;
        if (answers) await seedDraftFromAnswers(w, draft.id, locked.id, answers, plugin?.major ?? 1, input.tabId, ctx.now);
      }

      await endOtherCounting(w, ctx.now, params.value, pid, null);
      const session = await insertSession(w, {
        labOrgId: locked.labOrgId,
        practitionerId: pid,
        subjectType: 'brief',
        subjectId: locked.id,
        reviewKind: null,
        seq,
        briefId: locked.id,
        engagementId: locked.engagementId,
        placementId: locked.placementId,
        protectedCategory: locked.protectedCategory,
        capSeconds: locked.capSeconds,
        estimateMinSeconds: locked.estimateMinSeconds,
        estimateMaxSeconds: locked.estimateMaxSeconds,
        leadTabId: input.tabId,
        openedAt: ctx.now,
        meterState: 'running',
      });
      const opened = await persistEvent(
        w,
        ctx.now,
        params.value,
        session,
        { type: 'opened', cause: null, source: 'client', tabId: input.tabId, clientMonoMs: input.clientMonoMs },
        { clientEventId: input.clientEventId ?? null },
      );
      if (!opened.ok) return opened;
      const emitted = await ctx.emit(
        WorkBriefOpened,
        { brief_id: typed.brief(locked.id), session_id: typed.session(session.id), rework_round: reworkRound },
        { aggregateId: locked.id, tenantId: locked.labOrgId, subjectPractitionerId: pid },
      );
      if (!emitted.ok) return emitted;
      return ok({ briefId: locked.id, sessionId: session.id, seq, reopened: true });
    });
  },
});

export const ExtendReservation = defineCommand({
  name: 'work.ExtendReservation',
  input: z.object({ briefId: z.uuid() }),
  output: z.object({ briefId: z.uuid(), reservedUntil: z.string() }),
  consequential: false,
  errors: [WORK_ERRORS.reservationExpired.code, WORK_ERRORS.notFound.code],
  authorize: isPractitioner,
  handler: async (ctx, input) => {
    const brief = await findBrief(ctx.tx, input.briefId);
    if (!brief || brief.practitionerId !== practitionerIdOf(ctx)) return failNotFound();
    if (brief.status !== 'reserved' && brief.status !== 'in_progress') return fail({ ...WORK_ERRORS.reservationExpired, details: { status: brief.status } });
    if (brief.reservationFrozenAt !== null) return ok({ briefId: brief.id, reservedUntil: brief.reservedUntil });
    const p = await readNumbers(ctx, ['work.reservation_extend_minutes']);
    if (!p.ok) return p;
    const until = addSeconds(ctx.now, p.value['work.reservation_extend_minutes'] * 60);
    // No limit on extensions while the practitioner is present (§4.7); an extension never shortens the hold.
    const next = compareInstants(until, brief.reservedUntil) > 0 ? until : brief.reservedUntil;
    return ctx.asWriter('work', async (w) => {
      const moved = await updateBrief(w, brief.id, ['reserved', 'in_progress'], { reserved_until: next });
      if (!moved) return fail(WORK_ERRORS.reservationExpired);
      return ok({ briefId: brief.id, reservedUntil: next });
    });
  },
});
