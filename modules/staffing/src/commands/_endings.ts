/**
 * The ending-notice workflow step (14 §3.13, §4.10; C2, C4, X8) and the batch pass shared by IssueEndingNotices,
 * ApproveEndingNotices, RetryBlockedNotices and job `staffing.issue_ending_notices` (IssueEndingNoticesWorkflow,
 * R-134). Every check runs before the first write, so a refusal changes nothing and the pass records the notice
 * as `blocked` with the code (nothing is sent with a wrong or missing number, X8).
 */
import { fail, formatTypedId, ok, type CommandContext, type ErrorCode, type Result } from '@pantheons/kernel';
import { StaffingPlacementEndingNoticeIssued } from '@pantheons/contracts/staffing';
import { batchStatusAfter, shortfallDays, windDownUsable } from '../domain/endings';
import { STAFFING_ERRORS } from '../domain/errors';
import { sql } from '../infra/db';
import { callExternal, PayCalculateWindDown, type WindDownResult } from '../infra/external';
import { findBatch, findNotice, issueNotice, noticesWhere, openAccountReview, setBatchStatus, setNoticeClock, setNoticeStatus, startNoticeClock } from '../infra/endings-repo';
import { findPlacement, setPlacementStatus } from '../infra/placements-repo';
import { decide, todayIn } from './_shared';

export async function windDownFor(ctx: CommandContext, placementId: string, issuedOn: string, endOn: string, lostWeeklySeconds?: number): Promise<Result<WindDownResult>> {
  return callExternal(ctx, PayCalculateWindDown, { mode: 'notice', placementId, issuedOn, endOn, ...(lostWeeklySeconds ? { lostWeeklySeconds } : {}) }, { code: STAFFING_ERRORS.windDownUnavailable.code, category: 'dependency' });
}

async function clockDefined(ctx: CommandContext): Promise<boolean> {
  const rows = await sql(ctx.tx)<{ n: number }[]>`select count(*)::int as n from platform.sla_definitions where clock_code = 'SLA-NOTICE' and status = 'active'`;
  return (rows[0]?.n ?? 0) > 0;
}

/** Issues one pending notice of an approved batch. */
export async function issueOne(ctx: CommandContext, noticeId: string): Promise<Result<{ issued: boolean }>> {
  const notice = await ctx.asWriter('staffing', (w) => findNotice(w, noticeId));
  if (!notice) return fail(STAFFING_ERRORS.notFound);
  if (notice.status !== 'pending') return ok({ issued: false });
  const batch = await ctx.asWriter('staffing', (w) => findBatch(w, notice.batchId));
  if (!batch || !['approved', 'issuing', 'partially_blocked'].includes(batch.status) || batch.approvalDrId === null) return fail(STAFFING_ERRORS.invalidTransition);
  const placement = await ctx.asWriter('staffing', (w) => findPlacement(w, notice.placementId));
  if (!placement || !['onboarding', 'active'].includes(placement.status)) return fail(STAFFING_ERRORS.invalidTransition);
  const issuedOn = todayIn(ctx, placement.timeZone);
  const endOn = notice.endOn < issuedOn ? issuedOn : notice.endOn;
  // X8: recompute at issue time; any error blocks this notice. A planned end or the practitioner's own request owes
  // no wind-down ("Not applicable: this engagement reached its planned end date", §4.10 item 6).
  const owesNone = notice.kind === 'planned_end' || notice.kind === 'practitioner_request';
  const wd: Result<WindDownResult> = owesNone
    ? ok({ amountMinor: '0', currency: notice.currency, noticeDaysRequired: notice.noticeDaysRequired, noticeDaysGiven: notice.noticeDaysRequired, shortfallDays: 0, expectedHoursBasis: notice.expectedHoursBasis as WindDownResult['expectedHoursBasis'], expectedWeeklySecondsOffer: notice.expectedWeeklySecondsOffer, expectedWeeklySecondsTrailing: notice.expectedWeeklySecondsTrailing, ruleVersion: notice.windDownRuleVersion, calculationSha256: notice.windDownCalcSha256 ?? '0'.repeat(64) })
    : await windDownFor(ctx, placement.id, issuedOn, endOn, notice.lostWeeklySeconds ?? undefined);
  if (!wd.ok) return wd;
  const shortfall = owesNone ? 0 : shortfallDays(notice.noticeDaysRequired, issuedOn, endOn);
  // The amount on the notice is a floor (R-102): never below what the calculator showed when the batch was approved.
  const amount = BigInt(wd.value.amountMinor) > BigInt(notice.windDownMinor) ? wd.value.amountMinor : notice.windDownMinor;
  if (!windDownUsable(shortfall, BigInt(amount), wd.value.calculationSha256)) return fail(STAFFING_ERRORS.windDownUnavailable);
  if (!(await clockDefined(ctx))) return fail({ code: 'PLATFORM.DEFINITION_MISSING' as ErrorCode, category: 'dependency', details: { clock: 'SLA-NOTICE' } });
  const quality = notice.reasonCode === 'ENG-END/quality';
  if (quality && notice.evidenceIds.length === 0) return fail(STAFFING_ERRORS.evidenceRequired);
  if (quality) {
    const fn = await sql(ctx.tx)<{ fn: string | null }[]>`select to_regprocedure('standing.open_account_review(jsonb)')::text as fn`;
    if (!fn[0]?.fn) return fail(STAFFING_ERRORS.accountReviewUnavailable);
  }
  const dr = await decide(ctx, {
    action: `ENG-END/${notice.kind === 'hours_reduction' ? 'hours_reduced' : notice.reasonCode.split('/')[1] ?? 'notice'}` as `${string}/${string}`,
    reasonCode: notice.reasonCode,
    reasoning: 'Ending notice issued under the approved batch, with the wind-down amount computed at issue (Notice and Wind-Down Pay).',
    subject: { type: 'ending_notice', id: notice.id }, subjectPractitionerId: notice.practitionerId, labOrgId: notice.labOrgId, commitments: quality ? ['C2', 'C4'] : ['C2'],
    authorisedByDrId: batch.approvalDrId, evidence: notice.evidenceIds.map((id) => ({ evidenceItemId: id, visible: true })),
    facts: { end_on: endOn, issued_on: issuedOn, shortfall_days: shortfall, wind_down_minor: amount, currency: wd.value.currency, calc_sha256: wd.value.calculationSha256 },
  });
  if (!dr.ok) return dr;
  return ctx.asWriter('staffing', async (w) => {
    const reviewId = quality ? await openAccountReview(w, { practitionerId: notice.practitionerId, evidenceIds: notice.evidenceIds, decisionRecordId: dr.value, source: 'staffing.ending_notice', subjectId: notice.id }) : null;
    if (quality && reviewId === null) return fail(STAFFING_ERRORS.accountReviewUnavailable);
    if (!(await issueNotice(w, notice.id, { issuedAt: ctx.now, issuedOn, endOn, shortfallDays: shortfall, windDownMinor: amount, calcSha: owesNone ? notice.windDownCalcSha256 : wd.value.calculationSha256, ruleVersion: wd.value.ruleVersion, basis: wd.value.expectedHoursBasis, trailing: wd.value.expectedWeeklySecondsTrailing, drId: dr.value, accountReviewId: reviewId }))) {
      return ok({ issued: false });
    }
    const clockId = await startNoticeClock(w, { noticeId: notice.id, labOrgId: notice.labOrgId, practitionerId: notice.practitionerId, targetDays: notice.noticeDaysRequired, dueAt: `${endOn}T23:59:59Z`, drId: dr.value, correlationId: ctx.actor.correlationId });
    await setNoticeClock(w, notice.id, clockId);
    if (notice.kind !== 'hours_reduction') await setPlacementStatus(w, placement.id, ['onboarding', 'active'], 'ending', { activeEndingNoticeId: notice.id });
    await ctx.recordAudit({ action: 'publish', objectType: 'ending_notice', objectId: notice.id, objectRef: notice.ref, labOrgId: notice.labOrgId, subjectPractitionerId: notice.practitionerId, decisionRecordId: dr.value, clientVisibility: 'aggregate_only' });
    const e = await ctx.emit(
      StaffingPlacementEndingNoticeIssued,
      {
        ending_notice_id: formatTypedId('enn', notice.id), placement_id: formatTypedId('plc', placement.id), kind: notice.kind, reason_code: notice.reasonCode, notice_on: issuedOn, end_on: endOn,
        notice_days_required: notice.noticeDaysRequired, notice_days_given: Math.max(0, notice.noticeDaysRequired - shortfall), shortfall_days: shortfall,
        wind_down: { amount_minor: amount, currency: wd.value.currency }, wind_down_calc_sha256: wd.value.calculationSha256, decision_record_id: dr.value,
      },
      { aggregateId: notice.id, tenantId: notice.labOrgId, subjectPractitionerId: notice.practitionerId, decisionRecordId: dr.value },
    );
    return e.ok ? ok({ issued: true }) : e;
  });
}

/** One workflow pass over a batch: each pending notice issued or blocked with its code; then the batch status. */
export async function runBatch(ctx: CommandContext, batchId: string): Promise<Result<{ issued: number; blocked: number; status: string }>> {
  const batch = await ctx.asWriter('staffing', (w) => findBatch(w, batchId, true));
  if (!batch) return fail(STAFFING_ERRORS.notFound);
  if (!['approved', 'issuing', 'partially_blocked'].includes(batch.status)) return ok({ issued: 0, blocked: 0, status: batch.status });
  await ctx.asWriter('staffing', (w) => setBatchStatus(w, batch.id, ['approved', 'partially_blocked'], 'issuing'));
  let issued = 0;
  let blocked = 0;
  for (const n of await ctx.asWriter('staffing', (w) => noticesWhere(w, { batchId, statuses: ['pending'] }))) {
    const r = await issueOne(ctx, n.id);
    if (r.ok) {
      if (r.value.issued) issued += 1;
    } else {
      blocked += 1;
      await ctx.asWriter('staffing', (w) => setNoticeStatus(w, n.id, ['pending'], 'blocked', r.error.code));
    }
  }
  const statuses = (await ctx.asWriter('staffing', (w) => noticesWhere(w, { batchId }))).map((x) => x.status);
  const status = batchStatusAfter(statuses);
  if (status !== 'issuing') await ctx.asWriter('staffing', (w) => setBatchStatus(w, batch.id, ['issuing'], status));
  return ok({ issued, blocked, status });
}
