/**
 * vetting.DraftQualificationVersion (12 §5.1, §3.5; A-13 config via 16's console). Creates the qualification (slug,
 * name, field) when new and its single draft version, or edits that draft. Published versions are never edited
 * (VET-5, trigger `qualification_versions__immutable_after_publish`).
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { QualificationCriteriaV1, bandCode } from '../domain/schemas';
import { getDraftVersion, getQualification, getQualificationBySlug, insertQualification, nextVersionNo, upsertDraftVersion } from '../infra/qualifications-repo';
import { readNumber } from '../infra/parameters';
import { errorsOf, isStaffWith, staffCan, vfail } from './support';

export const DraftQualificationVersion = defineCommand({
  name: 'vetting.DraftQualificationVersion',
  input: z.object({
    qualificationId: z.uuid().optional(),
    create: z.object({ slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(120), name: z.string().trim().min(1).max(120), fieldId: z.uuid() }).optional(),
    format: z.enum(['written', 'conversation']),
    description: z.string().trim().min(1).max(300),
    standardVersionId: z.uuid().nullable(),
    itemSetRef: z.uuid().nullable().default(null),
    labOrgId: z.uuid().nullable().default(null),
    briefCount: z.number().int().min(1).max(50),
    briefTypeIds: z.array(z.uuid()).max(10).default([]),
    rateCardId: z.uuid(),
    estimateMinSeconds: z.number().int().positive(),
    estimateMaxSeconds: z.number().int().positive(),
    bandSchemeId: z.uuid(),
    thresholdBandCode: bandCode,
    criteria: QualificationCriteriaV1,
    aggregationMethod: z.enum(['median_per_criterion_min_overall', 'weighted_mean_band']),
    maxAttempts: z.number().int().min(1).max(5),
    cooloffDays: z.number().int().min(0).max(365),
    validForDays: z.number().int().positive().nullable().default(null),
    resumeWindowDays: z.number().int().positive().optional(),
    aiToolsPolicy: z.enum(['not_allowed', 'allowed_disclosed']),
    proctoring: z.enum(['none', 'client_required_disclosed']).default('none'),
  }).refine((v) => (v.qualificationId === undefined) !== (v.create === undefined), { message: 'qualificationId or create' }),
  output: z.object({ qualificationId: z.uuid(), versionId: z.uuid(), versionNo: z.number().int() }),
  consequential: false,
  errors: errorsOf('criteriaInvalid', 'notFound', 'invalidState'),
  authorize: (actor) => isStaffWith(actor, ['qa_lead', 'supply_ops']),
  handler: async (ctx, input) => {
    if (input.estimateMaxSeconds < input.estimateMinSeconds) return vfail('criteriaInvalid', { reason: 'estimate_range' });
    let resume = input.resumeWindowDays;
    if (resume === undefined) {
      const d = await readNumber(ctx, 'vetting.qualification_resume_days');
      if (!d.ok) return d;
      resume = d.value;
    }
    const fieldId = input.create?.fieldId ?? (input.qualificationId ? (await getQualification(ctx.tx, input.qualificationId))?.fieldId : undefined);
    if (fieldId === undefined) return vfail('notFound');
    if (!(await staffCan(ctx, 'qualifications:configure', fieldId))) return vfail('invalidState', { reason: 'not_field_scoped' });
    return ctx.asWriter('vetting', async (w) => {
      let qualificationId = input.qualificationId;
      if (qualificationId === undefined && input.create) {
        const existing = await getQualificationBySlug(w, input.create.slug);
        qualificationId = existing?.id ?? (await insertQualification(w, input.create));
      }
      const qid = qualificationId as string;
      const draft = await getDraftVersion(w, qid);
      const versionNo = draft?.versionNo ?? (await nextVersionNo(w, qid));
      const versionId = await upsertDraftVersion(w, qid, versionNo, { ...input, resumeWindowDays: resume as number }, draft?.id ?? null);
      await ctx.recordAudit({ action: draft ? 'edit' : 'create', objectType: 'qualification_version', objectId: versionId, details: { version_no: versionNo } });
      return ok({ qualificationId: qid, versionId, versionNo });
    });
  },
});
