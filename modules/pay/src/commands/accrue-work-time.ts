/**
 * pay.AccrueWorkTime (17 §4.1, §5.1; C1, C3, C14, C18): one line set per closed work session for a paid subject.
 * Priced at the higher of the session's rate snapshot and the placement's locked rate at `closed_at` (35 R-046);
 * paid seconds = min(credited, published cap); protected work adds a premium line; per-unit cards pay an overrun
 * top-up to the cap. Idempotent on `(work_session, id, line_type, 0)`; a duplicate delivery returns the lines.
 */
import { paySubjectSchema } from '@pantheons/contracts/pay';
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isPayJobOrConsumer } from '../domain/authz';
import { billableClassFor, firstStatusFor, priceSession, type SubmittedTimePolicy } from '../domain/pricing';
import { PAY_ERRORS } from '../domain/errors';
import { utcDateOf } from '../domain/schedule';
import type { NewLine } from '../infra/lines';
import { linesByBrief, linesBySource } from '../infra/lines';
import { newId } from '../infra/db';
import { cardById, getRateCard, type ResolvedCard } from '../infra/rates';
import { RecordGetLevel, StaffingGetPlacementSummary, StaffingGetPlacementTerms } from '../infra/upstream';
import { accrueLine, guarded, openCycle, payFail, textParam } from './_shared';
import { ensurePayeeFor, payCountryOf } from './_payees';

const uuid = z.uuid();

export const accrueWorkTimeInput = z.object({
  workSessionId: uuid,
  practitionerId: uuid,
  subjectType: z.enum(['brief', 'review', 'training_module', 'calibration_round', 'screening_conversation']),
  subjectId: uuid,
  reviewKind: z.enum(['review', 'challenge', 'adjudication']).nullable().default(null),
  isRework: z.boolean().default(false),
  placementId: uuid.nullable().default(null),
  engagementId: uuid.nullable().default(null),
  projectId: uuid.nullable().default(null),
  labOrgId: uuid.nullable().default(null),
  fieldId: uuid.nullable().default(null),
  briefId: uuid.nullable().default(null),
  paySubject: paySubjectSchema,
  creditedSeconds: z.number().int().nonnegative(),
  estimateMinSeconds: z.number().int().nonnegative().nullable().default(null),
  estimateMaxSeconds: z.number().int().nonnegative().nullable().default(null),
  rateQuoteId: uuid.nullable().default(null),
  isProtected: z.boolean().default(false),
  closedAt: z.string(),
  workDateOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
  causeEventId: uuid.nullable().default(null),
});

export const AccrueWorkTime = defineCommand({
  name: 'pay.AccrueWorkTime',
  input: accrueWorkTimeInput,
  output: z.object({ lineIds: z.array(uuid), created: z.boolean() }),
  consequential: false,
  errors: [PAY_ERRORS.rateCardMissing.code, PAY_ERRORS.noOpenCycle.code, PAY_ERRORS.dependency.code],
  authorize: (actor) => isPayJobOrConsumer(actor),
  handler: (ctx, input) =>
    guarded(async () => {
      const existing = (await linesBySource(ctx.tx, 'work_session', input.workSessionId)).filter((l) => l.revision === 0);
      if (existing.length > 0) return ok({ lineIds: existing.map((l) => l.id), created: false });
      if (input.creditedSeconds === 0) return ok({ lineIds: [], created: false });

      let lockedRateMinor: bigint | null = null;
      let lockedUnit: string | null = null;
      // 15 holds no field on a session, item or submission and may not read 14's (R-021), so the field comes from
      // the placement. Fail closed when it cannot be read: a field-rated card must never be chosen by guess (AP11).
      let fieldId = input.fieldId;
      if (input.placementId !== null) {
        const terms = await ctx.query(StaffingGetPlacementTerms, ctx.tx, { placementId: input.placementId, at: input.closedAt });
        if (!terms.ok) return terms; // never priced on a guess (AP11); the event is retried
        lockedRateMinor = BigInt(terms.value.lockedRate.amountMinor);
        lockedUnit = terms.value.rateUnit;
        if (fieldId === null) {
          const summary = await ctx.query(StaffingGetPlacementSummary, ctx.tx, { placementId: input.placementId });
          if (!summary.ok) return summary;
          fieldId = summary.value.fieldId;
        }
      }

      let level: string | null = null;
      if (fieldId !== null) {
        const lv = await ctx.query(RecordGetLevel, ctx.tx, { practitionerId: input.practitionerId, fieldId });
        if (lv.ok) level = lv.value.field?.levelCode ?? null;
        else if (input.placementId === null) return lv; // non-placement work prices by level (C18)
      }

      let card: ResolvedCard | null = input.rateQuoteId !== null ? await cardById(ctx.tx, input.rateQuoteId) : null;
      card ??= await getRateCard(ctx.tx, { paySubject: input.paySubject, fieldId, level, payLocationGroup: null, at: input.closedAt });
      card ??= await getRateCard(ctx.tx, { paySubject: input.paySubject, fieldId: null, level: null, payLocationGroup: null, at: input.closedAt });
      if (card === null) return payFail('rateCardMissing', { paySubject: input.paySubject });

      const cycle = await openCycle(ctx.tx);
      if (cycle === null) return payFail('noOpenCycle');
      const policyR = await textParam(ctx, 'pay.submitted_time_payable_policy');
      if (!policyR.ok) return policyR;
      const policy = policyR.value as SubmittedTimePolicy;

      const briefId = input.briefId ?? (input.subjectType === 'brief' ? input.subjectId : null);
      const unitLine = card.rateUnit !== 'hour' && briefId !== null ? (await linesByBrief(ctx.tx, briefId)).find((l) => l.lineType === 'brief_unit') : undefined;
      const priced = priceSession({
        subjectType: input.subjectType, paySubject: input.paySubject, creditedSeconds: input.creditedSeconds,
        estimateMinSeconds: input.estimateMinSeconds, estimateMaxSeconds: input.estimateMaxSeconds, isProtected: input.isProtected, card,
        snapshotRateMinor: card.rateMinor, lockedRateMinor: lockedUnit === card.rateUnit ? lockedRateMinor : null, unitAmountMinor: unitLine?.amountMinor ?? null,
      });
      const workDateOn = input.workDateOn ?? utcDateOf(input.closedAt);
      const onClient = input.engagementId !== null && input.labOrgId !== null;
      const country = await payCountryOf(ctx, input.practitionerId);
      return ctx.asWriter('pay', async (w) => {
        await ensurePayeeFor(w, input.practitionerId, card.currency, country);
        const ids: string[] = [];
        for (const p of priced.lines) {
          const id = newId(ctx.now);
          const baseId = p.baseIndex !== null ? (ids[p.baseIndex] ?? null) : null;
          const line: NewLine = {
            id, practitionerId: input.practitionerId, lineType: p.lineType, direction: 'credit', sourceType: 'work_session',
            sourceId: input.workSessionId, revision: 0, correctsLineId: null, cycleId: cycle.id, workDateOn,
            placementId: input.placementId, engagementId: input.engagementId, projectId: input.projectId, labOrgId: input.labOrgId,
            briefId, fieldId, level,
            rateSource: p.rateMinor === null ? 'formula' : input.placementId !== null ? 'placement_locked' : 'rate_card',
            rateCardId: card.rateCardId, rateMethodVersionId: card.rateMethodVersionId, rateMinor: p.rateMinor, rateUnit: p.rateUnit,
            loggedSeconds: p.loggedSeconds, paidSeconds: p.paidSeconds, capSeconds: p.capSeconds,
            estimateMinSeconds: input.estimateMinSeconds ?? card.estimateMinSeconds, estimateMaxSeconds: input.estimateMaxSeconds ?? card.estimateMaxSeconds,
            units: p.units, premiumBps: p.premiumBps, baseLineId: baseId, amountMinor: p.amountMinor, currency: card.currency,
            billableClass: billableClassFor(p.lineType, onClient),
            explanationCode: priced.rateBelowLock && p.baseIndex === null ? 'priced_at_lock' : p.explanationCode,
            decisionRecordId: null, fraudFindingId: null,
          };
          if (line.amountMinor === 0n) continue;
          const first = p.lineType === 'protected_premium' && ids.length > 0 ? firstStatusFor(priced.lines[0]?.lineType ?? p.lineType, policy) : firstStatusFor(p.lineType, policy);
          const r = await accrueLine(ctx, w, line, first, { causeEventId: input.causeEventId, cutoffAt: cycle.cutoffAt });
          if (!r.ok) return r;
          ids.push(r.value.id);
        }
        return ok({ lineIds: ids, created: true });
      });
    }),
});
