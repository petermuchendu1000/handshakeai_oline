/**
 * Protected Assignments (25 §3.6, §4.6; C14, OTS-8, OTS-9, OTS-10): opt-in with consent, caps that can only be lowered,
 * step-away at any time with no penalty and no DR, engagement cap overrides (two-person, only lower), and the exposure
 * ledger fed by 15's closed Protected work sessions.
 */
import { OpsProtectedCapReached, OpsProtectedOptedIn, OpsProtectedSettingsChanged, OpsProtectedSteppedAway, assertSeparationOfDuties } from '@pantheons/contracts/ops';
import { defineCommand, ok, toUuid, type CommandContext, type Result } from '@pantheons/kernel';
import { z } from 'zod';
import { nextConsent, type ConsentAction } from '../domain/consent';
import { addDays, capsCrossed, civilDayIn, computeAllowance, isoWeekStart } from '../domain/exposure';
import { OPS_REASON } from '../domain/reason-codes';
import { commitmentParameter, practitionerFacts, putText, staffCan } from '../infra/db';
import * as repo from '../infra/welfare-repo';
import { openWelfareRequest } from './welfare';
import { audit, errorsOf, idempotencyKey, isPractitioner, isStaffWith, isSystemFor, ofail, onceForKey } from './support';

const uuid = z.uuid();
const capSeconds = z.number().int().positive().max(7 * 24 * 3600);

export async function defaultCaps(ctx: CommandContext): Promise<{ daily: number | null; weekly: number | null }> {
  const [d, w] = await Promise.all([
    commitmentParameter<number>(ctx.tx, 'C14.default_daily_exposure_cap_seconds', ctx.now),
    commitmentParameter<number>(ctx.tx, 'C14.default_weekly_exposure_cap_seconds', ctx.now),
  ]);
  return { daily: typeof d?.value === 'number' ? d.value : null, weekly: typeof w?.value === 'number' ? w.value : null };
}

async function changeConsent(
  ctx: CommandContext,
  action: ConsentAction,
  input: { categories?: string[]; personalDailyCapSeconds?: number | null; personalWeeklyCapSeconds?: number | null; warnBeforeEach?: boolean; consentDocumentVersionId?: string; sourcePageId: string },
): Promise<Result<{ versionNo: number; status: 'opted_in' | 'stepped_away'; categories: string[] }>> {
  const practitionerId = ctx.actor.practitionerId as string;
  const [latest, categories, caps] = await Promise.all([repo.latestConsent(ctx.tx, practitionerId), repo.activeCategories(ctx.tx), defaultCaps(ctx)]);
  if (action !== 'step_away') {
    // [decided in build] A category that names a required training module needs a training status keyed by that
    // module (13/15); until it exists the opt-in to such a category is refused as not eligible (fail closed).
    const needsTraining = categories.filter((c) => (input.categories ?? latest?.categories ?? []).includes(c.categoryKey) && c.requiredTrainingModuleKey !== null);
    if (needsTraining.length > 0) return ofail('protectedNotEligible', { reason: 'training_required', categories: needsTraining.map((c) => c.categoryKey) });
  }
  const next = nextConsent(latest, action, { ...(input.categories ? { categories: input.categories } : {}), ...(input.personalDailyCapSeconds !== undefined ? { dailyCap: input.personalDailyCapSeconds } : {}), ...(input.personalWeeklyCapSeconds !== undefined ? { weeklyCap: input.personalWeeklyCapSeconds } : {}), ...(input.warnBeforeEach !== undefined ? { warnBeforeEach: input.warnBeforeEach } : {}) }, {
    activeCategories: categories.map((c) => c.categoryKey),
    defaultDailyCap: caps.daily,
    defaultWeeklyCap: caps.weekly,
  });
  if (!next.ok) return ofail(next.error === 'protectedNotEligible' ? 'protectedNotEligible' : next.error === 'personalCapAboveDefault' ? 'personalCapAboveDefault' : next.error === 'notOptedIn' ? 'notOptedIn' : next.error === 'invalidTransition' ? 'conflict' : 'validation', next.error === 'protectedNotEligible' ? { reason: 'caps_not_set' } : undefined);
  const documentVersionId = input.consentDocumentVersionId ?? (await repo.lastConsentDocument(ctx.tx, practitionerId));
  if (!documentVersionId) return ofail('consentVersionStale');
  return ctx.asWriter('ops', async (w) => {
    const ins = await repo.insertConsent(w, practitionerId, next.row, documentVersionId, input.sourcePageId);
    if (!ins.ok) return ins;
    // The practitioner's own choice: audited, never a DR (25 §3.6).
    await audit(ctx, action === 'opt_in' ? 'create' : action, 'protected_consent', ins.value[0]?.id as string, { version_no: next.row.versionNo, status: next.row.status, source_page: input.sourcePageId });
    const meta = { aggregateId: practitionerId, subjectPractitionerId: practitionerId };
    const e =
      action === 'opt_in'
        ? await ctx.emit(OpsProtectedOptedIn, { practitioner_id: practitionerId, categories: next.row.categories }, meta)
        : action === 'update'
          ? await ctx.emit(OpsProtectedSettingsChanged, { practitioner_id: practitionerId, categories: next.row.categories }, meta)
          : await ctx.emit(OpsProtectedSteppedAway, { practitioner_id: practitionerId, source_page_id: input.sourcePageId }, meta);
    if (!e.ok) return e;
    return ok({ versionNo: next.row.versionNo, status: next.row.status, categories: [...next.row.categories] });
  });
}

export const OptIntoProtectedAssignments = defineCommand({
  name: 'ops.OptIntoProtectedAssignments',
  consequential: false,
  input: z.object({
    categories: z.array(z.string().regex(/^[a-z][a-z0-9_]{2,63}$/)).min(1).max(20),
    personalDailyCapSeconds: capSeconds.nullable().default(null),
    personalWeeklyCapSeconds: capSeconds.nullable().default(null),
    warnBeforeEach: z.boolean().default(false),
    consentDocumentVersionId: uuid,
    sourcePageId: z.enum(['E-56', 'E-04', 'M-05', 'W-08', 'W-01']).default('E-56'),
  }),
  output: z.object({ versionNo: z.number().int(), status: z.enum(['opted_in', 'stepped_away']), categories: z.array(z.string()) }),
  errors: errorsOf('protectedNotEligible', 'consentVersionStale', 'personalCapAboveDefault', 'validation', 'conflict'),
  authorize: isPractitioner,
  handler: async (ctx, input) => changeConsent(ctx, 'opt_in', input),
});

export const UpdateProtectedSettings = defineCommand({
  name: 'ops.UpdateProtectedSettings',
  consequential: false,
  input: z.object({
    categories: z.array(z.string().regex(/^[a-z][a-z0-9_]{2,63}$/)).min(1).max(20).optional(),
    personalDailyCapSeconds: capSeconds.nullable().optional(),
    personalWeeklyCapSeconds: capSeconds.nullable().optional(),
    warnBeforeEach: z.boolean().optional(),
  }),
  output: z.object({ versionNo: z.number().int(), status: z.enum(['opted_in', 'stepped_away']), categories: z.array(z.string()) }),
  errors: errorsOf('personalCapAboveDefault', 'notOptedIn', 'validation'),
  authorize: isPractitioner,
  handler: async (ctx, input) =>
    changeConsent(ctx, 'update', {
      ...(input.categories ? { categories: input.categories } : {}),
      ...(input.personalDailyCapSeconds !== undefined ? { personalDailyCapSeconds: input.personalDailyCapSeconds } : {}),
      ...(input.personalWeeklyCapSeconds !== undefined ? { personalWeeklyCapSeconds: input.personalWeeklyCapSeconds } : {}),
      ...(input.warnBeforeEach !== undefined ? { warnBeforeEach: input.warnBeforeEach } : {}),
      sourcePageId: 'E-56',
    }),
});

/** Always allowed when opted in, from any device; no DR, no Standing, level, review-record or offer effect (C14). */
export const StepAwayFromProtected = defineCommand({
  name: 'ops.StepAwayFromProtected',
  consequential: false,
  input: z.object({ sourcePageId: z.enum(['E-56', 'W-08', 'W-01']).default('E-56'), talkToSomeone: z.boolean().default(false), message: z.string().trim().max(2000).optional() }),
  output: z.object({ versionNo: z.number().int(), welfareRequestRef: z.string().nullable(), talkRequestUnavailable: z.boolean() }),
  errors: errorsOf('notOptedIn'),
  authorize: isPractitioner,
  handler: async (ctx, input) => {
    const stepped = await changeConsent(ctx, 'step_away', { sourcePageId: input.sourcePageId });
    if (!stepped.ok) return stepped;
    if (!input.talkToSomeone) return ok({ versionNo: stepped.value.versionNo, welfareRequestRef: null, talkRequestUnavailable: false });
    // The optional welfare request never undoes the step-away: if it cannot be opened, the step-away still stands.
    const w = await openWelfareRequest(ctx, { practitionerId: ctx.actor.practitionerId as string, kind: 'talk_to_someone', sourcePageId: input.sourcePageId === 'W-08' ? 'W-08' : input.sourcePageId, ...(input.message ? { message: input.message } : {}) });
    return ok({ versionNo: stepped.value.versionNo, welfareRequestRef: w.ok ? w.value.ref : null, talkRequestUnavailable: !w.ok });
  },
});

export const ProposeExposureCapOverride = defineCommand({
  name: 'ops.ProposeExposureCapOverride',
  consequential: false,
  input: z
    .object({ labOrgId: uuid, engagementId: uuid, categoryKey: z.string().optional(), dailyCapSeconds: capSeconds.optional(), weeklyCapSeconds: capSeconds.optional(), effectiveFrom: z.iso.datetime({ offset: true }), rationale: z.string().trim().min(40).max(4000), idempotencyKey })
    .refine((v) => v.dailyCapSeconds !== undefined || v.weeklyCapSeconds !== undefined, { message: 'a daily or weekly cap' }),
  output: z.object({ overrideId: uuid }),
  errors: errorsOf('capOverrideAboveDefault', 'parameterNotSet', 'forbidden'),
  authorize: (actor) => isStaffWith(actor, ['delivery_lead', 'welfare_lead']),
  handler: async (ctx, input) => {
    if (!(await staffCan(ctx.tx, 'exposure_caps:configure', input.labOrgId))) return ofail('forbidden');
    const caps = await defaultCaps(ctx);
    if (caps.daily === null || caps.weekly === null) return ofail('parameterNotSet', { key: 'C14.default_*_exposure_cap_seconds' });
    if ((input.dailyCapSeconds ?? 0) > caps.daily || (input.weeklyCapSeconds ?? 0) > caps.weekly) return ofail('capOverrideAboveDefault');
    return ctx.asWriter('ops', (w) =>
      onceForKey(ctx, w, input.idempotencyKey, input, async () => {
        const sha = await putText(w, input.rationale);
        const r = await repo.insertOverride(w, { labOrgId: input.labOrgId, engagementId: input.engagementId, categoryKey: input.categoryKey ?? null, daily: input.dailyCapSeconds ?? null, weekly: input.weeklyCapSeconds ?? null, effectiveFrom: input.effectiveFrom, rationaleSha: sha, proposedBy: ctx.actor.userId as string });
        if (!r.ok) return r;
        await audit(ctx, 'create', 'exposure_cap_override', r.value[0]?.id as string, { engagement: input.engagementId });
        return ok({ overrideId: r.value[0]?.id as string });
      }),
    );
  },
});

export const ApproveExposureCapOverride = defineCommand({
  name: 'ops.ApproveExposureCapOverride',
  consequential: true,
  reasonFamily: 'WELFARE',
  commitments: ['C14'],
  input: z.object({ overrideId: uuid, decision: z.enum(['approve', 'reject']).default('approve'), reasoning: z.string().trim().min(40).max(4000) }),
  output: z.object({ overrideId: uuid, status: z.enum(['approved', 'rejected']), decisionRecordId: z.string().nullable() }),
  errors: errorsOf('secondApproverRequired', 'capOverrideAboveDefault', 'conflict'),
  authorize: (actor) => isStaffWith(actor, ['welfare_lead']),
  handler: async (ctx, input) => {
    const o = await repo.findOverride(ctx.tx, input.overrideId);
    if (!o) return ofail('notFound');
    if (o.status !== 'proposed') return ofail('conflict');
    const sod = assertSeparationOfDuties({ ruleKey: 'exposure_cap.override', actorUserId: o.proposedBy, secondApproverUserId: ctx.actor.userId, secondApproverRoles: ctx.actor.staffRoles ?? [] });
    if (!sod.ok) return ofail('secondApproverRequired');
    return ctx.asWriter('ops', async (w) => {
      // Approval and rejection both record WELFARE/cap_override (the decision is in the DR facts).
      const dr = await ctx.recordDecision({ action: 'WELFARE/cap_override', reasonCode: OPS_REASON.welfareCapOverride, reasoning: input.reasoning, subject: { type: 'exposure_cap_override', id: o.id }, labOrgId: o.labOrgId, secondApproverUserId: o.proposedBy, commitments: ['C14'], facts: { decision: input.decision, daily: o.dailyCapSeconds, weekly: o.weeklyCapSeconds } });
      if (!dr.ok) return dr;
      const r = input.decision === 'approve' ? await repo.approveOverride(w, o.id, ctx.actor.userId as string, toUuid(dr.value.decisionRecordId), o) : await repo.rejectOverride(w, o.id);
      if (!r.ok) return r;
      if (r.value.length === 0) return ofail('conflict');
      return ok({ overrideId: o.id, status: input.decision === 'approve' ? ('approved' as const) : ('rejected' as const), decisionRecordId: dr.value.decisionRecordId });
    });
  },
});

export const recordExposureInput = z.object({
  workSessionId: uuid,
  practitionerId: uuid,
  engagementId: uuid,
  labOrgId: uuid,
  briefId: uuid.optional(),
  categoryKeys: z.array(z.string()).min(1),
  focusedSeconds: z.number().int().nonnegative(),
  startedAt: z.iso.datetime({ offset: true }),
  /** A time correction (15 `work.time_correction.decided`): the session's new focused total. */
  correction: z.boolean().default(false),
});

/** Idempotent on `work_session_id`; corrections append a correcting entry, never update one (25 §4.6 item 4). */
export const RecordExposure = defineCommand({
  name: 'ops.RecordExposure',
  consequential: false,
  input: recordExposureInput,
  output: z.object({ entryId: uuid.nullable(), isExisting: z.boolean(), capReached: z.array(z.enum(['day', 'week'])) }),
  authorize: (actor) => isSystemFor(actor, ['ops.on_work_session_closed', 'ops.on_time_correction', 'ops.reconcile_exposure']),
  handler: async (ctx, input) => recordExposure(ctx, input),
});

export async function recordExposure(ctx: CommandContext, input: z.output<typeof recordExposureInput>): Promise<Result<{ entryId: string | null; isExisting: boolean; capReached: ('day' | 'week')[] }>> {
  const facts = await practitionerFacts(ctx.tx, input.practitionerId);
  const day = civilDayIn(Date.parse(input.startedAt), facts.timeZone);
  const existing = await repo.entryForSession(ctx.tx, input.workSessionId);
  if (existing && !input.correction) return ok({ entryId: existing.id, isExisting: true, capReached: [] });
  if (existing && input.correction && existing.latestSeconds === input.focusedSeconds) return ok({ entryId: existing.latestId, isExisting: true, capReached: [] });
  const weekStart = isoWeekStart(day);
  const weekEnd = addDays(weekStart, 6);
  const beforeDay = await repo.exposureBetween(ctx.tx, input.practitionerId, day, day);
  const beforeWeek = await repo.exposureBetween(ctx.tx, input.practitionerId, weekStart, weekEnd);
  return ctx.asWriter('ops', async (w) => {
    const ins = await repo.insertExposureEntry(w, {
      workSessionId: input.workSessionId, practitionerId: input.practitionerId, labOrgId: input.labOrgId, engagementId: input.engagementId, briefId: input.briefId ?? null,
      categoryKeys: input.categoryKeys, focusedSeconds: input.focusedSeconds, exposureOn: existing?.exposureOn ?? day, correctsEntryId: existing && input.correction ? existing.latestId : null,
    });
    if (!ins.ok) return ins;
    const entryId = ins.value[0]?.id ?? null;
    if (entryId === null) return ok({ entryId: null, isExisting: true, capReached: [] });
    const counter = await repo.refreshCounter(w, input.practitionerId, existing?.exposureOn ?? day);
    const afterWeek = await repo.exposureBetween(w, input.practitionerId, weekStart, weekEnd);
    const caps = await defaultCaps(ctx);
    const consent = await repo.latestConsent(w, input.practitionerId);
    const overrides = await repo.overridesFor(w, input.engagementId, input.categoryKeys, ctx.now);
    const reached: ('day' | 'week')[] = [];
    if (caps.daily !== null && caps.weekly !== null) {
      const allowance = computeAllowance({
        optedIn: true, consentedCategories: input.categoryKeys, categoryKeys: input.categoryKeys, defaultDailyCap: caps.daily, defaultWeeklyCap: caps.weekly,
        overrideDailyCaps: overrides.daily, overrideWeeklyCaps: overrides.weekly, personalDailyCap: consent?.personalDailyCapSeconds ?? null, personalWeeklyCap: consent?.personalWeeklyCapSeconds ?? null,
        loggedToday: counter.seconds, loggedThisWeek: afterWeek, inFlightEstimateMax: 0,
      });
      if (capsCrossed({ before: beforeDay, after: counter.seconds, cap: allowance.effectiveDailyCap }) && counter.capReachedDailyAt === null) reached.push('day');
      if (capsCrossed({ before: beforeWeek, after: afterWeek, cap: allowance.effectiveWeeklyCap }) && !(await repo.weekCapAlreadyReached(w, input.practitionerId, weekStart, weekEnd))) reached.push('week');
      for (const period of reached) {
        await repo.markCapReached(w, input.practitionerId, existing?.exposureOn ?? day, period);
        const resetOn = period === 'day' ? addDays(day, 1) : addDays(weekStart, 7);
        const e = await ctx.emit(OpsProtectedCapReached, { practitioner_id: input.practitionerId, period, reset_at: `${resetOn}T00:00:00.000Z` }, { aggregateId: input.practitionerId, subjectPractitionerId: input.practitionerId });
        if (!e.ok) return e;
      }
    }
    return ok({ entryId, isExisting: false, capReached: reached });
  });
}
