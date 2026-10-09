/**
 * Training modules (13 §5.1.4, §3.11, §4.11; C1, E-21): `labs.DraftTrainingModule`, `labs.EditTrainingModule`,
 * `labs.PublishTrainingModule` (estimate range and cap required, `content_sha256`, event for 22's
 * `labs.training_required`), `labs.RetireTrainingModule` (only when 15 counts no practitioner in progress).
 * There is no unpaid option anywhere: 15 opens a Work log session per module and 17 pays it.
 */
import { LabsTrainingModulePublished } from '@pantheons/contracts/labs';
import { defineCommand, ok, type DbTransaction } from '@pantheons/kernel';
import { z } from 'zod';
import { TRAINING_KINDS } from '../domain/enums';
import { labsCodes, labsFail } from '../domain/errors';
import { knowledgeCheckSchema, lessonsSchema, trainingHashInput, trainingPublishProblems } from '../domain/training';
import { sha256Hex } from '../infra/hash';
import { guarded } from '../infra/sql';
import { getStandard, getStandardVersion, getTrainingModule, insertTrainingModule, publishTrainingModule, retireTrainingModule, updateTrainingDraft } from '../infra/standards-repo';
import { CountTrainingInProgress } from '@pantheons/contracts/work';
import { upstreamTyped } from '../queries/upstream';
import { isStaffWith, staffCan, tid, userOf } from './_shared';

const TRAINING_ROLES = ['delivery_lead', 'qa_lead'] as const;
const content = {
  title: z.string().trim().min(1).max(200),
  lessons: lessonsSchema,
  knowledgeCheck: knowledgeCheckSchema.default([]),
  estimateMinSeconds: z.number().int().min(60).max(36_000),
  estimateMaxSeconds: z.number().int().min(60).max(36_000),
  /** Overrun cap snapshot from 17's published method for training (C1). */
  capSeconds: z.number().int().min(60).max(72_000),
  isRequired: z.boolean().default(true),
};

async function versionAccess(ctx: { tx: DbTransaction }, versionId: string) {
  const version = await getStandardVersion(ctx.tx, versionId);
  if (!version) return labsFail('NOT_FOUND');
  const standard = await getStandard(ctx.tx, version.standardId);
  if (!standard) return labsFail('NOT_FOUND');
  if (!(await staffCan(ctx.tx, 'training:write', standard.labOrgId))) return labsFail('FORBIDDEN');
  return ok({ version, standard });
}

export const DraftTrainingModule = defineCommand({
  name: 'labs.DraftTrainingModule',
  input: z.object({ standardVersionId: z.uuid(), kind: z.enum(TRAINING_KINDS), ...content }).refine((v) => v.estimateMaxSeconds >= v.estimateMinSeconds && v.capSeconds >= v.estimateMaxSeconds, { message: 'estimate range and cap' }),
  output: z.object({ trainingModuleId: z.uuid() }),
  consequential: false,
  errors: labsCodes('TRAINING_MODULE_VERSION_CLOSED'),
  authorize: (actor) => isStaffWith(actor, TRAINING_ROLES),
  handler: async (ctx, input) => {
    const a = await versionAccess(ctx, input.standardVersionId);
    if (!a.ok) return a;
    if (a.value.version.status === 'withdrawn' || a.value.version.status === 'superseded') return labsFail('TRAINING_MODULE_VERSION_CLOSED', { status: a.value.version.status });
    return ctx.asWriter('labs', async (w) => {
      const id = await insertTrainingModule(w, { labOrgId: a.value.standard.labOrgId, standardVersionId: input.standardVersionId, kind: input.kind, title: input.title, lessons: input.lessons, knowledgeCheck: input.knowledgeCheck, estimateMinSeconds: input.estimateMinSeconds, estimateMaxSeconds: input.estimateMaxSeconds, capSeconds: input.capSeconds, isRequired: input.isRequired });
      await ctx.recordAudit({ action: 'create', objectType: 'training_module', objectId: id, labOrgId: a.value.standard.labOrgId, projectId: a.value.standard.projectId, details: { kind: input.kind } });
      return ok({ trainingModuleId: id });
    });
  },
});

export const EditTrainingModule = defineCommand({
  name: 'labs.EditTrainingModule',
  input: z.object({ trainingModuleId: z.uuid(), ...content }).refine((v) => v.estimateMaxSeconds >= v.estimateMinSeconds && v.capSeconds >= v.estimateMaxSeconds, { message: 'estimate range and cap' }),
  output: z.object({ trainingModuleId: z.uuid() }),
  consequential: false,
  errors: labsCodes('TRAINING_MODULE_IMMUTABLE'),
  authorize: (actor) => isStaffWith(actor, TRAINING_ROLES),
  handler: async (ctx, input) => {
    const m = await getTrainingModule(ctx.tx, input.trainingModuleId);
    if (!m) return labsFail('NOT_FOUND');
    const a = await versionAccess(ctx, m.standardVersionId);
    if (!a.ok) return a;
    return ctx.asWriter('labs', async (w) => {
      if (!(await updateTrainingDraft(w, m.id, { title: input.title, lessons: input.lessons, knowledgeCheck: input.knowledgeCheck, estimateMinSeconds: input.estimateMinSeconds, estimateMaxSeconds: input.estimateMaxSeconds, capSeconds: input.capSeconds, isRequired: input.isRequired }))) return labsFail('TRAINING_MODULE_IMMUTABLE', { status: m.status });
      await ctx.recordAudit({ action: 'edit', objectType: 'training_module', objectId: m.id, labOrgId: m.labOrgId, projectId: a.value.standard.projectId });
      return ok({ trainingModuleId: m.id });
    });
  },
});

export const PublishTrainingModule = defineCommand({
  name: 'labs.PublishTrainingModule',
  input: z.object({ trainingModuleId: z.uuid() }),
  output: z.object({ trainingModuleId: z.uuid(), contentSha256: z.string() }),
  consequential: false,
  errors: labsCodes('TRAINING_ESTIMATE_REQUIRED', 'TRAINING_MODULE_VERSION_CLOSED', 'TRAINING_MODULE_IMMUTABLE'),
  authorize: (actor) => isStaffWith(actor, TRAINING_ROLES),
  handler: async (ctx, input) => {
    const m = await getTrainingModule(ctx.tx, input.trainingModuleId);
    if (!m) return labsFail('NOT_FOUND');
    const a = await versionAccess(ctx, m.standardVersionId);
    if (!a.ok) return a;
    if (m.status !== 'draft') return labsFail('TRAINING_MODULE_IMMUTABLE', { status: m.status });
    const lessons = Array.isArray(m.lessons) ? m.lessons.length : 0;
    const problems = trainingPublishProblems({ estimateMinSeconds: m.estimateMinSeconds, estimateMaxSeconds: m.estimateMaxSeconds, capSeconds: m.capSeconds, lessonCount: lessons, versionStatus: a.value.version.status });
    if (problems.includes('version_closed')) return labsFail('TRAINING_MODULE_VERSION_CLOSED');
    if (problems.length > 0) return labsFail('TRAINING_ESTIMATE_REQUIRED', { problems });
    const contentSha256 = await sha256Hex(trainingHashInput(m));
    return ctx.asWriter('labs', async (w) => {
      const done = await guarded(w, async () => publishTrainingModule(w, m.id, contentSha256, userOf(ctx.actor)));
      if (!done.ok) return done;
      if (!done.value) return labsFail('TRAINING_MODULE_IMMUTABLE');
      const emitted = await ctx.emit(LabsTrainingModulePublished, { training_module_id: tid('trm', m.id), standard_version_id: tid('std', m.standardVersionId), kind: m.kind, is_required: m.isRequired }, { aggregateId: m.id, tenantId: m.labOrgId });
      if (!emitted.ok) return emitted;
      await ctx.recordAudit({ action: 'publish', objectType: 'training_module', objectId: m.id, labOrgId: m.labOrgId, projectId: a.value.standard.projectId, details: { content_sha256: contentSha256 } });
      return ok({ trainingModuleId: m.id, contentSha256 });
    });
  },
});

export const RetireTrainingModule = defineCommand({
  name: 'labs.RetireTrainingModule',
  input: z.object({ trainingModuleId: z.uuid() }),
  output: z.object({ trainingModuleId: z.uuid() }),
  consequential: false,
  errors: labsCodes('TRAINING_IN_PROGRESS', 'TRAINING_MODULE_IMMUTABLE'),
  authorize: (actor) => isStaffWith(actor, ['delivery_lead']),
  handler: async (ctx, input) => {
    const m = await getTrainingModule(ctx.tx, input.trainingModuleId);
    if (!m) return labsFail('NOT_FOUND');
    const a = await versionAccess(ctx, m.standardVersionId);
    if (!a.ok) return a;
    const inProgress = await upstreamTyped(ctx.query, ctx.tx, CountTrainingInProgress, { trainingModuleId: m.id });
    if (!inProgress.ok) return inProgress;
    if (inProgress.value.count > 0) return labsFail('TRAINING_IN_PROGRESS', { count: inProgress.value.count });
    return ctx.asWriter('labs', async (w) => {
      if (!(await retireTrainingModule(w, m.id))) return labsFail('TRAINING_MODULE_IMMUTABLE', { status: m.status });
      await ctx.recordAudit({ action: 'edit', objectType: 'training_module', objectId: m.id, labOrgId: m.labOrgId, projectId: a.value.standard.projectId, details: { status: 'retired' } });
      return ok({ trainingModuleId: m.id });
    });
  },
});
