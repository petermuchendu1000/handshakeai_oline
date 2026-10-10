/**
 * Benchmark commands (23 §3.5, §3.6, §4.7, §5.1; C6, C16, C22; invariants CNT-7, CNT-8).
 *
 * Results are inserted only while the version is a draft; after publication a correction is a new version or a
 * retraction, never an edit. Publication is two-person: a `data_owner` who is not the version's author, and the
 * client-data guard (D-80) refuses a public dataset built from client data without that client's consent.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { BENCHMARK_SUBJECT_KINDS, BENCHMARK_TASK_FAMILIES, ContentBenchmarkPublished } from '@pantheons/contracts/content';
import { z } from 'zod';
import { checkPublish, checkResult, parseScoringSpec } from '../domain/benchmarks';
import { isActiveAt } from '../domain/consents';
import { findConsentsByIds } from '../infra/consents-repo';
import {
  findBenchmarkById, findBenchmarkBySlug, findVersion, insertBenchmark, insertBenchmarkResult,
  insertBenchmarkVersion, listResults, nextBenchmarkVersionNo, publishBenchmarkVersion, retireBenchmark,
  retractBenchmarkVersion, setBenchmarkCurrent, supersedeOtherVersions,
} from '../infra/benchmarks-repo';
import { findDocumentById } from '../infra/documents-repo';
import { staffMemberForUser, userHoldsRole } from '../infra/staff';
import { revalidate } from '../infra/runtime';
import { decide } from './_decide';
import { CONTENT_ERRORS, fail, isStaffWith, param, typed } from './_support';

const decimal = z.string().regex(/^-?\d+(\.\d+)?$/);
const civilDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const DefineBenchmark = defineCommand({
  name: 'content.DefineBenchmark',
  input: z.object({
    slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(120),
    title: z.string().trim().min(1).max(200),
    taskFamily: z.enum(BENCHMARK_TASK_FAMILIES),
    fieldIds: z.array(z.uuid()).default([]),
    description: z.string().trim().min(1).max(2000),
    licence: z.string().trim().min(1).max(60),
  }),
  output: z.object({ benchmarkId: z.uuid(), created: z.boolean() }),
  consequential: false,
  errors: ['CONTENT.FORBIDDEN', 'CONTENT.CONFLICT'],
  authorize: (actor) => isStaffWith(actor, ['data_owner']),
  handler: async (ctx, input) => {
    const ownerStaffId = await staffMemberForUser(ctx.tx, ctx.actor.userId as string);
    if (ownerStaffId === null) return fail(CONTENT_ERRORS.forbidden);
    const existing = await findBenchmarkBySlug(ctx.tx, input.slug);
    if (existing) return ok({ benchmarkId: existing.id, created: false });
    return ctx.asWriter('content', async (w) => {
      const benchmarkId = await insertBenchmark(w, { ...input, ownerStaffId });
      await ctx.recordAudit({ action: 'create', objectType: 'benchmark', objectId: benchmarkId, details: { slug: input.slug, task_family: input.taskFamily } });
      return ok({ benchmarkId, created: true });
    });
  },
});

export const DraftBenchmarkVersion = defineCommand({
  name: 'content.DraftBenchmarkVersion',
  input: z.object({
    benchmarkId: z.uuid(),
    methodDocumentId: z.uuid().nullable().default(null),
    methodVersion: z.string().trim().min(1).max(60),
    scoringSpec: z.record(z.string(), z.unknown()),
    datasetFileId: z.uuid().nullable().default(null),
    datasetSha256: z.string().regex(/^[0-9a-f]{64}$/).nullable().default(null),
    itemCount: z.number().int().min(0),
    isDatasetPublic: z.boolean().default(false),
    usesClientData: z.boolean(),
    clientConsentIds: z.array(z.uuid()).default([]),
    minNItems: z.number().int().min(1).nullable().default(null),
  }),
  output: z.object({ benchmarkVersionId: z.uuid(), versionNo: z.number().int().positive() }),
  consequential: false,
  errors: ['CONTENT.NOT_FOUND', 'CONTENT.VALIDATION_FAILED'],
  authorize: (actor) => isStaffWith(actor, ['data_owner']),
  handler: async (ctx, input) => {
    const benchmark = await findBenchmarkById(ctx.tx, input.benchmarkId);
    if (!benchmark) return fail(CONTENT_ERRORS.notFound);
    if (parseScoringSpec(input.scoringSpec).length === 0) {
      return fail({ ...CONTENT_ERRORS.validation, details: { field: 'scoringSpec', reason: 'no_metrics' } });
    }
    const defaults = await param(ctx, 'content.benchmark_min_items');
    if (!defaults.ok) return defaults;
    const schemaVersion = await param(ctx, 'content.frontmatter_schema_version');
    if (!schemaVersion.ok) return schemaVersion;
    const versionNo = await nextBenchmarkVersionNo(ctx.tx, benchmark.id);
    return ctx.asWriter('content', async (w) => {
      const benchmarkVersionId = await insertBenchmarkVersion(w, {
        benchmarkId: benchmark.id, versionNo, methodDocumentId: input.methodDocumentId,
        methodVersion: input.methodVersion, scoringSpec: input.scoringSpec,
        scoringSpecSchemaVersion: schemaVersion.value, datasetFileId: input.datasetFileId,
        datasetSha256: input.datasetSha256, itemCount: input.itemCount, isDatasetPublic: input.isDatasetPublic,
        usesClientData: input.usesClientData, clientConsentIds: input.clientConsentIds,
        minNItems: input.minNItems ?? defaults.value,
      });
      await ctx.recordAudit({ action: 'create', objectType: 'benchmark_version', objectId: benchmarkVersionId, details: { slug: benchmark.slug, version_no: versionNo } });
      return ok({ benchmarkVersionId, versionNo });
    });
  },
});

export const RecordBenchmarkResults = defineCommand({
  name: 'content.RecordBenchmarkResults',
  input: z.object({
    benchmarkVersionId: z.uuid(),
    rows: z.array(z.object({
      subjectKind: z.enum(BENCHMARK_SUBJECT_KINDS),
      subjectName: z.string().trim().min(1).max(120),
      subjectVersion: z.string().trim().max(60).nullable().default(null),
      subjectReleasedOn: civilDate.nullable().default(null),
      metricKey: z.string().regex(/^[a-z][a-z0-9_]{0,60}$/),
      value: decimal,
      ciLow: decimal.nullable().default(null),
      ciHigh: decimal.nullable().default(null),
      nItems: z.number().int().min(1),
      nRaters: z.number().int().min(1).nullable().default(null),
      source: z.enum(['measured_by_us', 'reported_by_vendor']),
      sourceRef: z.string().trim().max(200).nullable().default(null),
      evaluatedOn: civilDate,
    })).min(1).max(500),
  }),
  output: z.object({ recorded: z.number().int().nonnegative() }),
  consequential: false,
  errors: ['CONTENT.N_TOO_SMALL', 'CONTENT.CI_INVALID', 'CONTENT.METRIC_UNKNOWN', 'CONTENT.BENCHMARK_VERSION_FROZEN', 'CONTENT.NOT_FOUND'],
  authorize: (actor) => isStaffWith(actor, ['data_owner']),
  handler: async (ctx, input) => {
    const version = await findVersion(ctx.tx, input.benchmarkVersionId);
    if (!version) return fail(CONTENT_ERRORS.notFound);
    if (version.status !== 'draft') return fail(CONTENT_ERRORS.benchmarkFrozen);
    const minRaters = await param(ctx, 'content.benchmark_min_raters');
    if (!minRaters.ok) return minRaters;
    const spec = parseScoringSpec(version.scoringSpec);
    for (const row of input.rows) {
      const checked = checkResult(row, spec, { minNItems: version.minNItems, minRaters: minRaters.value });
      if (!checked.ok) {
        if (checked.reason === 'metric_unknown') return fail({ ...CONTENT_ERRORS.metricUnknown, details: { metric: row.metricKey } });
        if (checked.reason === 'n_too_small') return fail({ ...CONTENT_ERRORS.nTooSmall, details: { nItems: row.nItems, minNItems: version.minNItems } });
        if (checked.reason === 'raters_too_few') return fail({ ...CONTENT_ERRORS.nTooSmall, details: { nRaters: row.nRaters, minRaters: minRaters.value, reason: 'human_rows_are_aggregates' } });
        return fail({ ...CONTENT_ERRORS.ciInvalid, details: { metric: row.metricKey, reason: checked.reason } });
      }
    }
    // The row's definition_ref is the method version it was computed under (35 R-030).
    return ctx.asWriter('content', async (w) => {
      let recorded = 0;
      for (const row of input.rows) {
        await insertBenchmarkResult(w, { ...row, benchmarkVersionId: version.id, definitionRef: `benchmark:${version.id}@${version.methodVersion}` });
        recorded += 1;
      }
      await ctx.recordAudit({ action: 'create', objectType: 'benchmark_result', objectId: version.id, details: { rows: recorded } });
      return ok({ recorded });
    });
  },
});

export const PublishBenchmark = defineCommand({
  name: 'content.PublishBenchmark',
  input: z.object({
    benchmarkVersionId: z.uuid(),
    releasedOn: civilDate.nullable().default(null),
    reasoning: z.string().trim().min(1).max(4000),
  }),
  output: z.object({ benchmarkId: z.uuid(), benchmarkVersionId: z.uuid(), decisionRecordId: z.uuid() }),
  consequential: true,
  reasonFamily: 'BENCHMARK',
  commitments: ['C6', 'C16'],
  errors: ['CONTENT.CLIENT_DATA_CONSENT_REQUIRED', 'CONTENT.METHOD_UNPUBLISHED', 'CONTENT.SAME_APPROVER', 'CONTENT.NOT_FOUND', 'CONTENT.BENCHMARK_VERSION_FROZEN'],
  authorize: (actor) => isStaffWith(actor, ['data_owner']),
  handler: async (ctx, input) => {
    const version = await findVersion(ctx.tx, input.benchmarkVersionId);
    if (!version) return fail(CONTENT_ERRORS.notFound);
    if (version.status !== 'draft') return fail(CONTENT_ERRORS.benchmarkFrozen);
    const benchmark = await findBenchmarkById(ctx.tx, version.benchmarkId);
    if (!benchmark) return fail(CONTENT_ERRORS.notFound);
    const method = version.methodDocumentId === null ? null : await findDocumentById(ctx.tx, version.methodDocumentId);
    const results = await listResults(ctx.tx, version.id, null);
    // D-80 / CNT-8: client-derived data goes public only with that client's active consent.
    const consents = await findConsentsByIds(ctx.tx, version.clientConsentIds);
    const today = ctx.now.slice(0, 10);
    const activeConsents = consents.filter((c) => isActiveAt({ status: c.status, expiresOn: c.expiresOn }, today));
    const checked = checkPublish({
      methodDocumentPublished: method !== null && method.status === 'published',
      usesClientData: version.usesClientData,
      isDatasetPublic: version.isDatasetPublic,
      clientConsentCount: activeConsents.length,
      authorUserId: version.createdBy,
      approverUserId: ctx.actor.userId as string,
      resultCount: results.length,
    });
    if (!checked.ok) {
      if (checked.reason === 'method_unpublished') return fail(CONTENT_ERRORS.methodUnpublished);
      if (checked.reason === 'client_data_consent_required') return fail(CONTENT_ERRORS.clientDataConsentRequired);
      if (checked.reason === 'same_approver') return fail(CONTENT_ERRORS.sameApprover);
      return fail({ ...CONTENT_ERRORS.validation, details: { reason: checked.reason } });
    }
    // Two-person (§3.6): the author recorded the draft, a different data owner publishes it.
    if (version.createdBy === null || !(await userHoldsRole(ctx.tx, version.createdBy, 'data_owner'))) {
      return fail({ ...CONTENT_ERRORS.sameApprover, details: { reason: 'author_not_data_owner' } });
    }
    const dr = await decide(ctx, {
      action: 'BENCHMARK/publish',
      reasonCode: version.versionNo === 1 ? 'first_publication' : 'new_version',
      reasoning: input.reasoning,
      subject: { type: 'benchmark_version', id: version.id },
      commitments: ['C6', 'C16'],
      secondApproverUserId: version.createdBy,
      facts: { slug: benchmark.slug, version_no: version.versionNo, method_version: version.methodVersion, rows: results.length },
    });
    if (!dr.ok) return dr;
    return ctx.asWriter('content', async (w) => {
      if (!(await publishBenchmarkVersion(w, version.id, input.releasedOn ?? today))) return fail(CONTENT_ERRORS.benchmarkFrozen);
      await supersedeOtherVersions(w, benchmark.id, version.id);
      await setBenchmarkCurrent(w, benchmark.id, version.id);
      await ctx.recordAudit({ action: 'publish', objectType: 'benchmark_version', objectId: version.id, decisionRecordId: dr.value.decisionRecordId, details: { slug: benchmark.slug, version_no: version.versionNo } });
      const emitted = await ctx.emit(
        ContentBenchmarkPublished,
        { benchmark_id: typed.benchmark(benchmark.id), version_id: typed.benchmarkVersion(version.id) },
        { aggregateId: benchmark.id },
      );
      if (!emitted.ok) return emitted;
      await revalidate([`benchmark:${benchmark.slug}`, 'list:research_article', 'list:benchmarks', 'sitemap']);
      return ok({ benchmarkId: benchmark.id, benchmarkVersionId: version.id, decisionRecordId: dr.value.decisionRecordId });
    });
  },
});

export const RetractBenchmarkVersion = defineCommand({
  name: 'content.RetractBenchmarkVersion',
  input: z.object({
    benchmarkVersionId: z.uuid(),
    note: z.string().trim().min(10).max(2000),
    secondApproverUserId: z.uuid(),
  }),
  output: z.object({ benchmarkVersionId: z.uuid(), decisionRecordId: z.uuid() }),
  consequential: true,
  reasonFamily: 'BENCHMARK',
  commitments: ['C6', 'C22'],
  errors: ['CONTENT.SAME_APPROVER', 'CONTENT.NOT_FOUND', 'CONTENT.BENCHMARK_VERSION_FROZEN'],
  authorize: (actor) => isStaffWith(actor, ['data_owner']),
  handler: async (ctx, input) => {
    const version = await findVersion(ctx.tx, input.benchmarkVersionId);
    if (!version) return fail(CONTENT_ERRORS.notFound);
    if (version.status !== 'published' && version.status !== 'superseded') return fail(CONTENT_ERRORS.benchmarkFrozen);
    if (input.secondApproverUserId === ctx.actor.userId) return fail(CONTENT_ERRORS.sameApprover);
    if (!(await userHoldsRole(ctx.tx, input.secondApproverUserId, 'data_owner'))) return fail({ ...CONTENT_ERRORS.sameApprover, details: { reason: 'second_approver_not_data_owner' } });
    const benchmark = await findBenchmarkById(ctx.tx, version.benchmarkId);
    const dr = await decide(ctx, {
      action: 'BENCHMARK/retract',
      reasonCode: 'retraction',
      reasoning: input.note,
      subject: { type: 'benchmark_version', id: version.id },
      commitments: ['C6', 'C22'],
      secondApproverUserId: input.secondApproverUserId,
      facts: { slug: benchmark?.slug ?? '', version_no: version.versionNo },
    });
    if (!dr.ok) return dr;
    return ctx.asWriter('content', async (w) => {
      if (!(await retractBenchmarkVersion(w, version.id, input.note))) return fail(CONTENT_ERRORS.benchmarkFrozen);
      await ctx.recordAudit({ action: 'edit', objectType: 'benchmark_version', objectId: version.id, decisionRecordId: dr.value.decisionRecordId, details: { status: 'retracted' } });
      if (benchmark) await revalidate([`benchmark:${benchmark.slug}`, 'list:research_article']);
      return ok({ benchmarkVersionId: version.id, decisionRecordId: dr.value.decisionRecordId });
    });
  },
});

export const RetireBenchmark = defineCommand({
  name: 'content.RetireBenchmark',
  input: z.object({ benchmarkId: z.uuid(), note: z.string().trim().min(10).max(500) }),
  output: z.object({ benchmarkId: z.uuid() }),
  consequential: false,
  errors: ['CONTENT.NOT_FOUND', 'CONTENT.CONFLICT'],
  authorize: (actor) => isStaffWith(actor, ['data_owner']),
  handler: async (ctx, input) => {
    const benchmark = await findBenchmarkById(ctx.tx, input.benchmarkId);
    if (!benchmark) return fail(CONTENT_ERRORS.notFound);
    return ctx.asWriter('content', async (w) => {
      if (!(await retireBenchmark(w, benchmark.id))) return fail(CONTENT_ERRORS.conflict);
      await ctx.recordAudit({ action: 'edit', objectType: 'benchmark', objectId: benchmark.id, details: { status: 'retired', note: input.note.slice(0, 120) } });
      await revalidate([`benchmark:${benchmark.slug}`, 'list:benchmarks']);
      return ok({ benchmarkId: benchmark.id });
    });
  },
});
