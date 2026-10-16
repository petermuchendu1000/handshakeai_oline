/**
 * Items and item imports (15 §3.1, §3.2, §4.10; L-04, L-17, A-07). Rows are validated with the plugin's
 * `contentSchema(config)`; errors are recorded per row with a path and a code, never echoing content. `external_ref`
 * makes re-imports idempotent and a changed row under the same ref is refused rather than silently mutating content
 * under work. Withdrawing an item voids its active briefs with their time paid (C1).
 */
import { defineCommand, fail, ok, toUuid, type ActorContext, type CommandContext } from '@pantheons/kernel';
import { sqlOf } from '@pantheons/db';
import { z } from 'zod';
import { pluginByKey } from '../domain/brief-types/registry';
import { WORK_ERRORS } from '../domain/errors';
import { importRowSchema, validateItemRow, type RowError } from '../domain/item-rows';
import { WorkItemImportCompleted, WorkItemImportFailed, WorkItemWithdrawn } from '../events';
import { briefsWhere, findBrief, findItem } from '../infra/briefs';
import { findConfig, findImport, findImportByKey, findItemByExternalRef, insertImport, insertItem, itemsOfImport, refreshQueueCounts, setItemStatus, updateImport } from '../infra/catalogue';
import { readNumbers } from '../infra/parameters';
import { failNotFound, failTransition, isStaffWith, isSystemActor, typed, voidBrief } from './_shared';

// The row shape and the per-row content validator are shared with `work.AddQualificationItems`, the other door
// into `work.items`; they live in `domain/item-rows.ts` and are re-exported here for the module's public surface.
export { importRowSchema, type ImportRow, type RowError } from '../domain/item-rows';

/** Lab PM / engineer (`items:write`), an API key with that scope, or the delivery lead in scope (§3.2 guard). */
function mayImport(actor: ActorContext): boolean {
  return (actor.kind === 'lab_member' && actor.userId !== null) || (actor.kind === 'api_key' && actor.apiKeyId !== undefined) || isStaffWith(actor, ['delivery_lead']);
}

/**
 * The arrival channel the row records has to be the one the caller is actually on (15 §2.2: `api_key_id` is set
 * "When `source = api`", `source_file_id` is "null for API rows posted inline"; §4.10 puts `api` on the lab API
 * of L-17 and `upload`/`bucket` on a stored `platform.files` object). The two SQL guards say the same thing:
 * `ck_item_imports__api` (`source <> 'api' or api_key_id is not null`) and `ck_item_imports__file`
 * (`source = 'api' or source_file_id is not null`).
 *
 * The command therefore refuses a mismatch itself, with the codes §5.1 declares for `ImportItems`. Before this
 * guard a lab PM or delivery lead who named `source = 'api'` — no API key on a user session, so `api_key_id`
 * null — tripped `ck_item_imports__api` inside the writer, and the caller got `WORK.INTERNAL {sqlstate 23514}`
 * on L-04 and A-07 instead of a reason.
 */
function channelMismatch(actor: ActorContext, source: 'upload' | 'api' | 'bucket', fileId: string | null): 'not_on_api' | 'no_file' | null {
  if (source === 'api') return actor.kind === 'api_key' && actor.apiKeyId !== undefined ? null : 'not_on_api';
  return fileId === null ? 'no_file' : null;
}

async function canWriteItems(ctx: CommandContext, labOrgId: string): Promise<boolean> {
  if (ctx.actor.kind === 'staff') {
    const r = await sqlOf(ctx.tx)<{ ok: boolean }[]>`select app.staff_can('work:write', ${labOrgId}::uuid) as ok`;
    return r[0]?.ok === true;
  }
  if (ctx.actor.kind === 'lab_member') {
    const r = await sqlOf(ctx.tx)<{ ok: boolean }[]>`select app.has_lab_permission(${labOrgId}::uuid, 'items:write') as ok`;
    return r[0]?.ok === true;
  }
  // API keys are scoped by the key itself (`items:write`, 10 owns key scopes) and bound to their tenant.
  return ctx.actor.kind === 'api_key' && ctx.actor.labOrgId === labOrgId;
}

/** Validates and inserts rows for one import, inside the caller's writer transaction; returns counts and row errors. */
async function ingestRows(w: Parameters<typeof insertItem>[0], imp: { id: string; labOrgId: string; projectId: string; engagementId: string; briefConfigVersionId: string }, rows: readonly unknown[]): Promise<{ accepted: number; rejected: number; errors: RowError[] }> {
  const config = await findConfig(w, imp.briefConfigVersionId);
  const plugin = config ? pluginByKey(config.validatorKey) : null;
  const parsedConfig = plugin && config ? plugin.configSchema.safeParse(config.config) : null;
  const errors: RowError[] = [];
  let accepted = 0;
  if (!config || !plugin || !parsedConfig?.success) {
    return { accepted: 0, rejected: rows.length, errors: rows.map((_, i) => ({ row: i + 1, path: '', code: WORK_ERRORS.configInvalid.code })) };
  }
  const contentSchema = plugin.contentSchema(parsedConfig.data);
  for (const [i, raw] of rows.entries()) {
    const row = await validateItemRow(importRowSchema, contentSchema, raw, i + 1);
    if (!row.ok) {
      errors.push(row.error);
      continue;
    }
    if (row.row.external_ref !== null) {
      const existing = await findItemByExternalRef(w, imp.labOrgId, imp.projectId, row.row.external_ref);
      if (existing) {
        if (existing.contentSha256 === row.sha) accepted += 1;
        else errors.push({ row: i + 1, path: 'external_ref', code: WORK_ERRORS.itemChangedAfterImport.code });
        continue;
      }
    }
    await insertItem(w, {
      labOrgId: imp.labOrgId,
      poolType: 'engagement',
      poolId: imp.engagementId,
      projectId: imp.projectId,
      engagementId: imp.engagementId,
      itemImportId: imp.id,
      externalRef: row.row.external_ref,
      briefTypeId: config.briefTypeId,
      briefConfigVersionId: config.id,
      contentManifest: row.content,
      contentSchemaVersion: plugin.major,
      contentSha256: row.sha,
      protectedCategory: row.row.protected_category,
      contentNoteKey: row.row.content_note_key,
      authoringsRequired: config.authoringsPerItem,
      priority: row.row.priority,
    });
    accepted += 1;
  }
  return { accepted, rejected: errors.length, errors };
}

async function finishImport(ctx: CommandContext, w: Parameters<typeof insertItem>[0], importId: string, result: { accepted: number; rejected: number; rows: number }) {
  const imp = await findImport(w, importId, true);
  if (!imp) return failNotFound();
  if (imp.status === 'received') await updateImport(w, imp.id, ['received'], { status: 'validating', startedAt: ctx.now });
  const status = result.rejected === 0 ? ('completed' as const) : ('completed_with_errors' as const);
  await updateImport(w, imp.id, ['validating'], { status, acceptedCount: result.accepted, rejectedCount: result.rejected, rowCount: result.rows, completedAt: ctx.now });
  const e = await ctx.emit(
    WorkItemImportCompleted,
    { import_id: typed.import(imp.id), project_id: imp.projectId, engagement_id: imp.engagementId, accepted_count: result.accepted, rejected_count: result.rejected },
    { aggregateId: imp.id, tenantId: imp.labOrgId },
  );
  if (!e.ok) return e;
  await refreshQueueCounts(w, imp.engagementId, ctx.now);
  return ok({ status });
}

const importOutput = z.object({
  importId: z.uuid(),
  status: z.enum(['received', 'validating', 'completed', 'completed_with_errors', 'failed']),
  acceptedCount: z.number().int().nonnegative(),
  rejectedCount: z.number().int().nonnegative(),
  errors: z.array(z.object({ row: z.number().int(), path: z.string(), code: z.string() })),
  replayed: z.boolean(),
});

/**
 * work.ImportItems (§3.2, §4.10). Inline rows up to `work.import_inline_max_rows` are validated in this transaction;
 * a file import is `received` and processed by `work.process_item_import` once 26's file port reads it. `source`
 * names the arrival channel and has to match the caller: `api` is the lab API only (L-17, the key is recorded),
 * `upload` and `bucket` carry a stored file (`channelMismatch`).
 */
export const ImportItems = defineCommand({
  name: 'work.ImportItems',
  input: z
    .object({
      engagementId: z.uuid(),
      projectId: z.uuid(),
      labOrgId: z.uuid(),
      briefConfigVersionId: z.uuid(),
      source: z.enum(['upload', 'api', 'bucket']),
      fileId: z.uuid().nullable().default(null),
      rows: z.array(z.unknown()).max(50_000).nullable().default(null),
      // `min(1)`, not the shared 8–255 rule, and deliberately so: this key is stored in
      // `work.item_imports.idempotency_key`, whose own `ck_item_imports__idempotency_key` is
      // `char_length between 1 and 200`. Measured on the live cluster: `'abc'` passes that check and fails
      // `ck_idempotency_keys__key` (>= 8). Raising the floor to 8 would reject keys this table accepts and
      // narrow the lab import API (L-17), so the floor stays and the key stays out of `platform.idempotency_keys`
      // — see `idempotency: 'handler'` below.
      idempotencyKey: z.string().min(1).max(200),
    })
    .refine((v) => v.fileId !== null || v.rows !== null, { message: 'a file or rows' }),
  output: importOutput,
  consequential: false,
  /**
   * This command's retry guard is its own NATURAL key, not `platform.idempotency_keys`:
   * `uq_item_imports__idem (lab_org_id, idempotency_key)` plus the `findImportByKey` replay below. That is the
   * stronger guard here — it is scoped to the TENANT, which is what a lab API key needs (two users of one lab
   * retrying the same import must collide, and a user-scoped platform claim would not make them), it survives the
   * platform table's 24-hour TTL, and it admits the 1–200 range the column allows. Letting the kernel claim as
   * well would push a 1–7 character key into `ck_idempotency_keys__key` and abort the transaction (`25P02`).
   * The closed list of commands allowed to say this lives in `packages/kernel/test/idempotency-declared.test.ts`.
   */
  idempotency: 'handler',
  errors: [WORK_ERRORS.configNotPublished.code, WORK_ERRORS.importFileUnreadable.code, WORK_ERRORS.forbidden.code],
  authorize: mayImport,
  handler: async (ctx, input) => {
    if (!(await canWriteItems(ctx, input.labOrgId))) return fail(WORK_ERRORS.forbidden);
    const channel = channelMismatch(ctx.actor, input.source, input.fileId);
    if (channel === 'not_on_api') return fail(WORK_ERRORS.forbidden);
    if (channel === 'no_file') return fail(WORK_ERRORS.importFileUnreadable);
    const p = await readNumbers(ctx, ['work.import_inline_max_rows']);
    if (!p.ok) return p;
    return ctx.asWriter('work', async (w) => {
      const existing = await findImportByKey(w, input.labOrgId, input.idempotencyKey);
      if (existing) return ok({ importId: existing.id, status: existing.status, acceptedCount: existing.acceptedCount, rejectedCount: existing.rejectedCount, errors: [], replayed: true });
      const config = await findConfig(w, input.briefConfigVersionId);
      /**
       * Five distinct failures used to collapse into a bare `WORK.CONFIG_NOT_PUBLISHED`, and that cost real time:
       * the deep seed's qualification step failed with `WORK.CONFIG_NOT_PUBLISHED` for a configuration that WAS
       * published — the unmet condition was `scope_type = 'engagement'`, because a qualification pool is not this
       * command's business at all (it is `work.AddQualificationItems`). A precondition error that names the wrong
       * precondition is how that gap stayed hidden for a fortnight.
       *
       * The CODE stays `CONFIG_NOT_PUBLISHED`: §5.1 declares exactly `CONFIG_NOT_PUBLISHED`,
       * `IMPORT_FILE_UNREADABLE` and `FORBIDDEN` for `ImportItems` and gives no code for a scope mismatch, so
       * inventing one would put a code in a caller's hands that the document does not promise. The unmet
       * condition goes in `details`, which is where the kernel already carries machine-readable specifics.
       */
      const unmet = ((): Record<string, string> | null => {
        if (!config) return { unmet: 'config_not_found', configVersionId: input.briefConfigVersionId };
        if (config.status !== 'published') return { unmet: 'status', status: config.status };
        if (config.scopeType !== 'engagement') return { unmet: 'scope_type', expected: 'engagement', actual: config.scopeType, hint: config.scopeType === 'qualification' ? 'work.AddQualificationItems' : 'not an engagement configuration' };
        if (config.scopeId !== input.engagementId) return { unmet: 'scope_id', expected: input.engagementId, actual: config.scopeId };
        if (config.labOrgId !== input.labOrgId) return { unmet: 'tenant', expected: input.labOrgId, actual: config.labOrgId ?? 'null' };
        return null;
      })();
      if (unmet !== null || !config) return fail({ ...WORK_ERRORS.configNotPublished, details: unmet ?? { unmet: 'config_not_found' } });
      const imp = await insertImport(w, {
        labOrgId: input.labOrgId,
        projectId: input.projectId,
        engagementId: input.engagementId,
        briefConfigVersionId: config.id,
        source: input.source,
        sourceFileId: input.fileId,
        apiKeyId: ctx.actor.apiKeyId ?? null,
        idempotencyKey: input.idempotencyKey,
        rowCount: input.rows?.length ?? 0,
      });
      await ctx.recordAudit({ action: 'upload', objectType: 'item_import', objectId: imp.id, labOrgId: input.labOrgId, projectId: input.projectId, details: { source: input.source, rows: input.rows?.length ?? 0 } });
      if (input.rows === null || input.rows.length > p.value['work.import_inline_max_rows']) {
        return ok({ importId: imp.id, status: 'received' as const, acceptedCount: 0, rejectedCount: 0, errors: [], replayed: false });
      }
      const result = await ingestRows(w, imp, input.rows);
      const done = await finishImport(ctx, w, imp.id, { accepted: result.accepted, rejected: result.rejected, rows: input.rows.length });
      if (!done.ok) return done;
      return ok({ importId: imp.id, status: done.value.status, acceptedCount: result.accepted, rejectedCount: result.rejected, errors: result.errors.slice(0, 100), replayed: false });
    });
  },
});

/** work.ProcessItemImport (job `work.process_item_import`): rows read from the stored file by the flow, in chunks. */
export const ProcessItemImport = defineCommand({
  name: 'work.ProcessItemImport',
  input: z.object({ importId: z.uuid(), rows: z.array(z.unknown()).max(500).nullable(), last: z.boolean(), failureCode: z.string().regex(/^WORK\.[A-Z_]+$/).nullable().default(null) }),
  output: importOutput,
  consequential: false,
  authorize: isSystemActor,
  handler: async (ctx, input) =>
    ctx.asWriter('work', async (w) => {
      const imp = await findImport(w, input.importId, true);
      if (!imp) return failNotFound();
      if (imp.status === 'received') await updateImport(w, imp.id, ['received'], { status: 'validating', startedAt: ctx.now });
      if (input.rows === null) {
        await updateImport(w, imp.id, ['received', 'validating'], { status: 'failed', failureCode: input.failureCode ?? WORK_ERRORS.importFileUnreadable.code });
        const e = await ctx.emit(WorkItemImportFailed, { import_id: typed.import(imp.id), failure_code: input.failureCode ?? WORK_ERRORS.importFileUnreadable.code }, { aggregateId: imp.id, tenantId: imp.labOrgId });
        if (!e.ok) return e;
        return ok({ importId: imp.id, status: 'failed' as const, acceptedCount: imp.acceptedCount, rejectedCount: imp.rejectedCount, errors: [], replayed: false });
      }
      const result = await ingestRows(w, imp, input.rows);
      const accepted = imp.acceptedCount + result.accepted;
      const rejected = imp.rejectedCount + result.rejected;
      const rows = Math.max(imp.rowCount, accepted + rejected);
      if (!input.last) {
        await updateImport(w, imp.id, ['validating'], { status: 'validating', acceptedCount: accepted, rejectedCount: rejected, rowCount: rows });
        return ok({ importId: imp.id, status: 'validating' as const, acceptedCount: accepted, rejectedCount: rejected, errors: result.errors.slice(0, 100), replayed: false });
      }
      const done = await finishImport(ctx, w, imp.id, { accepted, rejected, rows });
      if (!done.ok) return done;
      return ok({ importId: imp.id, status: done.value.status, acceptedCount: accepted, rejectedCount: rejected, errors: result.errors.slice(0, 100), replayed: false });
    }),
});

export const RetryItemImport = defineCommand({
  name: 'work.RetryItemImport',
  input: z.object({ importId: z.uuid() }),
  output: z.object({ importId: z.uuid(), status: z.literal('received') }),
  consequential: false,
  errors: [WORK_ERRORS.invalidTransition.code],
  authorize: mayImport,
  handler: async (ctx, input) => {
    const imp = await findImport(ctx.tx, input.importId);
    if (!imp) return failNotFound();
    if (!(await canWriteItems(ctx, imp.labOrgId))) return fail(WORK_ERRORS.forbidden);
    if (imp.status !== 'failed') return failTransition(imp.status, 'received');
    return ctx.asWriter('work', async (w) => {
      if (!(await updateImport(w, imp.id, ['failed'], { status: 'received' }))) return failTransition(imp.status, 'received');
      return ok({ importId: imp.id, status: 'received' as const });
    });
  },
});

/** work.WithdrawItems (§3.1): withdrawn with a reason; active briefs voided with their time paid (C1). */
export const WithdrawItems = defineCommand({
  name: 'work.WithdrawItems',
  input: z
    .object({ itemIds: z.array(z.uuid()).max(5000).default([]), importId: z.uuid().nullable().default(null), labOrgId: z.uuid(), reason: z.string().trim().min(1).max(280), reasonCode: z.string().min(1).max(64).default('withdrawn') })
    .refine((v) => v.itemIds.length > 0 || v.importId !== null, { message: 'items or an import' }),
  output: z.object({ withdrawn: z.number().int().nonnegative(), briefsVoided: z.number().int().nonnegative() }),
  consequential: false,
  errors: [WORK_ERRORS.invalidTransition.code, WORK_ERRORS.forbidden.code],
  authorize: (actor) => isStaffWith(actor, ['delivery_lead']) || (actor.kind === 'lab_member' && actor.userId !== null) || isSystemActor(actor),
  handler: async (ctx, input) => {
    if (ctx.actor.kind !== 'system') {
      const permission = ctx.actor.kind === 'staff' ? sqlOf(ctx.tx)<{ ok: boolean }[]>`select app.staff_can('work:write', ${input.labOrgId}::uuid) as ok` : sqlOf(ctx.tx)<{ ok: boolean }[]>`select app.has_lab_permission(${input.labOrgId}::uuid, 'items:write') as ok`;
      if (!(await permission)[0]?.ok) return fail(WORK_ERRORS.forbidden);
    }
    return ctx.asWriter('work', async (w) => {
      const ids = input.importId ? await itemsOfImport(w, input.importId) : input.itemIds;
      let withdrawn = 0;
      let voided = 0;
      const engagements = new Set<string>();
      for (const id of ids) {
        const item = await findItem(w, id, true);
        if (!item || item.labOrgId !== input.labOrgId || !['queued', 'in_work', 'authored'].includes(item.status)) continue;
        for (const b of await briefsWhere(w, { itemId: item.id, statuses: ['reserved', 'in_progress', 'set_aside', 'submitted', 'in_review'] })) {
          const locked = await findBrief(w, b.id, true);
          if (!locked) continue;
          const r = await voidBrief(ctx, w, locked, 'item_withdrawn', { freeTheSlot: false });
          if (!r.ok) return r;
          voided += 1;
        }
        if (!(await setItemStatus(w, item.id, ['queued', 'in_work', 'authored'], 'withdrawn', { withdrawnReason: input.reason }))) continue;
        withdrawn += 1;
        if (item.engagementId) engagements.add(item.engagementId);
        const e = await ctx.emit(WorkItemWithdrawn, { item_id: typed.item(item.id), engagement_id: item.engagementId, reason_code: input.reasonCode }, { aggregateId: item.id, tenantId: item.labOrgId });
        if (!e.ok) return e;
        await ctx.recordAudit({ action: 'edit', objectType: 'item', objectId: item.id, labOrgId: item.labOrgId, details: { status: 'withdrawn', briefs_voided: voided } });
      }
      for (const e of engagements) await refreshQueueCounts(w, e, ctx.now);
      return ok({ withdrawn, briefsVoided: voided });
    });
  },
});

/** `platform.file.scanned` for an import's source file: a blocked file fails the import (§4.10, 35 R-047). */
export const UpdateItemImportFileStatus = defineCommand({
  name: 'work.UpdateItemImportFileStatus',
  input: z.object({ fileId: z.string().min(1), result: z.enum(['clean', 'blocked']) }),
  output: z.object({ failed: z.number().int().nonnegative() }),
  consequential: false,
  authorize: isSystemActor,
  handler: async (ctx, input) =>
    ctx.asWriter('work', async (w) => {
      if (input.result === 'clean') return ok({ failed: 0 });
      const rows = await sqlOf(w)<{ id: string; lab_org_id: string }[]>`select id, lab_org_id from work.item_imports where source_file_id = ${toUuid(input.fileId)} and status in ('received','validating')`;
      for (const r of rows) {
        await updateImport(w, r.id, ['received', 'validating'], { status: 'failed', failureCode: 'WORK.IMPORT_FILE_BLOCKED' });
        const e = await ctx.emit(WorkItemImportFailed, { import_id: typed.import(r.id), failure_code: 'WORK.IMPORT_FILE_BLOCKED' }, { aggregateId: r.id, tenantId: r.lab_org_id });
        if (!e.ok) return e;
      }
      return ok({ failed: rows.length });
    }),
});

/**
 * `platform.retention.executed` (category `item_content`, C15): 26's executor has deleted the content and marked the
 * items `content_deleted` as `app_retention` (15 §6.2); Work confirms the receipt covers only items that reached it.
 */
export const MarkContentDeleted = defineCommand({
  name: 'work.MarkContentDeleted',
  input: z.object({ categoryCode: z.string(), objectIds: z.array(z.string().min(1)).max(10_000) }),
  output: z.object({ confirmed: z.number().int().nonnegative(), pending: z.number().int().nonnegative() }),
  consequential: false,
  authorize: isSystemActor,
  handler: async (ctx, input) => {
    if (input.categoryCode !== 'item_content' || input.objectIds.length === 0) return ok({ confirmed: 0, pending: 0 });
    const rows = await sqlOf(ctx.tx)<{ status: string }[]>`select status from work.items where id = any(${input.objectIds.map(toUuid) as string[]})`;
    const confirmed = rows.filter((r) => r.status === 'content_deleted').length;
    return ok({ confirmed, pending: rows.length - confirmed });
  },
});
