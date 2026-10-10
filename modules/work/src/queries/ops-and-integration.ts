/**
 * Queries other modules and the ops queues call (15 §5.2): problem reports by route (A-07, A-23, support), imports
 * (L-04), process evidence (A-15), comparable verdicts and exports (16, 21), estimate accuracy and time statistics
 * (aggregates, n ≥ 5), the brief-type catalogue (L-02, A-09), training facts for 19 and 13, and the E-49 export.
 * Aggregates for labs never carry practitioner IDs or per-person time (X10, D-07, C20).
 */
import { defineQuery, fail, isSystem, ok, toUuid, type QueryContext } from '@pantheons/kernel';
import {
  CountTrainingInProgress,
  ExportPractitionerData,
  GetBriefTypeCatalogue,
  GetEngagementTimeStats,
  GetEstimateAccuracy,
  GetItemImport,
  GetPractitionerEngagementTimeStats,
  GetProcessEvidence,
  GetSubmissionFacts,
  GetVerdictExport,
  GetWeeklyHoursByField,
  ListComparableVerdicts,
  ListCompletedTraining,
  ListProblemReports,
} from '@pantheons/contracts/work';
import { sqlOf } from '@pantheons/db';
import { pluginByKey } from '../domain/brief-types/registry';
import { WORK_ERRORS } from '../domain/errors';
import { sha256Hex } from '../domain/jcs';
import { addBusinessHours } from '../domain/time-corrections';
import { briefTypes, findImport, pluginVersions } from '../infra/catalogue';
import { submissionAnswers } from '../infra/briefs';
import { readNumbers } from '../infra/parameters';
import { atReq, at, type RawRow } from '../infra/rows';

/** Aggregates below this count are suppressed (00 §4 `suppressSmallN`; 15 §5.2 "n ≥ 5"). */
export const MIN_AGGREGATE_N = 5;

const staffOrSystem = (a: QueryContext['actor']): boolean => a.kind === 'staff' || isSystem(a);

export const listProblemReports = defineQuery(ListProblemReports, {
  authorize: (a) => a.kind === 'practitioner' || a.kind === 'staff' || isSystem(a),
  handler: async (ctx, input) => {
    const p = await readNumbers(ctx, ['work.problem_report_ack_business_hours']);
    if (!p.ok) return p;
    const own = input.scope === 'own';
    if (own && ctx.actor.kind !== 'practitioner') return ok([]);
    const sql = sqlOf(ctx.tx);
    const open = input.status === 'open';
    const rows = await sql<RawRow[]>`
      select r.*, (select count(distinct r2.reporter_practitioner_id)::int from work.problem_reports r2
                     where r2.item_id = r.item_id and r2.reporter_practitioner_id <> r.reporter_practitioner_id) as duplicates
        from work.problem_reports r
       where (${own} = false or r.reporter_practitioner_id = ${ctx.actor.practitionerId ?? null}::uuid)
         and (${input.briefId ?? null}::uuid is null or r.brief_id = ${input.briefId ?? null})
         and (${input.itemId ?? null}::uuid is null or r.item_id = ${input.itemId ?? null})
         and (${input.route ?? null}::text is null or r.route = ${input.route ?? null})
         and (${open ? null : (input.status ?? null)}::text is null or r.status = ${open ? null : (input.status ?? null)})
         and (${open} = false or r.status <> 'resolved')
       order by r.created_at desc limit ${input.limit}`;
    // Brief references only where the reader may see the brief (own, or staff with work:read).
    const briefIds = [...new Set(rows.map((r) => r['brief_id'] as string))];
    const refs = new Map((await sql<{ id: string; ref: string }[]>`select id, ref from work.briefs where id = any(${briefIds})`).map((r) => [r.id, r.ref]));
    return ok(
      rows.map((r) => ({
        reportId: r['id'] as string,
        ref: r['ref'] as string,
        briefId: r['brief_id'] as string,
        briefRef: refs.get(r['brief_id'] as string) ?? null,
        itemId: r['item_id'] as string,
        labOrgId: (r['lab_org_id'] as string | null) ?? null,
        category: r['category'] as never,
        route: r['route'] as never,
        reporterRole: r['reporter_role'] as never,
        status: r['status'] as never,
        briefHandling: r['brief_handling'] as never,
        description: (r['description'] as string | null) ?? null,
        createdAt: atReq(r['created_at'] as Date),
        acknowledgedAt: at(r['acknowledged_at'] as Date | null),
        resolvedAt: at(r['resolved_at'] as Date | null),
        resolution: (r['resolution'] as string | null) ?? null,
        resolutionNote: (r['resolution_note'] as string | null) ?? null,
        ackDueAt: r['status'] === 'sent' ? addBusinessHours(atReq(r['created_at'] as Date), p.value['work.problem_report_ack_business_hours']) : null,
        duplicates: Number(r['duplicates'] ?? 0),
      })),
    );
  },
});

export const getItemImport = defineQuery(GetItemImport, {
  authorize: (a) => a.kind === 'lab_member' || a.kind === 'staff' || a.kind === 'api_key' || isSystem(a),
  handler: async (ctx, input) => {
    const imp = await findImport(ctx.tx, input.importId);
    if (!imp) return fail(WORK_ERRORS.notFound);
    return ok({
      importId: imp.id,
      labOrgId: imp.labOrgId,
      projectId: imp.projectId,
      engagementId: imp.engagementId,
      source: imp.source,
      status: imp.status,
      rowCount: imp.rowCount,
      acceptedCount: imp.acceptedCount,
      rejectedCount: imp.rejectedCount,
      failureCode: imp.failureCode,
      startedAt: imp.startedAt,
      completedAt: imp.completedAt,
      errorReportFileId: imp.errorReportFileId,
    });
  },
});

/** A-15 via 16, 25: content-free process events for the submission's session; staff with `authenticity:read` (RLS). */
export const getProcessEvidence = defineQuery(GetProcessEvidence, {
  authorize: (a) => a.kind === 'staff' || a.kind === 'practitioner' || isSystem(a),
  handler: async (ctx, input) => {
    const rows = await sqlOf(ctx.tx)<RawRow[]>`
      select e.type, e.question_key, e.char_count, e.outcome, e.critic_note_id, e.occurred_at
        from work.work_process_events e join work.submissions s on s.work_session_id = e.session_id
       where s.id = ${input.submissionId} order by e.occurred_at`;
    return ok(
      rows.map((r) => ({
        type: r['type'] as string,
        questionKey: (r['question_key'] as string | null) ?? null,
        charCount: r['char_count'] === null ? null : Number(r['char_count']),
        outcome: (r['outcome'] as string | null) ?? null,
        criticNoteId: (r['critic_note_id'] as string | null) ?? null,
        occurredAt: atReq(r['occurred_at'] as Date),
      })),
    );
  },
});

interface VerdictRow {
  readonly item_id: string;
  readonly submission_id: string;
  readonly practitioner_id: string;
  readonly validator_key: string;
  readonly code: string;
  readonly config: Record<string, unknown>;
  readonly answers: Record<string, unknown> | null;
  readonly external_ref: string | null;
  readonly purpose: string;
}

async function currentVerdicts(ctx: QueryContext, itemIds: readonly string[]): Promise<VerdictRow[]> {
  return sqlOf(ctx.tx)<VerdictRow[]>`
    select b.item_id, s.id as submission_id, s.practitioner_id, v.validator_key, t.code, c.config, p.answers, i.external_ref, b.purpose
      from work.briefs b
      join work.submissions s on s.id = b.current_submission_id
      join work.brief_type_versions v on v.id = s.brief_type_version_id
      join work.brief_types t on t.id = v.brief_type_id
      join work.brief_config_versions c on c.id = s.brief_config_version_id
      join work.items i on i.id = b.item_id
      left join work.submission_payloads p on p.submission_id = s.id
     where b.item_id = any(${itemIds as string[]}) and b.status in ('submitted','in_review','accepted','rework_requested')`;
}

/** 16 agreement: normalised values per question with their measures; the author key is a one-way pseudonym. */
export const listComparableVerdicts = defineQuery(ListComparableVerdicts, {
  authorize: staffOrSystem,
  handler: async (ctx, input) => {
    const out = [];
    for (const r of await currentVerdicts(ctx, input.itemIds.map(toUuid))) {
      const plugin = pluginByKey(r.validator_key);
      const config = plugin?.configSchema.safeParse(r.config);
      if (!plugin || !config?.success || r.answers === null) continue;
      out.push({
        itemId: r.item_id,
        submissionId: r.submission_id,
        // Per item, so keys cannot link one author's verdicts across items; enough to tell two authors apart on one item.
        authorKey: (await sha256Hex(`work.author_key:${r.item_id}:${r.practitioner_id}`)).slice(0, 16),
        briefTypeCode: r.code,
        validatorKey: r.validator_key,
        measures: plugin.measures(config.data),
        values: plugin.toComparable(config.data, r.answers),
      });
    }
    return ok(out);
  },
});

/** 21 delivery rows; never qualification-purpose submissions (C15, D-09, I19). */
export const getVerdictExport = defineQuery(GetVerdictExport, {
  authorize: (a) => isSystem(a),
  handler: async (ctx, input) => {
    const out = [];
    for (const r of await currentVerdicts(ctx, input.itemIds.map(toUuid))) {
      if (r.purpose === 'qualification') continue;
      const plugin = pluginByKey(r.validator_key);
      const config = plugin?.configSchema.safeParse(r.config);
      if (!plugin || !config?.success || r.answers === null) continue;
      const record = plugin.toExportRecord({ config: config.data, itemExternalRef: r.external_ref, submissionId: r.submission_id }, r.answers);
      out.push({ itemId: r.item_id, submissionId: r.submission_id, schema: String(record['schema']), record });
    }
    return ok(out);
  },
});

/** A-07 tile, L-04, 20: actual ÷ estimate upper bound per type and configuration; suppressed below n = 5. */
export const getEstimateAccuracy = defineQuery(GetEstimateAccuracy, {
  authorize: (a) => a.kind === 'staff' || a.kind === 'lab_member' || isSystem(a),
  handler: async (ctx, input) => {
    // Lab members read no work tables: the aggregate is computed by the system role only.
    if (ctx.actor.kind === 'lab_member') return ok([]);
    const rows = await sqlOf(ctx.tx)<{ engagement_id: string | null; code: string; config_id: string; n: number; ratio: number; over: number }[]>`
      select b.engagement_id, t.code, b.brief_config_version_id as config_id, count(*)::int as n,
             round(avg((w.logged_seconds + w.added_seconds + w.outage_credit_seconds)::numeric / b.estimate_max_seconds) * 10000)::int as ratio,
             round(avg(case when w.logged_seconds + w.added_seconds + w.outage_credit_seconds > b.estimate_max_seconds then 1 else 0 end) * 10000)::int as over
        from work.work_sessions w join work.briefs b on b.id = w.brief_id
        join work.brief_type_versions v on v.id = b.brief_type_version_id join work.brief_types t on t.id = v.brief_type_id
       where w.status = 'closed' and w.close_reason = 'submitted' and (${input.engagementId ?? null}::uuid is null or b.engagement_id = ${input.engagementId ?? null})
       group by b.engagement_id, t.code, b.brief_config_version_id having count(*) >= ${MIN_AGGREGATE_N}`;
    return ok(rows.map((r) => ({ engagementId: r.engagement_id, briefTypeCode: r.code, configVersionId: r.config_id, n: Number(r.n), ratioBps: Number(r.ratio), overEstimateShareBps: Number(r.over) })));
  },
});

export const getBriefTypeCatalogue = defineQuery(GetBriefTypeCatalogue, {
  authorize: (a) => a.kind !== 'anonymous',
  handler: async (ctx) => {
    const versions = await pluginVersions(ctx.tx);
    return ok(
      (await briefTypes(ctx.tx)).map((t) => ({
        briefTypeId: t.id,
        code: t.code,
        labelKey: t.uiLabelKey,
        phase: t.availableFrom,
        status: t.status,
        mobileCapable: t.mobileCapable,
        purposes: [...t.allowedPurposes],
        currentVersionId: t.currentVersionId,
        versions: versions.filter((v) => v.briefTypeId === t.id).map((v) => ({ versionId: v.id, version: v.version, status: v.status, capabilities: [...v.capabilities], rendererKey: v.rendererKey })),
      })),
    );
  },
});

export const listCompletedTraining = defineQuery(ListCompletedTraining, {
  authorize: (a) => isSystem(a),
  handler: async (ctx, input) => {
    const rows = await sqlOf(ctx.tx)<RawRow[]>`
      select training_module_id, standard_version_id, engagement_id, started_at, completed_at from work.training_progress
       where practitioner_id = ${input.practitionerId} and status = 'completed' order by completed_at`;
    return ok(rows.map((r) => ({ trainingModuleId: r['training_module_id'] as string, standardVersionId: r['standard_version_id'] as string, engagementId: r['engagement_id'] as string, startedAt: atReq(r['started_at'] as Date), completedAt: atReq(r['completed_at'] as Date) })));
  },
});

/** 14's forecast input: worked seconds per engagement and ISO week; aggregates only. */
export const getWeeklyHoursByField = defineQuery(GetWeeklyHoursByField, {
  authorize: (a) => isSystem(a),
  handler: async (ctx, input) => {
    const rows = await sqlOf(ctx.tx)<{ engagement_id: string; wk: string; s: number; n: number }[]>`
      select engagement_id, to_char(date_trunc('week', opened_at), 'IYYY-"W"IW') as wk,
             sum(logged_seconds + added_seconds + outage_credit_seconds)::int as s, count(distinct practitioner_id)::int as n
        from work.work_sessions where engagement_id is not null and opened_at >= ${ctx.now}::timestamptz - make_interval(weeks => ${input.weeks})
       group by engagement_id, wk order by wk`;
    return ok(rows.map((r) => ({ engagementId: r.engagement_id, isoWeek: r.wk, workedSeconds: Number(r.s), practitioners: Number(r.n) })));
  },
});

export const getEngagementTimeStats = defineQuery(GetEngagementTimeStats, {
  authorize: (a) => isSystem(a),
  handler: async (ctx, input) => {
    const rows = await sqlOf(ctx.tx)<{ code: string; n: number; p50: number; p10: number; p90: number; rework: number }[]>`
      select t.code, count(*)::int as n,
             percentile_disc(0.5) within group (order by w.logged_seconds + w.added_seconds + w.outage_credit_seconds)::int as p50,
             percentile_disc(0.1) within group (order by w.logged_seconds + w.added_seconds + w.outage_credit_seconds)::int as p10,
             percentile_disc(0.9) within group (order by w.logged_seconds + w.added_seconds + w.outage_credit_seconds)::int as p90,
             round(avg(case when w.seq > 1 then 1 else 0 end) * 10000)::int as rework
        from work.work_sessions w join work.briefs b on b.id = w.brief_id
        join work.brief_type_versions v on v.id = b.brief_type_version_id join work.brief_types t on t.id = v.brief_type_id
       where b.engagement_id = ${input.engagementId} and w.status = 'closed'
       group by t.code having count(*) >= ${MIN_AGGREGATE_N}`;
    return ok(rows.map((r) => ({ briefTypeCode: r.code, n: Number(r.n), medianSeconds: Number(r.p50), p10Seconds: Number(r.p10), p90Seconds: Number(r.p90), reworkShareBps: Number(r.rework) })));
  },
});

const UUID_VALUE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Characters the author actually wrote, at any depth of an answers payload (16 §4.10 length rate). Identifiers an
 * answer carries (clause chips, item ids) are strings but not prose, so a value that is exactly a UUID is skipped;
 * counting it would make a one-word rationale with three clause citations look like a long answer
 * [decided in build: 15's answers payload is plugin-shaped, so the rule is on the value, not on a field list].
 */
export function freeTextCharacters(answers: unknown): number {
  if (typeof answers === 'string') return UUID_VALUE.test(answers) ? 0 : answers.length;
  if (Array.isArray(answers)) return answers.reduce<number>((n, v) => n + freeTextCharacters(v), 0);
  if (answers !== null && typeof answers === 'object') return Object.values(answers).reduce<number>((n, v) => n + freeTextCharacters(v), 0);
  return 0;
}

/**
 * 16's sampling intake (§4.1 step 2) and the time-length check (§4.10): the author, tenant, purpose and answers of
 * one submission. `GetSubmissionForReview` is the Referee's read and carries none of that by design. 15 holds no
 * field, so the placement is returned and the caller resolves the field from 14 (no cross-module read, R-021).
 */
export const getSubmissionFacts = defineQuery(GetSubmissionFacts, {
  authorize: (a) => isSystem(a),
  handler: async (ctx, input) => {
    const sql = sqlOf(ctx.tx);
    const rows = await sql<
      {
        id: string;
        brief_id: string;
        item_id: string;
        lab_org_id: string | null;
        project_id: string | null;
        engagement_id: string | null;
        placement_id: string | null;
        practitioner_id: string;
        purpose: string;
        revision_no: number;
        standard_version_id: string;
        submitted_at: Date;
        code: string;
      }[]
    >`
      select s.id, s.brief_id, b.item_id, s.lab_org_id, i.project_id, b.engagement_id, b.placement_id, s.practitioner_id,
             b.purpose, s.revision_no, s.standard_version_id, s.submitted_at, t.code
        from work.submissions s
        join work.briefs b on b.id = s.brief_id
        join work.items i on i.id = b.item_id
        join work.brief_type_versions v on v.id = s.brief_type_version_id
        join work.brief_types t on t.id = v.brief_type_id
       where s.id = ${toUuid(input.submissionId)}`;
    const r = rows[0];
    if (!r) return fail(WORK_ERRORS.notFound);
    const answers = await submissionAnswers(ctx.tx, r.id);
    const coAuthors = await sql<{ practitioner_id: string }[]>`
      select distinct b.practitioner_id from work.briefs b
       where b.item_id = ${r.item_id} and b.practitioner_id <> ${r.practitioner_id} and b.status not in ('voided', 'returned')`;
    return ok({
      submissionId: r.id,
      briefId: r.brief_id,
      itemId: r.item_id,
      labOrgId: r.lab_org_id,
      projectId: r.project_id,
      engagementId: r.engagement_id,
      placementId: r.placement_id,
      authorPractitionerId: r.practitioner_id,
      briefTypeCode: r.code,
      purpose: r.purpose,
      revisionNo: Number(r.revision_no),
      standardVersionId: r.standard_version_id,
      submittedAt: r.submitted_at.toISOString(),
      answers,
      freeTextCharacters: freeTextCharacters(answers),
      coAuthorPractitionerIds: coAuthors.map((c) => c.practitioner_id),
    });
  },
});

/**
 * One practitioner's own time on one engagement (19 `hours_logged`). Deliberately not an aggregate and therefore
 * `app_system` only: no lab actor may read it (C9, C20, D-07), and 19 publishes it only on the owner's Record and
 * only when `show_hours` is on. Held and paused seconds are excluded — credited focused time only (15 §4.4).
 */
export const getPractitionerEngagementTimeStats = defineQuery(GetPractitionerEngagementTimeStats, {
  authorize: (a) => isSystem(a),
  handler: async (ctx, input) => {
    const rows = await sqlOf(ctx.tx)<{ s: number; n: number; briefs: number; rework: number; first_at: Date | null; last_at: Date | null }[]>`
      select coalesce(sum(w.logged_seconds + w.added_seconds + w.outage_credit_seconds), 0)::int as s,
             count(*)::int as n, count(distinct w.brief_id)::int as briefs,
             count(*) filter (where w.seq > 1)::int as rework,
             min(w.closed_at) as first_at, max(w.closed_at) as last_at
        from work.work_sessions w join work.briefs b on b.id = w.brief_id
       where b.engagement_id = ${input.engagementId} and w.practitioner_id = ${input.practitionerId} and w.status = 'closed'`;
    const r = rows[0];
    return ok({
      engagementId: input.engagementId,
      practitionerId: input.practitionerId,
      loggedSeconds: Number(r?.s ?? 0),
      sessions: Number(r?.n ?? 0),
      briefsWorked: Number(r?.briefs ?? 0),
      reworkSessions: Number(r?.rework ?? 0),
      firstClosedAt: r?.first_at ? r.first_at.toISOString() : null,
      lastClosedAt: r?.last_at ? r.last_at.toISOString() : null,
    });
  },
});

export const countTrainingInProgress = defineQuery(CountTrainingInProgress, {
  authorize: (a) => isSystem(a),
  handler: async (ctx, input) => {
    const rows = await sqlOf(ctx.tx)<{ n: number }[]>`select count(*)::int as n from work.training_progress where training_module_id = ${input.trainingModuleId} and status = 'in_progress'`;
    return ok({ count: Number(rows[0]?.n ?? 0) });
  },
});

/** E-49 export (34 §9.4, 35 R-125): the practitioner's own Work data, read-only; app_system, scoped to one person. */
export const exportPractitionerData = defineQuery(ExportPractitionerData, {
  authorize: (a) => isSystem(a),
  handler: async (ctx, input) => {
    const sql = sqlOf(ctx.tx);
    const pid = input.practitionerId;
    const json = (rows: readonly Record<string, unknown>[]) => rows.map((r) => JSON.parse(JSON.stringify(r)) as Record<string, unknown>);
    return ok({
      briefs: json(await sql`select id, ref, purpose, status, engagement_id, estimate_min_seconds, estimate_max_seconds, reserved_at, first_opened_at, first_submitted_at, returned_at, return_cause, voided_at, void_cause from work.briefs where practitioner_id = ${pid}`),
      submissions: json(await sql`select s.id, s.brief_id, s.revision_no, s.kind, s.submitted_at, s.attested_at, p.answers from work.submissions s left join work.submission_payloads p on p.submission_id = s.id where s.practitioner_id = ${pid}`),
      workSessions: json(await sql`select id, subject_type, subject_id, seq, status, logged_seconds, paused_seconds, held_seconds, added_seconds, outage_credit_seconds, opened_at, closed_at, close_reason from work.work_sessions where practitioner_id = ${pid}`),
      workLogEvents: json(await sql`select session_id, seq, type, cause, source, occurred_at, client_occurred_at, seconds from work.work_log_events where practitioner_id = ${pid} order by session_id, seq`),
      notes: json(await sql`select note_sha256, note, recorded_at from work.work_log_notes where practitioner_id = ${pid}`),
      timeCorrections: json(await sql`select id, submission_id, logged_seconds, requested_seconds, delta_seconds, reason, status, decision_reason, created_at, decided_at from work.time_corrections where practitioner_id = ${pid}`),
      skips: json(await sql`select brief_id, reason_code, logged_seconds_at_skip, recorded_at from work.skips where practitioner_id = ${pid}`),
      problemReports: json(await sql`select ref, brief_id, category, route, description, status, resolution, resolution_note, created_at from work.problem_reports where reporter_practitioner_id = ${pid}`),
      trainingProgress: json(await sql`select training_module_id, status, lessons, knowledge_check_answers, started_at, completed_at from work.training_progress where practitioner_id = ${pid}`),
      processEvents: json(await sql`select type, question_key, char_count, outcome, occurred_at from work.work_process_events where practitioner_id = ${pid}`),
    });
  },
});

