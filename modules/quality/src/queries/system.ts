/**
 * System and cross-module integration queries (16 §5.2). Callers are other modules (12, 13, 15, 18, 19, 21, 24, 10)
 * through the kernel, or the public method note (M-33). Lab-facing shapes carry no practitioner identity; the
 * sampling/overlap/gold-injection draws use the HMAC keyring (16 §4.8.12) and fail closed to "more review".
 */
import { defineQuery, isSystem, ok } from '@pantheons/kernel';
import {
  ExportPractitionerData,
  GetBatchQualitySummary,
  GetCeilingEligibility,
  GetGoldInjection,
  GetLevelCriteriaFacts,
  GetMethod,
  GetOverlapPlan,
  GetQualityHeadline,
  GetRefereeEligibilityForField,
  GetRecordReviewFacts,
  GetReviewOutcomesForAttempt,
  ListDeliverableVerdicts,
  ListGoldItemWorkItems,
  ListOpenChallenges,
  ListRefereeRelationships,
} from '@pantheons/contracts/quality';
import { drawBelow, drawHex, overlapAuthorings } from '../domain/sampling';
import { activeMethod, methods, snapshotsWhere } from '../infra/measurement';
import { deliverableVerdicts } from '../infra/verdicts';
import { activePolicy } from '../infra/assessments';
import { liveQualification } from '../infra/referees';
import { unseenActiveItemsForInjection } from '../infra/gold';
import { q } from '../infra/sql';
import { qualityPorts } from '../runtime';
import { figureContext, isLab, isoOrNull, isoReq, isStaff, labCan, numberParam, staffCan, toFigure } from './common';

const system = (a: Parameters<typeof isSystem>[0]): boolean => isSystem(a);

export const getQualityHeadline = defineQuery(GetQualityHeadline, {
  authorize: (a) => isSystem(a) || isStaff(a) || isLab(a),
  handler: async (ctx, input) => {
    const rows = await q(ctx.tx)<{ lab_org_id: string }[]>`select distinct lab_org_id from quality.review_policies where project_id = ${input.projectId} limit 1`;
    const labOrgId = rows[0]?.lab_org_id ?? null;
    if (!isSystem(ctx.actor)) {
      const ok2 = isLab(ctx.actor) ? labOrgId !== null && (await labCan(ctx, labOrgId, 'quality:read', input.projectId)) : await staffCan(ctx, 'quality:read', labOrgId);
      if (!ok2) return ok({ agreement: null, accuracy: null, asOf: null });
    }
    const snaps = await snapshotsWhere(ctx.tx, { projectId: input.projectId, metricKinds: ['panel_agreement', 'gold_accuracy'], scopeKinds: ['project'], latestRunOnly: true, limit: 10 });
    const fc = await figureContext(ctx, snaps, isLab(ctx.actor) ? await numberParam(ctx, 'quality.lab_min_cell_n', 5) : null);
    const agr = snaps.find((s) => s.metricKind === 'panel_agreement');
    const acc = snaps.find((s) => s.metricKind === 'gold_accuracy');
    return ok({ agreement: agr ? toFigure(agr, fc) : null, accuracy: acc ? toFigure(acc, fc) : null, asOf: snaps[0]?.periodEnd ?? null });
  },
});

export const getBatchQualitySummary = defineQuery(GetBatchQualitySummary, {
  authorize: system,
  handler: async (ctx, input) => {
    const snaps = await snapshotsWhere(ctx.tx, { batchId: input.batchId, latestRunOnly: true, limit: 200 });
    const fc = await figureContext(ctx, snaps, null);
    const agreement = snaps.find((s) => s.metricKind === 'panel_agreement' && s.scopeKind === 'batch');
    const byCriterion = snaps.filter((s) => s.metricKind === 'panel_agreement' && s.scopeKind === 'criterion');
    const accuracy = snaps.find((s) => s.metricKind === 'gold_accuracy');
    const method = await activeMethod(ctx.tx, 'AGR');
    const ch = await q(ctx.tx)<{ decided: number; upheld: number; revised: number; overturned: number }[]>`
      select count(*) filter (where d.id is not null)::int as decided, count(*) filter (where d.outcome = 'upheld')::int as upheld,
             count(*) filter (where d.outcome = 'revised')::int as revised, count(*) filter (where d.outcome = 'overturned')::int as overturned
        from quality.challenge_decisions d`;
    const auth = await q(ctx.tx)<{ signals: number; investigated: number; confirmed: number }[]>`
      select count(distinct s.id)::int as signals, count(distinct i.id)::int as investigated, count(distinct i.id) filter (where i.outcome = 'restriction_proposed')::int as confirmed
        from quality.authenticity_signals s left join quality.authenticity_investigations i on i.id = s.investigation_id`;
    return ok({
      computed: agreement !== undefined || accuracy !== undefined,
      runId: snaps[0]?.runId ?? null,
      agreement: agreement ? toFigure(agreement, fc) : null,
      agreementByCriterion: byCriterion.map((s) => toFigure(s, fc)),
      accuracy: accuracy ? toFigure(accuracy, fc) : null,
      reworkRate: null,
      challengeOutcomes: ch[0] ?? { decided: 0, upheld: 0, revised: 0, overturned: 0 },
      authenticity: auth[0] ?? { signals: 0, investigated: 0, confirmed: 0 },
      methodVersion: method ? `${method.methodKey}-${method.versionNo}` : null,
    });
  },
});

export const getOverlapPlan = defineQuery(GetOverlapPlan, {
  authorize: system,
  handler: async (ctx, input) => {
    const policy = await activePolicy(ctx.tx, input.engagementId);
    const keyring = qualityPorts().samplingKeys;
    const version = policy?.samplingKeyVersion ?? 0;
    const authorsPerItem = policy?.authorsPerOverlapItem ?? 2;
    const rateBps = policy?.dualAuthorRateBps ?? 0;
    return ok(
      input.itemIds.map((itemId) => {
        const draw = drawHex(keyring, version, 'overlap', `${input.engagementId}|${itemId}`);
        const r = overlapAuthorings(draw, rateBps, authorsPerItem);
        return { itemId, authorings: r.authorings, overlap: r.overlap };
      }),
    );
  },
});

export const getGoldInjection = defineQuery(GetGoldInjection, {
  authorize: system,
  handler: async (ctx, input) => {
    const policy = await activePolicy(ctx.tx, input.engagementId);
    if (!policy || policy.goldInjectionRateBps <= 0) return ok({ serve: false, goldItemId: null, itemId: null });
    const keyring = qualityPorts().samplingKeys;
    const draw = drawHex(keyring, policy.samplingKeyVersion, 'gold', `${input.engagementId}|${input.practitionerId}|${input.reservationKey}`);
    // Fail closed: no key means no gold served (we never fabricate a draw, AP11; injection is additive, not gating).
    if (draw === null || !drawBelow(draw, policy.goldInjectionRateBps)) return ok({ serve: false, goldItemId: null, itemId: null });
    const version = await q(ctx.tx)<{ id: string }[]>`
      select v.id from quality.gold_set_versions v join quality.gold_sets s on s.id = v.gold_set_id
       where s.field_id = (select field_id from quality.review_policies where engagement_id = ${input.engagementId} limit 1)
         and s.purpose = 'production_reference' and v.status = 'published' order by v.published_at desc limit 1`;
    if (!version[0]) return ok({ serve: false, goldItemId: null, itemId: null });
    const candidates = await unseenActiveItemsForInjection(ctx.tx, version[0].id, input.practitionerId, policy.goldItemMaxExposures);
    const picked = candidates[0];
    return ok({ serve: picked !== undefined, goldItemId: picked?.id ?? null, itemId: picked?.itemId ?? null });
  },
});

export const getCeilingEligibility = defineQuery(GetCeilingEligibility, {
  authorize: system,
  handler: async (ctx, input) => {
    const qual = await liveQualification(ctx.tx, input.practitionerId, input.fieldId);
    if (!qual || qual.status !== 'active') return ok({ eligible: false, reason: 'not_qualified' as const });
    const touched = await q(ctx.tx)<{ ok: boolean }[]>`
      select (exists (select 1 from quality.submission_assessments a where a.item_id = ${input.itemId} and a.author_practitioner_id = ${input.practitionerId})
           or exists (select 1 from quality.reviews r where r.item_id = ${input.itemId} and r.referee_practitioner_id = ${input.practitionerId})) as ok`;
    if (touched[0]?.ok) return ok({ eligible: false, reason: 'authored_or_reviewed' as const });
    const shareCapBps = await numberParam(ctx, 'quality.ceiling_max_rater_share_bps', 4000);
    const share = await q(ctx.tx)<{ mine: number; total: number }[]>`
      select count(*) filter (where rater_practitioner_id = ${input.practitionerId})::int as mine, count(*)::int as total
        from quality.rating_observations where item_id = ${input.itemId} and purpose = 'ceiling'`;
    const s0 = share[0] ?? { mine: 0, total: 0 };
    if (s0.total > 0 && (s0.mine + 1) / (s0.total + 1) > shareCapBps / 10000) return ok({ eligible: false, reason: 'share_cap' as const });
    return ok({ eligible: true, reason: 'ok' as const });
  },
});

/**
 * ListGoldItemWorkItems (16 §5.2 via `35` R-070): the work item each gold item holds a reference verdict for.
 *
 * `quality.gold_item.retired` carries `gold_item_id` only (16 §5.3), and 15's `RefreshGoldCheckPool` withdraws
 * **work items** (`work.items`), so without this the retirement of a leaked or incorrect reference withdrew
 * nothing and the item kept being served as a gold check. 15 may not read `quality.*` (`00` §4), so the mapping
 * is published here rather than added to the event payload. Deliberately the whole mapping and nothing else:
 * no reference values, no rationale (those are `GetGoldSets`, staff-scoped, and `GetGoldInjection` decides a
 * single reservation). Unknown ids are absent from the answer rather than an error, so one retired-and-purged
 * item never blocks the rest of a batch.
 */
export const listGoldItemWorkItems = defineQuery(ListGoldItemWorkItems, {
  authorize: system,
  handler: async (ctx, input) => {
    const rows = await q(ctx.tx)<{ id: string; item_id: string; gold_set_version_id: string; status: string }[]>`
      select id, item_id, gold_set_version_id, status from quality.gold_items where id = any(${input.goldItemIds}) order by id`;
    return ok(rows.map((r) => ({ goldItemId: r.id, itemId: r.item_id, goldSetVersionId: r.gold_set_version_id, status: r.status })));
  },
});

export const getReviewOutcomesForAttempt = defineQuery(GetReviewOutcomesForAttempt, {
  authorize: system,
  handler: async (ctx, input) => {
    const rows = await q(ctx.tx)<{ submission_id: string; review_id: string; decision: string; band: string | null; outcome_type: string | null; decided_at: string }[]>`
      select submission_id, id as review_id, decision, band, outcome_type, decided_at from quality.reviews
       where submission_id = any(${input.submissionIds}) and is_decisive and status = 'decided' order by decided_at`;
    const out = [];
    for (const r of rows) {
      const issues = await q(ctx.tx)<{ clause_id: string; category_key: string; severity: string }[]>`
        select clause_id, category_key, severity from quality.review_issues where review_id = ${r.review_id} and deleted_at is null`;
      out.push({ submissionId: r.submission_id, reviewId: r.review_id, decision: r.decision, band: r.band, outcomeType: r.outcome_type, decidedAt: isoReq(r.decided_at), issues: issues.map((i) => ({ clauseId: i.clause_id, categoryKey: i.category_key, severity: i.severity })) });
    }
    return ok(out);
  },
});

export const getMethod = defineQuery(GetMethod, {
  authorize: () => true,
  handler: async (ctx, input) => {
    const active = await activeMethod(ctx.tx, input.methodKey);
    const history = await methods(ctx.tx, input.methodKey);
    return ok({
      active: active ? { methodVersionId: active.id, methodKey: active.methodKey, versionNo: active.versionNo, specSha256: active.specSha256, spec: active.spec, plainSummary: active.plainSummary, activatedAt: isoOrNull(active.activatedAt) } : null,
      history: history.map((m) => ({ methodVersionId: m.id, versionNo: m.versionNo, status: m.status, activatedAt: isoOrNull(m.activatedAt) })),
    });
  },
});

export const getRefereeEligibilityForField = defineQuery(GetRefereeEligibilityForField, {
  authorize: system,
  handler: async (ctx, input) => {
    const rows = await q(ctx.tx)<{ n: number }[]>`select count(*)::int as n from quality.referee_qualifications where field_id = ${input.fieldId} and status = 'active'`;
    return ok({ activeReferees: rows[0]?.n ?? 0 });
  },
});

export const getRecordReviewFacts = defineQuery(GetRecordReviewFacts, {
  authorize: system,
  handler: async (ctx, input) => {
    const eng = input.engagementId ?? null;
    const decisive = await q(ctx.tx)<{ band: string | null; n: number }[]>`
      select r.band, count(*)::int as n from quality.reviews r join quality.submission_assessments a on a.id = r.assessment_id
       where r.author_practitioner_id = ${input.practitionerId} and r.is_decisive and r.status = 'decided' and (${eng}::uuid is null or a.engagement_id = ${eng}::uuid)
       group by r.band`;
    const bands: Record<string, number> = {};
    let decisiveReviews = 0;
    for (const d of decisive) { if (d.band) bands[d.band] = d.n; decisiveReviews += d.n; }
    const challenges = await q(ctx.tx)<{ decided: number; revised: number; overturned: number }[]>`
      select count(*) filter (where d.id is not null)::int as decided, count(*) filter (where d.outcome = 'revised')::int as revised, count(*) filter (where d.outcome = 'overturned')::int as overturned
        from quality.challenges c join quality.reviews r on r.id = c.review_id left join quality.challenge_decisions d on d.challenge_id = c.id
       where r.author_practitioner_id = ${input.practitionerId}`;
    const activity = await q(ctx.tx)<{ reviews: number; challengeDecisions: number; adjudications: number }[]>`
      select (select count(*) from quality.reviews where referee_practitioner_id = ${input.practitionerId} and is_decisive and status = 'decided')::int as reviews,
             (select count(*) from quality.challenge_decisions where decided_by_practitioner_id = ${input.practitionerId})::int as "challengeDecisions",
             (select count(*) from quality.adjudications where adjudicator_practitioner_id = ${input.practitionerId})::int as adjudications`;
    return ok({
      decisiveReviews, bands,
      challenges: challenges[0] ?? { decided: 0, revised: 0, overturned: 0 },
      refereeActivity: activity[0] ?? { reviews: 0, challengeDecisions: 0, adjudications: 0 },
    });
  },
});

export const getLevelCriteriaFacts = defineQuery(GetLevelCriteriaFacts, {
  authorize: system,
  handler: async (ctx, input) => {
    const gold = await q(ctx.tx)<{ matches: number; scored: number }[]>`
      select count(*) filter (where r.is_match)::int as matches, count(*) filter (where r.status = 'scored')::int as scored
        from quality.calibration_results r join quality.calibration_rounds c on c.id = r.calibration_round_id
       where c.practitioner_id = ${input.practitionerId} and c.field_id = ${input.fieldId}`;
    const first = await q(ctx.tx)<{ accepted: number; reviewed: number }[]>`
      select count(*) filter (where a.status = 'accepted' and a.rework_round = 0)::int as accepted, count(*) filter (where a.is_sampled)::int as reviewed
        from quality.submission_assessments a where a.author_practitioner_id = ${input.practitionerId} and a.field_id = ${input.fieldId}`;
    const latest = await q(ctx.tx)<{ outcome: string | null }[]>`
      select outcome from quality.calibration_rounds where practitioner_id = ${input.practitionerId} and field_id = ${input.fieldId} and purpose = 'referee_calibration' and status = 'completed' order by completed_at desc limit 1`;
    return ok({
      goldAccuracy: gold[0] ?? { matches: 0, scored: 0 },
      firstReviewAcceptance: first[0] ?? { accepted: 0, reviewed: 0 },
      bandMedian: null,
      latestCalibrationOutcome: latest[0]?.outcome ?? null,
    });
  },
});

export const listDeliverableVerdicts = defineQuery(ListDeliverableVerdicts, {
  authorize: system,
  handler: async (ctx, input) => {
    const rows = await deliverableVerdicts(ctx.tx, input.projectId, input.cutoffAt, input.limit);
    return ok(rows.map((r) => ({
      itemVerdictId: r.id, itemId: r.itemId, versionNo: r.versionNo, howReached: r.howReached, standardVersionId: r.standardVersionId, briefType: r.briefType,
      verdict: r.verdict, sourceSubmissionIds: r.sourceSubmissionIds, finalisedReason: r.finalisedReason, finalisedAt: isoReq(r.recordedAt), authenticityConfirmed: r.authenticityConfirmed,
    })));
  },
});

export const listRefereeRelationships = defineQuery(ListRefereeRelationships, {
  authorize: system,
  handler: async (ctx, input) => {
    const rows = await q(ctx.tx)<{ referee: string; author: string; kind: string; last_at: string }[]>`
      select r.referee_practitioner_id as referee, r.author_practitioner_id as author, 'decisive_review' as kind, max(r.decided_at) as last_at
        from quality.reviews r where r.is_decisive and r.status = 'decided' and r.decided_at >= now() - make_interval(days => ${input.sinceDays})
         and (r.referee_practitioner_id = ${input.practitionerId} or r.author_practitioner_id = ${input.practitionerId})
       group by r.referee_practitioner_id, r.author_practitioner_id
      union all
      select d.decided_by_practitioner_id as referee, r2.author_practitioner_id as author, 'challenge_decision' as kind, max(d.recorded_at) as last_at
        from quality.challenge_decisions d join quality.challenges c on c.id = d.challenge_id join quality.reviews r2 on r2.id = c.review_id
       where d.recorded_at >= now() - make_interval(days => ${input.sinceDays}) and d.decided_by_practitioner_id is not null
         and (d.decided_by_practitioner_id = ${input.practitionerId} or r2.author_practitioner_id = ${input.practitionerId})
       group by d.decided_by_practitioner_id, r2.author_practitioner_id`;
    return ok(rows.map((r) => ({ refereePractitionerId: r.referee, authorPractitionerId: r.author, kind: r.kind as 'decisive_review' | 'challenge_decision', lastAt: isoReq(r.last_at) })));
  },
});

export const listOpenChallenges = defineQuery(ListOpenChallenges, {
  authorize: system,
  handler: async (ctx, input) => {
    const rows = await q(ctx.tx)<{ id: string; ref: string; status: string; submitted_at: string | null; role: string }[]>`
      select c.id, c.ref, c.status, c.submitted_at,
             case when c.practitioner_id = ${input.practitionerId} then 'challenger'
                  when c.second_referee_practitioner_id = ${input.practitionerId} then 'second_referee'
                  else 'subject_referee' end as role
        from quality.challenges c left join quality.reviews r on r.id = c.review_id
       where c.status in ('draft', 'submitted', 'assigned')
         and (c.practitioner_id = ${input.practitionerId} or c.second_referee_practitioner_id = ${input.practitionerId} or r.referee_practitioner_id = ${input.practitionerId})`;
    return ok(rows.map((r) => ({ challengeId: r.id, ref: r.ref, role: r.role as 'challenger' | 'subject_referee' | 'second_referee', status: r.status, submittedAt: isoOrNull(r.submitted_at) })));
  },
});

export const exportPractitionerData = defineQuery(ExportPractitionerData, {
  authorize: system,
  handler: async (ctx, input) => {
    const p = input.practitionerId;
    const reviews = await q(ctx.tx)<Record<string, unknown>[]>`select id, item_id, decision, band, outcome_type, decided_at from quality.reviews where author_practitioner_id = ${p} and is_decisive`;
    const challenges = await q(ctx.tx)<Record<string, unknown>[]>`select id, ref, subject_type, status, submitted_at, decided_at from quality.challenges where practitioner_id = ${p}`;
    const calibration = await q(ctx.tx)<Record<string, unknown>[]>`select id, purpose, status, outcome, matched_count, scored_count, completed_at from quality.calibration_rounds where practitioner_id = ${p}`;
    const qualifications = await q(ctx.tx)<Record<string, unknown>[]>`select id, field_id, level_source, status, qualified_at from quality.referee_qualifications where practitioner_id = ${p}`;
    const assignments = await q(ctx.tx)<Record<string, unknown>[]>`select id, project_id, is_adjacent_field, status, started_at from quality.referee_assignments where practitioner_id = ${p}`;
    const adjudications = await q(ctx.tx)<Record<string, unknown>[]>`select id, gold_item_id, adjudicator_role, round, recorded_at from quality.adjudications where adjudicator_practitioner_id = ${p}`;
    return ok({ module: 'quality' as const, parts: { reviews, challenges, calibration, qualifications, assignments, adjudications } });
  },
});
