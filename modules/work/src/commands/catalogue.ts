/**
 * The brief-type registry and brief configurations (15 §2.3, §3.4, §3.5; L-02, L-05, A-09). A plugin version is
 * registered at release with its exported schemas and hash (I15); configurations are validated by the plugin's
 * `configSchema`, freeze from their first non-draft status, and a `judgment` change on an open engagement takes
 * effect only through a Standard release with notice and grace (C3, I3).
 */
import { defineCommand, fail, ok, toUuid, type ActorContext, type CommandContext } from '@pantheons/kernel';
import { sqlOf } from '@pantheons/db';
import { z } from 'zod';
import { pluginByKey, PLUGINS, registryEntry } from '../domain/brief-types/registry';
import { WORK_ERRORS } from '../domain/errors';
import { canonicalJson, sha256Hex } from '../domain/jcs';
import { canTransition, CONFIG_TRANSITIONS, PLUGIN_VERSION_TRANSITIONS, type PluginVersionStatus } from '../domain/machines';
import { WorkBriefConfigPublished } from '../events';
import {
  briefTypes,
  configsByRelease,
  findConfig,
  insertConfig,
  insertPluginVersion,
  nextConfigVersionNo,
  pluginVersions,
  publishedConfig,
  publishedConfigsOfVersion,
  queuedItemsUsingConfig,
  setConfigStatus,
  setCurrentVersion,
  setPluginVersionStatus,
} from '../infra/catalogue';
import { engagementTerms, standardVersion } from '../infra/upstream';
import { failNotFound, failTransition, isStaffWith, isSystemActor, typed } from './_shared';

/** work.SyncBriefTypeRegistry (R-143): new versions registered; a changed hash for a registered version fails. */
export const SyncBriefTypeRegistry = defineCommand({
  name: 'work.SyncBriefTypeRegistry',
  input: z.object({ release: z.string().min(1).max(64), dryRun: z.boolean().default(false) }),
  output: z.object({ registered: z.array(z.string()), unchanged: z.array(z.string()), dryRun: z.boolean() }),
  consequential: false,
  errors: [WORK_ERRORS.pluginHashChanged.code],
  authorize: isSystemActor,
  handler: async (ctx, input) =>
    ctx.asWriter('work', async (w) => {
      const types = new Map((await briefTypes(w)).map((t) => [t.code, t]));
      const existing = new Map((await pluginVersions(w)).map((v) => [`${v.code}@${v.version}`, v]));
      const registered: string[] = [];
      const unchanged: string[] = [];
      for (const plugin of PLUGINS) {
        const entry = await registryEntry(plugin);
        const key = `${entry.code}@${entry.version}`;
        const row = existing.get(key);
        if (row) {
          if (row.pluginSha256 !== entry.pluginSha256) return fail({ ...WORK_ERRORS.pluginHashChanged, details: { version: key } });
          unchanged.push(key);
          continue;
        }
        const type = types.get(entry.code);
        if (!type) continue;
        if (!input.dryRun) {
          await insertPluginVersion(w, { ...entry, briefTypeId: type.id, release: input.release });
        }
        registered.push(key);
      }
      return ok({ registered, unchanged, dryRun: input.dryRun });
    }),
});

function lifecycle(name: 'work.ActivateBriefTypeVersion' | 'work.DeprecateBriefTypeVersion' | 'work.RetireBriefTypeVersion', to: PluginVersionStatus) {
  return defineCommand({
    name,
    input: z.object({ versionId: z.uuid() }),
    output: z.object({ versionId: z.uuid(), status: z.enum(['registered', 'active', 'deprecated', 'retired']) }),
    consequential: false,
    errors: [WORK_ERRORS.rendererUnresolved.code, WORK_ERRORS.configsStillPublished.code, WORK_ERRORS.invalidTransition.code],
    authorize: (actor: ActorContext) => isStaffWith(actor, ['qa_lead']),
    handler: async (ctx: CommandContext, input: { versionId: string }) =>
      ctx.asWriter('work', async (w) => {
        const v = (await pluginVersions(w)).find((x) => x.id === input.versionId);
        if (!v) return failNotFound();
        if (!canTransition(PLUGIN_VERSION_TRANSITIONS, v.status, to)) return failTransition(v.status, to);
        if (to === 'active' && pluginByKey(v.validatorKey) === null) return fail(WORK_ERRORS.rendererUnresolved);
        if (to === 'retired' && (await publishedConfigsOfVersion(w, v.id)) > 0) return fail(WORK_ERRORS.configsStillPublished);
        if (!(await setPluginVersionStatus(w, v.id, v.status, to))) return failTransition(v.status, to);
        if (to === 'active') {
          const type = (await briefTypes(w)).find((t) => t.id === v.briefTypeId);
          const current = (await pluginVersions(w)).find((x) => x.id === type?.currentVersionId);
          if (!current || current.major <= v.major) await setCurrentVersion(w, v.briefTypeId, v.id);
        }
        await ctx.recordAudit({ action: 'config_change', objectType: 'brief_type_version', objectId: v.id, details: { status: to, version: `${v.code}@${v.version}` } });
        return ok({ versionId: v.id, status: to });
      }),
  });
}

export const ActivateBriefTypeVersion = lifecycle('work.ActivateBriefTypeVersion', 'active');
export const DeprecateBriefTypeVersion = lifecycle('work.DeprecateBriefTypeVersion', 'deprecated');
export const RetireBriefTypeVersion = lifecycle('work.RetireBriefTypeVersion', 'retired');

/** Staff `brief_configs:write` (delivery lead) or a lab member with 13's `standards:write` on the tenant. */
function mayWriteConfigs(actor: ActorContext): boolean {
  return isStaffWith(actor, ['delivery_lead']) || (actor.kind === 'lab_member' && actor.userId !== null);
}

/**
 * The scope half of `mayWriteConfigs`, for both actor kinds — `items.ts` `canWriteItems` is the same shape.
 *
 * `mayWriteConfigs` tests `actor.staffRoles`, which `activeStaffRoleCodes` builds without reading `client_scope`
 * or the session's `aal`, so a `delivery_lead` scoped to one lab satisfied it for every lab: `labOrgId` is
 * caller-supplied and the old `labMayWrite` returned true for any non-lab_member. `app.staff_can` asks the grant
 * instead, which carries both the client scope and the `aal2` requirement. A null `labOrgId` (the `qualification`
 * and `calibration_set` scopes) satisfies the scope clause for any holder of the permission, as it does in the
 * policies.
 */
async function mayWriteScope(ctx: CommandContext, labOrgId: string | null): Promise<boolean> {
  if (ctx.actor.kind === 'staff') {
    const rows = await sqlOf(ctx.tx)<{ ok: boolean }[]>`select app.staff_can('brief_configs:write', ${labOrgId}::uuid) as ok`;
    return rows[0]?.ok === true;
  }
  if (ctx.actor.kind !== 'lab_member') return true;
  if (labOrgId === null) return false;
  const rows = await sqlOf(ctx.tx)<{ ok: boolean }[]>`select app.has_lab_permission(${labOrgId}::uuid, 'standards:write') as ok`;
  return rows[0]?.ok === true;
}

export const DraftBriefConfigVersion = defineCommand({
  name: 'work.DraftBriefConfigVersion',
  input: z.object({
    scopeType: z.enum(['engagement', 'qualification', 'calibration_set']),
    scopeId: z.uuid(),
    labOrgId: z.uuid().nullable(),
    briefTypeVersionId: z.uuid(),
    config: z.record(z.string(), z.unknown()),
    estimateMinSeconds: z.number().int().positive(),
    estimateMaxSeconds: z.number().int().positive(),
    idleHoldMinutes: z.number().int().positive().nullable().default(null),
    mobileOk: z.boolean().default(false),
    requiresAttestation: z.boolean().default(false),
    allowDeviceCache: z.boolean().default(true),
    authoringsPerItem: z.number().int().min(1).max(5).default(1),
    clauseIds: z.array(z.uuid()).max(500).default([]),
    validatedStandardVersionId: z.uuid().nullable().default(null),
  }),
  output: z.object({ configVersionId: z.uuid(), versionNo: z.number().int().positive() }),
  consequential: false,
  errors: [WORK_ERRORS.configInvalid.code, WORK_ERRORS.clauseNotInStandard.code],
  authorize: mayWriteConfigs,
  handler: async (ctx, input) => {
    if (input.estimateMaxSeconds < input.estimateMinSeconds) return fail({ ...WORK_ERRORS.configInvalid, details: { field: 'estimate' } });
    if (input.scopeType === 'engagement' && input.labOrgId === null) return fail({ ...WORK_ERRORS.configInvalid, details: { field: 'lab_org_id' } });
    if (!(await mayWriteScope(ctx, input.labOrgId))) return fail(WORK_ERRORS.forbidden);
    const versionRow = (await pluginVersions(ctx.tx)).find((v) => v.id === input.briefTypeVersionId);
    if (!versionRow || versionRow.status === 'retired') return fail({ ...WORK_ERRORS.configInvalid, details: { field: 'brief_type_version_id' } });
    const plugin = pluginByKey(versionRow.validatorKey);
    if (!plugin) return fail(WORK_ERRORS.rendererUnresolved);
    const parsed = plugin.configSchema.safeParse(input.config);
    if (!parsed.success) return fail({ ...WORK_ERRORS.configInvalid, details: { issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) as never } });
    if (input.clauseIds.length > 0) {
      if (input.validatedStandardVersionId === null) return fail(WORK_ERRORS.clauseNotInStandard);
      const standard = await standardVersion(ctx.query, ctx.tx, { standardVersionId: input.validatedStandardVersionId });
      if (!standard.ok) return fail({ ...WORK_ERRORS.standardUnresolved, details: { cause: standard.code } });
      const known = new Set<string>(standard.value.clauses.map((c) => toUuid(c.clauseId)));
      if (input.clauseIds.some((c) => !known.has(c))) return fail(WORK_ERRORS.clauseNotInStandard);
    }
    return ctx.asWriter('work', async (w) => {
      const versionNo = await nextConfigVersionNo(w, input.scopeType, input.scopeId, versionRow.briefTypeId);
      const id = await insertConfig(w, {
        labOrgId: input.labOrgId,
        scopeType: input.scopeType,
        scopeId: input.scopeId,
        briefTypeId: versionRow.briefTypeId,
        briefTypeVersionId: versionRow.id,
        versionNo,
        config: parsed.data as unknown as Record<string, unknown>,
        configSchemaVersion: plugin.major,
        configSha256: await sha256Hex(canonicalJson(parsed.data)),
        clauseIds: input.clauseIds,
        validatedStandardVersionId: input.validatedStandardVersionId,
        estimateMinSeconds: input.estimateMinSeconds,
        estimateMaxSeconds: input.estimateMaxSeconds,
        idleHoldMinutes: input.idleHoldMinutes,
        mobileOk: input.mobileOk,
        requiresAttestation: input.requiresAttestation,
        allowDeviceCache: input.allowDeviceCache,
        authoringsPerItem: input.authoringsPerItem,
      });
      await ctx.recordAudit({ action: 'create', objectType: 'brief_config_version', objectId: id, labOrgId: input.labOrgId, details: { version_no: versionNo } });
      return ok({ configVersionId: id, versionNo });
    });
  },
});

/**
 * work.PublishBriefConfigVersion (§3.4, C3, I3). Publish when the engagement has not opened, or the change is
 * presentation or estimate only. A `judgment` change on an open engagement is `scheduled` behind 13's Standard
 * release and records a Decision Record `CONFIG/publish` (second approver per D-44); it becomes published when the
 * release takes effect. An engagement whose status cannot be read is treated as open (fail closed).
 */
export const PublishBriefConfigVersion = defineCommand({
  name: 'work.PublishBriefConfigVersion',
  input: z.object({
    configVersionId: z.uuid(),
    changeClass: z.enum(['initial', 'presentation_only', 'estimate_only', 'judgment']),
    standardReleaseId: z.uuid().nullable().default(null),
    // `FAMILY/code`: `standing._record_decision` splits the reason code on `/` to resolve it in the published
    // taxonomy (18 §2.2), so the old default `CONFIG-PUBLISH` could never resolve and every judgment publish
    // failed with `STANDING.REASON_CODE_NOT_CURRENT` once the action itself was catalogued.
    reasonCode: z.string().min(1).default('CONFIG/publish'),
    reasoning: z.string().trim().min(1).max(2000).optional(),
    secondApproverUserId: z.uuid().optional(),
  }),
  output: z.object({ configVersionId: z.uuid(), status: z.enum(['published', 'scheduled']) }),
  consequential: false,
  errors: [WORK_ERRORS.configChangeRequiresRelease.code, WORK_ERRORS.clauseNotInStandard.code, WORK_ERRORS.invalidTransition.code],
  authorize: mayWriteConfigs,
  handler: async (ctx, input) => {
    const config = await findConfig(ctx.tx, input.configVersionId);
    if (!config) return failNotFound();
    if (!(await mayWriteScope(ctx, config.labOrgId))) return fail(WORK_ERRORS.forbidden);
    if (config.status !== 'draft') return failTransition(config.status, 'published');
    const previous = await publishedConfig(ctx.tx, config.scopeType, config.scopeId, config.briefTypeId);
    if (input.changeClass === 'initial' && previous) return fail({ ...WORK_ERRORS.configInvalid, details: { field: 'change_class' } });

    let open = false;
    if (config.scopeType === 'engagement' && previous) {
      const terms = await engagementTerms(ctx.query, ctx.tx, { engagementId: config.scopeId });
      open = !terms.ok || terms.value.status === 'open' || terms.value.status === 'active';
    }
    const needsRelease = open && input.changeClass === 'judgment';
    if (needsRelease && input.standardReleaseId === null) return fail(WORK_ERRORS.configChangeRequiresRelease);

    return ctx.asWriter('work', async (w) => {
      if (needsRelease) {
        const dr = await ctx.recordDecision({
          action: 'CONFIG/publish',
          reasonCode: input.reasonCode,
          reasoning: input.reasoning ?? 'A judgment change to the brief configuration of an open engagement, carried by a Standard release.',
          subject: { type: 'brief_config_version', id: config.id },
          ...(config.labOrgId ? { labOrgId: config.labOrgId } : {}),
          commitments: ['C3'],
          ...(input.secondApproverUserId ? { secondApproverUserId: input.secondApproverUserId } : {}),
        });
        if (!dr.ok) return dr;
        const moved = await setConfigStatus(w, config.id, ['draft'], { status: 'scheduled', changeClass: 'judgment', publishedAt: ctx.now, publishedBy: ctx.actor.userId, effectiveAt: ctx.now, standardReleaseId: input.standardReleaseId, decisionRecordId: toUuid(dr.value.decisionRecordId) });
        if (!moved) return failTransition(config.status, 'scheduled');
        await ctx.recordAudit({ action: 'publish', objectType: 'brief_config_version', objectId: config.id, labOrgId: config.labOrgId, decisionRecordId: dr.value.decisionRecordId, details: { status: 'scheduled' } });
        return ok({ configVersionId: config.id, status: 'scheduled' as const });
      }
      if (previous) await setConfigStatus(w, previous.id, ['published'], { status: 'superseded' });
      const moved = await setConfigStatus(w, config.id, ['draft'], { status: 'published', changeClass: input.changeClass, publishedAt: ctx.now, publishedBy: ctx.actor.userId, effectiveAt: ctx.now });
      if (!moved) return failTransition(config.status, 'published');
      const emitted = await ctx.emit(
        WorkBriefConfigPublished,
        { config_version_id: typed.config(config.id), scope: { type: config.scopeType, id: config.scopeId }, brief_type: config.briefTypeCode, change_class: input.changeClass, standard_release_id: null },
        { aggregateId: config.id, tenantId: config.labOrgId },
      );
      if (!emitted.ok) return emitted;
      await ctx.recordAudit({ action: 'publish', objectType: 'brief_config_version', objectId: config.id, labOrgId: config.labOrgId, details: { status: 'published', change_class: input.changeClass } });
      return ok({ configVersionId: config.id, status: 'published' as const });
    });
  },
});

/** RetireBriefConfigVersion (§3.4): only when no queued item still references it (engagement closed). */
export const RetireBriefConfigVersion = defineCommand({
  name: 'work.RetireBriefConfigVersion',
  input: z.object({ configVersionId: z.uuid() }),
  output: z.object({ configVersionId: z.uuid(), status: z.literal('retired') }),
  consequential: false,
  errors: [WORK_ERRORS.invalidTransition.code],
  authorize: (actor) => mayWriteConfigs(actor) || isSystemActor(actor),
  handler: async (ctx, input) =>
    ctx.asWriter('work', async (w) => {
      const config = await findConfig(w, input.configVersionId);
      if (!config) return failNotFound();
      // `findConfig` runs as `writer_work`, whose select policy is `using (true)`, so nothing above this has
      // checked the tenant: the lab half of `mayWriteConfigs` admits any lab member, and the staff half any
      // delivery_lead. `app.staff_can` is security definer over the request's claims, so it answers the same
      // inside `asWriter`; a system actor holds no grant and is scoped by its own authorisation.
      if (!isSystemActor(ctx.actor) && !(await mayWriteScope(ctx, config.labOrgId))) return fail(WORK_ERRORS.forbidden);
      if (!canTransition(CONFIG_TRANSITIONS, config.status, 'retired')) return failTransition(config.status, 'retired');
      if ((await queuedItemsUsingConfig(w, config.id)) > 0) return failTransition(config.status, 'retired');
      if (!(await setConfigStatus(w, config.id, ['published'], { status: 'retired' }))) return failTransition(config.status, 'retired');
      return ok({ configVersionId: config.id, status: 'retired' as const });
    }),
});

/** `labs.standard_release.effective` (§4.11): scheduled configurations of the release become published; pins unchanged. */
export const ActivateScheduledConfigs = defineCommand({
  name: 'work.ActivateScheduledConfigs',
  input: z.object({ standardReleaseId: z.string().min(1) }),
  output: z.object({ published: z.number().int().nonnegative() }),
  consequential: false,
  authorize: isSystemActor,
  handler: async (ctx, input) =>
    ctx.asWriter('work', async (w) => {
      let published = 0;
      for (const c of await configsByRelease(w, toUuid(input.standardReleaseId), 'scheduled')) {
        const previous = await publishedConfig(w, c.scopeType, c.scopeId, c.briefTypeId);
        if (previous) await setConfigStatus(w, previous.id, ['published'], { status: 'superseded' });
        if (await setConfigStatus(w, c.id, ['scheduled'], { status: 'published', effectiveAt: ctx.now })) {
          published += 1;
          const e = await ctx.emit(
            WorkBriefConfigPublished,
            { config_version_id: typed.config(c.id), scope: { type: c.scopeType, id: c.scopeId }, brief_type: c.briefTypeCode, change_class: 'judgment', standard_release_id: c.standardReleaseId },
            { aggregateId: c.id, tenantId: c.labOrgId },
          );
          if (!e.ok) return e;
        }
      }
      return ok({ published });
    }),
});

/** `labs.standard_release.withdrawn` (§11 Q-C4): scheduled configurations of the release go back to draft. */
export const UnscheduleConfigs = defineCommand({
  name: 'work.UnscheduleConfigs',
  input: z.object({ standardReleaseId: z.string().min(1) }),
  output: z.object({ unscheduled: z.number().int().nonnegative() }),
  consequential: false,
  authorize: isSystemActor,
  handler: async (ctx, input) =>
    ctx.asWriter('work', async (w) => {
      let n = 0;
      for (const c of await configsByRelease(w, toUuid(input.standardReleaseId), 'scheduled')) if (await setConfigStatus(w, c.id, ['scheduled'], { status: 'draft' })) n += 1;
      return ok({ unscheduled: n });
    }),
});

