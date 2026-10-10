/**
 * Protective-lock status, Protected Assignments settings and allowance, the A-23 welfare overview and the ops part of
 * the practitioner data export (25 §5.2; C14, C15, OTS-11). Individual welfare data is read only by its practitioner
 * and the Welfare lead (RLS); everyone else gets aggregates suppressed below `ops.welfare_small_n`.
 */
import { ExportPractitionerData, GetExposureAllowance, GetProtectedSettings, GetProtectiveLockStatus, GetWelfareOverview } from '@pantheons/contracts/ops';
import { defineQuery, fail, ok, type QueryContext } from '@pantheons/kernel';
import { addDays, civilDayIn, isoWeekStart } from '../domain/exposure';
import { practitionerPseudonym } from '../domain/pseudonym';
import { at, atReq, commitmentParameter, guarded, numberConfig, sql, staffCan } from '../infra/db';
import * as repo from '../infra/welfare-repo';

const isStaff = (actor: QueryContext['actor']) => actor.kind === 'staff' && actor.userId !== null;

async function clockDue(ctx: QueryContext, clockId: string): Promise<string | null> {
  const r = await guarded(ctx.tx, (s) => s<{ due_at: Date | null }[]>`select due_at from platform.sla_clocks where id = ${clockId}`);
  return r.ok ? at(r.value[0]?.due_at ?? null) : null;
}

export const getProtectiveLockStatus = defineQuery(GetProtectiveLockStatus, {
  authorize: (actor, input) => (actor.kind === 'practitioner' && input.practitionerId === undefined) || (isStaff(actor) && input.practitionerId !== undefined) || actor.kind === 'system',
  handler: async (ctx, input) => {
    if (ctx.actor.kind === 'practitioner') {
      const rows = await sql(ctx.tx)<{ lock_id: string; status: 'active' | 'confirmed' | 'released'; applied_at: Date; review_clock_id: string; recovery_requirements: string[]; released_at: Date | null }[]>`
        select lock_id, status, applied_at, review_clock_id, recovery_requirements, released_at from ops.my_protective_lock_rows() order by applied_at desc limit 1`;
      const r = rows[0];
      if (!r || r.status === 'released') return ok(null);
      return ok({ lockId: r.lock_id, status: r.status, appliedAt: atReq(r.applied_at), reviewDueAt: await clockDue(ctx, r.review_clock_id), recoveryRequirements: r.recovery_requirements, releasedAt: at(r.released_at) } as never);
    }
    const l = await repo.openLockOf(ctx.tx, input.practitionerId as string);
    if (!l) return ok(null);
    return ok({ lockId: l.id, status: l.status, appliedAt: l.appliedAt, reviewDueAt: await clockDue(ctx, l.reviewClockId), recoveryRequirements: l.recoveryRequirements, releasedAt: l.releasedAt } as never);
  },
});

export const getProtectedSettings = defineQuery(GetProtectedSettings, {
  authorize: (actor) => actor.kind === 'practitioner' && actor.practitionerId !== undefined,
  handler: async (ctx) => {
    const practitionerId = ctx.actor.practitionerId as string;
    const [categories, consent, daily, weekly, sessions, ack] = await Promise.all([
      repo.activeCategories(ctx.tx),
      repo.latestConsent(ctx.tx, practitionerId),
      commitmentParameter<number>(ctx.tx, 'C14.default_daily_exposure_cap_seconds', ctx.now),
      commitmentParameter<number>(ctx.tx, 'C14.default_weekly_exposure_cap_seconds', ctx.now),
      commitmentParameter<number>(ctx.tx, 'C14.counselling_sessions_offered', ctx.now),
      commitmentParameter<number>(ctx.tx, 'C14.welfare_ack_hours', ctx.now),
    ]);
    const today = civilDayIn(Date.parse(ctx.now), ctx.actor.timeZone);
    const weekStart = isoWeekStart(today);
    const [todaySeconds, weekSeconds] = await Promise.all([repo.exposureBetween(ctx.tx, practitionerId, today, today), repo.exposureBetween(ctx.tx, practitionerId, weekStart, addDays(weekStart, 6))]);
    const dailyCap = typeof daily?.value === 'number' ? daily.value : null;
    const weeklyCap = typeof weekly?.value === 'number' ? weekly.value : null;
    const effDaily = dailyCap === null ? null : Math.min(dailyCap, consent?.personalDailyCapSeconds ?? dailyCap);
    const effWeekly = weeklyCap === null ? null : Math.min(weeklyCap, consent?.personalWeeklyCapSeconds ?? weeklyCap);
    const training = categories.filter((c) => c.requiredTrainingModuleKey !== null).map((c) => c.requiredTrainingModuleKey as string);
    const reason = categories.length === 0 ? 'no_categories' : dailyCap === null || weeklyCap === null ? 'caps_not_set' : training.length > 0 && categories.every((c) => c.requiredTrainingModuleKey !== null) ? 'training_required' : 'ok';
    const welfare = await repo.listWelfare(ctx.tx, { practitionerId, limit: 20 });
    const referrals = await repo.referralsOf(ctx.tx, { practitionerId });
    return ok({
      categories,
      consent: consent ? { versionNo: consent.versionNo, status: consent.status, categories: consent.categories, personalDailyCapSeconds: consent.personalDailyCapSeconds, personalWeeklyCapSeconds: consent.personalWeeklyCapSeconds, warnBeforeEach: consent.warnBeforeEach, recordedAt: consent.recordedAt } : null,
      defaults: { dailyCapSeconds: dailyCap, weeklyCapSeconds: weeklyCap, counsellingSessionsOffered: typeof sessions?.value === 'number' ? sessions.value : null, welfareAckHours: typeof ack?.value === 'number' ? ack.value : null },
      exposure: { todaySeconds, weekSeconds, weekStartsOn: weekStart, resetOn: addDays(weekStart, 7), dailyCapReached: effDaily !== null && todaySeconds >= effDaily, weeklyCapReached: effWeekly !== null && weekSeconds >= effWeekly },
      eligibility: { eligible: reason === 'ok', reason, missingTrainingKeys: reason === 'training_required' ? [...new Set(training)] : [] },
      welfareRequests: welfare.map((w) => ({ id: w.id, ref: w.ref, kind: w.kind, status: w.status, openedAt: w.createdAt })),
      referrals: referrals.map((r) => ({ id: r.id, welfareRequestId: r.welfareRequestId, status: r.status, sessionsOffered: r.sessionsOffered, attendanceAttestedAt: r.attendanceAttestedAt, mode: r.mode })),
    } as never);
  },
});

/** 15's reservation guard (X12): fails closed with OPS.PARAMETER_NOT_SET while a C14 default cap is unset. */
export const getExposureAllowance = defineQuery(GetExposureAllowance, {
  authorize: (actor, input) => actor.kind === 'system' || (actor.kind === 'practitioner' && actor.practitionerId === input.practitionerId) || isStaff(actor),
  handler: async (ctx, input) => {
    let tz = ctx.actor.timeZone;
    if (ctx.actor.kind !== 'practitioner') {
      const f = await guarded(ctx.tx, (s) => s<{ time_zone: string }[]>`select time_zone from app.practitioner_user_facts(${input.practitionerId}::uuid)`);
      tz = f.ok ? (f.value[0]?.time_zone ?? 'UTC') : 'UTC';
    }
    const day = input.localDay ?? civilDayIn(Date.parse(ctx.now), tz);
    const r = await guarded(ctx.tx, (s) => s<{ allowed: boolean; reason: string; remaining_daily_seconds: string; remaining_weekly_seconds: string; warn_before_each: boolean }[]>`
      select allowed, reason, remaining_daily_seconds::text, remaining_weekly_seconds::text, warn_before_each
        from ops.get_exposure_allowance(${input.practitionerId}::uuid, ${input.engagementId}::uuid, ${input.categoryKeys}::text[], ${input.inFlightEstimateMaxSeconds}, ${day}::date, ${ctx.now}::timestamptz)`);
    if (!r.ok) return r.error.code === 'OPS.PARAMETER_NOT_SET' ? r : fail({ code: 'OPS.FORBIDDEN', category: 'forbidden' });
    const row = r.value[0];
    if (!row) return fail({ code: 'OPS.PARAMETER_NOT_SET', category: 'precondition' });
    const resetAt = row.reason === 'weekly_cap' ? addDays(isoWeekStart(day), 7) : addDays(day, 1);
    return ok({ allowed: row.allowed, reason: row.reason as never, remainingDailySeconds: Number(row.remaining_daily_seconds), remainingWeeklySeconds: Number(row.remaining_weekly_seconds), warnBeforeEach: row.warn_before_each, resetAt });
  },
});

export const getWelfareOverview = defineQuery(GetWelfareOverview, {
  authorize: isStaff,
  handler: async (ctx) => {
    const individual = await staffCan(ctx.tx, 'welfare_individual:read');
    const smallN = Math.max((await numberConfig(ctx.tx, 'ops.welfare_small_n', ctx.now)) ?? 5, 5);
    const requests = individual ? await repo.listWelfare(ctx.tx, { limit: 200 }) : [];
    const rows = [];
    for (const w of requests) {
      const ref = (await repo.referralsOf(ctx.tx, { welfareRequestId: w.id }))[0];
      rows.push({ id: w.id, ref: w.ref, kind: w.kind, sourcePageId: w.sourcePageId, status: w.status, subjectPseudonym: practitionerPseudonym(w.practitionerId), openedAt: w.createdAt, acknowledgedAt: w.acknowledgedAt, clockId: w.slaClockId, dueAt: await clockDue(ctx, w.slaClockId), hasMessage: w.hasMessage, referral: ref ? { id: ref.id, status: ref.status, mode: ref.mode } : null });
    }
    const overrides = await repo.listOverrides(ctx.tx);
    return ok({
      individual,
      requests: rows,
      exposureByProject: await repo.exposureByProjectAll(ctx.tx, smallN),
      overrides: overrides.map((o) => ({ id: o.id, engagementId: o.engagementId, categoryKey: o.categoryKey, dailyCapSeconds: o.dailyCapSeconds, weeklyCapSeconds: o.weeklyCapSeconds, status: o.status, effectiveFrom: o.effectiveFrom, proposedByMe: o.proposedBy === ctx.actor.userId })),
      audits: await repo.noPenaltyAudits(ctx.tx),
      smallN,
    } as never);
  },
});

/** 10's exporter registry (35 R-124, R-125): the practitioner's own ops data; case data only as 18's DRs. */
export const exportPractitionerData = defineQuery(ExportPractitionerData, {
  authorize: (actor) => actor.kind === 'system',
  handler: async (ctx, input) => {
    const id = input.practitionerId;
    const s = sql(ctx.tx);
    const welfare = await s<{ id: string; ref: string; kind: string; status: string; source_page_id: string; message_text: string | null; created_at: Date; closed_at: Date | null }[]>`
      select id, ref, kind, status, source_page_id, message_text, created_at, closed_at from ops.welfare_requests where practitioner_id = ${id} order by created_at`;
    const consents = await s<{ version_no: number; action: string; status: string; categories: string[]; personal_daily_cap_seconds: number | null; personal_weekly_cap_seconds: number | null; warn_before_each: boolean; source_page_id: string; recorded_at: Date }[]>`
      select version_no, action, status, categories, personal_daily_cap_seconds, personal_weekly_cap_seconds, warn_before_each, source_page_id, recorded_at from ops.protected_consents where practitioner_id = ${id} order by version_no`;
    const entries = await s<{ exposure_on: string; focused_seconds: number; category_keys: string[]; corrects_entry_id: string | null }[]>`
      select exposure_on::text, focused_seconds, category_keys, corrects_entry_id from ops.exposure_session_entries where practitioner_id = ${id} order by exposure_on`;
    const counters = await s<{ exposure_on: string; exposure_seconds: number; session_count: number }[]>`select exposure_on::text, exposure_seconds, session_count from ops.exposure_counters where practitioner_id = ${id} order by exposure_on`;
    const referrals = await repo.referralsOf(ctx.tx, { practitionerId: id });
    const locks = await repo.locksOf(ctx.tx, id);
    return ok({
      module: 'ops' as const,
      parts: {
        welfareRequests: welfare.map((w) => ({ ref: w.ref, kind: w.kind, status: w.status, sourcePageId: w.source_page_id, message: w.message_text, openedAt: atReq(w.created_at), closedAt: at(w.closed_at) })),
        counsellingReferrals: referrals.map((r) => ({ status: r.status, mode: r.mode, sessionsOffered: r.sessionsOffered, referredAt: r.referredAt, attendanceAttestedAt: r.attendanceAttestedAt })),
        protectedConsents: consents.map((c) => ({ versionNo: c.version_no, action: c.action, status: c.status, categories: c.categories, personalDailyCapSeconds: c.personal_daily_cap_seconds, personalWeeklyCapSeconds: c.personal_weekly_cap_seconds, warnBeforeEach: c.warn_before_each, sourcePageId: c.source_page_id, recordedAt: atReq(c.recorded_at) })),
        exposureEntries: entries.map((e) => ({ exposureOn: e.exposure_on, focusedSeconds: e.focused_seconds, categoryKeys: e.category_keys, isCorrection: e.corrects_entry_id !== null })),
        exposureCounters: counters.map((c) => ({ exposureOn: c.exposure_on, exposureSeconds: c.exposure_seconds, sessionCount: c.session_count })),
        protectiveLocks: locks.map((l) => ({ status: l.status, trigger: l.trigger, appliedAt: l.appliedAt, releasedAt: l.releasedAt, recoveryRequirements: l.recoveryRequirements })),
      },
    } as never);
  },
});
