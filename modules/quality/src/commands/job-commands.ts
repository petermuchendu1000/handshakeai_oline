/**
 * Commands run by Quality's scheduled jobs (16 §7). Each runs as `systemActor(<jobName>)` through `/api/jobs/<job>`;
 * every step is idempotent on the key the document gives, so a retried tick changes nothing twice.
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { QualityGoldItemDisputed, QualityRefereeCalibrationFlagged } from '@pantheons/contracts/quality';
import { z } from 'zod';
import { isoWeekBounds, runSeedHex } from '../domain/agreement';
import { goldDisputeFires, overExposed } from '../domain/gold';
import { FLAG_RULE_VERSION, refereeFlags } from '../domain/referee-flags';
import { cohortFairness } from '../domain/stats/fairness';
import { wilson } from '../domain/stats/proportion';
import { setAssessmentStatus } from '../infra/assessments';
import { draftsPastWindow, setChallengeStatus } from '../infra/challenges';
import { disputeGoldItem, latestResults, ratingsForGoldItem, roundById, roundsScoredOn, insertResult, goldItemById } from '../infra/gold';
import { overdueLabIssues } from '../infra/lab-issues';
import { activeMethod, finishRun, insertRun, insertSnapshot, openRun, startRun } from '../infra/measurement';
import { insertFlag, refereeWindowFacts } from '../infra/referees';
import { endReview, reviewById, softDeleteDraftsOfReview, staleReviews } from '../infra/reviews';
import { guarded, q } from '../infra/sql';
import { ProfileGetCohortAttributes, RecordListLevels, tryUpstream } from '../infra/upstream';
import { recountRound } from './calibration-core';
import { params, tid } from './common';
import { computeRun } from './compute-core';

const system = (a: Parameters<typeof isSystem>[0]): boolean => isSystem(a);
const dayStart = (isoInstant: string): string => `${isoInstant.slice(0, 10)}T00:00:00.000Z`;

/** `quality.release_stale_reviews` (every 15 minutes): reservations past `reserved_until` go back to the queue. */
export const ReleaseStaleReviews = defineCommand({
  name: 'quality.ReleaseStaleReviews',
  input: z.object({ batchSize: z.number().int().min(1).max(500).default(200) }),
  output: z.object({ released: z.number().int(), stale: z.number().int() }),
  consequential: false,
  authorize: system,
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const stale = await staleReviews(w, ctx.now, input.batchSize);
      let released = 0;
      for (const s of stale) {
        const r = await guarded(w, async (sql) => {
          const review = await reviewById(w, s.id, true);
          if (!review || review.status !== 'in_progress') return ok(false);
          await endReview(sql, review.id, 'released');
          await softDeleteDraftsOfReview(sql, review.id, ctx.now);
          if (review.reviewKind === 'standard') await setAssessmentStatus(sql, review.assessmentId, ['in_review'], 'awaiting_review');
          return ok(true);
        });
        if (r.ok && r.value) released += 1;
      }
      return ok({ released, stale: stale.length });
    }),
});

/** `quality.expire_challenge_drafts` (5 * * * *): drafts past the challenge window → `expired`. */
export const ExpireChallengeDrafts = defineCommand({
  name: 'quality.ExpireChallengeDrafts',
  input: z.object({ batchSize: z.number().int().min(1).max(500).default(200) }),
  output: z.object({ expired: z.number().int() }),
  consequential: false,
  authorize: system,
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const ids = (await draftsPastWindow(w, ctx.now, input.batchSize)).slice(0, input.batchSize);
      let expired = 0;
      for (const id of ids) {
        const r = await guarded(w, async (sql) => ok(await setChallengeStatus(sql, id, ['draft'], 'expired')));
        if (r.ok && r.value) expired += 1;
      }
      return ok({ expired });
    }),
});

/**
 * `quality.compute_agreement` daily (20 2 * * *) and weekly (10 3 * * 1): one run per active project, each in its
 * own savepoint so one project's failure leaves the others' snapshots (pages keep the previous as-of). The weekly
 * run also computes the network scope.
 */
export const ComputeScheduledAgreement = defineCommand({
  name: 'quality.ComputeScheduledAgreement',
  input: z.object({ cadence: z.enum(['daily', 'weekly']) }),
  output: z.object({ projects: z.number().int(), completed: z.number().int(), failed: z.array(z.object({ projectId: z.uuid().nullable(), code: z.string() })) }),
  consequential: false,
  authorize: system,
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const method = await activeMethod(w, 'AGR');
      if (!method) return ok({ projects: 0, completed: 0, failed: [{ projectId: null, code: 'QUALITY.METHOD_NOT_ACTIVE' }] });
      const trigger = input.cadence === 'daily' ? 'schedule_daily' : 'schedule_weekly';
      const projects = await q(w)<{ project_id: string; lab_org_id: string }[]>`
        select distinct project_id, lab_org_id from quality.review_policies where status = 'active' order by project_id`;
      const scopes: { projectId: string | null; labOrgId: string | null }[] = projects.map((p) => ({ projectId: p.project_id, labOrgId: p.lab_org_id }));
      if (input.cadence === 'weekly') scopes.push({ projectId: null, labOrgId: null });
      const asOf = input.cadence === 'weekly' ? isoWeekBounds(ctx.now).start : ctx.now;
      let completed = 0;
      const failed: { projectId: string | null; code: string }[] = [];
      for (const s of scopes) {
        if (await openRun(w, s.projectId, trigger)) continue;
        const runId = crypto.randomUUID();
        const r = await guarded(w, async (sql) => {
          await insertRun(sql, { id: runId, labOrgId: s.labOrgId, projectId: s.projectId, trigger, methodVersionId: method.id, asOf, seedHex: runSeedHex(runId, method.specSha256) });
          return computeRun(ctx, sql, w, { runId, labOrgId: s.labOrgId, projectId: s.projectId, trigger, asOf, batchId: null, batchItemIds: null, pilotRoundId: null }, method);
        });
        if (r.ok) completed += 1;
        else failed.push({ projectId: s.projectId, code: r.error.code });
      }
      return ok({ projects: scopes.length, completed, failed });
    }),
});

/** `quality.detect_gold_disputes` (40 3 * * *): rule GD-1 on active reference items; over-exposure candidates listed. */
export const DetectGoldDisputes = defineCommand({
  name: 'quality.DetectGoldDisputes',
  input: z.object({ limit: z.number().int().min(1).max(5000).default(2000) }),
  output: z.object({ checked: z.number().int(), disputed: z.number().int(), overExposed: z.number().int() }),
  consequential: false,
  authorize: system,
  handler: async (ctx, input) => {
    const p = await params(ctx, ['quality.gold_dispute_min_raters', 'quality.gold_dispute_max_upper_bps', 'quality.gold_dispute_modal_share_bps', 'quality.default_gold_item_max_exposures']);
    if (!p.ok) return p;
    const rule = { minRaters: p.value['quality.gold_dispute_min_raters'], maxUpperBps: p.value['quality.gold_dispute_max_upper_bps'], modalShareBps: p.value['quality.gold_dispute_modal_share_bps'] };
    return ctx.asWriter('quality', async (w) => {
      const items = await q(w)<{ id: string; lab_org_id: string | null; item_id: string; reference_values: Record<string, string | number>; exposure_count: number }[]>`
        select i.id, i.lab_org_id, i.item_id, i.reference_values, i.exposure_count
          from quality.gold_items i join quality.gold_set_versions v on v.id = i.gold_set_version_id
         where i.status = 'active' and v.status = 'published' order by i.id limit ${input.limit}`;
      let disputed = 0;
      let exposed = 0;
      for (const item of items) {
        if (overExposed(item.exposure_count, p.value['quality.default_gold_item_max_exposures'])) exposed += 1;
        const units = Object.keys(item.reference_values ?? {});
        const ratings = await ratingsForGoldItem(w, item.item_id, units);
        const fires = units.some((unit) => goldDisputeFires({ ratings: ratings.filter((r) => r.unitKey === unit).map((r) => r.value), reference: String(item.reference_values[unit]) }, rule).fires);
        if (!fires) continue;
        const r = await guarded(w, async (sql) => {
          if (!(await disputeGoldItem(sql, item.id, ctx.now))) return ok(false);
          await sql`update quality.calibration_rounds c set pending_dispute_count = pending_dispute_count + 1
                     where exists (select 1 from quality.calibration_results r where r.calibration_round_id = c.id and r.gold_item_id = ${item.id})`;
          const e = await ctx.emit(QualityGoldItemDisputed, { gold_item_id: tid('gld', item.id), source: 'rule_gd1' }, { aggregateId: item.id, tenantId: item.lab_org_id });
          return e.ok ? ok(true) : e;
        });
        if (r.ok && r.value) disputed += 1;
      }
      return ok({ checked: items.length, disputed, overExposed: exposed });
    });
  },
});

/**
 * `quality.recalculate_after_gold_change` (on `quality.gold_item.retired` / dispute): every round that scored the item
 * gets a new result version excluding it, then is recounted; Q-INV-9 only-improve keeps a pass a pass.
 */
export const RecalculateAfterGoldChange = defineCommand({
  name: 'quality.RecalculateAfterGoldChange',
  input: z.object({ goldItemId: z.uuid() }),
  output: z.object({ rounds: z.number().int(), revised: z.number().int() }),
  consequential: false,
  authorize: system,
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const item = await goldItemById(w, input.goldItemId);
      if (!item) return ok({ rounds: 0, revised: 0 });
      const status = item.status === 'retired' ? 'excluded_retired' : item.status === 'disputed' ? 'excluded_disputed' : null;
      const roundIds = await roundsScoredOn(w, item.id);
      let revised = 0;
      for (const roundId of roundIds) {
        const r = await guarded(w, async (sql) => {
          const round = await roundById(w, roundId, true);
          if (!round || round.status === 'cancelled') return ok(false);
          const latest = (await latestResults(w, round.id)).find((x) => x.goldItemId === item.id);
          if (status && latest && latest.status === 'scored') {
            await insertResult(sql, { labOrgId: round.labOrgId, roundId: round.id, goldItemId: item.id, briefId: latest.briefId, submissionId: latest.submissionId, unitResults: latest.unitResults, isMatch: latest.isMatch, decidingClauseId: latest.decidingClauseId, status, supersedesId: latest.id, resultVersion: latest.resultVersion + 1 });
          }
          if (round.status !== 'completed') return ok(false);
          const c = await recountRound(ctx, sql, w, round);
          return c.ok ? ok(true) : c;
        });
        if (r.ok && r.value) revised += 1;
      }
      return ok({ rounds: roundIds.length, revised });
    }),
});

/** `quality.scan_referee_calibration` (5 4 * * *): rule RF-1 flags (signals, never sanctions; C4). */
export const ScanRefereeCalibration = defineCommand({
  name: 'quality.ScanRefereeCalibration',
  input: z.object({ limit: z.number().int().min(1).max(5000).default(2000) }),
  output: z.object({ scanned: z.number().int(), flagged: z.number().int() }),
  consequential: false,
  authorize: system,
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const quals = await q(w)<{ id: string; practitioner_id: string; field_id: string }[]>`
        select id, practitioner_id, field_id from quality.referee_qualifications where status = 'active' order by id limit ${input.limit}`;
      const windowEnd = dayStart(ctx.now);
      let flagged = 0;
      for (const qual of quals) {
        const f = await refereeWindowFacts(w, qual.practitioner_id, qual.field_id, ctx.now);
        if (!f) continue;
        const findings = refereeFlags({
          overturnedLast7d: f.overturned7, decided90d: f.decided90, reversed90d: f.reversed90, fieldReversed90dWithout: f.fieldReversed, fieldDecided90dWithout: f.fieldDecided,
          doublePairs90d: f.pairs, doubleAgree90d: f.agree, fieldDoublePairsWithout: f.fieldPairs, fieldDoubleAgreeWithout: f.fieldAgree,
          latestRefereeCalibrationOutcome: (f.latestOutcome as 'calibrated' | 'below_threshold' | null) ?? null,
        });
        for (const finding of findings) {
          const r = await guarded(w, async (sql) => {
            const id = await insertFlag(sql, { qualificationId: qual.id, practitionerId: qual.practitioner_id, kind: finding.kind, metricValueBps: finding.metricValueBps, comparisonValueBps: finding.comparisonValueBps, n: finding.n, windowStart: null, windowEnd, ruleVersion: FLAG_RULE_VERSION });
            if (!id) return ok(false);
            const e = await ctx.emit(QualityRefereeCalibrationFlagged, { flag_id: tid('rfl', id), qualification_id: tid('rfq', qual.id), kind: finding.kind }, { aggregateId: id, subjectPractitionerId: qual.practitioner_id });
            return e.ok ? ok(true) : e;
          });
          if (r.ok && r.value) flagged += 1;
        }
      }
      return ok({ scanned: quals.length, flagged });
    }),
});

/**
 * `quality.schedule_ceiling` (25 4 * * *): lists projects whose ceiling is due (none yet, or older than 90 days)
 * for the QA lead's A-11 queue. Starting a measurement needs the field and Standard version and pays raters, so a
 * QA lead starts it with `StartCeilingMeasurement` [decided in build].
 */
export const ScheduleCeiling = defineCommand({
  name: 'quality.ScheduleCeiling',
  input: z.object({}),
  output: z.object({ due: z.number().int() }),
  consequential: false,
  authorize: system,
  handler: async (ctx) =>
    ctx.asWriter('quality', async (w) => {
      const rows = await q(w)<{ project_id: string; lab_org_id: string }[]>`
        select distinct p.project_id, p.lab_org_id from quality.review_policies p
         where p.status = 'active'
           and not exists (select 1 from quality.agreement_snapshots s where s.project_id = p.project_id and s.metric_kind = 'expert_ceiling'
                             and s.period_end > ${ctx.now}::timestamptz - interval '90 days')`;
      for (const r of rows) await ctx.recordAudit({ action: 'view', objectType: 'ceiling_due', objectId: r.project_id, labOrgId: r.lab_org_id, projectId: r.project_id, clientVisibility: 'none' });
      return ok({ due: rows.length });
    }),
});

/**
 * `quality.cohort_fairness` (40 3 * * 1, §4.8.15): rework rate in the `random` stratum per cohort vs the rest,
 * Benjamini–Hochberg at `quality.fairness_fdr_q`; cohorts with n < 30 skipped. Cohort attributes come from 11's
 * `GetCohortAttributes`; without them nothing is computed (never a guessed cohort).
 */
export const ComputeCohortFairness = defineCommand({
  name: 'quality.ComputeCohortFairness',
  input: z.object({}),
  output: z.object({ engagements: z.number().int(), tests: z.number().int(), flagged: z.number().int(), skipped: z.string().nullable() }),
  consequential: false,
  authorize: system,
  handler: async (ctx) => {
    const qRaw = await ctx.getParameter<unknown>('quality.fairness_fdr_q_bps', ctx.now);
    const fdrQ = qRaw.ok && typeof qRaw.value.value === 'number' ? qRaw.value.value / 10000 : 0.1;
    return ctx.asWriter('quality', async (w) => {
      const week = isoWeekBounds(new Date(new Date(isoWeekBounds(ctx.now).start).getTime() - 86400000).toISOString());
      const rows = await q(w)<{ engagement_id: string; lab_org_id: string; project_id: string; author: string; reworked: boolean }[]>`
        select a.engagement_id, a.lab_org_id, p.project_id, a.author_practitioner_id as author,
               exists (select 1 from quality.reviews r where r.assessment_id = a.id and r.decision = 'rework') as reworked
          from quality.submission_assessments a join quality.review_policies p on p.id = a.review_policy_id
         where a.sampling_reason = 'random' and a.decided_at >= ${week.start} and a.decided_at < ${week.end} and a.engagement_id is not null`;
      if (rows.length === 0) return ok({ engagements: 0, tests: 0, flagged: 0, skipped: null });
      const authors = [...new Set(rows.map((r) => r.author))];
      const attrs = await tryUpstream(ctx.query, ctx.tx, ProfileGetCohortAttributes, { practitionerIds: authors.slice(0, 500) });
      if (!attrs) return ok({ engagements: 0, tests: 0, flagged: 0, skipped: 'cohort_attributes_unavailable' });
      const cohortOf = new Map(attrs.map((a) => [a.practitionerId, a]));
      // The `level:` cohort comes from 19's batch `ListLevels`. When 19 has not registered it the cohort is left
      // out rather than guessed (§4.8.15 "never a guessed cohort"); the other cohorts still run.
      const levels = await tryUpstream(ctx.query, ctx.tx, RecordListLevels, { practitionerIds: authors.slice(0, 500) });
      const levelOf = new Map((levels ?? []).map((l) => [l.practitionerId, l.headline?.levelCode ?? null]));
      const method = await activeMethod(w, 'AGR');
      if (!method) return ok({ engagements: 0, tests: 0, flagged: 0, skipped: 'method_not_active' });
      type Row = (typeof rows)[number];
      const byEngagement = new Map<string, Row[]>();
      for (const r of rows) byEngagement.set(r.engagement_id, [...(byEngagement.get(r.engagement_id) ?? []), r]);
      let tests = 0;
      let flagged = 0;
      for (const [, list] of byEngagement) {
        const first = list[0] as Row;
        const counts = new Map<string, { reworked: number; reviewed: number }>();
        for (const r of list) {
          const a = cohortOf.get(r.author);
          if (!a) continue;
          // Cohorts from what 11 publishes in batch (field, sub-field, region group, practice setting) plus the
          // practitioner's headline level from 19's `ListLevels`. A practitioner 19 has no level for contributes to
          // the other cohorts but to no `level:` cohort — an absent level is not a cohort of its own.
          const level = levelOf.get(r.author) ?? null;
          for (const key of [
            `region_group:${a.regionGroup ?? 'unknown'}`,
            `practice_setting:${a.practiceSettingCode ?? 'unknown'}`,
            ...(a.fieldId ? [`field:${a.fieldId}`] : []),
            ...(a.subFieldId ? [`sub_field:${a.subFieldId}`] : []),
            ...(level ? [`level:${level}`] : []),
          ]) {
            const c = counts.get(key) ?? { reworked: 0, reviewed: 0 };
            c.reviewed += 1;
            if (r.reworked) c.reworked += 1;
            counts.set(key, c);
          }
        }
        const results = cohortFairness([...counts].map(([cohortKey, c]) => ({ cohortKey, ...c })), fdrQ, 30);
        if (results.length === 0) continue;
        if (await openRun(w, first.project_id, 'schedule_weekly')) continue;
        const runId = crypto.randomUUID();
        const r = await guarded(w, async (sql) => {
          await insertRun(sql, { id: runId, labOrgId: first.lab_org_id, projectId: first.project_id, trigger: 'schedule_weekly', methodVersionId: method.id, asOf: week.end, seedHex: runSeedHex(runId, method.specSha256) });
          await startRun(sql, runId, { inputSha256: method.specSha256, observationCount: list.length, at: ctx.now });
          for (const t of results) {
            // The cohort's rework proportion with its Wilson interval; the BH-adjusted test result rides in the scope key
            // (`|q=…|flagged=…`) because the snapshot has no column for it (QA-lead-only, pseudonymous, §4.8.15).
            const reworked = Math.round(t.rate * t.n);
            const ci = wilson(reworked, t.n);
            await insertSnapshot(sql, {
              runId, labOrgId: first.lab_org_id, metricKind: 'cohort_disparity', scopeKind: 'cohort', scopeKey: `engagement:${first.engagement_id}|${t.cohortKey}|q=${t.qValue.toFixed(4)}|flagged=${t.flagged}`, projectId: first.project_id,
              fieldId: null, standardVersionId: null, clauseId: null, deliveryBatchId: null, pilotRoundId: null, subjectPractitionerId: null, unitKey: t.cohortKey,
              periodStart: week.start, periodEnd: week.end, coefficient: 'proportion', scaleKind: null, value: t.rate, ciLow: ci?.low ?? null, ciHigh: ci?.high ?? null, ciMethod: ci ? 'wilson' : 'none',
              bootstrapReplicates: null, nUnits: t.n, nPairableValues: null, nRaters: t.n, nItems: t.n, nEff: null, observedDisagreement: null, expectedDisagreement: null,
              prevalenceFlag: false, ceilingKind: 'none', ceilingSnapshotId: null, ceilingReferenceId: null, deltaVsCeiling: null, deltaCiLow: null, deltaCiHigh: null,
              ceilingStatus: null, targetValue: null, targetStatus: 'not_set', reportingState: ci ? 'reportable' : 'insufficient_n', methodVersionId: method.id, inputSha256: method.specSha256,
            });
          }
          await finishRun(sql, runId, 'completed', ctx.now, null);
          return ok(true);
        });
        if (r.ok) {
          tests += results.length;
          flagged += results.filter((t) => t.flagged).length;
        }
      }
      return ok({ engagements: byEngagement.size, tests, flagged, skipped: null });
    });
  },
});

/** `quality.lab_issue_response_watch` (15 * * * *): overdue first responses for the A-07 and A-11 at-risk lists. */
export const WatchLabIssueResponses = defineCommand({
  name: 'quality.WatchLabIssueResponses',
  input: z.object({}),
  output: z.object({ overdue: z.number().int() }),
  consequential: false,
  authorize: system,
  handler: async (ctx) =>
    ctx.asWriter('quality', async (w) => {
      const ids = await overdueLabIssues(w, ctx.now);
      for (const id of ids) await ctx.recordAudit({ action: 'view', objectType: 'lab_issue_overdue', objectId: id, clientVisibility: 'none' });
      return ok({ overdue: ids.length });
    }),
});

/**
 * `quality.verify_observation_projection` (0 5 * * 0): accepted, sampled-or-not production assessments without any
 * rating observation are counted per engagement (15's submission counts are compared once 15 publishes them).
 */
export const VerifyObservationProjection = defineCommand({
  name: 'quality.VerifyObservationProjection',
  input: z.object({}),
  output: z.object({ missing: z.number().int(), engagements: z.number().int() }),
  consequential: false,
  authorize: system,
  handler: async (ctx) =>
    ctx.asWriter('quality', async (w) => {
      const rows = await q(w)<{ engagement_id: string | null; n: number }[]>`
        select a.engagement_id, count(*)::int as n from quality.submission_assessments a
         where a.purpose in ('production','pilot') and a.status <> 'excluded'
           and not exists (select 1 from quality.rating_observations o where o.source_type = 'submission' and o.source_id = a.submission_id)
         group by a.engagement_id`;
      const missing = rows.reduce((s, r) => s + r.n, 0);
      for (const r of rows) await ctx.recordAudit({ action: 'view', objectType: 'observation_projection_gap', objectId: r.engagement_id ?? crypto.randomUUID(), clientVisibility: 'none', details: { missing: r.n } });
      return ok({ missing, engagements: rows.length });
    }),
});
