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
import { goldItemWorkItems, pinnedStandard, qualificationRunSpec, rateCard } from '../infra/upstream';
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
 * started (training and calibration need no `ready_at`, 35 R-040). The rate snapshot is the placement's locked rate
 * and the cap comes from 17's rate card for subject `calibration`.
 *
 * **The input is gold item ids, not work item ids**, because that is what `quality.calibration_round.issued`
 * carries (`gold_item_ids`; 16 §5.3 line 2196) and what 15 §5.2 line 1106 describes — "Briefs over the round's
 * **gold items**". They are different id spaces, exactly as in `RefreshGoldCheckPool` below, so the mapping is
 * asked for through 16's published `ListGoldItemWorkItems` and the command fails closed when 16 cannot answer.
 *
 * It did not do that, and the consequence was silent: the ids went straight to `lockItemsById`, which looks up
 * `work.items.id`, so it matched nothing, the loop never ran, and the command returned
 * `ok({ briefIds: [], created: 0 })` — **no calibration brief was ever issued on E-20 or E-22**, with no error
 * anywhere. The `[decided in build]` note that used to sit here asserted the premise that made it look right —
 * that the round's `gold_item_ids` "are read as the work items 16 copies into the calibration pool" — and that
 * premise is false: nothing copies items into a calibration pool, and `pool_type = 'calibration'` is admitted by
 * the enum and reached by no path at all.
 */
export const IssueCalibrationBriefs = defineCommand({
  name: 'work.IssueCalibrationBriefs',
  input: z.object({ calibrationRoundId: z.string().min(1), practitionerId: z.string().min(1), engagementId: z.string().min(1), goldItemIds: z.array(z.string().min(1)).min(1).max(200) }),
  output: issuedOutput,
  consequential: false,
  // `poolExhausted` and `GOLD_ITEMS_UNAVAILABLE` are declared because the command now returns them: silently
  // answering `ok` with no briefs is what hid this defect, so both outcomes are codes a caller can see.
  errors: [WORK_ERRORS.notEligible.code, WORK_ERRORS.poolExhausted.code, WORK_ERRORS.rateUnresolved.code, WORK_ERRORS.standardUnresolved.code, 'WORK.GOLD_ITEMS_UNAVAILABLE'],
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
      // 16's gold item ids resolved to 15's work item ids before anything is locked; failing closed rather than
      // locking an id of the wrong space, which matches nothing on a good day and an unrelated item on a bad one.
      const resolved = await goldItemWorkItems(ctx.query, w, { goldItemIds: input.goldItemIds.map(toUuid) });
      if (!resolved.ok) return fail({ code: 'WORK.GOLD_ITEMS_UNAVAILABLE', category: 'dependency', details: { cause: resolved.code } });
      const items = await lockItemsById(w, resolved.value.map(toUuid));
      // An empty set here is not an empty round: 16 named gold items and none of them resolved to a work item, so
      // issuing nothing silently is the defect this command had. Refuse loudly instead.
      if (items.length === 0) return fail({ ...WORK_ERRORS.poolExhausted, details: { needed: input.goldItemIds.length, found: 0, cause: 'gold_items_have_no_work_items' } });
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
 * practitioners eligible on the item's engagement. A brief type must list `ceiling` among its allowed purposes
 * (`work.brief_types.allowed_purposes`, and the `briefs__purpose_allowed` trigger behind it).
 *
 * `practitionerIds` may be empty, and then the command refuses `NOT_ELIGIBLE`. That is not a formality: the caller
 * is `quality.ceiling_sample.requested`, whose payload names no practitioners (16 §5.3), so "16 asked for a
 * ceiling sample and 15 could offer it to nobody" is a real outcome of the hand-off and has to be loud. 16 only
 * starts a measurement with ≥ 5 eligible raters in the field (`StartCeilingMeasurement`,
 * `INSUFFICIENT_CEILING_RATERS`), so an empty answer here means those Referees are not placed on the engagements
 * the sampled items belong to — which 16 cannot see and nobody would otherwise be told.
 *
 * Idempotency is `(sample_request_id, item_id, practitioner_id)` (15 §5.1), carried in the database by
 * `uq_briefs__item_practitioner`: a `ceiling_rater` brief that already exists for a requested pairing counts as
 * issued, so a redelivery returns the same brief ids with `created: 0` instead of refusing.
 */
export const IssueCeilingBriefs = defineCommand({
  name: 'work.IssueCeilingBriefs',
  input: z.object({ sampleRequestId: z.string().min(1), practitionerIds: z.array(z.string().min(1)).max(50), itemIds: z.array(z.string().min(1)).min(1).max(500) }),
  output: issuedOutput,
  consequential: false,
  errors: [WORK_ERRORS.notEligible.code],
  authorize: isSystemActor,
  handler: async (ctx, input) => {
    if (input.practitionerIds.length === 0) return fail({ ...WORK_ERRORS.notEligible, details: { reason: 'no_eligible_ceiling_raters', sampleRequestId: input.sampleRequestId, items: input.itemIds.length } });
    const p = await readNumbers(ctx, ['work.reservation_window_minutes']);
    if (!p.ok) return p;
    return ctx.asWriter('work', async (w) => {
      const created: BriefRow[] = [];
      const kept: BriefRow[] = [];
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
          const mine = already.find((b) => b.practitionerId === pid);
          if (mine) {
            // A redelivery of the same sample, or a pairing some other purpose already owns; neither is reissued.
            if (mine.role === 'ceiling_rater' && mine.purpose === 'ceiling') kept.push(mine);
            continue;
          }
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
            // The Referee rate from 17's card, not the engagement's locked rate: 16 §4.9.1 step 3, "Paid at the
            // Referee rate through ordinary briefs (C1)". 17's accrual takes the higher of this snapshot and the
            // placement's locked rate at close (17 §5.1 `AccrueWorkTime`, C3, `35` R-046), so a ceiling rater is
            // never paid below their own rate either.
            rateMinor: card.value.rate.amountMinor,
            rateUnit: card.value.rate.unit,
            currency: card.value.rate.currency,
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
      if (created.length === 0 && kept.length === 0) return fail({ ...WORK_ERRORS.notEligible, details: { reason: 'no_eligible_ceiling_raters', sampleRequestId: input.sampleRequestId, items: input.itemIds.length } });
      return ok({ briefIds: [...kept, ...created].map((b) => b.id), created: created.length });
    });
  },
});

/**
 * RefreshGoldCheckPool (35 R-047): a retired gold item's work-item copy leaves every pool (withdrawn, so no further
 * reservation can serve it); additions arrive as items 16 imports into the pool (ImportItems), so a published set
 * needs no action here.
 *
 * The input is **gold item** ids, not work item ids, because that is what `quality.gold_item.retired` carries
 * (`gold_item_id, reason, decision_record_id`; 16 §5.3). The two are different id spaces — the gold item is 16's
 * reference verdict, the work item is 15's copy of the content it refers to — and the mapping
 * (`quality.gold_items.item_id`) is in 16's schema, which 15 may not read (`00` §4). So it is asked for through
 * 16's published `ListGoldItemWorkItems` (16 §5.2 via `35` R-070) and the command fails closed when 16 cannot
 * answer, rather than passing an id of the wrong space to `setItemStatus`, where it would match nothing on a good
 * day and an unrelated item on a bad one.
 */
export const RefreshGoldCheckPool = defineCommand({
  name: 'work.RefreshGoldCheckPool',
  input: z.object({ goldSetVersionId: z.string().min(1).nullable().default(null), retiredGoldItemIds: z.array(z.string().min(1)).max(500).default([]) }),
  output: z.object({ withdrawn: z.number().int().nonnegative() }),
  consequential: false,
  authorize: isSystemActor,
  handler: async (ctx, input) => {
    if (input.retiredGoldItemIds.length === 0) return ok({ withdrawn: 0 });
    return ctx.asWriter('work', async (w) => {
      const resolved = await goldItemWorkItems(ctx.query, w, { goldItemIds: input.retiredGoldItemIds.map(toUuid) });
      if (!resolved.ok) return fail({ code: 'WORK.GOLD_ITEMS_UNAVAILABLE', category: 'dependency', details: { cause: resolved.code } });
      let withdrawn = 0;
      for (const itemId of resolved.value) {
        const changed = await setItemStatus(w, toUuid(itemId), ['queued', 'in_work', 'authored'], 'withdrawn', { withdrawnReason: 'Reference verdict retired' });
        if (changed) withdrawn += 1;
      }
      return ok({ withdrawn });
    });
  },
});
