/**
 * quality.PublishAgreementMethodVersion (16 §5.1, §4.8.11; A-26, M-33; data owner): a new active method version; the
 * spec must validate and the statistic must still reproduce the published vectors (16 §4.8.14). DR `METHOD/publish`
 * (changes Ledger inputs, C6); `quality.method.published`.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { QualityMethodPublished } from '@pantheons/contracts/quality';
import { z } from 'zod';
import { specSha256 } from '../domain/agreement';
import { krippendorffAlpha } from '../domain/stats/krippendorff';
import { wilson } from '../domain/stats/proportion';
import { isDataOwner, staffCan } from '../infra/access';
import { insertAndActivateMethod } from '../infra/measurement';
import { guarded } from '../infra/sql';
import { plain, qfail, reasonIn, tid } from './common';

export const methodSpecV1 = z.object({
  method_key: z.string().regex(/^[A-Z][A-Z0-9]{1,15}$/),
  version_no: z.number().int().min(1),
  primary_coefficient: z.enum(['krippendorff_alpha']),
  ci: z.object({ method: z.enum(['bootstrap_bca', 'bootstrap_percentile']), replicates: z.number().int().min(100), confidence: z.number().gt(0.5).lt(1) }).passthrough(),
  thresholds: z.object({ min_units: z.number().int().min(1), preliminary_units: z.number().int().min(1) }).passthrough(),
}).passthrough();

/** The 16 §4.8.14 vectors the implementation must reproduce before any method version is published. */
export function vectorsPass(): boolean {
  const u = (values: (string | number)[]) => ({ itemId: 'x', values });
  const nominal = krippendorffAlpha([u(['a', 'a']), u(['a', 'b']), u(['b', 'b']), u(['a', 'a', 'b']), u(['b'])], 'nominal').value ?? 0;
  const ord = krippendorffAlpha([u([0, 0]), u([0, 1]), u([3, 3]), u([5, 3]), u([1, 1, 3]), u([5, 5])], 'ordinal').value ?? 0;
  const w = wilson(8, 10);
  return Math.abs(nominal - 0.2) < 1e-6 && Math.abs(ord - 0.819163) < 1e-6 && w !== null && Math.abs(w.low - 0.4902) < 1e-4;
}

export const PublishAgreementMethodVersion = defineCommand({
  name: 'quality.PublishAgreementMethodVersion',
  input: z.object({ spec: z.record(z.string(), z.unknown()), plainSummary: z.string().trim().min(40).max(20000), reasoning: z.string().trim().min(40).max(5000) }),
  output: z.object({ methodVersionId: z.uuid(), versionNo: z.number().int(), specSha256: z.string(), decisionRecordId: z.string() }),
  consequential: true,
  reasonFamily: 'METHOD',
  commitments: ['C6', 'C16'],
  errors: ['QUALITY.SPEC_INVALID'],
  authorize: isDataOwner,
  handler: async (ctx, input) => {
    if (!(await staffCan(ctx.tx, 'quality_methods:approve'))) return qfail('notFound');
    const parsed = methodSpecV1.safeParse(input.spec);
    if (!parsed.success || !vectorsPass()) return qfail('specInvalid');
    const sha = specSha256(input.spec);
    // `FAMILY/code`: a bare code splits to an empty code and fails `STANDING.REASON_CODE_NOT_CURRENT`, so no
    // agreement method version could be published at all. The code itself was already in the taxonomy.
    const dr = await ctx.recordDecision({ action: 'METHOD/publish', reasonCode: reasonIn('METHOD/publish', 'method_published'), reasoning: input.reasoning, subject: { type: 'agreement_method', id: `${parsed.data.method_key}-${parsed.data.version_no}` }, commitments: ['C6', 'C16'], facts: { spec_sha256: sha } });
    if (!dr.ok) return dr;
    return ctx.asWriter('quality', (w) =>
      guarded(w, async (sql) => {
        const m = await insertAndActivateMethod(sql, { methodKey: parsed.data.method_key, spec: input.spec, specSha256: sha, plainSummary: input.plainSummary, approvedByUserId: ctx.actor.userId as string, decisionRecordId: plain(dr.value.decisionRecordId), at: ctx.now });
        const e = await ctx.emit(QualityMethodPublished, { method_version_id: tid('agm', m.id), spec_sha256: sha }, { aggregateId: m.id });
        if (!e.ok) return e;
        return ok({ methodVersionId: m.id, versionNo: m.versionNo, specSha256: sha, decisionRecordId: plain(dr.value.decisionRecordId) });
      }),
    );
  },
});
