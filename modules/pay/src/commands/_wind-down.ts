/**
 * Inputs of `CalculateWindDown` in notice mode (17 §4.10 item 1): placement terms from 14, the trailing 28-day average
 * of this placement's paid seconds from 17's own lines, the expected-hours rule from 25 (C2, R-105). Shared by the
 * query and by `AccrueWindDown`, which recomputes with the same inputs and compares hashes.
 */
import { ok, type QueryContext, type Result } from '@pantheons/kernel';
import { canonicalJson } from '../domain/canonical';
import { calculateWindDown, calculationInputs, type ExpectedHoursRule, type WindDownInputs, type WindDownResult } from '../domain/wind-down';
import { daysBetweenDates, addDays } from '../domain/schedule';
import { q, sha256Hex, type Tx } from '../infra/db';
import { StaffingGetPlacementTerms } from '../infra/upstream';
import { readParameter } from './_shared';

export interface NoticeFacts {
  readonly placementId: string;
  readonly noticeOn: string;
  readonly endOn: string;
  readonly hoursReductionBps: number | null;
  readonly asOf: string;
}

export interface NoticeCalculation {
  readonly inputs: WindDownInputs;
  readonly result: WindDownResult;
  readonly sha256: string;
  readonly practitionerId: string;
  readonly engagementId: string;
  readonly labOrgId: string | null;
  readonly projectId: string | null;
  readonly fieldId: string | null;
  readonly currency: string;
}

export async function trailingSecondsPerWeek(tx: Tx, placementId: string, asOf: string): Promise<number> {
  const since = addDays(asOf.slice(0, 10), -28);
  const rows = await q(tx)<{ s: string | null }[]>`
    select sum(l.paid_seconds)::text as s from pay.pay_lines l join pay.pay_line_states st on st.pay_line_id = l.id
     where l.placement_id = ${placementId} and l.rate_unit = 'hour' and l.paid_seconds is not null and st.status <> 'superseded'
       and l.line_type in ('brief_time','review_time','training_time','calibration_time') and l.work_date_on > ${since}::date and l.work_date_on <= ${asOf.slice(0, 10)}::date`;
  return Math.floor(Number(rows[0]?.s ?? '0') / 4);
}

export async function expectedHoursRule(ctx: Pick<QueryContext, 'query' | 'tx' | 'getParameter' | 'now'>): Promise<Result<{ rule: ExpectedHoursRule; version: number }>> {
  const p = await readParameter(ctx, 'C2.wind_down_expected_hours_rule');
  if (!p.ok) return p;
  const v = p.value.value;
  const rule = (typeof v === 'string' ? v : 'higher_of') as ExpectedHoursRule;
  return ok({ rule: ['offer_hours', 'trailing_4_week_average', 'higher_of'].includes(rule) ? rule : 'higher_of', version: p.value.versionNo });
}

export async function calculateNotice(ctx: Pick<QueryContext, 'query' | 'tx' | 'getParameter' | 'now'>, f: NoticeFacts): Promise<Result<NoticeCalculation>> {
  const terms = await ctx.query(StaffingGetPlacementTerms, ctx.tx, { placementId: f.placementId, at: f.asOf });
  if (!terms.ok) return terms;
  const rule = await expectedHoursRule(ctx);
  if (!rule.ok) return rule;
  const trailing = await trailingSecondsPerWeek(ctx.tx, f.placementId, f.asOf);
  const t = terms.value;
  const inputs: WindDownInputs = {
    mode: 'notice', asOf: f.asOf, noticeDaysRequired: t.noticeDaysRequired, noticeDaysGiven: Math.max(0, daysBetweenDates(f.noticeOn, f.endOn)),
    hoursReductionBps: f.hoursReductionBps, expectedHoursRule: rule.value.rule, expectedHoursRuleVersion: rule.value.version,
    offerSecondsPerWeek: t.expectedSecondsPerWeek, trailingSecondsPerWeek: trailing, lockedRateMinor: BigInt(t.lockedRateMinor), lockedRateUnit: t.rateUnit,
    unitEstimateMinSeconds: t.estimateMinSeconds ?? null, unitEstimateMaxSeconds: t.estimateMaxSeconds ?? null, currency: t.currency,
  };
  const result = calculateWindDown(inputs);
  const sha256 = await sha256Hex(canonicalJson(calculationInputs(inputs, result)));
  return ok({ inputs, result, sha256, practitionerId: t.practitionerId, engagementId: t.engagementId, labOrgId: t.labOrgId ?? null, projectId: t.projectId ?? null, fieldId: t.fieldId ?? null, currency: t.currency });
}
