/**
 * Reader-facing records (23 §3.8, §5.1): article feedback ("Was this helpful?") and the double-opt-in topic
 * subscriptions behind M-41, S-18, M-31 and L-26, plus `AcceptContribution` (D-37, 35 R-111) and the gate and
 * review jobs.
 *
 * The subscription token is the keyed hash of the subscription id and the topic (no secret in a URL that lives in
 * an inbox longer than it should); `content.subscription_confirm_days` bounds it.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { ContentContributionAccepted, ContentCopyGateChanged, ContentSubscriptionPending, SUBSCRIPTION_TOPICS } from '@pantheons/contracts/content';
import { GetCommitmentStatus } from '@pantheons/contracts/ops';
import { z } from 'zod';
import { isActiveAt } from '../domain/consents';
import { findConsent, listOverdueWithdrawals } from '../infra/consents-repo';
import { findDocumentById, findVersionById, insertArticleFeedback, listOverdueReviews } from '../infra/documents-repo';
import { cacheClaimability, cacheTagsForGates, findGateByKey, listGates } from '../infra/gates-repo';
import {
  confirmSubscription, findSubscription, findSubscriptionByTopicAndHash, unsubscribe, upsertSubscription,
} from '../infra/subscriptions-repo';
import { contentPorts, revalidate, sha256Hex } from '../infra/runtime';
import { CONTENT_ERRORS, fail, isAnySystem, isStaffWith, param, typed } from './_support';

const sha256 = z.string().regex(/^[0-9a-f]{64}$/);

export const RecordArticleFeedback = defineCommand({
  name: 'content.RecordArticleFeedback',
  input: z.object({
    documentVersionId: z.uuid(),
    isHelpful: z.boolean(),
    comment: z.string().trim().max(500).nullable().default(null),
    surface: z.enum(['public', 'in_app']),
    sessionHash: sha256,
    botCheckPassed: z.boolean().default(true),
  }),
  output: z.object({ feedbackId: z.uuid(), created: z.boolean() }),
  consequential: false,
  errors: ['CONTENT.BOT_CHECK_FAILED', 'CONTENT.NOT_FOUND'],
  authorize: () => true,
  handler: async (ctx, input) => {
    if (input.surface === 'public' && !input.botCheckPassed) return fail(CONTENT_ERRORS.botCheckFailed);
    const version = await findVersionById(ctx.tx, input.documentVersionId);
    if (!version || version.status === 'withdrawn') return fail(CONTENT_ERRORS.notFound);
    return ctx.asWriter('content', async (w) => {
      // One vote per session per version (unique index); a second vote is the first one.
      const feedback = await insertArticleFeedback(w, {
        documentVersionId: version.id, surface: input.surface, isHelpful: input.isHelpful,
        comment: input.comment, userId: ctx.actor.userId, sessionHash: input.sessionHash,
      });
      return ok({ feedbackId: feedback.id, created: feedback.created });
    });
  },
});

/**
 * `content.Subscribe` (23 §3.8). The command reports truthfully whether the address was already subscribed,
 * because that is a server-side fact its callers need; the PUBLIC surfaces collapse the two into one answer, so
 * the page cannot be used to find out who is on a list (the same rule M-19's waitlist follows).
 */
export const Subscribe = defineCommand({
  name: 'content.Subscribe',
  input: z.object({
    topic: z.enum(SUBSCRIPTION_TOPICS),
    email: z.string().trim().max(320).nullable().default(null),
    emailSha256: sha256,
    labOrgId: z.uuid().nullable().default(null),
    botCheckPassed: z.boolean().default(false),
  }),
  output: z.object({ subscriptionId: z.uuid(), status: z.enum(['pending_confirmation', 'active']), created: z.boolean() }),
  consequential: false,
  errors: ['CONTENT.BOT_CHECK_FAILED', 'CONTENT.VALIDATION_FAILED'],
  authorize: () => true,
  handler: async (ctx, input) => {
    // Anonymous subscribers pass Turnstile (§3.8); a signed-in person is already known.
    if (ctx.actor.userId === null && !input.botCheckPassed) return fail(CONTENT_ERRORS.botCheckFailed);
    if (ctx.actor.userId === null && input.email === null) return fail({ ...CONTENT_ERRORS.validation, details: { reason: 'email_required' } });
    return ctx.asWriter('content', async (w) => {
      // Both paths run exactly the same statements in the same order, so an address that is already subscribed
      // cannot be told apart from a new one by timing either (the public surfaces already give one answer for
      // both; see `_actions.ts`). The upsert is `on conflict do nothing`, so an existing row is left untouched.
      // The lookup runs as the writer: an anonymous subscriber may not read the table (§6.2 owner-only select).
      const existing = await findSubscriptionByTopicAndHash(w, input.topic, input.emailSha256);
      const sub = await upsertSubscription(w, {
        topic: input.topic, userId: ctx.actor.userId, labOrgId: input.labOrgId, email: input.email,
        emailSha256: input.emailSha256,
      });
      const wasAlreadyActive = existing?.status === 'active';
      await ctx.recordAudit({
        action: 'create', objectType: 'update_subscription', objectId: sub.id,
        actorKind: ctx.actor.kind, actorUserId: ctx.actor.userId,
        details: { topic: input.topic, already_subscribed: wasAlreadyActive },
      });
      // 22 triggers the one confirmation email off this event. It is emitted on BOTH paths, so the outbox does not
      // reveal which submissions were new either; an address that is already confirmed is filtered out at send time
      // by `GetSubscriptionContact`, which answers `stillRelevant: false` rather than sending a second email.
      // Pseudonymous (00 §9.1): the payload carries the subscription and the topic, never the address — 22 reads
      // the address from the facts query inside its send step.
      const emitted = await ctx.emit(
        ContentSubscriptionPending,
        { subscription_id: typed.subscription(sub.id), topic: input.topic },
        { aggregateId: sub.id },
      );
      if (!emitted.ok) return emitted;
      return ok({
        subscriptionId: sub.id,
        status: wasAlreadyActive ? ('active' as const) : ('pending_confirmation' as const),
        created: sub.created,
      });
    });
  },
});

/** The confirmation token: the keyed hash of the subscription id and topic (never a bearer secret in the row). */
export async function subscriptionToken(subscriptionId: string, topic: string): Promise<string> {
  const hasher = contentPorts().hasher;
  const material = `content.subscription:${subscriptionId}:${topic}`;
  return hasher === null ? sha256Hex(material) : hasher.hash('text', material);
}

export const ConfirmSubscription = defineCommand({
  name: 'content.ConfirmSubscription',
  input: z.object({ subscriptionId: z.uuid(), token: z.string().min(16).max(200) }),
  output: z.object({ subscriptionId: z.uuid(), topic: z.enum(SUBSCRIPTION_TOPICS) }),
  consequential: false,
  errors: ['CONTENT.TOKEN_INVALID', 'CONTENT.NOT_FOUND', 'CONTENT.CONFLICT'],
  authorize: () => true,
  handler: async (ctx, input) => {
    const sub = await ctx.asWriter('content', (w) => findSubscription(w, input.subscriptionId));
    if (!sub) return fail(CONTENT_ERRORS.notFound);
    if (sub.status === 'active') return ok({ subscriptionId: sub.id, topic: sub.topic });
    if (sub.status !== 'pending_confirmation') return fail(CONTENT_ERRORS.conflict);
    const days = await param(ctx, 'content.subscription_confirm_days');
    if (!days.ok) return days;
    const expiresAt = new Date(new Date(sub.createdAt).getTime() + days.value * 86_400_000).toISOString();
    if (ctx.now > expiresAt) {
      // An expired token unsubscribes the pending row rather than leaving it in limbo (§3.8).
      return ctx.asWriter('content', async (w) => {
        await unsubscribe(w, sub.id);
        return fail({ ...CONTENT_ERRORS.tokenInvalid, details: { reason: 'expired' } });
      });
    }
    const expected = await subscriptionToken(sub.id, sub.topic);
    if (input.token !== expected) return fail(CONTENT_ERRORS.tokenInvalid);
    return ctx.asWriter('content', async (w) => {
      if (!(await confirmSubscription(w, sub.id))) return fail(CONTENT_ERRORS.conflict);
      await ctx.recordAudit({ action: 'edit', objectType: 'update_subscription', objectId: sub.id, details: { status: 'active', topic: sub.topic } });
      return ok({ subscriptionId: sub.id, topic: sub.topic });
    });
  },
});

export const Unsubscribe = defineCommand({
  name: 'content.Unsubscribe',
  input: z.object({ subscriptionId: z.uuid(), token: z.string().min(16).max(200).nullable().default(null) }),
  output: z.object({ subscriptionId: z.uuid() }),
  consequential: false,
  errors: ['CONTENT.TOKEN_INVALID', 'CONTENT.NOT_FOUND'],
  authorize: () => true,
  handler: async (ctx, input) => {
    const sub = await ctx.asWriter('content', (w) => findSubscription(w, input.subscriptionId));
    if (!sub) return fail(CONTENT_ERRORS.notFound);
    // The owner needs no token; anyone else needs the one from the email footer.
    const isOwner = sub.userId !== null && sub.userId === ctx.actor.userId;
    if (!isOwner) {
      if (input.token === null) return fail(CONTENT_ERRORS.tokenInvalid);
      const expected = await subscriptionToken(sub.id, sub.topic);
      if (input.token !== expected) return fail(CONTENT_ERRORS.tokenInvalid);
    }
    return ctx.asWriter('content', async (w) => {
      await unsubscribe(w, sub.id);
      await ctx.recordAudit({ action: 'edit', objectType: 'update_subscription', objectId: sub.id, details: { status: 'unsubscribed', topic: sub.topic } });
      return ok({ subscriptionId: sub.id });
    });
  },
});

export const AcceptContribution = defineCommand({
  name: 'content.AcceptContribution',
  input: z.object({
    documentId: z.uuid(),
    practitionerId: z.uuid(),
    consentId: z.uuid(),
    contributionKind: z.enum(['story_interview', 'guide', 'press_interview']),
  }),
  output: z.object({ documentId: z.uuid(), practitionerId: z.uuid() }),
  consequential: false,
  errors: ['CONTENT.CONSENT_INACTIVE', 'CONTENT.NOT_FOUND', 'CONTENT.VALIDATION_FAILED'],
  authorize: (actor) => isStaffWith(actor, ['comms_editor']),
  handler: async (ctx, input) => {
    const document = await findDocumentById(ctx.tx, input.documentId);
    if (!document) return fail(CONTENT_ERRORS.notFound);
    const consent = await findConsent(ctx.tx, input.consentId);
    if (!consent) return fail(CONTENT_ERRORS.notFound);
    const today = ctx.now.slice(0, 10);
    if (!isActiveAt({ status: consent.status, expiresOn: consent.expiresOn }, today)) return fail(CONTENT_ERRORS.consentInactive);
    // D-37: the pay line exists only for a consent recorded as a paid contribution.
    if (!consent.isPaidContribution) return fail({ ...CONTENT_ERRORS.validation, details: { reason: 'consent_not_paid_contribution' } });
    if (consent.practitionerId !== input.practitionerId) return fail({ ...CONTENT_ERRORS.validation, details: { reason: 'consent_subject_mismatch' } });
    return ctx.asWriter('content', async (w) => {
      void w;
      await ctx.recordAudit({ action: 'create', objectType: 'contribution', objectId: document.id, details: { contribution_kind: input.contributionKind, consent_id: input.consentId } });
      // 17 accrues the fixed `contribution` unit from this event (35 R-111).
      const emitted = await ctx.emit(
        ContentContributionAccepted,
        { document_id: typed.document(document.id), contribution_kind: input.contributionKind, consent_id: typed.consent(consent.id) },
        { aggregateId: document.id, subjectPractitionerId: input.practitionerId },
      );
      if (!emitted.ok) return emitted;
      return ok({ documentId: document.id, practitionerId: input.practitionerId });
    });
  },
});

/**
 * The gate cache (§4.2): 25's `ops.commitment.claimability_changed` handler and the nightly reconcile both run
 * this. Only `claimed` switches a gate to live (35 R-116); every other status, and an unreadable one, is pre-live.
 */
export const CacheCommitmentClaimability = defineCommand({
  name: 'content.CacheCommitmentClaimability',
  input: z.object({
    commitmentId: z.string().regex(/^C([1-9]|1[0-9]|2[0-2])$/),
    claimability: z.enum(['not_claimable', 'claimable', 'claimed', 'revoked', 'unknown']),
    asOf: z.iso.datetime({ offset: true }).nullable().default(null),
  }),
  output: z.object({ changedGateKeys: z.array(z.string()), gateCount: z.number().int().nonnegative() }),
  consequential: false,
  errors: [],
  authorize: (actor) => isAnySystem(actor) || isStaffWith(actor, ['content_designer']),
  handler: async (ctx, input) => {
    const asOf = input.asOf ?? ctx.now;
    return ctx.asWriter('content', async (w) => {
      const moved = await cacheClaimability(w, input.commitmentId, input.claimability, asOf);
      const changed = moved.filter((g) => g.variant !== g.previousVariant);
      for (const gate of changed) {
        const row = await findGateByKey(w, gate.key);
        if (row === null) continue;
        const emitted = await ctx.emit(
          ContentCopyGateChanged,
          { gate_key: gate.key, commitment_id: input.commitmentId, variant: gate.variant },
          { aggregateId: row.id },
        );
        if (!emitted.ok) return emitted;
      }
      if (changed.length > 0) {
        await ctx.recordAudit({ action: 'config_change', objectType: 'copy_gate', objectId: null, details: { commitment_id: input.commitmentId, claimability: input.claimability, changed: changed.length } });
      }
      await revalidate(await cacheTagsForGates(w, changed.map((g) => g.key)));
      return ok({ changedGateKeys: changed.map((g) => g.key), gateCount: moved.length });
    });
  },
});

/** `content.reconcile_gates` (§7, nightly): compares every gate with 25 and repairs drift. */
export const ReconcileGates = defineCommand({
  name: 'content.ReconcileGates',
  input: z.object({}),
  output: z.object({ checked: z.number().int().nonnegative(), repaired: z.array(z.string()) }),
  consequential: false,
  errors: [],
  authorize: (actor) => actor.kind === 'system' && actor.job === 'content.reconcile_gates',
  handler: async (ctx) => {
    const gates = await listGates(ctx.tx);
    const statuses = await ctx.query(GetCommitmentStatus, ctx.tx, {});
    const byCode = new Map(statuses.ok ? statuses.value.map((s) => [s.code as string, s]) : []);
    const repaired: string[] = [];
    const commitments = [...new Set(gates.map((g) => g.commitmentId))];
    for (const commitmentId of commitments) {
      const live = byCode.get(commitmentId);
      // Unreadable status → `unknown`, which renders pre-live (AP11).
      const claimability = live?.claimability ?? 'unknown';
      const drifted = gates.filter((g) => g.commitmentId === commitmentId && g.cachedClaimability !== claimability);
      if (drifted.length === 0) continue;
      const applied = await ctx.asWriter('content', async (w) => {
        const moved = await cacheClaimability(w, commitmentId, claimability, live?.asOf ?? ctx.now);
        const changed = moved.filter((g) => g.variant !== g.previousVariant);
        for (const gate of changed) {
          const row = await findGateByKey(w, gate.key);
          if (row === null) continue;
          const emitted = await ctx.emit(
            ContentCopyGateChanged,
            { gate_key: gate.key, commitment_id: commitmentId, variant: gate.variant },
            { aggregateId: row.id },
          );
          if (!emitted.ok) return emitted;
        }
        await revalidate(await cacheTagsForGates(w, changed.map((g) => g.key)));
        return ok(drifted.map((g) => g.key));
      });
      if (!applied.ok) return applied;
      repaired.push(...applied.value);
    }
    if (repaired.length > 0) {
      await ctx.recordAudit({ action: 'config_change', objectType: 'copy_gate', objectId: null, details: { repaired: repaired.length } });
    }
    return ok({ checked: gates.length, repaired });
  },
});

/** `content.review_due` (§7, Monday 07:00 UTC): owner tasks for overdue `review_by_on` and the A-01 tile count. */
export const RaiseReviewDueTasks = defineCommand({
  name: 'content.RaiseReviewDueTasks',
  input: z.object({ batchSize: z.number().int().min(1).max(500).default(200) }),
  output: z.object({ overdue: z.number().int().nonnegative() }),
  consequential: false,
  errors: [],
  authorize: (actor) => actor.kind === 'system' && actor.job === 'content.review_due',
  handler: async (ctx, input) => {
    const overdue = await listOverdueReviews(ctx.tx, ctx.now.slice(0, 10), input.batchSize);
    for (const item of overdue) {
      await ctx.recordAudit({ action: 'view', objectType: 'document', objectId: item.documentId, details: { review_overdue_days: item.daysOverdue, owner_staff_id: item.ownerStaffId } });
    }
    return ok({ overdue: overdue.length });
  },
});

/** `content.withdrawal_watch` (§7, hourly): a revoked consent past its window without completion is a P2 alert. */
export const WatchConsentWithdrawals = defineCommand({
  name: 'content.WatchConsentWithdrawals',
  input: z.object({ batchSize: z.number().int().min(1).max(500).default(100) }),
  output: z.object({ overdue: z.number().int().nonnegative() }),
  consequential: false,
  errors: [],
  authorize: (actor) => actor.kind === 'system' && actor.job === 'content.withdrawal_watch',
  handler: async (ctx, input) => {
    const overdue = await listOverdueWithdrawals(ctx.tx, ctx.now, input.batchSize);
    for (const consent of overdue) {
      await ctx.recordAudit({ action: 'view', objectType: 'consent', objectId: consent.id, details: { withdrawal_overdue: true, withdrawal_due_at: consent.withdrawalDueAt } });
    }
    return ok({ overdue: overdue.length });
  },
});
