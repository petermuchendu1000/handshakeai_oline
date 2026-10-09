/**
 * `record.render_record_pdf` and `record.render_letter_pdf` (19 §3.10, §4.6 item 4; R-152): HTML is canonical; the PDF
 * is rendered from it through 26's `PdfRenderer`, stored in `record-documents` (RegisterUpload / FinaliseUpload) and,
 * for a full snapshot, given its own verify code. While no renderer is configured the snapshot stays `queued` and the
 * owner sees "PDF is being prepared"; after `record.pdf_render_max_attempts` failed attempts it becomes `failed`.
 */
import { defineCommand, fail, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { RECORD_ERRORS } from '../domain/errors';
import { letterHtml, recordSnapshotHtml, type PrintEntry } from '../domain/print';
import { displayCode } from '../domain/verify';
import { findCodeForTarget } from '../infra/codes';
import { findDescription, findEntry, findSettings } from '../infra/entries';
import { hex, holderName, issueVerifyCode } from '../infra/issue-code';
import { findLetter, findRequest, setLetterPdf } from '../infra/letters';
import { finaliseUpload, registerPdf } from '../infra/platform';
import { recordPorts } from '../infra/runtime';
import { findSnapshot, finishSnapshot } from '../infra/sharing';
import { readText } from '../infra/sql';
import { RECORD_JOBS } from './_jobs';
import { param } from './_support';

const VERIFY_BASE = 'https://pantheonsai.com';

async function renderAndStore(html: string, title: string): Promise<{ bytes: Uint8Array } | null> {
  const ports = recordPorts();
  if (!ports.pdf || !ports.documents) return null;
  for (let attempt = 0; attempt < 1; attempt += 1) {
    try {
      return { bytes: await ports.pdf.render(html, { title }) };
    } catch {
      return null;
    }
  }
  return null;
}

export const RenderRecordPdf = defineCommand({
  name: 'record.RenderRecordPdf',
  input: z.object({ snapshotId: z.uuid(), attempt: z.number().int().min(1).default(1) }),
  output: z.object({ status: z.enum(['rendered', 'queued', 'failed']), fileId: z.uuid().nullable() }),
  consequential: false,
  errors: ['RECORD.RENDERER_UNAVAILABLE'],
  authorize: (actor) => isSystem(actor, RECORD_JOBS.renderRecordPdf) || isSystem(actor),
  handler: async (ctx, input) => {
    const s = await findSnapshot(ctx.tx, input.snapshotId);
    if (!s) return fail(RECORD_ERRORS.notFound);
    if (s.render_status !== 'queued') return ok({ status: s.render_status, fileId: s.file_id });
    const max = await param(ctx, 'record.pdf_render_max_attempts');
    if (!max.ok) return max;
    const settings = await findSettings(ctx.tx, s.practitioner_id);
    const name = await holderName(ctx, s.practitioner_id);
    const entries: PrintEntry[] = [];
    for (const id of s.entry_ids) {
      const e = await findEntry(ctx.tx, id);
      if (!e) continue;
      const d = e.record_description_id ? await findDescription(ctx.tx, e.record_description_id) : null;
      const code = await findCodeForTarget(ctx.tx, 'record_entry', e.id);
      entries.push({
        title: d?.title ?? String(e.facts['qualification_label'] ?? e.facts['level_code'] ?? e.entry_type),
        sector: d?.sector_label ?? null,
        dates: [e.started_on, e.ended_on].filter(Boolean).join(' to '),
        role: e.role,
        outcome: typeof e.facts['outcome_category'] === 'string' ? (e.facts['outcome_category'] as string).replace(/_/g, ' ') : null,
        code: code ? displayCode(code.code) : null,
      });
    }
    const html = recordSnapshotHtml({ holder: name ?? `Practice Record ${settings?.record_ref ?? ''}`, recordRef: settings?.record_ref ?? '', asOf: s.recorded_at.slice(0, 10), entries, snapshotCode: null, verifyBase: VERIFY_BASE });
    const rendered = await renderAndStore(html, `Practice Record ${settings?.record_ref ?? ''}`);
    if (!rendered) {
      if (input.attempt >= max.value) {
        await ctx.asWriter('record', (w) => finishSnapshot(w, s.id, 'failed', null));
        return ok({ status: 'failed' as const, fileId: null });
      }
      return fail(RECORD_ERRORS.rendererUnavailable);
    }
    const ports = recordPorts();
    const sha = hex(await ports.sha256(rendered.bytes));
    return ctx.asWriter('record', async (w) => {
      const file = await registerPdf(w, { ownerType: 'record_snapshot', ownerId: s.id, practitionerId: s.practitioner_id, sizeBytes: rendered.bytes.byteLength });
      await ports.documents!.put('record-documents', file.objectPath, rendered.bytes, 'application/pdf');
      await finaliseUpload(w, file.fileId, rendered.bytes.byteLength, sha);
      await finishSnapshot(w, s.id, 'rendered', file.fileId);
      if (!s.is_mvp_basic) {
        const code = await issueVerifyCode(w, { type: 'record_snapshot', id: s.id }, { now: ctx.now, holderName: name });
        if (!code.ok && code.error.code !== RECORD_ERRORS.noActiveSigningKey.code) return code;
      }
      return ok({ status: 'rendered' as const, fileId: file.fileId });
    });
  },
});

export const RenderLetterPdf = defineCommand({
  name: 'record.RenderLetterPdf',
  input: z.object({ letterId: z.uuid() }),
  output: z.object({ fileId: z.uuid().nullable() }),
  consequential: false,
  errors: ['RECORD.RENDERER_UNAVAILABLE'],
  authorize: (actor) => isSystem(actor, RECORD_JOBS.renderLetterPdf) || isSystem(actor),
  handler: async (ctx, input) => {
    const l = await findLetter(ctx.tx, input.letterId);
    if (!l || l.status !== 'signed') return fail(RECORD_ERRORS.notFound);
    if (l.pdf_file_id) return ok({ fileId: l.pdf_file_id });
    const r = await findRequest(ctx.tx, l.request_id);
    const body = await readText(ctx.tx, l.body_sha256);
    if (!r || body === null) return fail(RECORD_ERRORS.notFound);
    const code = await findCodeForTarget(ctx.tx, 'reference_letter', l.id);
    const rendered = await renderAndStore(letterHtml({ body, code: code ? displayCode(code.code) : null, verifyBase: VERIFY_BASE }), 'Reference letter');
    if (!rendered) return fail(RECORD_ERRORS.rendererUnavailable);
    const ports = recordPorts();
    const sha = hex(await ports.sha256(rendered.bytes));
    return ctx.asWriter('record', async (w) => {
      const file = await registerPdf(w, { ownerType: 'reference_letter', ownerId: l.id, practitionerId: r.practitioner_id, sizeBytes: rendered.bytes.byteLength });
      await ports.documents!.put('record-documents', file.objectPath, rendered.bytes, 'application/pdf');
      await finaliseUpload(w, file.fileId, rendered.bytes.byteLength, sha);
      await setLetterPdf(w, l.id, file.fileId);
      return ok({ fileId: file.fileId });
    });
  },
});
