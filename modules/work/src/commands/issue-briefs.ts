/**
 * Briefs issued by other modules' events (15 §3.3, §4.12, §5.1): paid qualification runs (E-12, from
 * `vetting.qualification_attempt.started`), calibration rounds (E-20, E-22, from `quality.calibration_round.issued`,
 * 35 R-037), expert-ceiling samples (16 study, 35 R-047, R-070) and the gold-check pool (35 R-047). Each is
 * idempotent: a redelivered event finds the briefs it created and returns them.
 */
import { defineCommand, fail, ok, toUuid, type CommandContext, type DbTransaction } from '@pantheons/kernel';
import { sqlOf } from '@pantheons/db';
import { z } from 'zod';
import { WORK_ERRORS } from '../domain/errors';
import { qualificationReservationUntil, slideReservation } from '../domain/reservation';
import { WorkBriefReserved } from '../events';
import { briefsWhere, ensureDraft, findItem, insertBrief, lockItemsById } from '../infra/briefs';
import { findConfig, setItemStatus } from '../infra/catalogue';
import { findEligibility } from '../infra/eligibility';
import { readNumbers } from '../infra/parameters';
import { ITEM_COLUMNS, toItem, type BriefRow, type ItemRow, type RawRow } from '../infra/rows';
import { pinnedStandard, qualificationRunSpec, rateCard } from '../infra/upstream';
import { isSystemActor, typed } from './_shared';

const issuedOutput = z.object({ briefIds: z.array(z.uuid()), created: z.number().int().nonnegative() });

async function emitReserved(ctx: CommandContext, b: BriefRow) {
  return ctx.emit(
    WorkBriefReserved,
    {
      brief_id: typed.brief(b.id),
      item_id: typed.item(b.itemId),
      purpose: b.purpose,
      engagement_id: b.engagementId,
      ...(b.qualificationAttemptId ? { qualification_attempt_id: b.qualificationAttemptId } : {}),
      ...(b.calibrationRoundId ? { calibration_round_id: b.calibrationRoundId } : {}),
      standard_version_id: b.standardVersionId,
      reserved_until: b.reservedUntil,
    },
    { aggregateId: b.id, tenantId: b.labOrgId, subjectPractitionerId: b.practitionerId },
  );
}

/** Items of a platform pool the practitioner has never been issued, locked; shared sets take no slot. */
async function unseenPoolItems(w: DbTransaction, poolType: 'qualification' | 'calibration', poolId: string, practitionerId: string, limit: number): Promise<ItemRow[]> {
  const sql = sqlOf(w);
  const rows = await sql<RawRow[]>`
    select ${sql.unsafe(ITEM_COLUMNS)} from work.items i
     where i.pool_type = ${poolType} and i.pool_id = ${poolId} and i.status in ('queued','in_work','authored','finalised')
       and not exists (select 1 from work.briefs b where b.item_id = i.id and b.practitioner_id = ${practitionerId})
     order by i.priority desc, i.id limit ${limit} for update of i skip locked`;
  return rows.map(toItem);
}

/**
 * IssueQualificationBriefs (§4.12): N briefs from the qualification's platform pool, purpose `qualification`,
 * reserved for `work.qualification_reservation_days`, with 12's rate snapshot and cap. `POOL_EXHAUSTED` alerts 12.
 */
export const IssueQualificationBriefs = defineCommand({
  name: 'work.IssueQualificationBriefs',
  input: z.object({ attemptId: z.string().min(1) }),
  output: issuedOutput,
  consequential: false,
  errors: [WORK_ERRORS.poolExhausted.code],
  authorize: isSystemActor,
  handler: async (ctx, input) => {
    const attemptId = toUuid(input.attemptId);
    const p = await readNumbers(ctx, ['work.qualification_reservation_days']);
    if (!p.ok) return p;
    const spec = await qualificationRunSpec(ctx.query, ctx.tx, { attemptId });
    if (!spec.ok) return fail({ code: 'WORK.QUALIFICATION_SPEC_UNAVAILABLE', category: 'dependency', details: { cause: spec.code } });
    const s = spec.value;
    return ctx.asWriter('work', async (w) => {
      const existing = await briefsWhere(w, { qualificationAttemptId: attemptId });
      if (existing.length >= s.briefCount) return ok({ briefIds: existing.map((b) => b.id), created: 0 });
      const items = await unseenPoolItems(w, 'qualification', s.poolId, toUuid(s.practitionerId), s.briefCount - existing.length);
      if (items.length < s.briefCount - existing.length) return fail({ ...WORK_ERRORS.poolExhausted, details: { needed: s.briefCount - existing.length, found: items.length } });
      const until = qualificationReservationUntil(ctx.now, p.value['work.qualification_reservation_days']);
      const created: BriefRow[] = [];
      let slot = existing.length;
      for (const item of items) {
        // 12 names the pool and the brief types; each pool item carries its own published configuration.
        const config = await findConfig(w, item.briefConfigVersionId);
        if (!config || config.status !== 'published') return fail(WORK_ERRORS.configNotPublished);
        if (s.briefTypeIds.length > 0 && !s.briefTypeIds.includes(config.briefTypeId)) return fail(WORK_ERRORS.configNotPublished);
        const card = await rateCard(ctx.query, w, { purpose: 'qualification', briefTypeCode: config.briefTypeCode, at: ctx.now, estimateMaxSeconds: config.estimateMaxSeconds });
        if (!card.ok) return fail({ ...WORK_ERRORS.rateUnresolved, details: { cause: card.code } });
        slot += 1;
        const b = await insertBrief(w, {
          labOrgId: item.labOrgId,
          itemId: item.id,
          practitionerId: toUuid(s.practitionerId),
          purpose: 'qualification',
          role: 'author',
          slotNo: slot,
          engagementId: null,
          placementId: null,
          qualificationAttemptId: attemptId,
          calibrationRoundId: null,
          briefTypeVersionId: config.briefTypeVersionId,
          briefConfigVersionId: config.id,
          standardVersionId: toUuid(s.standardVersionId),
          estimateMinSeconds: config.estimateMinSeconds,
          estimateMaxSeconds: config.estimateMaxSeconds,
          rateMinor: card.value.rate.amountMinor,
          rateUnit: card.value.rate.unit,
          currency: card.value.rate.currency,
          capSeconds: card.value.capSeconds,
          protectedCategory: item.protectedCategory,
          reservedAt: ctx.now,
          reservedUntil: until,
        });
        await ensureDraft(w, b);
        const e = await emitReserved(ctx, b);
        if (!e.ok) return e;
        created.push(b);
      }
      return ok({ briefIds: [...existing, ...created].map((b) => b.id), created: created.length });
    });
  },
});

/**
 * IssueCalibrationBriefs (35 R-037): briefs over the round's calibration items for a practitioner whose placement has
 * started (training and calibration need no `ready_at`, 35 R-040). [decided in build] The round's `gold_item_ids`
 * are read as the work items 16 copies into the calibration pool; the rate snapshot is the placement's locked rate
 * and the cap comes from 17's rate card for subject `calibration`.
 */
export const IssueCalibrationBriefs = defineCommand({
  name: 'work.IssueCalibrationBriefs',
  input: z.object({ calibrationRoundId: z.string().min(1), practitionerId: z.string().min(1), engagementId: z.string().min(1), itemIds: z.array(z.string().min(1)).min(1).max(200) }),
  output: issuedOutput,
  consequential: false,
  errors: [WORK_ERRORS.notEligible.code],
  authorize: isSystemActor,
  handler: async (ctx, input) => {
    const roundId = toUuid(input.calibrationRoundId);
    const pid = toUuid(input.practitionerId);
    const engagementId = toUuid(input.engagementId);
    const p = await readNumbers(ctx, ['work.reservation_window_minutes']);
    if (!p.ok) return p;
    return ctx.asWriter('work', async (w) => {
      const existing = await briefsWhere(w, { calibrationRoundId: roundId });
      const mine = existing.filter((b) => b.practitionerId === pid);
      if (mine.length > 0) return ok({ briefIds: mine.map((b) => b.id), created: 0 });
      const facts = await findEligibility(w, pid, engagementId);
      if (!facts || facts.placementStatus !== 'active' || !facts.lockedRateMinor || !facts.rateUnit || !facts.currency) return fail(WORK_ERRORS.notEligible);
      const standard = await pinnedStandard(ctx.query, w, { engagementId, at: ctx.now });
      if (!standard.ok) return fail({ ...WORK_ERRORS.standardUnresolved, details: { cause: standard.code } });
      const items = await lockItemsById(w, input.itemIds.map(toUuid));
      const created: BriefRow[] = [];
      for (const item of items) {
        const config = await findConfig(w, item.briefConfigVersionId);
        if (!config || config.status !== 'published') continue;
        const card = await rateCard(ctx.query, w, { purpose: 'calibration', briefTypeCode: config.briefTypeCode, at: ctx.now, estimateMaxSeconds: config.estimateMaxSeconds });
        if (!card.ok) return fail({ ...WORK_ERRORS.rateUnresolved, details: { cause: card.code } });
        const b = await insertBrief(w, {
          labOrgId: item.labOrgId,
          itemId: item.id,
          practitionerId: pid,
          purpose: 'calibration',
          role: 'author',
          slotNo: created.length + 1,
          engagementId,
          placementId: facts.placementId,
          qualificationAttemptId: null,
          calibrationRoundId: roundId,
          briefTypeVersionId: config.briefTypeVersionId,
          briefConfigVersionId: config.id,
          standardVersionId: toUuid(standard.value.standardVersionId),
          estimateMinSeconds: config.estimateMinSeconds,
          estimateMaxSeconds: config.estimateMaxSeconds,
          rateMinor: facts.lockedRateMinor,
          rateUnit: facts.rateUnit as 'hour',
          currency: facts.currency,
          capSeconds: card.value.capSeconds,
          protectedCategory: item.protectedCategory,
          reservedAt: ctx.now,
          reservedUntil: slideReservation(ctx.now, p.value['work.reservation_window_minutes']),
        });
        await ensureDraft(w, b);
        const e = await emitReserved(ctx, b);
        if (!e.ok) return e;
        created.push(b);
      }
      if (created.length === 0) return fail(WORK_ERRORS.notEligible);
      return ok({ briefIds: created.map((b) => b.id), created: created.length });
    });
  },
});

/**
 * IssueCeilingBriefs (35 R-047, R-070): `ceiling_rater` briefs, purpose `ceiling`, over already-authored items for
 * practitioners eligible on the item's engagement. A brief type must list `ceiling` among its allowed purposes; the
 * seeded types do not yet (15 §2.3.7), so such a request is refused as NOT_ELIGIBLE rather than issued.
 */
export const IssueCeilingBriefs = defineCommand({
  name: 'work.IssueCeilingBriefs',
  input: z.object({ sampleRequestId: z.string().min(1), practitionerIds: z.array(z.string().min(1)).min(1).max(50), itemIds: z.array(z.string().min(1)).min(1).max(500) }),
  output: issuedOutput,
  consequential: false,
  errors: [WORK_ERRORS.notEligible.code],
  authorize: isSystemActor,
  handler: async (ctx, input) => {
    const p = await readNumbers(ctx, ['work.reservation_window_minutes']);
    if (!p.ok) return p;
    return ctx.asWriter('work', async (w) => {
      const created: BriefRow[] = [];
      for (const rawItem of input.itemIds) {
        const item = await findItem(w, toUuid(rawItem), true);
        if (!item || item.engagementId === null) continue;
        const allowed = await sqlOf(w)<{ ok: boolean }[]>`select 'ceiling' = any(allowed_purposes) as ok from work.brief_types where id = ${item.briefTypeId}`;
        if (!allowed[0]?.ok) return fail({ ...WORK_ERRORS.notEligible, details: { reason: 'purpose_not_allowed', purpose: 'ceiling' } });
        const config = await findConfig(w, item.briefConfigVersionId);
        if (!config) continue;
        for (const rawPid of input.practitionerIds) {
          const pid = toUuid(rawPid);
          const already = await briefsWhere(w, { itemId: item.id });
          if (already.some((b) => b.practitionerId === pid)) continue;
          const facts = await findEligibility(w, pid, item.engagementId);
          if (!facts || facts.placementStatus !== 'active' || !facts.lockedRateMinor || !facts.rateUnit || !facts.currency) continue;
          const standard = await pinnedStandard(ctx.query, w, { engagementId: item.engagementId, at: ctx.now });
          const card = await rateCard(ctx.query, w, { purpose: 'ceiling', briefTypeCode: config.briefTypeCode, at: ctx.now, estimateMaxSeconds: config.estimateMaxSeconds });
          if (!standard.ok || !card.ok) return fail(WORK_ERRORS.rateUnresolved);
          const b = await insertBrief(w, {
            labOrgId: item.labOrgId,
            itemId: item.id,
            practitionerId: pid,
            purpose: 'ceiling',
            role: 'ceiling_rater',
            slotNo: item.authoringsSubmitted + created.length + 1,
            engagementId: item.engagementId,
            placementId: facts.placementId,
            qualificationAttemptId: null,
            calibrationRoundId: null,
            briefTypeVersionId: config.briefTypeVersionId,
            briefConfigVersionId: config.id,
            standardVersionId: toUuid(standard.value.standardVersionId),
            estimateMinSeconds: config.estimateMinSeconds,
            estimateMaxSeconds: config.estimateMaxSeconds,
            rateMinor: facts.lockedRateMinor,
            rateUnit: facts.rateUnit as 'hour',
            currency: facts.currency,
            capSeconds: card.value.capSeconds,
            protectedCategory: item.protectedCategory,
            reservedAt: ctx.now,
            reservedUntil: slideReservation(ctx.now, p.value['work.reservation_window_minutes']),
          });
          await ensureDraft(w, b);
          const e = await emitReserved(ctx, b);
          if (!e.ok) return e;
          created.push(b);
        }
      }
      return ok({ briefIds: created.map((b) => b.id), created: created.length });
    });
  },
});

/**
 * RefreshGoldCheckPool (35 R-047): a retired gold item's work-item copy leaves every pool (withdrawn, active briefs
 * voided with time paid); additions arrive as items 16 imports into the pool (ImportItems), so a published set needs
 * no action here.
 */
export const RefreshGoldCheckPool = defineCommand({
  name: 'work.RefreshGoldCheckPool',
  input: z.object({ goldSetVersionId: z.string().min(1).nullable().default(null), retiredItemIds: z.array(z.string().min(1)).max(500).default([]) }),
  output: z.object({ withdrawn: z.number().int().nonnegative() }),
  consequential: false,
  authorize: isSystemActor,
  handler: async (ctx, input) =>
    ctx.asWriter('work', async (w) => {
      let withdrawn = 0;
      for (const raw of input.retiredItemIds) {
        const changed = await setItemStatus(w, toUuid(raw), ['queued', 'in_work', 'authored'], 'withdrawn', { withdrawnReason: 'Reference verdict retired' });
        if (changed) withdrawn += 1;
      }
      return ok({ withdrawn });
    }),
});
