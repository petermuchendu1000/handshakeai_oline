/**
 * Project Ledger export (20 §4.8, L-18), consumer sync (§5.1 SyncMetricConsumers) and artefact re-signing
 * (§5.1 ResignArtifacts / job `ledger.resign_artifacts`, RB-14). The export renders from the same lab-audience
 * figures L-18 reads, hashes and signs them, registers the file under the tenant path and writes an audit row (L-19).
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { LEDGER_ERRORS } from '../domain/errors';
import { toCsv, type CsvRow } from '../domain/csv';
import { projectLedgerHtml, type ExportLine } from '../domain/render';
import { listAudienceFigures } from '../infra/computations';
import { findDefinitionByKey, listDefinitions } from '../infra/registry';
import { countRecentExports, insertExport, insertResignature, listArtifactsSignedWith, listExportsSignedWith, replaceConsumers, type ConsumerInput } from '../infra/misc';
import { listArtifactKeys } from '../infra/platform';
import { finaliseFile, registerFile } from '../infra/platform';
import { ledgerPorts, sha256Hex } from '../infra/runtime';
import { fail, isStaffWith, userId } from './_support';
import { LabsGetEngagementTerms } from './_ops/upstream';

const L18_METRICS = ['LG-HRS-MED', 'LG-PAY-SHARE', 'LG-PAY-MED', 'LG-NOTICE', 'LG-RATE-CHG', 'LG-RULE-GRACE', 'LG-REMOVALS', 'LG-APPEALS', 'LG-ONTIME', 'LG-DLV-ONTIME', 'LG-DLV-REWORK', 'LG-IAA', 'LG-GOLD', 'LG-REF-REV'];

export const ExportProjectLedger = defineCommand({
  name: 'ledger.ExportProjectLedger',
  input: z.object({
    labOrgId: z.uuid(),
    projectId: z.uuid(),
    periodType: z.enum(['month', 'quarter', 'project_to_date']).default('quarter'),
    periodStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    periodEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    format: z.enum(['csv', 'pdf']),
  }),
  output: z.object({ exportId: z.uuid(), fileId: z.uuid(), signature: z.string(), signingKeyRef: z.string() }),
  consequential: false,
  errors: ['LEDGER.EXPORT_RATE_LIMITED', 'LEDGER.STORE_UNAVAILABLE', 'LEDGER.NO_ACTIVE_SIGNING_KEY'],
  authorize: (actor) => actor.kind === 'lab_member' && actor.labOrgId !== undefined,
  handler: async (ctx, input) => {
    if (ctx.actor.labOrgId !== input.labOrgId) return fail(LEDGER_ERRORS.forbidden);
    const { labCan } = await import('../infra/authz');
    if (!(await labCan(ctx.tx, input.labOrgId, 'project_ledger:export'))) return fail(LEDGER_ERRORS.forbidden);
    const recent = await countRecentExports(ctx.tx, userId(ctx), `${ctx.now.slice(0, 10)}T00:00:00.000Z`);
    if (recent >= 50) return fail(LEDGER_ERRORS.exportRateLimited);
    const ports = ledgerPorts();
    if (!ports.store) return fail(LEDGER_ERRORS.storeUnavailable);
    const defs = await listDefinitions(ctx.tx, ['published', 'live_internal']);
    const lines: ExportLine[] = [];
    const csvRows: CsvRow[] = [];
    for (const key of L18_METRICS) {
      const def = defs.find((d) => d.key === key);
      if (!def) continue;
      const figs = await listAudienceFigures(ctx.tx, { audience: 'lab_project', metricId: def.id, scopeType: 'project', scopeKey: `project:${input.projectId}`, periodType: input.periodType, projectId: input.projectId });
      const fig = figs.find((f) => f.period_start === input.periodStart) ?? figs[0];
      const live = fig?.state === 'live';
      lines.push({
        section: def.group_key, metricKey: key, name: def.name, versionNo: 1, component: fig?.component ?? 'value',
        value: live ? (fig!.band_label ?? fig!.value_int ?? fig!.value_dec ?? '–') : 'fewer than k', n: live && fig!.n !== null ? String(fig!.n) : '–',
        asOf: fig?.as_of ?? ctx.now, reconciliation: 'see method',
      });
      csvRows.push({ metric_key: key, version_no: 1, scope_type: 'project', scope_key: `project:${input.projectId}`, period_type: input.periodType, period_start: input.periodStart, period_end: input.periodEnd, component: fig?.component ?? 'value', value: live ? (fig!.value_int ?? fig!.value_dec ?? null) : null, currency: live ? (fig!.currency ?? null) : null, unit: '', n: live ? fig!.n : null, state: fig?.state ?? 'not_applicable', as_of: fig?.as_of ?? ctx.now, definition_url: `/ledger/${def.slug}`, restated_from: null });
    }
    const terms = await ctx.query(LabsGetEngagementTerms, ctx.tx, { engagementId: input.projectId }).catch(() => ({ ok: false as const }));
    const projectLabel = terms.ok && 'value' in terms ? ((terms as { value: { sectorLabel: string } }).value.sectorLabel ?? input.projectId) : input.projectId;
    const body = input.format === 'csv' ? new TextEncoder().encode(toCsv(csvRows)) : new TextEncoder().encode(projectLedgerHtml({ projectLabel, period: `${input.periodStart}–${input.periodEnd}`, asOf: ctx.now, lines, fingerprint: 'pending' }));
    const sha = await sha256Hex(body);
    let signed: { keyRef: string; signature: string };
    try {
      signed = await ports.signer.sign('artifact', sha);
    } catch {
      return fail(LEDGER_ERRORS.noActiveSigningKey);
    }
    const exportId = crypto.randomUUID();
    const mime = input.format === 'csv' ? 'text/csv' : 'text/html';
    return ctx.asWriter('ledger', async (w) => {
      const f = await registerFile(w, { bucket: 'ledger-exports', ownerType: 'project_ledger_export', ownerId: exportId, labOrgId: input.labOrgId, mime, extension: input.format === 'csv' ? 'csv' : 'html', sizeBytes: body.byteLength, sha256: sha });
      await ports.store!.put('ledger-exports', f.objectPath, body, mime);
      await finaliseFile(w, f.fileId, body.byteLength, sha, mime);
      await insertExport(w, { id: exportId, labOrgId: input.labOrgId, projectId: input.projectId, periodType: input.periodType, periodStart: input.periodStart, periodEnd: input.periodEnd, format: input.format, fileId: f.fileId, sha256: sha, signature: signed.signature, keyRef: signed.keyRef, requestedBy: userId(ctx) });
      await ctx.recordAudit({ action: 'export', objectType: 'project_ledger_export', objectId: exportId, labOrgId: input.labOrgId, projectId: input.projectId, clientVisibility: 'visible' });
      return ok({ exportId, fileId: f.fileId, signature: signed.signature, signingKeyRef: signed.keyRef });
    });
  },
});

export const SyncMetricConsumers = defineCommand({
  name: 'ledger.SyncMetricConsumers',
  input: z.object({ release: z.string().min(1).max(64), consumers: z.array(z.object({ metricKey: z.string().regex(/^LG-[A-Z0-9-]+$/), pageId: z.string(), component: z.string(), surface: z.enum(['marketing', 'app', 'workspace', 'labs', 'ops', 'email', 'content']), source: z.enum(['code', 'mdx', 'template']) })).max(5000) }),
  output: z.object({ synced: z.number().int() }),
  consequential: false,
  errors: ['LEDGER.UNKNOWN_KEY'],
  authorize: (actor) => actor.kind === 'system',
  handler: async (ctx, input) => {
    const resolved: (ConsumerInput & { metricId: string })[] = [];
    for (const c of input.consumers) {
      const def = await findDefinitionByKey(ctx.tx, c.metricKey);
      if (!def) return fail({ ...LEDGER_ERRORS.unknownKey, details: { key: c.metricKey } });
      resolved.push({ ...c, metricId: def.id });
    }
    const synced = await ctx.asWriter('ledger', (w) => replaceConsumers(w, input.release, resolved));
    return ok({ synced });
  },
});

export const RESIGN_ARTIFACTS_JOB = 'ledger.resign_artifacts';

export const ResignArtifacts = defineCommand({
  name: 'ledger.ResignArtifacts',
  input: z.object({ keyRef: z.string().min(1), batchSize: z.number().int().min(1).max(500).default(100) }),
  output: z.object({ resigned: z.number().int(), remaining: z.boolean() }),
  consequential: false,
  errors: ['LEDGER.KEY_NOT_COMPROMISED', 'LEDGER.NO_ACTIVE_SIGNING_KEY'],
  authorize: (actor) => isSystem(actor, RESIGN_ARTIFACTS_JOB) || isStaffWith(actor, ['security_admin']) || actor.kind === 'system',
  handler: async (ctx, input) => {
    const keys = await listArtifactKeys(ctx.tx);
    const compromised = keys.find((k) => k.key_ref === input.keyRef && k.status === 'compromised');
    const active = keys.find((k) => k.status === 'active');
    if (!compromised) return fail(LEDGER_ERRORS.keyNotCompromised);
    if (!active) return fail(LEDGER_ERRORS.noActiveSigningKey);
    const ports = ledgerPorts();
    const artifacts = await listArtifactsSignedWith(ctx.tx, input.keyRef, input.batchSize);
    const exports = await listExportsSignedWith(ctx.tx, input.keyRef, Math.max(0, input.batchSize - artifacts.length));
    let resigned = 0;
    for (const a of artifacts) {
      const signed = await ports.signer.sign('artifact', a.sha256);
      await ctx.asWriter('ledger', (w) => insertResignature(w, { targetKind: 'publication_artifact', targetId: a.id, labOrgId: null, keyRef: signed.keyRef, replacedKeyRef: input.keyRef, sha256: a.sha256, signature: signed.signature }));
      resigned += 1;
    }
    for (const e of exports) {
      const signed = await ports.signer.sign('artifact', e.sha256);
      await ctx.asWriter('ledger', (w) => insertResignature(w, { targetKind: 'project_ledger_export', targetId: e.id, labOrgId: e.lab_org_id, keyRef: signed.keyRef, replacedKeyRef: input.keyRef, sha256: e.sha256, signature: signed.signature }));
      resigned += 1;
    }
    const remaining = artifacts.length + exports.length >= input.batchSize;
    await ctx.recordAudit({ action: 'permission_change', objectType: 'signing_key', objectId: null, details: { key_ref: input.keyRef, resigned } });
    return ok({ resigned, remaining });
  },
});
