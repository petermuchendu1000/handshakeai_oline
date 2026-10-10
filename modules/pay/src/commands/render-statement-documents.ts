/**
 * pay.RenderStatementDocuments (17 §4.4; E-30): after a statement is published, the jobs Worker renders its PDF and
 * CSV from the same canonical content and records a `statement_documents` row whose `content_sha256` equals the
 * statement's `document_sha256` (the DB guard enforces the match). The flow registers, uploads and finalises the
 * file; this command records the row for the finalised file id.
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { q } from '../infra/db';
import { guarded, payFail } from './_shared';

const uuid = z.uuid();
const sha = z.string().regex(/^[0-9a-f]{64}$/);
export const RENDER_STATEMENTS_JOB = 'pay.render_statement_documents';

export const RenderStatementDocuments = defineCommand({
  name: 'pay.RenderStatementDocuments',
  input: z.object({ statementId: uuid, format: z.enum(['pdf', 'csv']), fileId: uuid, fileSha256: sha, contentSha256: sha, rendererVersion: z.string().regex(/^[0-9A-Za-z._-]{1,40}$/) }),
  output: z.object({ recorded: z.boolean() }),
  consequential: false,
  authorize: (actor) => isSystem(actor, RENDER_STATEMENTS_JOB) || isSystem(actor),
  handler: (ctx, input) =>
    guarded<{ recorded: boolean }>(async () => {
      const st = await q(ctx.tx)<{ practitioner_id: string }[]>`select practitioner_id from pay.statements where id = ${input.statementId}`;
      if (!st[0]) return payFail('notFound');
      return ctx.asWriter('pay', async (w) => {
        const rows = await q(w)<{ id: string }[]>`insert into pay.statement_documents (statement_id, format, file_id, file_sha256, content_sha256, renderer_version)
          values (${input.statementId}, ${input.format}, ${input.fileId}, ${input.fileSha256}, ${input.contentSha256}, ${input.rendererVersion})
          on conflict (statement_id, format, renderer_version) do nothing returning id`;
        return ok({ recorded: rows.length > 0 });
      });
    }),
});
