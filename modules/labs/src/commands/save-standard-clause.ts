/**
 * `labs.SaveStandardClause` / `labs.ReorderStandardClauses` / `labs.RemoveStandardClause` (13 §5.1.4): clause edits
 * while the version is a draft, with `draft_revision` per clause for co-editing; the trigger refuses any change once
 * the version left `draft` (Rule Lock, L1).
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { CLAUSE_KINDS, clauseKeySchema } from '../domain/enums';
import { labsCodes, labsFail } from '../domain/errors';
import { clauseBodySchema, clauseHashInput } from '../domain/standards';
import { sha256Hex } from '../infra/hash';
import { guarded } from '../infra/sql';
import { getStandard, getStandardVersion, removeClause, reorderClauses, upsertClause } from '../infra/standards-repo';
import { isLabOrStaff } from './_shared';
import { standardsWriteAccess } from './_standards-access';

async function draftContext(ctx: Parameters<typeof standardsWriteAccess>[0], versionId: string) {
  const version = await getStandardVersion(ctx.tx, versionId);
  if (!version) return labsFail('NOT_FOUND');
  const standard = await getStandard(ctx.tx, version.standardId);
  if (!standard) return labsFail('NOT_FOUND');
  const access = await standardsWriteAccess(ctx, standard.labOrgId, standard.projectId);
  if (!access.ok) return access;
  if (version.status !== 'draft') return labsFail('STANDARD_VERSION_IMMUTABLE', { status: version.status });
  return ok({ version, standard });
}

export const SaveStandardClause = defineCommand({
  name: 'labs.SaveStandardClause',
  input: z.object({
    standardVersionId: z.uuid(),
    clauseKey: clauseKeySchema,
    number: z.string().trim().min(1).max(20),
    parentClauseKey: clauseKeySchema.nullable().default(null),
    kind: z.enum(CLAUSE_KINDS),
    title: z.string().trim().min(1).max(300),
    body: clauseBodySchema,
    appliesToBriefTypes: z.array(z.string().regex(/^[a-z_]{2,40}$/)).max(10).default([]),
    sortOrder: z.number().int().min(0).max(10000),
    draftRevision: z.number().int().nonnegative().nullable().default(null),
  }),
  output: z.object({ clauseKey: z.string(), result: z.enum(['inserted', 'updated']) }),
  consequential: false,
  errors: labsCodes('STANDARD_VERSION_IMMUTABLE', 'CONFLICT'),
  authorize: (actor) => isLabOrStaff(actor),
  handler: async (ctx, input) => {
    const c = await draftContext(ctx, input.standardVersionId);
    if (!c.ok) return c;
    const bodySha256 = await sha256Hex(clauseHashInput({ number: input.number, kind: input.kind, title: input.title, body: input.body, appliesToBriefTypes: input.appliesToBriefTypes, parentClauseKey: input.parentClauseKey }));
    return ctx.asWriter('labs', async (w) => {
      const r = await guarded(w, async () =>
        upsertClause(w, { labOrgId: c.value.standard.labOrgId, versionId: input.standardVersionId, clauseKey: input.clauseKey, number: input.number, parentClauseKey: input.parentClauseKey, kind: input.kind, title: input.title, body: input.body, appliesToBriefTypes: input.appliesToBriefTypes, sortOrder: input.sortOrder, bodySha256, draftRevision: input.draftRevision }),
      );
      if (!r.ok) return r;
      if (r.value === 'stale') return labsFail('CONFLICT', { clauseKey: input.clauseKey });
      await ctx.recordAudit({ action: 'edit', objectType: 'standard_clause', objectId: input.standardVersionId, labOrgId: c.value.standard.labOrgId, projectId: c.value.standard.projectId, details: { clause_key: input.clauseKey, result: r.value } });
      return ok({ clauseKey: input.clauseKey, result: r.value });
    });
  },
});

export const ReorderStandardClauses = defineCommand({
  name: 'labs.ReorderStandardClauses',
  input: z.object({ standardVersionId: z.uuid(), order: z.array(z.object({ clauseKey: clauseKeySchema, number: z.string().trim().min(1).max(20), sortOrder: z.number().int().min(0).max(10000) })).min(1).max(500) }),
  output: z.object({ updated: z.number().int() }),
  consequential: false,
  errors: labsCodes('STANDARD_VERSION_IMMUTABLE', 'CONFLICT'),
  authorize: (actor) => isLabOrStaff(actor),
  handler: async (ctx, input) => {
    const c = await draftContext(ctx, input.standardVersionId);
    if (!c.ok) return c;
    return ctx.asWriter('labs', async (w) => {
      const r = await guarded(w, async () => reorderClauses(w, input.standardVersionId, input.order));
      if (!r.ok) return r;
      await ctx.recordAudit({ action: 'edit', objectType: 'standard_version', objectId: input.standardVersionId, labOrgId: c.value.standard.labOrgId, projectId: c.value.standard.projectId, details: { reordered: r.value } });
      return ok({ updated: r.value });
    });
  },
});

export const RemoveStandardClause = defineCommand({
  name: 'labs.RemoveStandardClause',
  input: z.object({ standardVersionId: z.uuid(), clauseKey: clauseKeySchema }),
  output: z.object({ removed: z.boolean() }),
  consequential: false,
  errors: labsCodes('STANDARD_VERSION_IMMUTABLE'),
  authorize: (actor) => isLabOrStaff(actor),
  handler: async (ctx, input) => {
    const c = await draftContext(ctx, input.standardVersionId);
    if (!c.ok) return c;
    return ctx.asWriter('labs', async (w) => {
      const r = await guarded(w, async () => removeClause(w, input.standardVersionId, input.clauseKey));
      if (!r.ok) return r;
      await ctx.recordAudit({ action: 'delete', objectType: 'standard_clause', objectId: input.standardVersionId, labOrgId: c.value.standard.labOrgId, projectId: c.value.standard.projectId, details: { clause_key: input.clauseKey } });
      return ok({ removed: r.value });
    });
  },
});
