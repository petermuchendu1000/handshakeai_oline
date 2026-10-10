/**
 * QA ops queries (16 §5.2): overview (A-11), Referee roster (A-12), gold sets (A-13), authenticity signals and
 * investigations (A-15). Staff only; scoped by `quality:read`, `quality:decide`, `authenticity:read`, with gold set
 * access also open to a field's Standards Author. Subjects are pseudonymous labels; signal details are statistics
 * only (C9).
 */
import { defineQuery, fail, ok } from '@pantheons/kernel';
import { GetGoldSets, GetInvestigations, GetQaOverview, GetRefereeRoster } from '@pantheons/contracts/quality';
import { QUALITY_ERRORS } from '../domain/errors';
import { evidenceGaps } from '../domain/authenticity';
import { adjudicationsOf, goldSets, itemsOfVersion, versionById, versionsOf } from '../infra/gold';
import { investigationById, investigations, signalsWhere } from '../infra/authenticity';
import { flagsOf } from '../infra/referees';
import { snapshotsWhere } from '../infra/measurement';
import { q } from '../infra/sql';
import { figureContext, isStaff, isoOrNull, isoReq, labelOf, staffCan, toFigure } from './common';

export const getQaOverview = defineQuery(GetQaOverview, {
  authorize: isStaff,
  handler: async (ctx, input) => {
    if (!(await staffCan(ctx, 'quality:read'))) return fail(QUALITY_ERRORS.notFound);
    const tiles = await q(ctx.tx)<{ awaiting: number; inReview: number; openCh: number; atRisk: number; breached: number; referees: number; flags: number; signals: number; disputed: number }[]>`
      select
        (select count(*) from quality.submission_assessments where status = 'awaiting_review' and is_sampled)::int as awaiting,
        (select count(*) from quality.submission_assessments where status = 'in_review')::int as "inReview",
        (select count(*) from quality.challenges where status in ('submitted', 'assigned'))::int as "openCh",
        (select count(*) from quality.challenges c join platform.sla_clocks cl on cl.id = c.sla_clock_id where c.status in ('submitted', 'assigned') and cl.at_risk_at is not null and cl.status = 'running')::int as "atRisk",
        (select count(*) from quality.challenges c join platform.sla_clocks cl on cl.id = c.sla_clock_id where c.status in ('submitted', 'assigned') and cl.status = 'breached')::int as breached,
        (select count(*) from quality.referee_qualifications where status = 'active')::int as referees,
        (select count(distinct referee_qualification_id) from quality.referee_calibration_flags f join quality.referee_qualifications qf on qf.id = f.referee_qualification_id where qf.status = 'active')::int as flags,
        (select count(*) from quality.authenticity_signals where status = 'recorded')::int as signals,
        (select count(*) from quality.gold_items where status = 'disputed')::int as disputed`;
    const t = tiles[0] ?? { awaiting: 0, inReview: 0, openCh: 0, atRisk: 0, breached: 0, referees: 0, flags: 0, signals: 0, disputed: 0 };
    const snaps = await snapshotsWhere(ctx.tx, { projectId: input.projectId ?? null, metricKinds: ['panel_agreement', 'gold_accuracy'], scopeKinds: ['project', 'field'], latestRunOnly: input.projectId ? true : false, limit: 200 });
    const fc = await figureContext(ctx, snaps, null);
    // Alerts are published as `quality.quality_alert.raised` events (no table); A-11 derives its at-risk list from the
    // latest snapshots whose target is below (16 §4.8.10). 20 and 22 hold the authoritative alert stream.
    const alerts = snaps.filter((s) => s.targetStatus === 'below' && s.reportingState === 'reportable' && s.projectId !== null).map((s) => ({ project_id: s.projectId as string, metric_kind: s.metricKind, consecutive: 0, raised_at: s.periodEnd }));
    const fairness = await q(ctx.tx)<{ unit_key: string | null; value: number | null; n_units: number; period_end: string }[]>`
      select unit_key, value, n_units, period_end from quality.agreement_snapshots where metric_kind = 'cohort_disparity' ${input.projectId ? q(ctx.tx)`and project_id = ${input.projectId}` : q(ctx.tx)``} order by period_end desc limit 50`;
    const lastRuns = await q(ctx.tx)<{ id: string; project_id: string | null; trigger: string; status: string; as_of: string; completed_at: string | null }[]>`
      select id, project_id, trigger, status, as_of, completed_at from quality.agreement_runs ${input.projectId ? q(ctx.tx)`where project_id = ${input.projectId}` : q(ctx.tx)``} order by created_at desc limit 20`;
    return ok({
      tiles: { awaitingReview: t.awaiting, inReview: t.inReview, openChallenges: t.openCh, challengesAtRisk: t.atRisk, challengesBreached: t.breached, activeReferees: t.referees, openFlags: t.flags, openSignals: t.signals, disputedGoldItems: t.disputed },
      matrix: snaps.map((s) => ({ projectId: s.projectId, fieldId: s.fieldId, figure: toFigure(s, fc) })),
      alerts: alerts.map((a) => ({ projectId: a.project_id, metricKind: a.metric_kind, consecutiveDays: a.consecutive, raisedAt: isoReq(a.raised_at) })),
      fairness: fairness.map((f) => ({ cohortKey: f.unit_key ?? 'unknown', value: f.value, n: f.n_units, periodEnd: isoReq(f.period_end) })),
      lastRuns: lastRuns.map((r) => ({ runId: r.id, projectId: r.project_id, trigger: r.trigger, status: r.status, asOf: isoReq(r.as_of), completedAt: isoOrNull(r.completed_at) })),
    });
  },
});

export const getRefereeRoster = defineQuery(GetRefereeRoster, {
  authorize: isStaff,
  handler: async (ctx, input) => {
    if (!(await staffCan(ctx, 'quality:decide', null, input.fieldId ?? null))) return fail(QUALITY_ERRORS.notFound);
    const quals = await q(ctx.tx)<{ id: string; practitioner_id: string; field_id: string; status: string; level_source: string; qualified_at: string | null; last_calibrated_at: string | null; load_cap_per_day: number | null }[]>`
      select id, practitioner_id, field_id, status, level_source, qualified_at, last_calibrated_at, load_cap_per_day
        from quality.referee_qualifications ${input.fieldId ? q(ctx.tx)`where field_id = ${input.fieldId}` : q(ctx.tx)``} order by created_at desc limit 500`;
    const flags = await flagsOf(ctx.tx, quals.map((x) => x.id));
    const out = [];
    for (const qr of quals) {
      const stats = await q(ctx.tx)<{ reviews24: number; decided90: number; reversed90: number }[]>`
        select
          (select count(*) from quality.reviews where referee_practitioner_id = ${qr.practitioner_id} and is_decisive and started_at >= now() - interval '24 hours')::int as reviews24,
          (select count(*) from quality.challenge_decisions d join quality.challenges c on c.id = d.challenge_id join quality.reviews r on r.id = c.review_id where r.referee_practitioner_id = ${qr.practitioner_id} and d.recorded_at >= now() - interval '90 days')::int as decided90,
          (select count(*) from quality.challenge_decisions d join quality.challenges c on c.id = d.challenge_id join quality.reviews r on r.id = c.review_id where r.referee_practitioner_id = ${qr.practitioner_id} and d.outcome <> 'upheld' and d.recorded_at >= now() - interval '90 days')::int as reversed90`;
      const assignments = await q(ctx.tx)<{ id: string; project_id: string; engagement_id: string | null; is_adjacent_field: boolean; status: string; started_at: string }[]>`
        select id, project_id, engagement_id, is_adjacent_field, status, started_at from quality.referee_assignments where referee_qualification_id = ${qr.id} order by started_at desc`;
      const s0 = stats[0] ?? { reviews24: 0, decided90: 0, reversed90: 0 };
      out.push({
        qualificationId: qr.id, practitionerId: qr.practitioner_id, refereeLabel: labelOf(qr.id) ?? 'RF-000000', fieldId: qr.field_id, status: qr.status, levelSource: qr.level_source,
        qualifiedAt: isoOrNull(qr.qualified_at), lastCalibratedAt: isoOrNull(qr.last_calibrated_at), reviewsLast24h: s0.reviews24, loadCapPerDay: qr.load_cap_per_day, decidedChallenges90d: s0.decided90, reversed90d: s0.reversed90,
        flags: flags.filter((f) => f.qualificationId === qr.id).map((f) => ({ flagId: f.id, kind: f.kind, recordedAt: f.recordedAt, n: f.n })),
        assignments: assignments.map((a) => ({ assignmentId: a.id, projectId: a.project_id, engagementId: a.engagement_id, isAdjacentField: a.is_adjacent_field, status: a.status, startedAt: isoReq(a.started_at) })),
      });
    }
    return ok(out);
  },
});

export const getGoldSets = defineQuery(GetGoldSets, {
  authorize: isStaff,
  handler: async (ctx, input) => {
    const canRead = await staffCan(ctx, 'quality:read');
    if (!canRead && !(await staffCan(ctx, 'gold_sets:write'))) return fail(QUALITY_ERRORS.notFound);
    const sets = await goldSets(ctx.tx);
    const versions = await versionsOf(ctx.tx, sets.map((s) => s.id));
    let selected = null;
    if (input.goldSetVersionId) {
      const v = await versionById(ctx.tx, input.goldSetVersionId);
      if (v) {
        const items = await itemsOfVersion(ctx.tx, v.id);
        const adj = await adjudicationsOf(ctx.tx, items.map((i) => i.id));
        selected = {
          goldSetVersionId: v.id, status: v.status,
          items: items.map((i) => ({
            goldItemId: i.id, itemId: i.itemId, status: i.status, adjudicatorCount: i.adjudicatorCount, adjudicationAgreementBps: i.adjudicationAgreementBps,
            exposureCount: i.exposureCount, referenceValues: i.referenceValues, rationale: i.rationale, retireReason: i.retireReason,
            adjudications: adj.filter((a) => a.goldItemId === i.id).map((a) => ({ role: a.role, round: a.round, values: a.values, recordedAt: a.recordedAt })),
          })),
        };
      }
    }
    return ok({
      sets: sets.map((s) => ({
        goldSetId: s.id, name: s.name, fieldId: s.fieldId, briefType: s.briefType, source: s.source, purpose: s.purpose, status: s.status, projectId: s.projectId,
        versions: versions.filter((v) => v.goldSetId === s.id).map((v) => ({ goldSetVersionId: v.id, versionNo: v.versionNo, status: v.status, itemCount: v.itemCount, standardVersionId: v.standardVersionId, publishedAt: isoOrNull(v.publishedAt), contentSha256: v.contentSha256 })),
      })),
      selected,
      disputedCount: (await q(ctx.tx)<{ n: number }[]>`select count(*)::int as n from quality.gold_items where status = 'disputed'`)[0]?.n ?? 0,
    });
  },
});

export const getInvestigations = defineQuery(GetInvestigations, {
  authorize: isStaff,
  handler: async (ctx, input) => {
    if (!(await staffCan(ctx, 'authenticity:read'))) return fail(QUALITY_ERRORS.notFound);
    const signals = await signalsWhere(ctx.tx, 'status in ($1, $2)', ['recorded', 'linked']);
    const invs = await investigations(ctx.tx);
    let selected = null;
    if (input.investigationId) {
      const inv = await investigationById(ctx.tx, input.investigationId);
      if (inv) {
        const sigs = await signalsWhere(ctx.tx, 'investigation_id = $1', [inv.id]);
        const gaps = evidenceGaps({
          signals: sigs.map((s) => ({ signalType: s.signalType as never, source: s.ruleId ?? s.reportedByUserId ?? s.id, status: s.status })),
          hasWrittenAnalysis: inv.analysisSha256 !== null, expertCoSignRequired: false, expertCoSigned: false,
          accountRequestedAt: inv.accountRequestedAt, accountReceivedAt: inv.accountReceivedAt, accountWindowEnded: false, waivedWithLegalApproval: inv.accountRequestWaived,
          evidenceItemCount: inv.evidenceItemIds.length, aiUsePolicyRef: inv.aiUsePolicyRef,
        });
        const checklistKeys = ['fewer_than_two_independent_signals', 'detector_only', 'no_written_analysis', 'account_not_requested', 'no_evidence_attached', 'no_ai_use_policy_cited'] as const;
        selected = {
          investigationId: inv.id, status: inv.status,
          signals: sigs.map((s) => ({ signalId: s.id, signalType: s.signalType, signalClass: s.signalClass, strength: s.strength, details: s.details })),
          checklist: checklistKeys.map((key) => ({ key, met: !gaps.includes(key) })),
          analysis: null,
          outcome: inv.outcome,
          decisionRecordId: inv.decisionRecordId,
        };
      }
    }
    return ok({
      signals: signals.map((s) => ({ signalId: s.id, subjectPractitionerId: s.subjectPractitionerId, signalType: s.signalType, signalClass: s.signalClass, strength: s.strength, status: s.status, score: s.score, investigationId: s.investigationId, createdAt: isoReq(s.createdAt) })),
      investigations: invs.map((i) => ({ investigationId: i.id, subjectPractitionerId: i.subjectPractitionerId, projectId: i.projectId, status: i.status, independentSignalCount: i.independentSignalCount, hasNonDetectorSignal: i.hasNonDetectorSignal, outcome: i.outcome, accountRequestedAt: isoOrNull(i.accountRequestedAt), accountReceivedAt: isoOrNull(i.accountReceivedAt), createdAt: isoReq(i.createdAt) })),
      selected,
    });
  },
});
