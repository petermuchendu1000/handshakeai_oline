/**
 * The MDX publish pipeline commands (23 §3.1, §3.2, §4.1, §5.1): `DraftDocument`, `PublishDocument`,
 * `RetireDocument`, `CreateRedirect`, the post-deploy `SyncContentRelease` and the `content.publish_scheduled` job.
 *
 * Merge is publish (§4.1 step 4). The sync passes the facts CI computed from the source; this module re-checks the
 * ones that are invariants rather than trusting the manifest: the lint report has no errors, every embedded metric
 * key resolves in 20, every gate key is registered, every consent the version relies on is active, and the
 * approver maps to a staff member (`CONTENT.APPROVER_UNKNOWN`, 35 R-089).
 */
import { defineCommand, ok, type CommandContext, type Result } from '@pantheons/kernel';
import {
  CONTENT_AUDIENCES, CONTENT_DOCUMENT_TYPES, CONTENT_HELP_CATEGORIES, ContentDocumentPublished, ContentDocumentRetired,
  figureDefinitionRefSchema,
} from '@pantheons/contracts/content';
import { GetLedgerFigure } from '@pantheons/contracts/ledger';
import { z } from 'zod';
import { lintReport } from '../domain/lint';
import { RETIRE_REASON_TO_REDIRECT_REASON, resolveTarget } from '../domain/redirects';
import { findConsentsByIds } from '../infra/consents-repo';
import {
  findCurrentVersion, findDocumentById, findDocumentByRoute, findDocumentBySourcePath, findVersionBySourceSha,
  insertDocument, insertVersion, listActiveRedirects, listScheduledDue, nextVersionNo, publishDocumentRow,
  retireDocumentRow, supersedePreviousVersions, updateDocumentRegistry, upsertRedirect,
} from '../infra/documents-repo';
import { findGatesByKeys } from '../infra/gates-repo';
import { staffMemberForGithubLogin } from '../infra/staff';
import { revalidate } from '../infra/runtime';
import { CONTENT_ERRORS, fail, isAnySystem, isStaffWith, param, typed } from './_support';

const sha256 = z.string().regex(/^[0-9a-f]{64}$/);
const civilDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const pageId = z.string().regex(/^[MSL]-[0-9]{2}$/);

/** The facts CI puts in the manifest for one source file (§4.1). */
export const manifestEntrySchema = z.object({
  sourcePath: z.string().regex(/^content\/.+/).max(300),
  type: z.enum(CONTENT_DOCUMENT_TYPES),
  route: z.string().regex(/^\//).max(300),
  slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(120).nullable().default(null),
  locale: z.string().default('en'),
  pageId: pageId.nullable().default(null),
  audience: z.enum(CONTENT_AUDIENCES),
  fieldId: z.uuid().nullable().default(null),
  helpCategory: z.enum(CONTENT_HELP_CATEGORIES).nullable().default(null),
  contextPageIds: z.array(z.string().regex(/^[MESWLA]-[0-9]{2}$/)).default([]),
  isCandid: z.boolean().default(false),
  faqSection: z.string().max(120).nullable().default(null),
  ownerGithubLogin: z.string().max(39).nullable().default(null),
  ownerStaffId: z.uuid().nullable().default(null),
  reviewByOn: civilDate,
  isIndexable: z.boolean().default(true),
  isOutcomesStudy: z.boolean().default(false),
  publishAt: z.iso.datetime({ offset: true }).nullable().default(null),
  removed: z.boolean().default(false),
  title: z.string().min(1).max(200),
  summary: z.string().max(400).nullable().default(null),
  frontmatter: z.record(z.string(), z.unknown()).default({}),
  bodyText: z.string(),
  sourceSha256: sha256,
  compiledSha256: sha256,
  ledgerMetricKeys: z.array(z.string()).default([]),
  figureDefinitionRefs: z.array(figureDefinitionRefSchema).default([]),
  benchmarkVersionIds: z.array(z.uuid()).default([]),
  copyGateKeys: z.array(z.string()).default([]),
  consentIds: z.array(z.uuid()).default([]),
  mediaAssetIds: z.array(z.uuid()).default([]),
  accountPanels: z.array(z.string()).default([]),
  authors: z.array(z.object({ kind: z.enum(['staff', 'practitioner']), ref: z.string().nullable().default(null), displayName: z.string(), field: z.string().nullable().default(null), level: z.string().nullable().default(null) })).default([]),
  readingMinutes: z.number().int().positive().nullable().default(null),
  lintFindings: z.array(z.object({ rule: z.string(), severity: z.enum(['error', 'warning']), message: z.string(), line: z.number().int(), column: z.number().int(), match: z.string() })).default([]),
  approverGithubLogin: z.string().max(39).nullable().default(null),
  approvedByStaffId: z.uuid().nullable().default(null),
  correctionNote: z.string().max(500).nullable().default(null),
  retireMode: z.enum(['redirect', 'gone']).nullable().default(null),
  retireReason: z.enum(['replaced', 'consent_withdrawn', 'outdated', 'legal', 'client_request']).nullable().default(null),
  successorRoute: z.string().nullable().default(null),
});
export type ManifestEntry = z.output<typeof manifestEntrySchema>;

/**
 * The work of `DraftDocument`, shared with `SyncContentRelease` (a command handler cannot call another command:
 * `ctx.command` is the running command's name, not a runner).
 */
async function draftEntry(ctx: CommandContext, e: ManifestEntry): Promise<Result<{ documentId: string; created: boolean }>> {
  {
    const existing = await findDocumentBySourcePath(ctx.tx, e.sourcePath);
    if (!existing) {
      const atRoute = await findDocumentByRoute(ctx.tx, e.route, e.locale);
      if (atRoute) return fail({ ...CONTENT_ERRORS.routeTaken, details: { route: e.route } });
    }
    const owner = await resolveStaff(ctx, e.ownerStaffId, e.ownerGithubLogin);
    if (!owner.ok) return owner;
    return ctx.asWriter('content', async (w) => {
      if (existing) {
        await updateDocumentRegistry(w, existing.id, {
          audience: e.audience, fieldId: e.fieldId, helpCategory: e.helpCategory, contextPageIds: e.contextPageIds,
          isCandid: e.isCandid, faqSection: e.faqSection, ownerStaffId: owner.value, reviewByOn: e.reviewByOn,
          isIndexable: e.isIndexable, isOutcomesStudy: e.isOutcomesStudy,
        });
        return ok({ documentId: existing.id, created: false });
      }
      const documentId = await insertDocument(w, {
        type: e.type, pageId: e.pageId, route: e.route, slug: e.slug, locale: e.locale, audience: e.audience,
        fieldId: e.fieldId, helpCategory: e.helpCategory, contextPageIds: e.contextPageIds, isCandid: e.isCandid,
        faqSection: e.faqSection, sourcePath: e.sourcePath, ownerStaffId: owner.value, reviewByOn: e.reviewByOn,
        isIndexable: e.isIndexable, status: e.publishAt !== null && e.publishAt > ctx.now ? 'scheduled' : 'scheduled',
        publishAt: e.publishAt, isOutcomesStudy: e.isOutcomesStudy,
      });
      await ctx.recordAudit({ action: 'create', objectType: 'document', objectId: documentId, details: { type: e.type, route: e.route } });
      return ok({ documentId, created: true });
    });
  }
}

export const DraftDocument = defineCommand({
  name: 'content.DraftDocument',
  input: z.object({ entry: manifestEntrySchema }),
  output: z.object({ documentId: z.uuid(), created: z.boolean() }),
  consequential: false,
  errors: ['CONTENT.ROUTE_TAKEN', 'CONTENT.APPROVER_UNKNOWN'],
  authorize: (actor) => isAnySystem(actor) || isStaffWith(actor, ['content_designer']),
  handler: (ctx, input) => draftEntry(ctx, input.entry),
});

async function publishEntry(ctx: CommandContext, input: { entry: ManifestEntry; release: string; gitCommitSha: string }): Promise<Result<{ documentId: string; versionId: string; versionNo: number; created: boolean }>> {
  {
    const e = input.entry;
    // 1. The lint report must carry no error (§4.1 step 2; CI already failed the build, this is the second gate).
    if (e.lintFindings.some((f) => f.severity === 'error')) {
      return fail({ ...CONTENT_ERRORS.lintFailed, details: { rules: [...new Set(e.lintFindings.filter((f) => f.severity === 'error').map((f) => f.rule))].join(', ') } });
    }
    // 2. The approver maps to a staff member (Q-CNT-4, 35 R-089).
    const approver = await resolveStaff(ctx, e.approvedByStaffId, e.approverGithubLogin);
    if (!approver.ok) return approver;
    const owner = await resolveStaff(ctx, e.ownerStaffId, e.ownerGithubLogin);
    if (!owner.ok) return owner;
    // 3. Every embedded Ledger metric key resolves in 20 (CNT-1, X11).
    for (const key of e.ledgerMetricKeys) {
      const figure = await ctx.query(GetLedgerFigure, ctx.tx, { key, scopeType: 'network', scopeKey: 'all' });
      if (!figure.ok) return fail({ ...CONTENT_ERRORS.metricUnknown, details: { metric: key, reason: figure.error.code } });
    }
    // 4. Every figure carries a definition_ref (35 R-030).
    if (e.ledgerMetricKeys.length + e.benchmarkVersionIds.length > 0 && e.figureDefinitionRefs.length === 0) {
      return fail({ ...CONTENT_ERRORS.metricUnknown, details: { reason: 'definition_ref_missing' } });
    }
    // 5. Every gate key is registered (CNT-2).
    const gates = await findGatesByKeys(ctx.tx, e.copyGateKeys);
    const missingGate = e.copyGateKeys.find((k) => !gates.some((g) => g.key === k));
    if (missingGate !== undefined) return fail({ ...CONTENT_ERRORS.gateUnknown, details: { gate: missingGate } });
    // 6. Every consent the version relies on is active (CNT-6).
    const consents = await findConsentsByIds(ctx.tx, e.consentIds);
    const today = ctx.now.slice(0, 10);
    const inactive = e.consentIds.find((id) => {
      const c = consents.find((x) => x.id === id);
      return c === undefined || c.status !== 'active' || (c.expiresOn !== null && c.expiresOn < today);
    });
    if (inactive !== undefined) return fail({ ...CONTENT_ERRORS.consentInactive, details: { consent: inactive } });

    const document = (await findDocumentBySourcePath(ctx.tx, e.sourcePath)) ?? null;
    if (document === null) return fail(CONTENT_ERRORS.notFound);
    // Idempotent on (document, source hash): a redeployed release republishes nothing.
    const already = await findVersionBySourceSha(ctx.tx, document.id, e.sourceSha256);
    if (already) return ok({ documentId: document.id, versionId: already.id, versionNo: already.versionNo, created: false });

    const lintRuleVersion = await param(ctx, 'content.lint_rule_version');
    if (!lintRuleVersion.ok) return lintRuleVersion;
    const frontmatterSchemaVersion = await param(ctx, 'content.frontmatter_schema_version');
    if (!frontmatterSchemaVersion.ok) return frontmatterSchemaVersion;
    const versionNo = await nextVersionNo(ctx.tx, document.id);
    return ctx.asWriter('content', async (w) => {
      await updateDocumentRegistry(w, document.id, {
        audience: e.audience, fieldId: e.fieldId, helpCategory: e.helpCategory, contextPageIds: e.contextPageIds,
        isCandid: e.isCandid, faqSection: e.faqSection, ownerStaffId: owner.value, reviewByOn: e.reviewByOn,
        isIndexable: e.isIndexable, isOutcomesStudy: e.isOutcomesStudy,
      });
      const versionId = await insertVersion(w, {
        documentId: document.id, versionNo, gitCommitSha: input.gitCommitSha, sourceSha256: e.sourceSha256,
        compiledSha256: e.compiledSha256, release: input.release, title: e.title, summary: e.summary,
        frontmatter: e.frontmatter, frontmatterSchemaVersion: frontmatterSchemaVersion.value, bodyText: e.bodyText,
        ledgerMetricKeys: e.ledgerMetricKeys, figureDefinitionRefs: e.figureDefinitionRefs,
        benchmarkVersionIds: e.benchmarkVersionIds, copyGateKeys: e.copyGateKeys, consentIds: e.consentIds,
        mediaAssetIds: e.mediaAssetIds, accountPanels: e.accountPanels, authors: e.authors,
        readingMinutes: e.readingMinutes, lintResult: lintReport(e.lintFindings as never),
        lintRuleVersion: lintRuleVersion.value, approvedByStaffId: approver.value, correctionNote: e.correctionNote,
      });
      await supersedePreviousVersions(w, document.id, versionId);
      await publishDocumentRow(w, document.id, versionId);
      await ctx.recordAudit({ action: 'publish', objectType: 'document_version', objectId: versionId, details: { route: document.route, version_no: versionNo, release: input.release } });
      const emitted = await ctx.emit(
        ContentDocumentPublished,
        {
          document_id: typed.document(document.id), version_id: typed.version(versionId), type: e.type,
          route: document.route,
          ...(e.fieldId ? { field_id: typed.field(e.fieldId) } : {}),
          ...(e.helpCategory ? { help_category: e.helpCategory } : {}),
        },
        { aggregateId: document.id },
      );
      if (!emitted.ok) return emitted;
      await revalidate([`route:${document.route}`, `list:${e.type}`, 'sitemap', ...e.ledgerMetricKeys.map((k) => `ledger:${k}`), ...e.copyGateKeys.map((k) => `gate:${k}`)]);
      return ok({ documentId: document.id, versionId, versionNo, created: true });
    });
  }
}

export const PublishDocument = defineCommand({
  name: 'content.PublishDocument',
  input: z.object({ entry: manifestEntrySchema, release: z.string().min(1).max(64), gitCommitSha: z.string().regex(/^[0-9a-f]{40}$/) }),
  output: z.object({ documentId: z.uuid(), versionId: z.uuid(), versionNo: z.number().int().positive(), created: z.boolean() }),
  consequential: false,
  errors: ['CONTENT.LINT_FAILED', 'CONTENT.METRIC_UNKNOWN', 'CONTENT.GATE_UNKNOWN', 'CONTENT.CONSENT_INACTIVE', 'CONTENT.APPROVER_UNKNOWN', 'CONTENT.NOT_FOUND'],
  authorize: (actor) => isAnySystem(actor) || isStaffWith(actor, ['content_designer', 'comms_editor']),
  handler: (ctx, input) => publishEntry(ctx, input),
});

async function retireEntry(ctx: CommandContext, input: { documentId: string; mode: 'redirect' | 'gone'; successorDocumentId: string | null; reason: 'replaced' | 'consent_withdrawn' | 'outdated' | 'legal' | 'client_request' }): Promise<Result<{ documentId: string; route: string; mode: 'redirect' | 'gone' }>> {
  {
    const document = await findDocumentById(ctx.tx, input.documentId);
    if (!document) return fail(CONTENT_ERRORS.notFound);
    // C22 (CNT-12): the outcomes study is corrected, never retired or hidden.
    if (document.isOutcomesStudy) return fail(CONTENT_ERRORS.outcomesStudyNotRetirable);
    if (document.status === 'retired') return fail(CONTENT_ERRORS.conflict);
    let successorRoute: string | null = null;
    if (input.mode === 'redirect') {
      if (input.successorDocumentId === null) return fail(CONTENT_ERRORS.successorRequired);
      const successor = await findDocumentById(ctx.tx, input.successorDocumentId);
      if (!successor || successor.status !== 'published') return fail(CONTENT_ERRORS.successorRequired);
      successorRoute = successor.route;
    }
    const existingRedirects = await listActiveRedirects(ctx.tx);
    const target = resolveTarget(existingRedirects.map((r) => ({ fromPath: r.fromPath, toPath: r.toPath, statusCode: r.statusCode as 301 | 410 })), document.route, successorRoute);
    if (!target.ok) return fail({ ...CONTENT_ERRORS.redirectLoop, details: { reason: target.reason } });
    return ctx.asWriter('content', async (w) => {
      if (!(await retireDocumentRow(w, document.id, { mode: input.mode, successorDocumentId: input.successorDocumentId, reason: input.reason }))) {
        return fail(CONTENT_ERRORS.conflict);
      }
      await upsertRedirect(w, {
        fromPath: document.route,
        toPath: input.mode === 'redirect' ? target.toPath : null,
        statusCode: input.mode === 'redirect' ? 301 : 410,
        reason: RETIRE_REASON_TO_REDIRECT_REASON[input.reason] ?? 'retired_successor',
        documentId: document.id,
      });
      await ctx.recordAudit({ action: 'edit', objectType: 'document', objectId: document.id, details: { status: 'retired', mode: input.mode, reason: input.reason } });
      const emitted = await ctx.emit(
        ContentDocumentRetired,
        { document_id: typed.document(document.id), route: document.route, mode: input.mode, ...(target.toPath ? { successor_route: target.toPath } : {}) },
        { aggregateId: document.id },
      );
      if (!emitted.ok) return emitted;
      await revalidate([`route:${document.route}`, `list:${document.type}`, 'sitemap']);
      return ok({ documentId: document.id, route: document.route, mode: input.mode });
    });
  }
}

export const RetireDocument = defineCommand({
  name: 'content.RetireDocument',
  input: z.object({
    documentId: z.uuid(),
    mode: z.enum(['redirect', 'gone']),
    successorDocumentId: z.uuid().nullable().default(null),
    reason: z.enum(['replaced', 'consent_withdrawn', 'outdated', 'legal', 'client_request']),
  }),
  output: z.object({ documentId: z.uuid(), route: z.string(), mode: z.enum(['redirect', 'gone']) }),
  consequential: false,
  errors: ['CONTENT.SUCCESSOR_REQUIRED', 'CONTENT.OUTCOMES_STUDY_NOT_RETIRABLE', 'CONTENT.NOT_FOUND', 'CONTENT.CONFLICT'],
  authorize: (actor) => isAnySystem(actor) || isStaffWith(actor, ['content_designer', 'comms_editor', 'legal_approver']),
  handler: (ctx, input) => retireEntry(ctx, input),
});

export const CreateRedirect = defineCommand({
  name: 'content.CreateRedirect',
  input: z.object({
    fromPath: z.string().regex(/^\//).max(300),
    toPath: z.string().max(500).nullable().default(null),
    statusCode: z.union([z.literal(301), z.literal(410)]),
    reason: z.enum(['slug_change', 'retired_successor', 'consent_withdrawn', 'template_retired', 'legacy']),
    documentId: z.uuid().nullable().default(null),
  }),
  output: z.object({ redirectId: z.uuid(), toPath: z.string().nullable(), rewritten: z.boolean() }),
  consequential: false,
  errors: ['CONTENT.REDIRECT_LOOP', 'CONTENT.VALIDATION_FAILED'],
  authorize: (actor) => isAnySystem(actor) || isStaffWith(actor, ['content_designer', 'comms_editor']),
  handler: async (ctx, input) => {
    if ((input.statusCode === 301) !== (input.toPath !== null)) {
      return fail({ ...CONTENT_ERRORS.validation, details: { reason: '301 needs a target; 410 has none' } });
    }
    const existing = await listActiveRedirects(ctx.tx);
    const target = resolveTarget(existing.map((r) => ({ fromPath: r.fromPath, toPath: r.toPath, statusCode: r.statusCode as 301 | 410 })), input.fromPath, input.toPath);
    if (!target.ok) return fail({ ...CONTENT_ERRORS.redirectLoop, details: { reason: target.reason } });
    return ctx.asWriter('content', async (w) => {
      const redirectId = await upsertRedirect(w, { fromPath: input.fromPath, toPath: target.toPath, statusCode: input.statusCode, reason: input.reason, documentId: input.documentId });
      await ctx.recordAudit({ action: 'create', objectType: 'redirect', objectId: redirectId, details: { from: input.fromPath, status: input.statusCode } });
      return ok({ redirectId, toPath: target.toPath, rewritten: target.rewritten });
    });
  },
});

/**
 * `SyncContentRelease` (§4.1, §5.1): the post-deploy hook. One transaction per command, not per manifest; a
 * failure leaves the registry stale and the release `content_unsynced` — the site keeps serving the new bundle and
 * the deploy pipeline retries (§4.1 step 6, ADR-0032, 35 R-143).
 */
export const SyncContentRelease = defineCommand({
  name: 'content.SyncContentRelease',
  input: z.object({
    release: z.string().min(1).max(64),
    gitCommitSha: z.string().regex(/^[0-9a-f]{40}$/),
    manifest: z.array(manifestEntrySchema).max(500),
  }),
  output: z.object({
    release: z.string(),
    drafted: z.number().int().nonnegative(),
    published: z.number().int().nonnegative(),
    retired: z.number().int().nonnegative(),
    skipped: z.number().int().nonnegative(),
  }),
  consequential: false,
  errors: ['CONTENT.MANIFEST_INVALID', 'CONTENT.APPROVER_UNKNOWN', 'CONTENT.LINT_FAILED', 'CONTENT.METRIC_UNKNOWN', 'CONTENT.GATE_UNKNOWN', 'CONTENT.CONSENT_INACTIVE'],
  authorize: (actor) => isAnySystem(actor),
  handler: async (ctx, input) => {
    if (input.manifest.length === 0) return fail({ ...CONTENT_ERRORS.manifestInvalid, details: { reason: 'empty' } });
    const paths = new Set<string>();
    for (const e of input.manifest) {
      if (paths.has(e.sourcePath)) return fail({ ...CONTENT_ERRORS.manifestInvalid, details: { reason: 'duplicate_source_path', sourcePath: e.sourcePath } });
      paths.add(e.sourcePath);
    }
    let drafted = 0;
    let published = 0;
    let retired = 0;
    let skipped = 0;
    for (const entry of input.manifest) {
      if (entry.removed) {
        // §10.2: a file deleted on main retires its document; the manifest must carry the redirect.
        const document = await findDocumentBySourcePath(ctx.tx, entry.sourcePath);
        if (!document || document.status === 'retired') {
          skipped += 1;
          continue;
        }
        const successor = entry.successorRoute === null ? null : await findDocumentByRoute(ctx.tx, entry.successorRoute, entry.locale);
        const result = await retireEntry(ctx, {
          documentId: document.id,
          mode: entry.retireMode ?? (successor === null ? 'gone' : 'redirect'),
          successorDocumentId: successor?.id ?? null,
          reason: entry.retireReason ?? 'replaced',
        });
        if (!result.ok) return result;
        retired += 1;
        continue;
      }
      const draft = await draftEntry(ctx, entry);
      if (!draft.ok) return draft;
      if (draft.value.created) drafted += 1;
      if (entry.publishAt !== null && entry.publishAt > ctx.now) {
        skipped += 1;
        continue;
      }
      const publishedResult = await publishEntry(ctx, { entry, release: input.release, gitCommitSha: input.gitCommitSha });
      if (!publishedResult.ok) return publishedResult;
      if (publishedResult.value.created) published += 1;
      else skipped += 1;
    }
    return ok({ release: input.release, drafted, published, retired, skipped });
  },
});

/** `content.publish_scheduled` (§7, every 10 minutes): a scheduled document whose `publish_at` has arrived. */
export const PublishScheduledDocuments = defineCommand({
  name: 'content.PublishScheduledDocuments',
  input: z.object({ batchSize: z.number().int().min(1).max(200).default(50) }),
  output: z.object({ published: z.number().int().nonnegative() }),
  consequential: false,
  errors: [],
  authorize: (actor) => actor.kind === 'system' && actor.job === 'content.publish_scheduled',
  handler: async (ctx, input) => {
    const due = await listScheduledDue(ctx.tx, ctx.now, input.batchSize);
    let count = 0;
    for (const document of due) {
      const version = await findCurrentVersion(ctx.tx, document.id);
      // A scheduled document whose version was registered by the sync only needs its pointer moved; one without a
      // version waits for the next release (there is no database draft, §2.2).
      if (version === null) continue;
      const done = await ctx.asWriter('content', async (w) => {
        await publishDocumentRow(w, document.id, version.id);
        await ctx.recordAudit({ action: 'publish', objectType: 'document', objectId: document.id, details: { route: document.route, scheduled: true } });
        const emitted = await ctx.emit(
          ContentDocumentPublished,
          { document_id: typed.document(document.id), version_id: typed.version(version.id), type: document.type, route: document.route },
          { aggregateId: document.id },
        );
        if (!emitted.ok) return emitted;
        return ok(true);
      });
      if (!done.ok) return done;
      count += 1;
      await revalidate([`route:${document.route}`, `list:${document.type}`, 'sitemap']);
    }
    return ok({ published: count });
  },
});

/** A staff id given directly, or the GitHub login the sync maps to one (35 R-089); unmapped is refused. */
async function resolveStaff(ctx: { tx: Parameters<typeof staffMemberForGithubLogin>[0] }, staffId: string | null, githubLogin: string | null) {
  if (staffId !== null) return ok(staffId);
  if (githubLogin === null) return fail({ ...CONTENT_ERRORS.approverUnknown, details: { reason: 'no_identity' } });
  const mapped = await staffMemberForGithubLogin(ctx.tx, githubLogin);
  if (mapped === null) return fail({ ...CONTENT_ERRORS.approverUnknown, details: { githubLogin } });
  return ok(mapped);
}
