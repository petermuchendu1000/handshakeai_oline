/** Emits `record.public_handle.changed` when public output changes (19 §5.3; edge cache revalidation). */
import { RecordPublicHandleChanged } from '@pantheons/contracts/record';
import { ok, type CommandContext, type DbTransaction, type Result } from '@pantheons/kernel';
import { findHandle } from '../../infra/sharing';
import { typed } from '../_support';

export async function emitHandleChanged(ctx: CommandContext, w: DbTransaction, practitionerId: string): Promise<Result<void>> {
  const h = await findHandle(w, practitionerId);
  if (!h) return ok(undefined);
  const r = await ctx.emit(
    RecordPublicHandleChanged,
    { practitioner_id: typed.practitioner(practitionerId), status: h.status, is_indexable: h.is_indexable },
    { aggregateId: h.id, subjectPractitionerId: practitionerId },
  );
  return r.ok ? ok(undefined) : r;
}
