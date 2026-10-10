/**
 * System commands behind Quality's subscribers (16 §5.4) that are not already one of the §5.1 commands. Each runs as
 * `systemActor('quality.on_<event>')` in the delivery transaction; redelivery is a no-op by the consumer receipt and
 * by each command's own idempotency.
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import type { PgTransaction } from '@pantheons/db';
import { QualityAuthenticitySignalRecorded, QualityRefereeStatusChanged } from '@pantheons/contracts/quality';
import { z } from 'zod';
import { SIGNAL_CLASS, SIGNAL_RULE_VERSION, lengthRateLn, robustZ, timeAnomalyStrength } from '../domain/authenticity';
import { latestAssessmentForBrief, setAssessmentStatus, setLengthRate } from '../infra/assessments';
import { insertSignal, signalExists } from '../infra/authenticity';
import { challengeByClock } from '../infra/challenges';
import { endAssignmentsOfQualification, qualificationsOf, setQualificationStatus } from '../infra/referees';
import { endReview, openReviewsOfReferee, softDeleteDraftsOfReview } from '../infra/reviews';
import { guarded, q } from '../infra/sql';
import { WorkGetSubmissionFacts, tryUpstream } from '../infra/upstream';
import { REFEREE_LEVELS } from './propose-referee-qualification';
import { tid } from './common';

const system = (a: Parameters<typeof isSystem>[0]): boolean => isSystem(a);

/** Minimum distribution size for the robust z (16 §4.10). */
const TIME_ANOMALY_MIN_N = 50;

/**
 * `quality.time_anomaly_check` (on `work.work_session.closed`, best effort): sets `length_rate_ln` on the brief's latest
 * assessment and records a `time_length_anomaly` signal when z ≥ 3.5 against the engagement × brief type
 * distribution of the trailing 30 days (n ≥ 50). Statistics only (C9): never content, never keystrokes.
 */
export const CheckTimeAnomaly = defineCommand({
  name: 'quality.CheckTimeAnomaly',
  input: z.object({ briefId: z.uuid(), focusedSeconds: z.number().int().nonnegative(), closedAt: z.iso.datetime({ offset: true }) }),
  output: z.object({ checked: z.boolean(), z: z.number().nullable(), signalId: z.uuid().nullable() }),
  consequential: false,
  authorize: system,
  handler: async (ctx, input) => {
    if (new Date(ctx.now).getTime() - new Date(input.closedAt).getTime() > 24 * 3600 * 1000) return ok({ checked: false, z: null, signalId: null });
    const a = await ctx.asWriter('quality', (w) => latestAssessmentForBrief(w, input.briefId));
    if (!a || a.engagementId === null) return ok({ checked: false, z: null, signalId: null });
    const facts = await tryUpstream(ctx.query, ctx.tx, WorkGetSubmissionFacts, { submissionId: a.submissionId });
    if (!facts) return ok({ checked: false, z: null, signalId: null });
    const x = lengthRateLn(facts.freeTextCharacters, input.focusedSeconds);
    return ctx.asWriter('quality', async (w) => {
      const dist = await q(w)<{ v: string }[]>`
        select length_rate_ln::text as v from quality.submission_assessments
         where engagement_id = ${a.engagementId} and brief_type = ${a.briefType} and length_rate_ln is not null
           and created_at >= ${ctx.now}::timestamptz - interval '30 days' and submission_id <> ${a.submissionId}`;
      const values = dist.map((d) => Number(d.v));
      const z = values.length >= TIME_ANOMALY_MIN_N ? robustZ(x, values) : null;
      const strength = timeAnomalyStrength(z);
      return guarded(w, async (sql) => {
        await setLengthRate(sql, a.submissionId, x);
        if (!strength || (await signalExists(w, 'time_length_anomaly', a.submissionId))) return ok({ checked: true, z, signalId: null as string | null });
        const id = await insertSignal(sql, {
          labOrgId: a.labOrgId, subjectPractitionerId: a.authorPractitionerId, submissionId: a.submissionId, briefId: a.briefId, itemId: a.itemId,
          signalType: 'time_length_anomaly', signalClass: SIGNAL_CLASS.time_length_anomaly, strength, score: z === null ? null : Math.round(z * 10000) / 10000,
          ruleId: 'time_length_anomaly', ruleVersion: SIGNAL_RULE_VERSION, details: { robust_z: z, n: values.length, length_rate_ln: Math.round(x * 10000) / 10000 },
          status: 'recorded', suppressedReason: null, reportedByUserId: null,
        });
        const e = await ctx.emit(QualityAuthenticitySignalRecorded, { signal_id: tid('aus', id), subject_practitioner_id: tid('prc', a.authorPractitionerId), signal_type: 'time_length_anomaly', signal_class: 'process' }, { aggregateId: id, tenantId: a.labOrgId });
        if (!e.ok) return e;
        return ok({ checked: true, z, signalId: id as string | null });
      });
    });
  },
});

/** Releases a Referee's open reviews (restriction or lapse); standard reviews go back to the queue. */
async function releaseOpenReviews(w: Parameters<typeof guarded>[0], practitionerId: string, fieldId: string | null, now: string): Promise<number> {
  let n = 0;
  for (const r of await openReviewsOfReferee(w, practitionerId)) {
    if (fieldId && r.fieldId !== fieldId) continue;
    const done = await guarded(w, async (sql) => {
      if (!(await endReview(sql, r.id, 'released'))) return ok(false);
      await softDeleteDraftsOfReview(sql, r.id, now);
      if (r.reviewKind === 'standard') await setAssessmentStatus(sql, r.assessmentId, ['in_review'], 'awaiting_review');
      return ok(true);
    });
    if (done.ok && done.value) n += 1;
  }
  return n;
}

/**
 * `onRestriction` (standing.restriction.imposed / lifted): a restriction with scope `referee` or `account` suspends
 * the practitioner's qualifications (field-scoped when the restriction names a field), ends their assignments and
 * releases open reviews; the lift reinstates exactly the qualifications that restriction suspended. 18's DR is the
 * decision; this is its effect (audit, no new DR).
 */
export const ApplyRefereeRestriction = defineCommand({
  name: 'quality.ApplyRefereeRestriction',
  input: z.object({ restrictionId: z.uuid(), practitionerId: z.uuid(), direction: z.enum(['imposed', 'lifted']), scope: z.string().nullable().default(null), fieldId: z.uuid().nullable().default(null) }),
  output: z.object({ changed: z.number().int(), reviewsReleased: z.number().int() }),
  consequential: false,
  authorize: system,
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      if (input.direction === 'imposed' && !['referee', 'account'].includes(input.scope ?? '')) return ok({ changed: 0, reviewsReleased: 0 });
      const quals = (await qualificationsOf(w, input.practitionerId)).filter((x) => !input.fieldId || x.fieldId === input.fieldId);
      let changed = 0;
      for (const qual of quals) {
        const r = await guarded(w, async (sql) => {
          if (input.direction === 'imposed') {
            if (!['active', 'calibration_required'].includes(qual.status)) return ok(false);
            if (!(await setQualificationStatus(sql, qual.id, [qual.status], 'suspended', { suspendedByRestrictionId: input.restrictionId }))) return ok(false);
            await endAssignmentsOfQualification(sql, qual.id, 'suspended', ctx.now);
          } else {
            const rows = await sql<{ id: string }[]>`select id from quality.referee_qualifications where id = ${qual.id} and status = 'suspended' and suspended_by_restriction_id = ${input.restrictionId}`;
            if (rows.length === 0) return ok(false);
            if (!(await setQualificationStatus(sql, qual.id, ['suspended'], 'active', { clearSuspension: true }))) return ok(false);
          }
          const to = input.direction === 'imposed' ? 'suspended' : 'active';
          const e = await ctx.emit(QualityRefereeStatusChanged, { qualification_id: tid('rfq', qual.id), from: input.direction === 'imposed' ? qual.status : 'suspended', to }, { aggregateId: qual.id, subjectPractitionerId: qual.practitionerId });
          return e.ok ? ok(true) : e;
        });
        if (r.ok && r.value) changed += 1;
        else if (!r.ok) return r;
      }
      const reviewsReleased = input.direction === 'imposed' ? await releaseOpenReviews(w, input.practitionerId, input.fieldId, ctx.now) : 0;
      await ctx.recordAudit({ action: 'edit', objectType: 'referee_restriction_effect', objectId: input.restrictionId, subjectPractitionerId: input.practitionerId, clientVisibility: 'none', details: { direction: input.direction, changed, reviews_released: reviewsReleased } });
      return ok({ changed, reviewsReleased });
    }),
});

/**
 * `onLevelChanged` downward: a level below Referee lapses the field's live qualification (C18), ending its
 * assignments and releasing open reviews. 19's level DR is the decision.
 */
export const LapseRefereeQualification = defineCommand({
  name: 'quality.LapseRefereeQualification',
  input: z.object({ practitionerId: z.uuid(), fieldId: z.uuid(), toLevel: z.string().nullable() }),
  output: z.object({ lapsed: z.boolean(), reviewsReleased: z.number().int() }),
  consequential: false,
  authorize: system,
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      if (input.toLevel && (REFEREE_LEVELS as readonly string[]).includes(input.toLevel)) return ok({ lapsed: false, reviewsReleased: 0 });
      const qual = (await qualificationsOf(w, input.practitionerId)).find((x) => x.fieldId === input.fieldId && ['active', 'calibration_required', 'suspended', 'proposed'].includes(x.status));
      if (!qual) return ok({ lapsed: false, reviewsReleased: 0 });
      const r = await guarded(w, async (sql) => {
        const to = qual.status === 'proposed' ? 'withdrawn' : 'lapsed';
        if (!(await setQualificationStatus(sql, qual.id, [qual.status], to))) return ok(false);
        await endAssignmentsOfQualification(sql, qual.id, 'reassigned', ctx.now);
        const e = await ctx.emit(QualityRefereeStatusChanged, { qualification_id: tid('rfq', qual.id), from: qual.status, to }, { aggregateId: qual.id, subjectPractitionerId: qual.practitionerId });
        return e.ok ? ok(true) : e;
      });
      if (!r.ok) return r;
      const reviewsReleased = r.value ? await releaseOpenReviews(w, input.practitionerId, input.fieldId, ctx.now) : 0;
      return ok({ lapsed: r.value, reviewsReleased });
    }),
});

/**
 * `onPlacementStarted` (D-45, 35 R-099): records the calibration need when the engagement's active review policy
 * asks for calibration (round size ≥ 1); starts nothing. `onTrainingCompleted` reads the need.
 */
export const RecordCalibrationNeed = defineCommand({
  name: 'quality.RecordCalibrationNeed',
  input: z.object({ placementId: z.uuid(), engagementId: z.uuid(), practitionerId: z.uuid() }),
  output: z.object({ recorded: z.boolean() }),
  consequential: false,
  authorize: system,
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const policy = await q(w)<{ lab_org_id: string; calibration_round_size: number }[]>`
        select lab_org_id, calibration_round_size from quality.review_policies where engagement_id = ${input.engagementId} and status = 'active' limit 1`;
      const p = policy[0];
      if (!p || p.calibration_round_size < 1) return ok({ recorded: false });
      return guarded(w, async (sql) => {
        const rows = await sql<{ id: string }[]>`
          insert into quality.calibration_needs (lab_org_id, placement_id, engagement_id, practitioner_id)
          values (${p.lab_org_id}, ${input.placementId}, ${input.engagementId}, ${input.practitionerId}) on conflict (placement_id) do nothing returning id`;
        return ok({ recorded: rows.length === 1 });
      });
    }),
});

/** `onPlacementEnded`: the need is closed; open rounds are cancelled by `CancelCalibrationRound`. */
export const CloseCalibrationNeed = defineCommand({
  name: 'quality.CloseCalibrationNeed',
  input: z.object({ placementId: z.uuid() }),
  output: z.object({ closed: z.boolean() }),
  consequential: false,
  authorize: system,
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) =>
      guarded(w, async (sql) => {
        const rows = await sql<{ id: string }[]>`update quality.calibration_needs set closed_at = ${ctx.now} where placement_id = ${input.placementId} and closed_at is null returning id`;
        return ok({ closed: rows.length === 1 });
      }),
    ),
});

/**
 * `onChallengeClock` (platform.sla_clock.at_risk / breached for SLA-CHALLENGE): the QA lead's alert is an audit row
 * read by A-11's at-risk list; the practitioner's breach notice is 22's (it consumes the clock event directly).
 */
export const RecordChallengeClockAlert = defineCommand({
  name: 'quality.RecordChallengeClockAlert',
  input: z.object({ clockId: z.uuid(), kind: z.enum(['at_risk', 'breached']) }),
  output: z.object({ challengeId: z.uuid().nullable() }),
  consequential: false,
  authorize: system,
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const c = await challengeByClock(w, input.clockId);
      if (!c) return ok({ challengeId: null });
      await ctx.recordAudit({ action: 'view', objectType: `challenge_clock_${input.kind}`, objectId: c.id, labOrgId: c.labOrgId, subjectPractitionerId: c.practitionerId, clientVisibility: 'none' });
      return ok({ challengeId: c.id });
    }),
});

/**
 * `onAccountDeleted` (D-08, 35 R-122/R-123): registered eraser. Legal hold first; otherwise, as app_retention, the
 * practitioner's own `quality_texts` bodies (statements, replies, accounts) are redacted; rows stay pseudonymous.
 * A deletion receipt is written either way.
 */
export const EraseQualityTexts = defineCommand({
  name: 'quality.EraseQualityTexts',
  input: z.object({ userId: z.uuid(), practitionerId: z.uuid().nullable(), closureId: z.uuid() }),
  output: z.object({ held: z.boolean(), erased: z.number().int() }),
  consequential: false,
  authorize: system,
  handler: async (ctx, input) => {
    const heldRows = input.practitionerId
      ? await q(ctx.tx)<{ held: boolean }[]>`select platform.is_under_legal_hold('practitioner', ${input.practitionerId}::uuid) as held`
      : [{ held: false }];
    const held = heldRows[0]?.held === true;
    const tx = ctx.tx as PgTransaction;
    return tx.asRetention(async (r) => {
      const sql = q(r);
      const erased = held
        ? []
        : await sql<{ id: string }[]>`update quality.quality_texts set body = '', erased_at = ${ctx.now} where recorded_by = ${input.userId} and erased_at is null returning id`;
      const ids = erased.map((e) => e.id);
      await sql`select platform.record_deletion_receipt(
        p_kind => 'account_deletion', p_owner_module => 'quality',
        p_scope_digest_sha256 => platform.scope_digest(${[input.closureId, ...ids]}::uuid[]),
        p_status => ${held ? 'held' : 'executed'}, p_executed_at => ${ctx.now}::timestamptz,
        p_subject_practitioner_id => ${input.practitionerId}::uuid, p_row_count => ${ids.length}, p_is_practitioner_visible => true)`;
      return ok({ held, erased: ids.length });
    });
  },
});
