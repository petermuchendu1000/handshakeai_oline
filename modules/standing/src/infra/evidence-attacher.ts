/**
 * Kernel command `standing.AttachEvidence` (18 §5.1) in the caller's transaction, as `writer_<calling module>`
 * (every writer role may execute `standing.attach_evidence`). Idempotent on `file_id`.
 */
import { err, fail, formatTypedId, kernelError, ok, type ActorContext, type DbTransaction, type Result, type SchemaName } from '@pantheons/kernel';
import { attachEvidenceInputSchema, toAttachEvidenceSqlInput, type AttachedEvidence, type AttachEvidenceInput } from '../domain/attach-evidence';
import { withKernelCall } from './kernel-sql';

export interface EvidenceAttacher {
  attachEvidence(input: AttachEvidenceInput): Promise<Result<AttachedEvidence>>;
}

export function createEvidenceAttacher(deps: { tx: DbTransaction; actor: ActorContext; module: SchemaName }): EvidenceAttacher {
  return {
    async attachEvidence(raw) {
      const parsed = attachEvidenceInputSchema.safeParse(raw);
      if (!parsed.success) {
        return err(kernelError('standing', 'inputInvalid', { command: 'standing.AttachEvidence', issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), code: i.code })) }));
      }
      const sqlInput = toAttachEvidenceSqlInput(parsed.data, deps.actor);
      if (!sqlInput) return fail({ code: 'STANDING.FORBIDDEN', category: 'forbidden', details: { actorKind: deps.actor.kind } });
      const result = await withKernelCall(deps.tx, deps.module, async (sql) => {
        const rows = await sql<{ evidence_item_id: string; is_existing: boolean }[]>`
          select evidence_item_id, is_existing from standing.attach_evidence(${sql.json(sqlInput as never)})`;
        const row = rows[0];
        if (!row) throw new Error('standing.attach_evidence returned no row');
        return row;
      });
      if (!result.ok) return result;
      return ok({ evidenceItemId: formatTypedId('evd', result.value.evidence_item_id), isExisting: result.value.is_existing });
    },
  };
}
