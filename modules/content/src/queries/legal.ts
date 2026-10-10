/**
 * The legal-hub queries (23 §5.2): `GetLegalDocument` (S-13–S-21, M-11, M-12), `GetLegalDocumentDiff`,
 * `GetLegalAcceptanceStatus` (S-01, E-15, L-01) and `GetLegalDocumentText` (14 `GetSigningDocuments`).
 *
 * Every version stays linkable (`?v=3.1`, CNT-3): an archive version answers with `isArchive` so the page can show
 * the "older version, in force …" banner. The acceptance line is the caller's own acceptance only (§6.2).
 */
import { defineQuery, fail, ok, parseTypedId } from '@pantheons/kernel';
import {
  GetLegalAcceptanceStatus, GetLegalDocument, GetLegalDocumentDiff, GetLegalDocumentText,
  type LegalAcceptanceContext, type LegalDocumentKey,
} from '@pantheons/contracts/content';
import { CONTENT_ERRORS } from '../domain/errors';
import { parseVersionRef, requiresAcknowledgement } from '../domain/legal';
import {
  findLegalDocumentByKey, findLegalVersionById, findLegalVersionByKeyAndLabel, findLegalVersionByLabel,
  listLegalDocuments, listLegalVersions, listOwnAcceptances, type LegalVersionRow,
} from '../infra/legal-repo';
import { contentPorts } from '../infra/runtime';

const strip = (v: LegalVersionRow) => ({
  versionId: v.id,
  versionLabel: v.versionLabel,
  effectiveOn: v.effectiveOn,
  publishedAt: v.publishedAt,
  isMaterial: v.isMaterial,
  changeSummary: v.changeSummary,
  status: v.status,
});

export const getLegalDocument = defineQuery(GetLegalDocument, {
  authorize: () => true,
  handler: async (ctx, input) => {
    const doc = await findLegalDocumentByKey(ctx.tx, input.documentKey);
    if (!doc) return ok(null);
    const versions = await listLegalVersions(ctx.tx, doc.id, 12);
    const inForce = versions.find((v) => v.status === 'in_force') ?? null;
    const requested = input.versionLabel === null
      ? inForce
      : (versions.find((v) => v.versionLabel === input.versionLabel) ?? await findLegalVersionByLabel(ctx.tx, doc.id, input.versionLabel));
    // A document with no version yet (the registry row exists, the text is still a draft in git) is "not published".
    if (!requested) return ok(null);
    // A withdrawn version is served only to staff; RLS already hides it, this keeps the public answer honest.
    if (requested.status === 'withdrawn' && ctx.actor.kind !== 'staff') return ok(null);
    const pending = versions.find((v) => v.status === 'scheduled') ?? null;
    const acceptances = ctx.actor.userId === null ? [] : await listOwnAcceptances(ctx.tx, ctx.actor.userId);
    const own = acceptances.find((a) => a.documentKey === doc.key) ?? null;
    return ok({
      legalDocumentId: doc.id,
      documentKey: doc.key as LegalDocumentKey,
      pageId: doc.pageId,
      route: doc.route,
      audience: doc.audience,
      hubGroup: doc.hubGroup,
      versionId: requested.id,
      versionNo: requested.versionNo,
      versionLabel: requested.versionLabel,
      effectiveOn: requested.effectiveOn,
      publishedAt: requested.publishedAt,
      isMaterial: requested.isMaterial,
      nonMaterialReason: requested.nonMaterialReason,
      plainSummary: requested.plainSummary,
      changeSummary: requested.changeSummary,
      sourceSha256: requested.sourceSha256,
      pdfFileId: requested.pdfFileId,
      docxFileId: requested.docxFileId,
      status: requested.status,
      isArchive: inForce !== null && requested.id !== inForce.id,
      supersededAt: requested.supersededAt,
      pendingVersion: pending ? strip(pending) : null,
      changeStrip: versions.filter((v) => v.status !== 'scheduled').slice(0, 3).map(strip),
      ownAcceptance: own ? { versionLabel: own.versionLabel, acceptedAt: own.acceptedAt, context: own.context as LegalAcceptanceContext } : null,
    });
  },
});

export const getLegalDocumentDiff = defineQuery(GetLegalDocumentDiff, {
  authorize: () => true,
  handler: async (ctx, input) => {
    const doc = await findLegalDocumentByKey(ctx.tx, input.documentKey);
    if (!doc) return ok(null);
    const versions = await listLegalVersions(ctx.tx, doc.id, 24);
    const from = versions.find((v) => v.versionLabel === input.fromVersionLabel);
    const to = input.toVersionLabel === null
      ? versions.find((v) => v.status === 'in_force')
      : versions.find((v) => v.versionLabel === input.toVersionLabel);
    if (!from || !to) return ok(null);
    // The diff is a static artefact built from the two MDX sources at deploy (§4.4); the database holds only hashes.
    const source = contentPorts().source;
    const artefact = source === null ? null : await source.legalDiff({ documentKey: doc.key, fromVersionLabel: from.versionLabel, toVersionLabel: to.versionLabel });
    return ok({
      documentKey: doc.key as LegalDocumentKey,
      fromVersionLabel: from.versionLabel,
      toVersionLabel: to.versionLabel,
      artefact: artefact === null ? null : { sections: [...artefact.sections], fileId: artefact.fileId },
    });
  },
});

export const getLegalDocumentText = defineQuery(GetLegalDocumentText, {
  authorize: () => true,
  handler: async (ctx, input) => {
    const source = contentPorts().source;
    if (source === null) return fail(CONTENT_ERRORS.legalTextUnavailable);
    const version = await resolveRef(ctx.tx, input.versionRef);
    if (!version) return fail(CONTENT_ERRORS.notFound);
    const text = await source.legalText({ documentKey: await keyOf(ctx.tx, version), versionLabel: version.versionLabel, sourceSha256: version.sourceSha256 });
    if (text === null) return fail(CONTENT_ERRORS.legalTextUnavailable);
    let summaryHtml: string | null = null;
    if (input.summaryVersionRef !== null) {
      const summaryVersion = await resolveRef(ctx.tx, input.summaryVersionRef);
      if (summaryVersion) {
        const s = await source.legalText({ documentKey: await keyOf(ctx.tx, summaryVersion), versionLabel: summaryVersion.versionLabel, sourceSha256: summaryVersion.sourceSha256 });
        summaryHtml = s?.html ?? null;
      }
    }
    return ok({ html: text.html, sha256: text.sha256, summaryHtml });
  },
});

async function resolveRef(tx: Parameters<typeof findLegalVersionById>[0], ref: string): Promise<LegalVersionRow | null> {
  const parsed = parseVersionRef(ref);
  if (parsed === null) return null;
  if (parsed.kind === 'id') return findLegalVersionById(tx, parsed.id);
  if (parsed.kind === 'typed') {
    const typed = parseTypedId(parsed.typedId, 'lgv');
    return typed === null ? null : findLegalVersionById(tx, typed.uuid);
  }
  return findLegalVersionByKeyAndLabel(tx, parsed.documentKey, parsed.versionLabel);
}

async function keyOf(tx: Parameters<typeof findLegalVersionById>[0], version: LegalVersionRow): Promise<string> {
  for (const doc of await listLegalDocuments(tx)) if (doc.id === version.legalDocumentId) return doc.key;
  return '';
}

export const getLegalAcceptanceStatus = defineQuery(GetLegalAcceptanceStatus, {
  authorize: (actor) => actor.userId !== null && actor.kind !== 'anonymous',
  handler: async (ctx) => {
    const userId = ctx.actor.userId as string;
    const accepted = await listOwnAcceptances(ctx.tx, userId);
    const docs = await listLegalDocuments(ctx.tx);
    const pending = [];
    for (const doc of docs) {
      if (!requiresAcknowledgement(doc.key)) continue;
      if (!appliesToActor(doc.audience, ctx.actor.kind)) continue;
      const versions = await listLegalVersions(ctx.tx, doc.id, 3);
      const inForce = versions.find((v) => v.status === 'in_force');
      if (!inForce) continue;
      if (accepted.some((a) => a.versionId === inForce.id)) continue;
      const previous = versions.find((v) => v.versionNo === inForce.versionNo - 1) ?? null;
      pending.push({
        legalDocumentId: doc.id,
        documentKey: doc.key as LegalDocumentKey,
        route: doc.route,
        versionId: inForce.id,
        versionLabel: inForce.versionLabel,
        effectiveOn: inForce.effectiveOn,
        isMaterial: inForce.isMaterial,
        changeSummary: inForce.changeSummary,
        previousVersionLabel: previous?.versionLabel ?? null,
      });
    }
    return ok({
      pending,
      accepted: accepted.map((a) => ({ documentKey: a.documentKey as LegalDocumentKey, versionLabel: a.versionLabel, acceptedAt: a.acceptedAt })),
    });
  },
});

function appliesToActor(audience: 'everyone' | 'practitioners' | 'labs', kind: string): boolean {
  if (audience === 'everyone') return true;
  if (audience === 'practitioners') return kind === 'practitioner';
  return kind === 'lab_member';
}
