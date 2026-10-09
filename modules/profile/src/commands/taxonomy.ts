/**
 * Expertise taxonomy and registries (11 §3.7, §3.8; D-46, D-42): DraftTaxonomyVersion, PublishTaxonomyVersion,
 * ResolveTaxonomySuggestion, UpsertRegistry, SetRegistryCoverage, RetireRegistry and the health-check status writer.
 * Staff `taxonomy:configure` (supply ops); retirements need a second person.
 */
import { defineCommand, fail, isSystem, ok } from '@pantheons/kernel';
import { ProfileRegistryCoverageChanged, ProfileTaxonomyVersionPublished } from '@pantheons/contracts/profile';
import { z } from 'zod';
import { PROFILE_ERRORS } from '../domain/errors';
import { checkPublish, SLUG_PATTERN, type TaxonomyChange } from '../domain/taxonomy';
import {
  defaultCoverageWithoutReplacement,
  draftVersion,
  endCoverageForRegistry,
  fieldBySlug,
  fieldInUseCount,
  findCredentialType,
  findRegistry,
  insertCredentialType,
  insertField,
  markPublished,
  maxVersionNo,
  renameField,
  retireCredentialType,
  retireField,
  setRegistryStatus,
  slugsExisting,
  supersedePublished,
  upsertCoverage,
  upsertDraft,
  upsertRegistry,
} from '../infra/taxonomy-repo';
import { resolveSuggestion } from '../infra/sections-repo';
import { isStaffWith, staffCan } from './authorize';
import { tid } from './support';

/** API registry adapters this build ships (none is contracted at MVP, D-42). */
export const KNOWN_REGISTRY_ADAPTERS: readonly string[] = [];

export const CHECK_REGISTRY_HEALTH_JOB = 'profile.check_registry_health';

const change = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('add_field'), slug: z.string().regex(SLUG_PATTERN).max(120), label: z.string().trim().min(1).max(120), parentSlug: z.string().nullable(), synonyms: z.array(z.string().trim().min(1).max(60)).max(20).default([]) }),
  z.object({ kind: z.literal('rename_field'), slug: z.string(), label: z.string().trim().min(1).max(120) }),
  z.object({ kind: z.literal('retire_field'), slug: z.string() }),
  z.object({
    kind: z.literal('add_credential_type'),
    slug: z.string().regex(/^[a-z][a-z0-9_]{1,60}$/),
    label: z.string().trim().min(1).max(200),
    category: z.enum(['licence', 'board_certification', 'degree', 'bar_admission', 'professional_certification', 'employment', 'other']),
    hasExpiry: z.boolean(),
    requiresNumber: z.boolean(),
  }),
  z.object({ kind: z.literal('retire_credential_type'), slug: z.string() }),
]);
type Change = z.infer<typeof change>;

const configures = async (tx: Parameters<typeof staffCan>[0]) => staffCan(tx, 'taxonomy:configure');

/** profile.DraftTaxonomyVersion: one draft at a time; its change set is stored and applied on publish. */
export const DraftTaxonomyVersion = defineCommand({
  name: 'profile.DraftTaxonomyVersion',
  input: z.object({ changeSummary: z.string().trim().min(1).max(2000), changes: z.array(change).min(1).max(200) }),
  output: z.object({ versionNo: z.number().int() }),
  consequential: false,
  errors: [PROFILE_ERRORS.taxonomySlugConflict.code],
  authorize: isStaffWith('supply_ops'),
  handler: async (ctx, input) => {
    if (!(await configures(ctx.tx))) return fail({ code: 'PROFILE.FORBIDDEN', category: 'forbidden' });
    const existing = await draftVersion(ctx.tx);
    const versionNo = existing?.versionNo ?? (await maxVersionNo(ctx.tx)) + 1;
    const slugs = await slugsExisting(ctx.tx);
    const check = checkPublish(input.changes as TaxonomyChange[], slugs, ctx.actor.userId as string, null);
    if (check === 'slug_conflict') return fail(PROFILE_ERRORS.taxonomySlugConflict);
    return ctx.asWriter('profile', async (w) => {
      await upsertDraft(w, versionNo, input.changeSummary, input.changes);
      await ctx.recordAudit({ action: 'edit', objectType: 'taxonomy_version', objectId: null, details: { version_no: versionNo, changes: input.changes.length } });
      return ok({ versionNo });
    });
  },
});

/**
 * profile.PublishTaxonomyVersion (11 §3.7): slugs unique; retirements need an approver who is not the publisher; a field
 * still held as a current-practice field cannot be retired (practitioners are prompted to choose a replacement first).
 */
export const PublishTaxonomyVersion = defineCommand({
  name: 'profile.PublishTaxonomyVersion',
  input: z.object({ approverUserId: z.uuid().nullable().default(null) }),
  output: z.object({ versionNo: z.number().int(), added: z.number().int(), retired: z.number().int() }),
  consequential: false,
  errors: [PROFILE_ERRORS.taxonomySlugConflict.code, PROFILE_ERRORS.fieldInUse.code, PROFILE_ERRORS.sameApprover.code],
  authorize: isStaffWith('supply_ops'),
  handler: async (ctx, input) => {
    if (!(await configures(ctx.tx))) return fail({ code: 'PROFILE.FORBIDDEN', category: 'forbidden' });
    const draft = await draftVersion(ctx.tx);
    if (!draft) return fail(PROFILE_ERRORS.notFound);
    const changes = z.array(change).parse(draft.changes) as Change[];
    const check = checkPublish(changes as TaxonomyChange[], await slugsExisting(ctx.tx), ctx.actor.userId as string, input.approverUserId);
    if (check === 'slug_conflict') return fail(PROFILE_ERRORS.taxonomySlugConflict);
    if (check === 'approver_required' || check === 'same_approver') return fail({ ...PROFILE_ERRORS.sameApprover, details: { reason: check } });
    for (const c of changes) if (c.kind === 'retire_field' && (await fieldInUseCount(ctx.tx, c.slug)) > 0) return fail({ ...PROFILE_ERRORS.fieldInUse, details: { slug: c.slug } });
    return ctx.asWriter('profile', async (w) => {
      let added = 0;
      let retired = 0;
      for (const c of changes) {
        switch (c.kind) {
          case 'add_field': {
            const parent = c.parentSlug ? await fieldBySlug(w, c.parentSlug) : null;
            if (c.parentSlug && !parent) return fail({ ...PROFILE_ERRORS.notFound, details: { parentSlug: c.parentSlug } });
            await insertField(w, { parentId: parent?.id ?? null, slug: c.slug, label: c.label, synonyms: c.synonyms, depth: parent ? parent.depth + 1 : 0, versionNo: draft.versionNo });
            added += 1;
            break;
          }
          case 'rename_field':
            await renameField(w, c.slug, c.label);
            break;
          case 'retire_field':
            await retireField(w, c.slug, draft.versionNo);
            retired += 1;
            break;
          case 'add_credential_type':
            await insertCredentialType(w, { code: c.slug, label: c.label, category: c.category, hasExpiry: c.hasExpiry, requiresNumber: c.requiresNumber, countsForCredVer: c.category !== 'employment', versionNo: draft.versionNo });
            added += 1;
            break;
          case 'retire_credential_type':
            await retireCredentialType(w, c.slug, draft.versionNo);
            retired += 1;
            break;
        }
      }
      await supersedePublished(w);
      await markPublished(w, draft.id, ctx.actor.userId as string, input.approverUserId);
      await ctx.recordAudit({ action: 'publish', objectType: 'taxonomy_version', objectId: draft.id, details: { version_no: draft.versionNo, added, retired } });
      const e = await ctx.emit(ProfileTaxonomyVersionPublished, { version_no: draft.versionNo, added, retired }, { aggregateId: draft.id });
      return e.ok ? ok({ versionNo: draft.versionNo, added, retired }) : e;
    });
  },
});

/** profile.ResolveTaxonomySuggestion (A-04 coverage tab): accepted, merged into a field, or declined. */
export const ResolveTaxonomySuggestion = defineCommand({
  name: 'profile.ResolveTaxonomySuggestion',
  input: z.object({ suggestionId: z.uuid(), outcome: z.enum(['accepted', 'merged', 'declined']), fieldId: z.uuid().nullable().default(null), versionNo: z.number().int().positive().nullable().default(null) }),
  output: z.object({ resolved: z.literal(true) }),
  consequential: false,
  authorize: isStaffWith('supply_ops'),
  handler: async (ctx, input) => {
    if (!(await configures(ctx.tx))) return fail({ code: 'PROFILE.FORBIDDEN', category: 'forbidden' });
    if (input.outcome !== 'declined' && input.fieldId === null) return fail({ code: 'PROFILE.INPUT_INVALID', category: 'validation', details: { missing: ['fieldId'] } });
    return ctx.asWriter('profile', async (w) => {
      const r = await resolveSuggestion(w, input.suggestionId, input.outcome, input.fieldId, input.versionNo, ctx.actor.userId as string);
      if (!r) return fail(PROFILE_ERRORS.notFound);
      await ctx.recordAudit({ action: 'edit', objectType: 'taxonomy_suggestion', objectId: input.suggestionId, subjectPractitionerId: r.practitionerId, details: { outcome: input.outcome } });
      return ok({ resolved: true as const });
    });
  },
});

/** profile.UpsertRegistry: an API registry needs a shipped adapter (PROFILE.ADAPTER_UNKNOWN). */
export const UpsertRegistry = defineCommand({
  name: 'profile.UpsertRegistry',
  input: z.object({
    registryId: z.uuid().nullable().default(null),
    name: z.string().trim().min(1).max(200),
    jurisdictionCode: z.string().regex(/^[A-Z]{2}(-[A-Z0-9]{1,3})?$/),
    kind: z.enum(['api', 'manual_lookup', 'issuer_email', 'verification_service']),
    adapterKey: z.string().regex(/^[a-z][a-z0-9_.-]{1,80}$/).nullable().default(null),
    lookupUrl: z.string().max(500).regex(/^https:\/\//).nullable().default(null),
    requiresPaidContract: z.boolean().default(false),
  }),
  output: z.object({ registryId: z.uuid() }),
  consequential: false,
  errors: [PROFILE_ERRORS.adapterUnknown.code],
  authorize: isStaffWith('supply_ops'),
  handler: async (ctx, input) => {
    if (!(await configures(ctx.tx))) return fail({ code: 'PROFILE.FORBIDDEN', category: 'forbidden' });
    if (input.kind === 'api' && (input.adapterKey === null || !KNOWN_REGISTRY_ADAPTERS.includes(input.adapterKey))) return fail(PROFILE_ERRORS.adapterUnknown);
    return ctx.asWriter('profile', async (w) => {
      const id = await upsertRegistry(w, { id: input.registryId, name: input.name, jurisdictionCode: input.jurisdictionCode, kind: input.kind, adapterKey: input.adapterKey, lookupUrl: input.lookupUrl, requiresPaidContract: input.requiresPaidContract });
      if (!id) return fail(PROFILE_ERRORS.notFound);
      await ctx.recordAudit({ action: input.registryId ? 'edit' : 'create', objectType: 'registry', objectId: id, details: { kind: input.kind } });
      return ok({ registryId: id });
    });
  },
});

/** profile.SetRegistryCoverage: what a registry covers per credential type and jurisdiction (A-04 coverage, E-03, M-37). */
export const SetRegistryCoverage = defineCommand({
  name: 'profile.SetRegistryCoverage',
  input: z.object({
    credentialTypeId: z.uuid(),
    registryId: z.uuid().nullable(),
    jurisdictionCode: z.string().regex(/^[A-Z]{2}(-[A-Z0-9]{1,3})?$/),
    method: z.enum(['registry_api', 'registry_manual', 'issuer_email', 'document_review']),
    expectedTurnaroundHours: z.number().int().positive().max(24 * 60).nullable(),
    isDefault: z.boolean(),
  }),
  output: z.object({ coverageId: z.uuid() }),
  consequential: false,
  authorize: isStaffWith('supply_ops'),
  handler: async (ctx, input) => {
    if (!(await configures(ctx.tx))) return fail({ code: 'PROFILE.FORBIDDEN', category: 'forbidden' });
    if (!(await findCredentialType(ctx.tx, input.credentialTypeId))) return fail(PROFILE_ERRORS.notFound);
    if (input.registryId === null && input.method !== 'document_review') return fail({ code: 'PROFILE.INPUT_INVALID', category: 'validation' });
    if (input.registryId) {
      const r = await findRegistry(ctx.tx, input.registryId);
      if (!r || r.status === 'retired') return fail(PROFILE_ERRORS.notFound);
      if (input.method === 'registry_api' && r.kind !== 'api') return fail(PROFILE_ERRORS.adapterUnknown);
    }
    return ctx.asWriter('profile', async (w) => {
      const id = await upsertCoverage(w, input);
      await ctx.recordAudit({ action: 'edit', objectType: 'registry_coverage', objectId: id, details: { method: input.method } });
      const e = await ctx.emit(ProfileRegistryCoverageChanged, { credential_type_id: tid('cty', input.credentialTypeId), jurisdiction_code: input.jurisdictionCode }, { aggregateId: input.credentialTypeId });
      return e.ok ? ok({ coverageId: id }) : e;
    });
  },
});

/** profile.RetireRegistry: not while it is the only default coverage for a type and jurisdiction. */
export const RetireRegistry = defineCommand({
  name: 'profile.RetireRegistry',
  input: z.object({ registryId: z.uuid() }),
  output: z.object({ coverageEnded: z.number().int() }),
  consequential: false,
  authorize: isStaffWith('supply_ops'),
  handler: async (ctx, input) => {
    if (!(await configures(ctx.tx))) return fail({ code: 'PROFILE.FORBIDDEN', category: 'forbidden' });
    const r = await findRegistry(ctx.tx, input.registryId);
    if (!r || r.status === 'retired') return fail(PROFILE_ERRORS.notFound);
    if ((await defaultCoverageWithoutReplacement(ctx.tx, r.id)) > 0) return fail({ code: 'PROFILE.COVERAGE_WITHOUT_REPLACEMENT', category: 'precondition' });
    return ctx.asWriter('profile', async (w) => {
      await setRegistryStatus(w, r.id, 'retired');
      const n = await endCoverageForRegistry(w, r.id);
      await ctx.recordAudit({ action: 'edit', objectType: 'registry', objectId: r.id, details: { change: 'retired' } });
      return ok({ coverageEnded: n });
    });
  },
});

/** Health-check status writer (job `profile.check_registry_health`, 11 §3.8): audit and analytics only. */
export const SetRegistryHealth = defineCommand({
  name: 'profile.SetRegistryHealth',
  input: z.object({ registryId: z.uuid(), status: z.enum(['active', 'degraded', 'down']) }),
  output: z.object({ changed: z.boolean() }),
  consequential: false,
  authorize: (actor) => isSystem(actor, CHECK_REGISTRY_HEALTH_JOB),
  handler: async (ctx, input) =>
    ctx.asWriter('profile', async (w) => {
      const changed = await setRegistryStatus(w, input.registryId, input.status);
      if (changed) await ctx.recordAudit({ action: 'edit', objectType: 'registry', objectId: input.registryId, details: { status: input.status } });
      return ok({ changed });
    }),
});
