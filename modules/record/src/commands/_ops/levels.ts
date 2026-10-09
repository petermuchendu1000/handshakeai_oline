/**
 * Level operations (19 §3.5, §3.11, §4.7, §4.8): criteria values from the owners' queries, the level change itself
 * (append-only assignment, projection, level entry, `record.level.changed`) and promotion-decider candidates.
 */
import { RecordLevelChanged } from '@pantheons/contracts/record';
import { fail, ok, secondsBetween, type CommandContext, type DbTransaction, type Instant, type Result } from '@pantheons/kernel';
import { RECORD_ERRORS } from '../../domain/errors';
import {
  LEVEL_LABEL,
  LEVEL_RANK,
  levelCriteriaV1Schema,
  pickLeastLoaded,
  satisfiesDeciderRule,
  type CandidateLevel,
  type Criterion,
  type CriterionValue,
  type DeciderRule,
  type LevelCode,
  type LevelDirection,
} from '../../domain/levels';
import { listCurrentEntries } from '../../infra/entries';
import { deciderLoads, findCurrentLevel, insertAssignment, listApplications, listHoldersAtOrAbove, projectCurrentLevel, type AssignmentRow } from '../../infra/levels';
import {
  IamListDeclaredConflicts,
  IamListStaffWithRole,
  ProfileGetRecordHolder,
  QualityGetLevelCriteriaFacts,
  StaffingListReferralLinks,
  StandingGetActiveRestrictions,
  WorkListCompletedTraining,
} from '../../infra/upstream';
import { typed } from '../_support';
import { newId, writeNewEntry } from './entries';
import { fieldTree } from './letters';

export function parseCriteria(raw: unknown): Criterion[] | null {
  const parsed = levelCriteriaV1Schema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/**
 * Collects criterion values (19 §4.7 item 1) with n, as-of and the query name. `failed` lists sources whose query
 * did not answer: the evaluation then keeps the last values and promotes nobody that run.
 */
export async function collectCriteriaValues(ctx: CommandContext, practitionerId: string, fieldId: string, criteria: readonly Criterion[], levelSince: string | null): Promise<{ values: Map<string, CriterionValue>; failed: string[] }> {
  const values = new Map<string, CriterionValue>();
  const failed: string[] = [];
  let quality: { gold: { matches: number; scored: number }; accepted: { accepted: number; reviewed: number }; calibration: string | null } | null = null;
  if (criteria.some((c) => c.source.startsWith('quality.'))) {
    const q = await ctx.query(QualityGetLevelCriteriaFacts, ctx.tx, { practitionerId, fieldId });
    if (q.ok) quality = { gold: q.value.goldAccuracy, accepted: q.value.firstReviewAcceptance, calibration: q.value.latestCalibrationOutcome };
    else failed.push('quality.GetLevelCriteriaFacts');
  }
  let trainingCount: number | null = null;
  if (criteria.some((c) => c.source === 'work.training_completed')) {
    const t = await ctx.query(WorkListCompletedTraining, ctx.tx, { practitionerId });
    if (t.ok) trainingCount = t.value.length;
    else failed.push('work.ListCompletedTraining');
  }
  const entries = criteria.some((c) => c.source === 'record.completed_engagements') ? await listCurrentEntries(ctx.tx, practitionerId) : [];
  for (const c of criteria) {
    switch (c.source) {
      // [decided in build] 16's facts map: accepted briefs = first-review acceptances (n = reviewed); Referee agreement
      // = reference-verdict matches / scored in bps (n = scored); calibration passed = latest outcome `calibrated`.
      case 'quality.accepted_briefs_in_field':
        if (quality) values.set(c.key, { value: quality.accepted.accepted, n: quality.accepted.reviewed, asOf: ctx.now, sourceQuery: 'quality.GetLevelCriteriaFacts' });
        break;
      case 'quality.referee_agreement':
        if (quality) values.set(c.key, { value: quality.gold.scored > 0 ? Math.round((quality.gold.matches * 10000) / quality.gold.scored) : null, n: quality.gold.scored, asOf: ctx.now, sourceQuery: 'quality.GetLevelCriteriaFacts' });
        break;
      case 'quality.calibration_passed':
        if (quality) values.set(c.key, { value: quality.calibration === 'calibrated' ? 1 : 0, n: quality.calibration === null ? 0 : 1, asOf: ctx.now, sourceQuery: 'quality.GetLevelCriteriaFacts' });
        break;
      case 'work.training_completed':
        if (trainingCount !== null) values.set(c.key, { value: trainingCount, n: trainingCount, asOf: ctx.now, sourceQuery: 'work.ListCompletedTraining' });
        break;
      case 'record.time_in_level_days':
        values.set(c.key, {
          value: levelSince ? Math.floor(secondsBetween(levelSince as Instant, ctx.now) / 86400) : null,
          n: levelSince ? 1 : 0,
          asOf: ctx.now,
          sourceQuery: 'record.current_levels',
        });
        break;
      case 'record.completed_engagements': {
        const n = entries.filter((e) => e.entry_type === 'engagement' && e.status === 'final' && e.field_id === fieldId).length;
        values.set(c.key, { value: n, n, asOf: ctx.now, sourceQuery: 'record.record_entries' });
        break;
      }
    }
  }
  return { values, failed };
}

/** An `account`-scope restriction defers automatic promotion and refuses applications (D-04, 19 §4.7 item 3). */
export async function hasAccountRestriction(ctx: CommandContext, practitionerId: string): Promise<Result<boolean>> {
  const r = await ctx.query(StandingGetActiveRestrictions, ctx.tx, { practitionerId });
  if (!r.ok) return fail({ ...RECORD_ERRORS.upstreamUnavailable, details: { cause: r.error.code } });
  return ok(r.value.some((x) => x.scope === 'account'));
}

export interface LevelChange {
  readonly practitionerId: string;
  readonly fieldId: string;
  readonly from: LevelCode | null;
  readonly to: LevelCode;
  readonly direction: LevelDirection;
  readonly source: AssignmentRow['source'];
  readonly criteriaVersionId: string | null;
  readonly applicationId: string | null;
  readonly drId: string;
  readonly authorisedByDrId: string | null;
  readonly remedyId: string | null;
  readonly criteriaSummary: readonly string[];
  readonly holderName: string | null;
  readonly fieldLabel: string | null;
}

/** Writes one level change: assignment (append-only, X13 trigger), current_levels, a final level entry and the event. */
export async function writeLevelChange(ctx: CommandContext, w: DbTransaction, c: LevelChange): Promise<Result<AssignmentRow>> {
  const a = await insertAssignment(w, {
    id: newId(ctx),
    practitionerId: c.practitionerId,
    fieldId: c.fieldId,
    levelCode: c.to,
    previousLevelCode: c.from,
    direction: c.direction,
    source: c.source,
    criteriaVersionId: c.criteriaVersionId,
    promotionApplicationId: c.applicationId,
    drId: c.drId,
    authorisedByDrId: c.authorisedByDrId,
    remedyId: c.remedyId,
  });
  await projectCurrentLevel(w, a, LEVEL_RANK[c.to]);
  const entry = await writeNewEntry(ctx, w, {
    entryType: 'level',
    status: 'final',
    sourceType: 'level_assignment',
    sourceId: a.id,
    practitionerId: c.practitionerId,
    fieldId: c.fieldId,
    engagementId: null,
    recordDescriptionId: null,
    descriptionState: null,
    role: null,
    startedOn: a.effective_at.slice(0, 10),
    endedOn: null,
    facts: { level_code: c.to, field_label: c.fieldLabel ?? '', criteria_summary: [...c.criteriaSummary].slice(0, 20) },
    holderName: c.holderName,
  });
  if (!entry.ok) return entry;
  const emitted = await ctx.emit(
    RecordLevelChanged,
    {
      level_assignment_id: typed.assignment(a.id),
      practitioner_id: typed.practitioner(c.practitionerId),
      field_id: typed.field(c.fieldId),
      from_level: c.from,
      to_level: c.to,
      direction: c.direction,
      source: c.source,
      ...(c.remedyId ? { remedy_id: c.remedyId } : {}),
      ...(c.authorisedByDrId ? { authorised_by_dr_id: typed.dr(c.authorisedByDrId) } : {}),
    },
    { aggregateId: a.id, subjectPractitionerId: c.practitionerId, decisionRecordId: c.drId },
  );
  if (!emitted.ok) return emitted;
  return ok(a);
}

export function criteriaSummary(results: readonly { key: string; met: boolean }[]): string[] {
  return results.filter((r) => r.met).map((r) => r.key);
}

export async function fieldLabelOf(ctx: CommandContext, fieldId: string): Promise<string | null> {
  return (await fieldTree(ctx)).label.get(fieldId) ?? null;
}

export async function currentLevelCode(ctx: CommandContext, practitionerId: string, fieldId: string): Promise<LevelCode | null> {
  return (await findCurrentLevel(ctx.tx, practitionerId, fieldId))?.level_code ?? null;
}

export interface DeciderChoice {
  readonly userId: string;
  readonly kind: 'panel_lead' | 'qa_lead';
}

/**
 * Decider candidates (19 §4.8 item 3; C10, REC-10): users satisfying the decider rule in the field or its parent,
 * excluding the applicant, their referrer and invitees, declared conflicts and whoever decided their last declined
 * application for the same level; least loaded first. Lookups that cannot be made fail closed.
 */
export async function deciderCandidates(ctx: CommandContext, app: { id: string; practitionerId: string; fieldId: string; target: LevelCode; rule: DeciderRule }, exclude: readonly string[] = []): Promise<Result<DeciderChoice[]>> {
  const tree = await fieldTree(ctx);
  const fields = [app.fieldId, ...(tree.parentOf.get(app.fieldId) ? [tree.parentOf.get(app.fieldId) as string] : [])];
  const candidates: (CandidateLevel & { kind: 'panel_lead' | 'qa_lead' })[] = [];
  if (app.rule !== 'qa_lead_in_field') {
    const leads = (await listHoldersAtOrAbove(ctx.tx, fields, LEVEL_RANK.panel_lead)).filter((h) => h.practitioner_id !== app.practitionerId);
    if (leads.length > 0) {
      const users = await ctx.query(ProfileGetRecordHolder, ctx.tx, { practitionerIds: [...new Set(leads.map((l) => l.practitioner_id))] });
      if (!users.ok) return fail({ ...RECORD_ERRORS.upstreamUnavailable, details: { cause: users.error.code } });
      const userOf = new Map(users.value.map((u) => [u.practitionerId, u.userId]));
      for (const l of leads) {
        const userId = userOf.get(l.practitioner_id);
        if (userId) candidates.push({ userId, practitionerId: l.practitioner_id, fieldId: l.field_id, level: l.level_code, isStaffQaLead: false, openLoad: 0, kind: 'panel_lead' });
      }
    }
  }
  if (app.rule !== 'panel_lead_in_field' || candidates.length === 0) {
    const staff = await ctx.query(IamListStaffWithRole, ctx.tx, { role: 'qa_lead', fieldId: app.fieldId });
    if (!staff.ok) return fail({ ...RECORD_ERRORS.upstreamUnavailable, details: { cause: staff.error.code } });
    for (const s of staff.value) for (const f of s.fieldIds.filter((x) => fields.includes(x))) {
      candidates.push({ userId: s.userId, practitionerId: null, fieldId: f, level: null, isStaffQaLead: true, openLoad: 0, kind: 'qa_lead' });
    }
  }
  const rule: DeciderRule = app.rule === 'panel_lead_in_field' && !candidates.some((c) => c.kind === 'panel_lead') ? 'panel_lead_or_qa_lead_in_field' : app.rule;
  const referrals = await ctx.query(StaffingListReferralLinks, ctx.tx, { practitionerId: app.practitionerId });
  if (!referrals.ok) return fail({ ...RECORD_ERRORS.upstreamUnavailable, details: { cause: referrals.error.code } });
  const linked = new Set(referrals.value.pairs.flatMap((r) => [r.referrerPractitionerId, r.inviteePractitionerId]));
  const previous = (await listApplications(ctx.tx, { practitionerId: app.practitionerId }))
    .filter((a) => a.id !== app.id && a.target_level_code === app.target && a.outcome === 'declined')
    .map((a) => a.assigned_decider_user_id)
    .filter((x): x is string => x !== null);
  const loads = await deciderLoads(ctx.tx, candidates.map((c) => c.userId));
  const eligible: (CandidateLevel & { kind: 'panel_lead' | 'qa_lead' })[] = [];
  for (const c of candidates) {
    if (exclude.includes(c.userId) || previous.includes(c.userId)) continue;
    if (c.practitionerId && linked.has(c.practitionerId)) continue;
    if (!satisfiesDeciderRule(rule, c, app.fieldId, tree.parentOf)) continue;
    const conflicts = await ctx.query(IamListDeclaredConflicts, ctx.tx, { userId: c.userId });
    if (!conflicts.ok) return fail({ ...RECORD_ERRORS.upstreamUnavailable, details: { cause: conflicts.error.code } });
    if (conflicts.value.some((x) => x.subjectPractitionerId === app.practitionerId)) continue;
    eligible.push({ ...c, openLoad: loads.get(c.userId) ?? 0 });
  }
  const out: DeciderChoice[] = [];
  let pool = eligible;
  while (pool.length > 0) {
    const next = pickLeastLoaded(pool, false)!;
    if (!out.some((o) => o.userId === next.userId)) out.push({ userId: next.userId, kind: next.kind });
    pool = pool.filter((p) => p !== next);
  }
  return ok(out);
}

export { LEVEL_LABEL };
