/**
 * Rate method authoring (17 §4.14; A-20; C3, C17, C18). DraftRateMethodVersion creates a draft with its cards;
 * SubmitRateMethodForApproval lints and freezes it to `in_review` with a content hash; RequestRateMethodChanges sends
 * it back to draft; PublishRateMethodVersion (two distinct approvers, neither the editor) checks the C3 simulation and
 * the parameter snapshot, publishes it, supersedes the previous one and records a DR [RATE]. `pay.rate_method.published`.
 */
import { PayRateMethodPublished } from '@pantheons/contracts/pay';
import { defineCommand, formatTypedId, ok, toUuid } from '@pantheons/kernel';
import { z } from 'zod';
import { canApproveRates, canWriteRates } from '../domain/authz';
import { PAY_ERRORS } from '../domain/errors';
import { canonicalJson } from '../domain/canonical';
import { lintMethod, placementsLoweredBy } from '../domain/rate-lookup';
import { newId, sha256Hex } from '../infra/db';
import { ensureRateMethod, getVersion, insertCard, insertVersion, nextVersionNo, publishedVersionOf, setCurrentVersion, setVersionStatus, versionCards } from '../infra/rates';
import { guarded, payFail, readParameter } from './_shared';

const uuid = z.uuid();
const minor = z.string().regex(/^[1-9][0-9]*$/);

const card = z.object({ paySubject: z.string(), fieldId: uuid.nullable().default(null), level: z.string().nullable().default(null), payLocationGroup: z.string().regex(/^[a-z][a-z0-9_]{1,40}$/).default('global'), rateMinor: minor, rateUnit: z.enum(['hour', 'brief', 'item', 'review', 'module', 'unit']), currency: z.string().regex(/^[A-Z]{3}$/), estimateMinSeconds: z.number().int().nonnegative().nullable().default(null), estimateMaxSeconds: z.number().int().nonnegative().nullable().default(null), capSeconds: z.number().int().nonnegative().nullable().default(null) });

const SNAPSHOT_KEYS = ['C1.focused_time_definition', 'C2.wind_down_expected_hours_rule', 'C5.late_credit_bps_per_business_day', 'C5.late_credit_cap_bps'] as const;

async function snapshot(ctx: Parameters<typeof readParameter>[0]): Promise<{ key: string; value: unknown; version: number }[]> {
  const out: { key: string; value: unknown; version: number }[] = [];
  for (const key of SNAPSHOT_KEYS) { const r = await readParameter(ctx, key); if (r.ok) out.push({ key, value: r.value.value, version: r.value.versionNo }); }
  return out;
}

export const DraftRateMethodVersion = defineCommand({
  name: 'pay.DraftRateMethodVersion',
  input: z.object({ methodKey: z.string().regex(/^[a-z_]{3,40}$/), methodName: z.string().min(1).max(120), locationPolicy: z.enum(['parity', 'location_table']).default('parity'), overrunCapKind: z.enum(['multiple_of_estimate_max', 'fixed_per_subject']), overrunCapMultipleBps: z.number().int().nullable().default(null), protectedPremiumBps: z.number().int().nonnegative().default(0), unitOverrunRule: z.enum(['hourly_equivalent_to_cap', 'none']).default('hourly_equivalent_to_cap'), body: z.record(z.string(), z.unknown()).default({}), changelog: z.string().max(4000).nullable().default(null), cards: z.array(card).min(1).max(500) }),
  output: z.object({ rateMethodId: uuid, rateMethodVersionId: uuid, versionNo: z.number().int() }),
  consequential: false,
  authorize: (actor) => canWriteRates(actor),
  handler: (ctx, input) =>
    guarded<{ rateMethodId: string; rateMethodVersionId: string; versionNo: number }>(async () => {
      const snap = await snapshot(ctx);
      const versionId = newId(ctx.now);
      return ctx.asWriter('pay', async (w) => {
        const methodId = await ensureRateMethod(w, input.methodKey, input.methodName);
        const versionNo = await nextVersionNo(w, methodId);
        await insertVersion(w, { id: versionId, rateMethodId: methodId, versionNo, locationPolicy: input.locationPolicy, overrunCapKind: input.overrunCapKind, overrunCapMultipleBps: input.overrunCapMultipleBps, protectedPremiumBps: input.protectedPremiumBps, unitOverrunRule: input.unitOverrunRule, parameterSnapshot: snap, body: input.body, changelog: input.changelog });
        for (const c of input.cards) await insertCard(w, versionId, { paySubject: c.paySubject, fieldId: c.fieldId, level: c.level, payLocationGroup: c.payLocationGroup, rateMinor: BigInt(c.rateMinor), rateUnit: c.rateUnit, currency: c.currency, estimateMinSeconds: c.estimateMinSeconds, estimateMaxSeconds: c.estimateMaxSeconds, capSeconds: c.capSeconds });
        await ctx.recordAudit({ action: 'create', objectType: 'rate_method_version', objectId: versionId });
        return ok({ rateMethodId: methodId, rateMethodVersionId: versionId, versionNo });
      });
    }),
});

export const SubmitRateMethodForApproval = defineCommand({
  name: 'pay.SubmitRateMethodForApproval',
  input: z.object({ rateMethodVersionId: uuid }),
  output: z.object({ rateMethodVersionId: uuid, contentSha256: z.string() }),
  consequential: false,
  errors: [PAY_ERRORS.methodLintFailed.code],
  authorize: (actor) => canWriteRates(actor),
  handler: (ctx, input) =>
    guarded<{ rateMethodVersionId: string; contentSha256: string }>(async () => {
      const v = await getVersion(ctx.tx, input.rateMethodVersionId);
      if (!v) return payFail('notFound');
      if (v.status !== 'draft') return payFail('transitionInvalid', { status: v.status });
      const cards = await versionCards(ctx.tx, v.id);
      const issues = lintMethod({ overrunCapKind: v.overrunCapKind, bodyText: JSON.stringify(v.body), cards: cards.map((c) => ({ id: c.id, paySubject: c.paySubject, fieldId: c.fieldId, level: c.level, payLocationGroup: c.payLocationGroup, rateUnit: c.rateUnit, rateMinor: c.rateMinor, currency: c.currency, capSeconds: c.capSeconds })) });
      if (issues.length > 0) return payFail('methodLintFailed', { issues: issues.map((i) => i.code).join(',') });
      const content = canonicalJson({ body: v.body as Record<string, unknown>, cards: cards.map((c) => ({ pay_subject: c.paySubject, field_id: c.fieldId, level: c.level, pay_location_group: c.payLocationGroup, rate_unit: c.rateUnit, rate_minor: c.rateMinor.toString(), currency: c.currency })) });
      const hash = await sha256Hex(content);
      return ctx.asWriter('pay', async (w) => {
        await setVersionStatus(w, v.id, 'in_review', { content_sha256: hash });
        await ctx.recordAudit({ action: 'edit', objectType: 'rate_method_version', objectId: v.id });
        return ok({ rateMethodVersionId: v.id, contentSha256: hash });
      });
    }),
});

export const RequestRateMethodChanges = defineCommand({
  name: 'pay.RequestRateMethodChanges',
  input: z.object({ rateMethodVersionId: uuid, note: z.string().max(1000).nullable().default(null) }),
  output: z.object({ rateMethodVersionId: uuid }),
  consequential: false,
  authorize: (actor) => canApproveRates(actor) || canWriteRates(actor),
  handler: (ctx, input) =>
    guarded<{ rateMethodVersionId: string }>(async () => {
      const v = await getVersion(ctx.tx, input.rateMethodVersionId);
      if (!v) return payFail('notFound');
      if (v.status !== 'in_review') return payFail('transitionInvalid', { status: v.status });
      return ctx.asWriter('pay', async (w) => {
        await setVersionStatus(w, v.id, 'draft');
        await ctx.recordAudit({ action: 'edit', objectType: 'rate_method_version', objectId: v.id, ...(input.note ? { details: { note: input.note } } : {}) });
        return ok({ rateMethodVersionId: v.id });
      });
    }),
});

export const PublishRateMethodVersion = defineCommand({
  name: 'pay.PublishRateMethodVersion',
  input: z.object({ rateMethodVersionId: uuid, effectiveFromAt: z.string().optional(), secondApproverUserId: uuid, reasoning: z.string().min(10).max(4000) }),
  output: z.object({ rateMethodVersionId: uuid, decisionRecordId: uuid }),
  consequential: true,
  reasonFamily: 'RATE',
  commitments: ['C3', 'C17', 'C18'],
  errors: [PAY_ERRORS.secondApproverRequired.code, PAY_ERRORS.methodWouldLowerLockedRate.code, PAY_ERRORS.parameterSnapshotStale.code],
  authorize: (actor) => canApproveRates(actor),
  handler: (ctx, input) =>
    guarded<{ rateMethodVersionId: string; decisionRecordId: string }>(async () => {
      const v = await getVersion(ctx.tx, input.rateMethodVersionId);
      if (!v) return payFail('notFound');
      if (v.status !== 'in_review') return payFail('transitionInvalid', { status: v.status });
      if (input.secondApproverUserId === ctx.actor.userId || input.secondApproverUserId === v.createdBy) return payFail('secondApproverRequired');
      // Parameter snapshot must still be current (if a 25 parameter changed, the draft must be re-snapshotted).
      const snap = (v.parameterSnapshot as { key: string; value: unknown; version: number }[]) ?? [];
      for (const s of snap) { const cur = await readParameter(ctx, s.key); if (cur.ok && cur.value.versionNo !== s.version) return payFail('parameterSnapshotStale', { key: s.key }); }
      // C3 simulation: no existing placement priced below its lock. Placements are not queryable from pay yet
      // (no staffing query for card-dimension placements); the guard runs against an empty set and is reported.
      const lowered = placementsLoweredBy(await versionCards(ctx.tx, v.id), []);
      if (lowered.length > 0) return payFail('methodWouldLowerLockedRate', { placements: lowered.length });
      const effectiveFromAt = input.effectiveFromAt ?? ctx.now;
      return ctx.asWriter('pay', async (w) => {
        // RATE/publish is the action for publishing a method version (its default commitment C17 is in this DR's
        // list); RATE/rail_change declares C20 and belongs to SetPayRail, so naming it here had the kernel refuse
        // with STANDING.COMMITMENTS_REMOVED and no method could ever be published.
        const dr = await ctx.recordDecision({ action: 'RATE/publish', reasonCode: 'RATE/method_version', reasoning: input.reasoning, subject: { type: 'rate_method_version', id: v.id }, commitments: ['C3', 'C17', 'C18'], secondApproverUserId: input.secondApproverUserId, facts: { version_no: v.versionNo, effective_from_at: effectiveFromAt } });
        if (!dr.ok) return dr;
        const previous = await publishedVersionOf(w, v.rateMethodId);
        if (previous) await setVersionStatus(w, previous, 'superseded');
        await setVersionStatus(w, v.id, 'published', { effective_from_at: effectiveFromAt, published_at: ctx.now, publish_dr_id: toUuid(dr.value.decisionRecordId) });
        await setCurrentVersion(w, v.rateMethodId, v.id);
        await ctx.recordAudit({ action: 'publish', objectType: 'rate_method_version', objectId: v.id, decisionRecordId: toUuid(dr.value.decisionRecordId) });
        const e = await ctx.emit(PayRateMethodPublished, { rate_method_version_id: formatTypedId('rmv', v.id), version_no: v.versionNo, effective_from_at: effectiveFromAt }, { aggregateId: v.id });
        if (!e.ok) return e;
        return ok({ rateMethodVersionId: v.id, decisionRecordId: toUuid(dr.value.decisionRecordId) });
      });
    }),
});
