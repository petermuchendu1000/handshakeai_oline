/**
 * staffing.PrepareEndingNotices (14 §3.12, §4.10; A-10; C2). A delivery lead chooses scope, reason and end date
 * (default today + notice days in each placement's zone, never earlier by default); each placement in scope gets a
 * `pending` calculator row with 17's wind-down for that date. A row 17 cannot compute is returned with
 * `STAFFING.WIND_DOWN_UNAVAILABLE` and gets no notice, so the batch cannot pass the preview checklist (X8).
 */
import { defineCommand, fail, newRefCode, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { staff } from '../domain/authz';
import { defaultEndOn, ENDING_REASON_CODES, noticeKind, requiresSecondApprover, shortfallDays } from '../domain/endings';
import { STAFFING_ERRORS } from '../domain/errors';
import { readNumber, sha256Text } from '../infra/db';
import { insertBatch, insertNotice } from '../infra/endings-repo';
import { placementsWhere, type PlacementRow } from '../infra/placements-repo';
import { staffCan } from '../infra/scope';
import { windDownFor } from './_endings';
import { todayIn } from './_shared';

export const PrepareEndingNotices = defineCommand({
  name: 'staffing.PrepareEndingNotices',
  input: z
    .object({
      projectId: z.uuid(),
      engagementId: z.uuid().nullable().default(null),
      scope: z.enum(['project', 'cohort', 'named']),
      cohortCriterion: z.record(z.string(), z.string()).nullable().default(null),
      placementIds: z.array(z.uuid()).max(500).default([]),
      reasonCode: z.enum(ENDING_REASON_CODES),
      reasoning: z.string().trim().min(20).max(4000),
      endOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
      contactStaffId: z.uuid(),
      templateVersionId: z.uuid(),
      evidenceIds: z.array(z.uuid()).max(50).default([]),
    })
    .refine((v) => v.scope !== 'named' || v.placementIds.length > 0, { path: ['placementIds'] })
    .refine((v) => v.reasonCode !== 'ENG-END/quality' || (v.scope === 'named' && v.placementIds.length === 1 && v.evidenceIds.length > 0), { path: ['reasonCode'] }),
  output: z.object({
    batchId: z.uuid().nullable(),
    rows: z.array(z.object({ placementId: z.uuid(), endingNoticeId: z.uuid().nullable(), endOn: z.string(), shortfallDays: z.number().int(), windDownMinor: z.string().nullable(), errorCode: z.string().nullable() })),
    requiresSecondApprover: z.boolean(),
  }),
  consequential: false,
  errors: [STAFFING_ERRORS.windDownUnavailable.code, STAFFING_ERRORS.validation.code, STAFFING_ERRORS.evidenceRequired.code],
  authorize: staff('delivery_lead'),
  handler: async (ctx, input) => {
    const live = (await placementsWhere(ctx.tx, { projectId: input.projectId, statuses: ['onboarding', 'active'] })).filter(
      (p) => (input.engagementId === null || p.engagementId === input.engagementId) && (input.scope !== 'named' || input.placementIds.includes(p.id)),
    );
    const scoped: PlacementRow[] = input.scope === 'cohort' && input.cohortCriterion?.['engagement_id'] ? live.filter((p) => p.engagementId === input.cohortCriterion?.['engagement_id']) : live;
    if (scoped.length === 0) return fail({ ...STAFFING_ERRORS.validation, details: { reason: 'no_live_placements' } });
    const labOrgId = (scoped[0] as PlacementRow).labOrgId;
    if (scoped.some((p) => p.labOrgId !== labOrgId) || !(await staffCan(ctx.tx, 'endings:write', labOrgId))) return fail(STAFFING_ERRORS.forbidden);
    const threshold = await readNumber(ctx, 'staffing.wind_down_finance_threshold_minor');
    if (!threshold.ok) return threshold;
    const rows: { placement: PlacementRow; endOn: string; shortfall: number; wd: Awaited<ReturnType<typeof windDownFor>> }[] = [];
    for (const p of scoped) {
      const today = todayIn(ctx, p.timeZone);
      const endOn = input.endOn ?? defaultEndOn(today, p.noticeDays);
      rows.push({ placement: p, endOn, shortfall: shortfallDays(p.noticeDays, today, endOn), wd: await windDownFor(ctx, p.id, today, endOn) });
    }
    const currency = (scoped[0] as PlacementRow).currency;
    const total = rows.reduce((n, r) => n + (r.wd.ok ? BigInt(r.wd.value.amountMinor) : 0n), 0n);
    const second = requiresSecondApprover(rows.map((r) => ({ shortfallDays: r.shortfall })), input.reasonCode, total, BigInt(threshold.value));
    return ctx.asWriter('staffing', async (w) => {
      const batchId = await insertBatch(w, {
        labOrgId, projectId: input.projectId, engagementId: input.engagementId, scope: input.scope, cohortCriterion: input.cohortCriterion, reasonCode: input.reasonCode,
        reasoningSha256: await sha256Text(w, input.reasoning), proposedEndOn: input.endOn ?? (rows[0] as { endOn: string }).endOn, requiresSecondApprover: second,
        totalWindDownMinor: total.toString(), currency, contactStaffId: input.contactStaffId, preparedBy: ctx.actor.userId as string, templateVersionId: input.templateVersionId,
      });
      const out = [];
      for (const r of rows) {
        if (!r.wd.ok) {
          out.push({ placementId: r.placement.id, endingNoticeId: null, endOn: r.endOn, shortfallDays: r.shortfall, windDownMinor: null, errorCode: r.wd.error.code });
          continue;
        }
        const today = todayIn(ctx, r.placement.timeZone);
        const id = await insertNotice(w, {
          ref: newRefCode('EN'), labOrgId, batchId, placementId: r.placement.id, practitionerId: r.placement.practitionerId,
          kind: noticeKind(input.reasonCode, r.placement.status, r.shortfall, today, r.endOn), reasonCode: input.reasonCode, endOn: r.endOn, noticeDaysRequired: r.placement.noticeDays,
          shortfallDays: r.shortfall, lostWeeklySeconds: null, expectedHoursBasis: r.wd.value.expectedHoursBasis, expectedWeeklySecondsOffer: r.placement.expectedWeeklySeconds,
          expectedWeeklySecondsTrailing: r.wd.value.expectedWeeklySecondsTrailing, windDownMinor: r.wd.value.amountMinor, currency: r.wd.value.currency,
          windDownCalcSha256: r.wd.value.calculationSha256, windDownRuleVersion: r.wd.value.ruleVersion, evidenceIds: input.evidenceIds, contactStaffId: input.contactStaffId,
        });
        out.push({ placementId: r.placement.id, endingNoticeId: id, endOn: r.endOn, shortfallDays: r.shortfall, windDownMinor: r.wd.value.amountMinor, errorCode: null });
      }
      await ctx.recordAudit({ action: 'create', objectType: 'ending_notice_batch', objectId: batchId, labOrgId, details: { scope: input.scope, reason_code: input.reasonCode, rows: rows.length } });
      return ok({ batchId, rows: out, requiresSecondApprover: second });
    });
  },
});
