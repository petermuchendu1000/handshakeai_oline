/**
 * comms.SubmitTemplateVersion (22 §3.1 draft → in_review): no lint errors, the type's required variables present; the
 * content is frozen and hashed (`content_sha256`), and the trigger blocks further content edits.
 */
import { defineCommand, fail, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { COMMS_ERRORS } from '../domain/errors';
import { canonicalJson, sha256Hex } from '../domain/render';
import { submitVersion, versionById } from '../infra/templates-repo';
import { hasAnyStaffRole, TEMPLATE_AUTHORS } from './authorize';
import { lintFor } from './template-lint';

export const SubmitTemplateVersion = defineCommand({
  name: 'comms.SubmitTemplateVersion',
  input: z.object({ templateVersionId: z.uuid() }),
  output: z.object({ templateVersionId: z.uuid(), contentSha256: z.string() }),
  consequential: false,
  errors: [COMMS_ERRORS.lintErrors.code, COMMS_ERRORS.notDraft.code, COMMS_ERRORS.notFound.code],
  authorize: (actor) => hasAnyStaffRole(actor, TEMPLATE_AUTHORS),
  handler: async (ctx, input) => {
    const v = await versionById(ctx.tx, input.templateVersionId);
    if (v === null) return fail(COMMS_ERRORS.notFound);
    if (v.status !== 'draft') return fail(COMMS_ERRORS.notDraft);
    const lint = await lintFor(ctx.tx, v.typeId, v.channel, v);
    if (lint.result.status === 'errors') return fail({ ...COMMS_ERRORS.lintErrors, details: { rules: [...new Set(lint.result.findings.filter((f) => f.severity === 'error').map((f) => f.rule))] } });
    const sha = await sha256Hex(canonicalJson({ subject: v.subject, preheader: v.preheader, headline: v.headline, body: v.bodySource, facts: v.factsSpec, facts_query: v.factsQuery, cta_label: v.ctaLabel, cta_route: v.ctaRoute, declared: v.declaredVariables, gates: v.copyGateKeys, locale: v.locale }));
    return ctx.asWriter('comms', async (w) => {
      if (!(await submitVersion(w, v.id, sha))) return fail(COMMS_ERRORS.notDraft);
      await ctx.recordAudit({ action: 'edit', objectType: 'template_version', objectId: v.id, details: { submitted: true, content_sha256: sha } });
      return ok({ templateVersionId: v.id, contentSha256: sha });
    });
  },
});
