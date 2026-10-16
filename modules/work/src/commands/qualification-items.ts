/**
 * work.AddQualificationItems (15 §3.1, §4.12; 12 §2.2 `qualification_versions.item_set_ref`; E-12, A-13).
 *
 * WHAT WAS MISSING. `work.items.pool_type` admits `qualification` (15 §2.2 line "Which queue the item feeds"),
 * `work.IssueQualificationBriefs` reads exactly that pool (§5.1: "Attempt active; qualification item set has
 * items"), and 12 points at it from `qualification_versions.item_set_ref` ("15's item pool for this
 * qualification (`work.items.pool_type = qualification`, `pool_id` = this qualification)"). But the only caller
 * of the item writer was `work.ImportItems`, which is the lab's tenant-scoped API import: it refuses anything
 * whose configuration is not `scope_type = engagement`, matches the caller's tenant, and records an
 * `item_imports` row whose `lab_org_id` is `not null`. So a qualification pool could not be created at all, no
 * attempt could ever be issued briefs, and blueprint pages **E-12** (sit a qualification) and **E-14** (retake)
 * were dead. This is the other door.
 *
 * WHY HERE AND NOT IN 12. 15 owns `work.items` (§2.2) and 12 says so itself: "Qualification items, briefs,
 * drafts, submissions, Work log: **15**" (12 §1 "Out of scope", `12_vetting_qualification.md` line 31). 12 holds
 * only the reference (`item_set_ref`) and names no command of its own for the set. 15 §2.2 `brief_config_versions`
 * says the configured question set for "a platform qualification" is "what Ops sets for a qualification" — the
 * two halves of that act are the configuration (`work.DraftBriefConfigVersion` / `work.PublishBriefConfigVersion`,
 * which already accept `scope_type = qualification` with a null tenant) and the items. This command is the second
 * half and is authorised the same way as the first: staff holding `brief_configs:write`, checked through
 * `app.staff_can(..., null)` so the platform scope is the grant's own answer (§5.1, and the same shape as
 * `catalogue.ts` `mayWriteScope`).
 *
 * WHY NOT A WIDER `ImportItems`. Its engagement scope, its tenant match and its `api_key`-only `api` channel are
 * all correct for what it is — the lab import of L-17 and A-07 — and C15 puts the qualification set on the other
 * side of a line, not merely in a different scope: "qualification-set items carry no tenant and are excluded from
 * delivery projections" (15 §1.3, control `work.c15_qualification_items_not_exportable`). A command that is two
 * commands would have to be read twice to see which half ran.
 *
 * WHAT THIS DOES NOT WRITE, and why each absence is correct rather than unfinished:
 *   - **No `item_imports` row.** `work.item_imports.lab_org_id` is `not null` and its retry guard is
 *     `uq_item_imports__idem (lab_org_id, idempotency_key)`; a tenant-free import row is not representable and
 *     C15 says it should not be. §2.2 already provides for this: `items.item_import_id` is "Null for items
 *     created by the system (e.g. calibration copies)". Retry safety comes from `platform.idempotency_keys`
 *     (the kernel claims the declared `idempotencyKey`) plus the content-hash check below, which outlives it.
 *   - **No `brief_queue_counts` refresh.** That projection is keyed `(engagement_id, brief_type_id)` and
 *     `refreshQueueCounts` selects `where pool_type = 'engagement'` (§2.2 `work.brief_queue_counts`): a
 *     qualification pool has no engagement and no lab queue view to feed. E-12's count is the attempt's
 *     `brief_count` from 12, not a queue projection.
 *   - **No outbox event.** `work.item_import.completed` carries `import_id, project_id, engagement_id` (§5.3) —
 *     all three absent here — and 15 publishes no event for items entering a pool. An invented event would also
 *     fail `tooling/arch` check 2 (`published-event-has-consumer`). The act is recorded in the audit log, which
 *     is where §5.1 puts `DraftBriefConfigVersion`'s own trail.
 */
import { defineCommand, fail, idempotencyKeySchema, ok, toUuid, type ActorContext, type CommandContext } from '@pantheons/kernel';
import { sqlOf } from '@pantheons/db';
import { z } from 'zod';
import { pluginByKey } from '../domain/brief-types/registry';
import { WORK_ERRORS } from '../domain/errors';
import { qualificationRowSchema, validateItemRow, type RowError } from '../domain/item-rows';
import { findConfig, findPoolItemByContentSha, insertItem } from '../infra/catalogue';
import { isStaffWith } from './_shared';

/**
 * The staff roles that may hold `brief_configs:write` (`20261008509000_iam_seed_staffing_work_permissions.sql`
 * grants it to `delivery_lead`). The coarse gate only; the grant itself — with its client scope and its `aal2`
 * requirement — is asked of `app.staff_can` below, exactly as `catalogue.ts` does for the same permission.
 */
function mayAuthorQualificationItems(actor: ActorContext): boolean {
  return isStaffWith(actor, ['delivery_lead']);
}

/**
 * A null `labOrgId` satisfies the scope clause of `app.staff_can` for any holder of the permission, as it does in
 * the RLS policies — so this is the platform scope, asked rather than assumed (see `catalogue.ts` `mayWriteScope`,
 * whose comment records what a caller-supplied tenant let through before).
 */
async function mayWritePlatformSet(ctx: CommandContext): Promise<boolean> {
  const rows = await sqlOf(ctx.tx)<{ ok: boolean }[]>`select app.staff_can('brief_configs:write', null::uuid) as ok`;
  return rows[0]?.ok === true;
}

export const AddQualificationItems = defineCommand({
  name: 'work.AddQualificationItems',
  input: z.object({
    /** 12's qualification. It is this pool's `pool_id` and the configuration's `scope_id` (12 §2.2, 15 §2.2). */
    qualificationId: z.uuid(),
    briefConfigVersionId: z.uuid(),
    rows: z.array(z.unknown()).min(1).max(5000),
    idempotencyKey: idempotencyKeySchema(),
  }),
  output: z.object({
    poolId: z.uuid(),
    itemIds: z.array(z.uuid()),
    acceptedCount: z.number().int().nonnegative(),
    rejectedCount: z.number().int().nonnegative(),
    alreadyPresentCount: z.number().int().nonnegative(),
    errors: z.array(z.object({ row: z.number().int(), path: z.string(), code: z.string() })),
  }),
  consequential: false,
  errors: [WORK_ERRORS.configNotPublished.code, WORK_ERRORS.configInvalid.code, WORK_ERRORS.forbidden.code],
  authorize: mayAuthorQualificationItems,
  handler: async (ctx, input) => {
    if (!(await mayWritePlatformSet(ctx))) return fail(WORK_ERRORS.forbidden);
    const config = await findConfig(ctx.tx, input.briefConfigVersionId);
    /**
     * The three conditions are reported apart, because collapsing them is what hid this defect: the deep seed's
     * `work.ImportItems(qual)` answered `WORK.CONFIG_NOT_PUBLISHED` for a configuration that WAS published, and
     * the unmet condition — the scope type — was nowhere in the error (see `items.ts`, fixed the same way).
     */
    if (!config) return fail({ ...WORK_ERRORS.configNotPublished, details: { unmet: 'config_not_found', configVersionId: input.briefConfigVersionId } });
    if (config.status !== 'published') return fail({ ...WORK_ERRORS.configNotPublished, details: { unmet: 'status', status: config.status } });
    if (config.scopeType !== 'qualification') return fail({ ...WORK_ERRORS.configNotPublished, details: { unmet: 'scope_type', expected: 'qualification', actual: config.scopeType } });
    if (config.scopeId !== input.qualificationId) return fail({ ...WORK_ERRORS.configNotPublished, details: { unmet: 'scope_id', expected: input.qualificationId, actual: config.scopeId } });
    /**
     * C15 at the door, not only in the writer. `ck_bcv__tenant_or_platform_set` allows a `qualification`-scoped
     * configuration to carry a tenant, because 12 Q-3 provides for a client-PROVIDED item set (12 §2.2
     * `lab_org_id`: "Set only when the item set is client-provided"). Nothing says how such a set arrives or who
     * may post it (D-09 is open and `proctoring` is pinned to `none` until D-72, 12 Q-15), so this command
     * refuses rather than guessing a tenanted qualification item into existence.
     */
    if (config.labOrgId !== null) return fail({ ...WORK_ERRORS.configInvalid, details: { field: 'lab_org_id', reason: 'client_provided_qualification_set_undecided', doc: '12 Q-3, D-09' } });
    const plugin = pluginByKey(config.validatorKey);
    const parsedConfig = plugin ? plugin.configSchema.safeParse(config.config) : null;
    if (!plugin || !parsedConfig?.success) return fail({ ...WORK_ERRORS.configInvalid, details: { field: 'config', validatorKey: config.validatorKey } });
    const contentSchema = plugin.contentSchema(parsedConfig.data);
    return ctx.asWriter('work', async (w) => {
      const errors: RowError[] = [];
      const itemIds: string[] = [];
      let alreadyPresent = 0;
      for (const [i, raw] of input.rows.entries()) {
        const row = await validateItemRow(qualificationRowSchema, contentSchema, raw, i + 1);
        if (!row.ok) {
          errors.push(row.error);
          continue;
        }
        // Idempotent on content, which is the only identity a tenant-free row has (`findPoolItemByContentSha`).
        const existing = await findPoolItemByContentSha(w, 'qualification', input.qualificationId, row.sha);
        if (existing) {
          itemIds.push(existing.id);
          alreadyPresent += 1;
          continue;
        }
        const id = await insertItem(w, {
          labOrgId: null,
          poolType: 'qualification',
          poolId: input.qualificationId,
          projectId: null,
          engagementId: null,
          itemImportId: null,
          externalRef: null,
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
        itemIds.push(id);
      }
      await ctx.recordAudit({
        action: 'create',
        objectType: 'qualification_item_set',
        objectId: toUuid(input.qualificationId),
        labOrgId: null,
        details: { config_version_id: config.id, rows: input.rows.length, accepted: itemIds.length - alreadyPresent, already_present: alreadyPresent, rejected: errors.length },
      });
      return ok({
        poolId: input.qualificationId,
        itemIds,
        acceptedCount: itemIds.length - alreadyPresent,
        rejectedCount: errors.length,
        alreadyPresentCount: alreadyPresent,
        errors: errors.slice(0, 100),
      });
    });
  },
});
