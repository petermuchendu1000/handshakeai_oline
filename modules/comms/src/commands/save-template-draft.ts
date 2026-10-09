/**
 * comms.SaveTemplateDraft (22 §3.1, §5.1; A-30): creates the next draft of a template, or updates an existing draft
 * (optimistic on `updatedAt`), re-running lint every time. Authors: comms_editor, content_designer.
 */
import { defineCommand, fail, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { COMMS_ERRORS } from '../domain/errors';
import { typeById } from '../infra/catalogue-repo';
import { insertDraft, templateById, updateDraft, versionById } from '../infra/templates-repo';
import { currentStaffMemberId } from '../infra/staff';
import { hasAnyStaffRole, TEMPLATE_AUTHORS } from './authorize';
import { lintFor } from './template-lint';

export const templateContentSchema = z.object({
  subject: z.string().max(120).nullable(),
  preheader: z.string().max(160).nullable(),
  headline: z.string().max(140).nullable(),
  bodySource: z.string().min(1).max(4000),
  factsSpec: z.array(z.object({ label: z.string().min(1).max(60), variable: z.string().regex(/^[a-z][a-z0-9_]*$/), format: z.enum(['text', 'date', 'datetime', 'money', 'number', 'count']).optional() })).max(8),
  ctaLabel: z.string().max(40).nullable(),
  ctaRoute: z.string().max(200).nullable(),
  declaredVariables: z.record(z.string().regex(/^[a-z][a-z0-9_]*$/), z.string()),
  copyGateKeys: z.array(z.string()).default([]),
  isAiDrafted: z.boolean().default(false),
  changeNote: z.string().min(1).max(500),
});

export const SaveTemplateDraft = defineCommand({
  name: 'comms.SaveTemplateDraft',
  input: z.object({ templateId: z.uuid(), versionId: z.uuid().nullable().default(null), updatedAt: z.string().nullable().default(null), content: templateContentSchema }),
  output: z.object({ versionId: z.uuid(), versionNo: z.number().int(), lintStatus: z.enum(['errors', 'warnings', 'pass']) }),
  consequential: false,
  errors: [COMMS_ERRORS.notDraft.code, COMMS_ERRORS.stale.code, COMMS_ERRORS.notFound.code],
  authorize: (actor) => hasAnyStaffRole(actor, TEMPLATE_AUTHORS),
  handler: async (ctx, input) => {
    const template = await templateById(ctx.tx, input.templateId);
    if (template === null) return fail(COMMS_ERRORS.notFound);
    const staffId = await currentStaffMemberId(ctx.tx);
    if (staffId === null) return fail({ ...COMMS_ERRORS.notFound, details: { staff: 'missing' } });
    let factsQuery: string;
    if (input.versionId) {
      const existing = await versionById(ctx.tx, input.versionId);
      if (existing === null || existing.templateId !== template.id) return fail(COMMS_ERRORS.notFound);
      if (existing.status !== 'draft') return fail(COMMS_ERRORS.notDraft);
      factsQuery = existing.factsQuery;
    } else {
      const current = template.currentVersionId ? await versionById(ctx.tx, template.currentVersionId) : null;
      factsQuery = current?.factsQuery ?? (await typeById(ctx.tx, template.notificationTypeId))?.factsQuery ?? 'comms.ListTemplates';
    }
    const c = { ...input.content, factsQuery };
    const lint = await lintFor(ctx.tx, template.notificationTypeId, template.channel, c);
    const content = { ...c, lintResult: lint.json, lintRuleVersion: lint.result.ruleVersion, lintStatus: lint.result.status };
    return ctx.asWriter('comms', async (w) => {
      if (input.versionId) {
        const existing = await versionById(w, input.versionId);
        const stamp = input.updatedAt ? new Date(input.updatedAt) : (existing?.updatedAt as Date);
        if (!(await updateDraft(w, input.versionId, stamp, content))) return fail(COMMS_ERRORS.stale);
        await ctx.recordAudit({ action: 'edit', objectType: 'template_version', objectId: input.versionId, details: { lint_status: lint.result.status } });
        return ok({ versionId: input.versionId, versionNo: existing?.versionNo ?? 0, lintStatus: lint.result.status });
      }
      const created = await insertDraft(w, template.id, staffId, content);
      await ctx.recordAudit({ action: 'create', objectType: 'template_version', objectId: created.id, details: { lint_status: lint.result.status, version_no: created.versionNo } });
      return ok({ versionId: created.id, versionNo: created.versionNo, lintStatus: lint.result.status });
    });
  },
});
