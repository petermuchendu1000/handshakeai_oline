/**
 * Method versions (20 §3.3): the module-wide methodology document behind M-20 §7 and the method PDF. A data owner
 * submits a linted body (no hand-typed figures or parameters: `{{figure:…}}`, `{{param:…}}` tokens only); a legal
 * approver publishes it (two-person, DR `LEDGER/method`). The PDF renders through 26's PdfRenderer when present.
 */
import { defineCommand, ok, toUuid } from '@pantheons/kernel';
import { LedgerMetricDefinitionRevised } from '@pantheons/contracts/ledger';
import { z } from 'zod';
import { LEDGER_ERRORS } from '../domain/errors';
import { lintLedgerText } from '../domain/lint';
import { methodHtml } from '../domain/render';
import { finaliseFile, registerFile } from '../infra/platform';
import { findMethod, insertMethod, listMethods, nextMethodVersionNo, publishMethod, setMethodPdf } from '../infra/registry';
import { ledgerPorts, sha256Hex } from '../infra/runtime';
import { decide, fail, isStaffWith, userId } from './_support';

export const SubmitMethodVersion = defineCommand({
  name: 'ledger.SubmitMethodVersion',
  input: z.object({
    title: z.string().trim().min(1).max(200),
    bodyMd: z.string().min(1).max(60000),
    effectiveFromQuarter: z.string().regex(/^\d{4}-Q[1-4]$/),
    changeNote: z.string().trim().min(1).max(2000).nullable().default(null),
  }),
  output: z.object({ methodVersionId: z.uuid(), versionNo: z.number().int() }),
  consequential: false,
  errors: ['LEDGER.LINT_FAILED', 'LEDGER.DRAFT_EXISTS'],
  authorize: (actor) => isStaffWith(actor, ['data_owner']),
  handler: async (ctx, input) => {
    const findings = [...lintLedgerText(input.title), ...lintLedgerText(input.bodyMd), ...(input.changeNote ? lintLedgerText(input.changeNote) : [])];
    if (findings.length > 0) return fail({ ...LEDGER_ERRORS.lintFailed, details: { findings: findings.slice(0, 20).map((f) => `${f.kind}:${f.match}`).join(', ') } });
    if ((await listMethods(ctx.tx)).some((m) => m.status === 'in_review')) return fail(LEDGER_ERRORS.draftExists);
    const versionNo = await nextMethodVersionNo(ctx.tx);
    if (versionNo > 1 && !input.changeNote) return fail({ ...LEDGER_ERRORS.lintFailed, details: { field: 'changeNote', reason: 'required' } });
    const bodySha256 = await sha256Hex(input.bodyMd);
    return ctx.asWriter('ledger', async (w) => {
      const m = await insertMethod(w, { versionNo, title: input.title, body: input.bodyMd, bodySha256, effectiveFromQuarter: input.effectiveFromQuarter, changeNote: input.changeNote, status: 'in_review' });
      await ctx.recordAudit({ action: 'create', objectType: 'method_version', objectId: m.id, details: { version_no: versionNo } });
      return ok({ methodVersionId: m.id, versionNo });
    });
  },
});

export const PublishMethodVersion = defineCommand({
  name: 'ledger.PublishMethodVersion',
  input: z.object({ methodVersionId: z.uuid() }),
  output: z.object({ methodVersionId: z.uuid(), decisionRecordId: z.uuid(), pdfFileId: z.uuid().nullable() }),
  consequential: true,
  reasonFamily: 'LEDGER',
  commitments: ['C6'],
  errors: ['LEDGER.SAME_APPROVER', 'LEDGER.NOT_IN_REVIEW'],
  authorize: (actor) => isStaffWith(actor, ['legal_approver']),
  handler: async (ctx, input) => {
    const m = await findMethod(ctx.tx, input.methodVersionId);
    if (!m) return fail(LEDGER_ERRORS.notFound);
    if (m.status !== 'in_review') return fail(LEDGER_ERRORS.notInReview);
    const me = userId(ctx);
    if (!m.created_by || m.created_by === me) return fail(LEDGER_ERRORS.sameApprover);
    const ports = ledgerPorts();
    // Render before the write transaction (no external call inside it, 00 §10): HTML is canonical, the PDF optional.
    let pdf: Uint8Array | null = null;
    if (ports.pdf && ports.store) {
      try {
        pdf = await ports.pdf.render(methodHtml({ title: m.title, versionNo: m.version_no, effectiveFromQuarter: m.effective_from_quarter, bodyMd: m.body_md }), { title: m.title });
      } catch {
        pdf = null;
      }
    }
    return ctx.asWriter('ledger', async (w) => {
      const dr = await decide(ctx, {
        action: 'LEDGER/method',
        reasonCode: 'LEDGER/method_published',
        reasoning: `Method version ${m.version_no} published after review by a second person; publications from ${m.effective_from_quarter} cite it.`,
        subject: { type: 'method_version', id: m.id },
        secondApproverUserId: m.created_by!,
        facts: { version_no: m.version_no, body_sha256: m.body_sha256 },
      });
      if (!dr.ok) return dr;
      const published = await publishMethod(w, m.id, m.created_by!, me, dr.value.decisionRecordId);
      if (!published) return fail(LEDGER_ERRORS.conflict);
      let pdfFileId: string | null = null;
      if (pdf && ports.store) {
        const sha = await sha256Hex(pdf);
        const f = await registerFile(w, { bucket: 'public-assets', ownerType: 'method_version', ownerId: m.id, labOrgId: null, mime: 'application/pdf', extension: 'pdf', sizeBytes: pdf.byteLength, sha256: sha });
        await ports.store.put('public-assets', f.objectPath, pdf, 'application/pdf');
        await finaliseFile(w, f.fileId, pdf.byteLength, sha, 'application/pdf');
        await setMethodPdf(w, m.id, f.fileId);
        pdfFileId = f.fileId;
      }
      const ev = await ctx.emit(LedgerMetricDefinitionRevised, { method_version_id: m.id, change: 'method_published' }, { aggregateId: m.id });
      if (!ev.ok) return ev;
      return ok({ methodVersionId: m.id, decisionRecordId: toUuid(dr.value.decisionRecordId), pdfFileId });
    });
  },
});
