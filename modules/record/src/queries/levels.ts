/**
 * Level queries (19 §5.2): GetLevelLadder (M-08, E-38; published criteria, capabilities, the pay step read live from
 * 17, holder counts through `ledger.GetLedgerFigure`), GetLevelProgress (E-38), GetLevel (16, 17, 14, 15; E-45 gating)
 * and ListLevelCriteriaVersions (A-12 levels tab, staff).
 */
import { GetLedgerFigure } from '@pantheons/contracts/ledger';
import { GetLevel, GetLevelLadder, GetLevelProgress, ListLevelCriteriaVersions, ListLevels } from '@pantheons/contracts/record';
import { defineQuery, ok, type QueryContext } from '@pantheons/kernel';
import { capabilitiesOf, isLevelCode, LEVEL_CODES, LEVEL_RANK, nextLevel, type Capability, type LevelCode } from '../domain/levels';
import { listApplications, listAssignments, listCriteriaVersions, listCurrentLevels, listCurrentLevelsFor, listProgress } from '../infra/levels';
import { PayGetPublicPaySheet } from '../infra/upstream';
import { anyone, isPractitionerActor } from './_authz';
import { fieldLabels } from './_views';

/**
 * The level ladder. `_fieldId` is the caller's field: the only field-dependent line of the ladder is the pay step,
 * and 17 publishes no step key or label per level (gap reported), so nothing narrows by field today. 17's
 * `GetPublicPaySheet` takes no input either — the local descriptor's `fieldId` was stripped by 17's own input
 * parse, so the field filter never narrowed anything even before that.
 */
async function ladder(ctx: QueryContext, _fieldId: string | undefined) {
  const published = await listCriteriaVersions(ctx.tx, ['published']);
  const sheet = await ctx.query(PayGetPublicPaySheet, ctx.tx, {});
  const steps = [];
  for (const code of LEVEL_CODES) {
    const c = published.find((p) => p.level_code === code) ?? null;
    const holders = await ctx.query(GetLedgerFigure, ctx.tx, { key: 'LG-LEVELS', scopeType: 'level', scopeKey: code, component: 'count' });
    steps.push({
      levelCode: code,
      rank: LEVEL_RANK[code],
      capabilities: capabilitiesOf(code),
      criteriaVersionId: c?.id ?? null,
      criteriaStatus: c ? ('published' as const) : ('none' as const),
      decisionMode: c?.decision_mode ?? null,
      deciderRule: c?.decider_rule ?? null,
      requiresCalibration: c?.requires_calibration ?? false,
      criteria: Array.isArray(c?.criteria) ? (c.criteria as never[]) : [],
      // 17 publishes no label for a level's pay step, and 19 states 17's text rather than computing an amount
      // (19 §4.11), so the ladder shows no pay line until 17 answers one (gap reported to 17). `payAvailable`
      // still says whether 17 answered at all. The local descriptor invented `steps[].label` and a flat
      // `effectiveFrom`, so this line threw on `undefined.find` and the whole ladder query 500ed.
      payStep: null,
      holders: holders.ok ? holders.value : null,
    });
  }
  return { steps, payAvailable: sheet.ok };
}

export const getLevelLadder = defineQuery(GetLevelLadder, {
  authorize: anyone,
  handler: async (ctx, input) => ok(await ladder(ctx, input.fieldId)),
});

export const getLevelProgress = defineQuery(GetLevelProgress, {
  authorize: isPractitionerActor,
  handler: async (ctx, input) => {
    const practitionerId = ctx.actor.practitionerId as string;
    const levels = (await listCurrentLevels(ctx.tx, practitionerId)).filter((l) => !input.fieldId || l.field_id === input.fieldId);
    const progress = await listProgress(ctx.tx, practitionerId);
    const apps = await listApplications(ctx.tx, { practitionerId });
    const labels = await fieldLabels(ctx);
    const days = await ctx.getParameter<number>('C18.promotion_decision_business_days', ctx.now);
    const fields = levels.map((l) => {
      const p = progress.find((x) => x.field_id === l.field_id) ?? null;
      const open = apps.find((a) => a.field_id === l.field_id && !['decided', 'withdrawn'].includes(a.status)) ?? null;
      const declined = apps.find((a) => a.field_id === l.field_id && a.outcome === 'declined') ?? null;
      return {
        fieldId: l.field_id,
        fieldLabel: labels.get(l.field_id) ?? null,
        levelCode: l.level_code,
        since: l.since,
        nextLevel: nextLevel(l.level_code),
        progress: p ? { criteriaVersionId: p.criteria_version_id, results: p.criteria_results as never[], allMet: p.all_met, evaluatedAt: p.evaluated_at, underReviewNote: p.under_review_note } : null,
        openApplication: open ? { applicationId: open.id, status: open.status, decisionDueOn: open.decision_due_on, deciderKind: open.assigned_decider_user_id ? 'assigned' : null } : null,
        lastDeclined: declined ? { applicationId: declined.id, decidedAt: declined.decided_at, reasons: (declined.decline_reasons ?? []) as Record<string, unknown>[], drId: declined.decided_dr_id } : null,
      };
    });
    const { steps } = await ladder(ctx, input.fieldId ?? levels[0]?.field_id);
    return ok({
      fields,
      ladder: steps,
      history: (await listAssignments(ctx.tx, practitionerId))
        .filter((a) => isLevelCode(a.level_code))
        .map((a) => ({ fieldId: a.field_id, levelCode: a.level_code as LevelCode, previousLevelCode: (a.previous_level_code ?? null) as LevelCode | null, direction: a.direction, source: a.source, effectiveAt: a.effective_at })),
      decisionBusinessDays: days.ok ? Number(days.value.value) : null,
    });
  },
});

export const getLevel = defineQuery(GetLevel, {
  authorize: (actor, input) => actor.kind === 'system' || actor.kind === 'staff' || actor.practitionerId === input.practitionerId,
  handler: async (ctx, input) => {
    const levels = await listCurrentLevels(ctx.tx, input.practitionerId);
    const byField = levels.map((l) => ({ fieldId: l.field_id, levelCode: l.level_code, rank: l.level_rank, since: l.since }));
    const field = input.fieldId ? (byField.find((b) => b.fieldId === input.fieldId) ?? null) : null;
    const head = byField[0] ?? null;
    const caps = new Set<Capability>();
    for (const b of input.fieldId ? (field ? [field] : []) : byField) for (const c of capabilitiesOf(b.levelCode)) caps.add(c);
    return ok({ field, byField, headline: head ? { levelCode: head.levelCode, rank: head.rank } : null, capabilities: [...caps] });
  },
});

/**
 * `record.ListLevels`: `GetLevel` for many practitioners in one round trip (16's cohort fairness needs a `level:`
 * cohort). System and staff only, because it answers for people other than the caller; a practitioner reads their
 * own level through `GetLevel`. Practitioners with no current level are absent from the result.
 */
export const listLevels = defineQuery(ListLevels, {
  authorize: (actor) => actor.kind === 'system' || actor.kind === 'staff',
  handler: async (ctx, input) => {
    const rows = await listCurrentLevelsFor(ctx.tx, input.practitionerIds);
    const byPractitioner = new Map<string, { fieldId: string; levelCode: LevelCode; rank: number; since: string }[]>();
    for (const l of rows) {
      const entry = { fieldId: l.field_id, levelCode: l.level_code, rank: l.level_rank, since: l.since };
      byPractitioner.set(l.practitioner_id, [...(byPractitioner.get(l.practitioner_id) ?? []), entry]);
    }
    return ok(
      [...byPractitioner].map(([practitionerId, byField]) => {
        const head = byField[0] ?? null;
        return {
          practitionerId,
          field: input.fieldId ? (byField.find((b) => b.fieldId === input.fieldId) ?? null) : null,
          byField,
          headline: head ? { levelCode: head.levelCode, rank: head.rank } : null,
        };
      }),
    );
  },
});

export const listLevelCriteriaVersions = defineQuery(ListLevelCriteriaVersions, {
  authorize: (actor) => actor.kind === 'staff',
  handler: async (ctx) =>
    ok(
      (await listCriteriaVersions(ctx.tx, ['draft', 'published', 'superseded'])).map((c) => ({
        criteriaVersionId: c.id,
        levelCode: c.level_code,
        versionNo: c.version_no,
        status: c.status,
        decisionMode: c.decision_mode,
        requiresCalibration: c.requires_calibration,
        deciderRule: c.decider_rule,
        criteria: c.criteria,
        payStepKey: c.pay_step_key,
        effectiveFrom: c.effective_from,
        updatedAt: c.updated_at,
      })),
    ),
});
