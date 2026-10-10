/**
 * Benchmark queries (23 §5.2, §4.7): `ListBenchmarks` for the M-41 datasets shelf and `GetLeaderboard` for M-42
 * and the benchmark page. Rows are grouped into rank bands, never single ranks (P3), and an expert row's rater
 * count is suppressed below the floor (00 §4).
 */
import { defineQuery, ok } from '@pantheons/kernel';
import { GetLeaderboard, ListBenchmarks } from '@pantheons/contracts/content';
import { parseScoringSpec, rankBands, suppressRaters } from '../domain/benchmarks';
import {
  findBenchmarkBySlug, findVersion, findVersionByNo, listBenchmarksRows, listResults, listSupersededResultIds,
} from '../infra/benchmarks-repo';
import { findDocumentById } from '../infra/documents-repo';

export const listBenchmarks = defineQuery(ListBenchmarks, {
  authorize: () => true,
  handler: async (ctx, input) => {
    const rows = await listBenchmarksRows(ctx.tx, input);
    const items = [];
    for (const benchmark of rows) {
      const version = benchmark.currentVersionId === null ? null : await findVersion(ctx.tx, benchmark.currentVersionId);
      const method = version?.methodDocumentId == null ? null : await findDocumentById(ctx.tx, version.methodDocumentId);
      items.push({
        benchmarkId: benchmark.id,
        slug: benchmark.slug,
        title: benchmark.title,
        taskFamily: benchmark.taskFamily,
        description: benchmark.description,
        licence: benchmark.licence,
        fieldIds: benchmark.fieldIds,
        status: benchmark.status === 'retired' ? 'retired' as const : 'published' as const,
        currentVersionNo: version?.versionNo ?? null,
        itemCount: version?.itemCount ?? null,
        isDatasetPublic: version?.isDatasetPublic ?? false,
        releasedOn: version?.releasedOn ?? null,
        methodRoute: method?.status === 'published' ? method.route : null,
      });
    }
    return ok({ items });
  },
});

export const getLeaderboard = defineQuery(GetLeaderboard, {
  authorize: () => true,
  handler: async (ctx, input) => {
    const benchmark = await findBenchmarkBySlug(ctx.tx, input.slug);
    if (!benchmark) return ok(null);
    const version = await findVersionByNo(ctx.tx, benchmark.id, input.versionNo);
    if (!version || version.status === 'draft') return ok(null);
    const method = version.methodDocumentId === null ? null : await findDocumentById(ctx.tx, version.methodDocumentId);
    const minRaters = await ctx.getParameter<unknown>('content.benchmark_min_raters', ctx.now);
    const raterFloor = minRaters.ok && typeof minRaters.value.value === 'number' ? minRaters.value.value : 5;
    const superseded = new Set(await listSupersededResultIds(ctx.tx, version.id));
    const spec = parseScoringSpec(version.scoringSpec);
    const metrics = [];
    for (const metric of spec) {
      if (input.metricKey !== null && metric.key !== input.metricKey) continue;
      const rows = (await listResults(ctx.tx, version.id, metric.key)).filter((r) => !superseded.has(r.id));
      metrics.push({
        key: metric.key,
        label: metric.label,
        higherIsBetter: metric.higherIsBetter,
        rows: rankBands(rows, metric.higherIsBetter).map((r) => ({
          resultId: r.id,
          subjectKind: r.subjectKind,
          subjectName: r.subjectName,
          subjectVersion: r.subjectVersion,
          metricKey: r.metricKey,
          value: r.value,
          ciLow: r.ciLow,
          ciHigh: r.ciHigh,
          nItems: r.nItems,
          nRaters: suppressRaters(r.nRaters, raterFloor),
          source: r.source,
          definitionRef: r.definitionRef,
          evaluatedOn: r.evaluatedOn,
          rankBand: r.rankBand,
        })),
      });
    }
    return ok({
      benchmarkId: benchmark.id,
      slug: benchmark.slug,
      title: benchmark.title,
      taskFamily: benchmark.taskFamily,
      licence: benchmark.licence,
      versionId: version.id,
      versionNo: version.versionNo,
      methodVersion: version.methodVersion,
      methodRoute: method?.status === 'published' ? method.route : null,
      status: version.status as 'published' | 'superseded' | 'retracted',
      retractionNote: version.retractionNote,
      releasedOn: version.releasedOn,
      itemCount: version.itemCount,
      usesClientData: version.usesClientData,
      isDatasetPublic: version.isDatasetPublic,
      datasetFileId: version.isDatasetPublic ? version.datasetFileId : null,
      datasetSha256: version.isDatasetPublic ? version.datasetSha256 : null,
      metrics,
    });
  },
});
