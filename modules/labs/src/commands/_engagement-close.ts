/** Closing intake on an engagement (13 §3.13 `open → closed`) inside another command: listing closed, event. Never ends a placement (L14). */
import { LabsEngagementClosed } from '@pantheons/contracts/labs';
import { ok, type CommandContext, type DbTransaction, type Result } from '@pantheons/kernel';
import type { CloseReason } from '../domain/enums';
import { setEngagementStatus, setListingStatus } from '../infra/engagements-repo';
import { tid } from './_shared';

export async function closeEngagementInTx(ctx: CommandContext, w: DbTransaction, e: { id: string; labOrgId: string }, reason: CloseReason): Promise<Result<boolean>> {
  if (!(await setEngagementStatus(w, e.id, ['open'], 'closed', reason))) return ok(false);
  await setListingStatus(w, e.id, ['live'], 'closed');
  const emitted = await ctx.emit(LabsEngagementClosed, { engagement_id: tid('eng', e.id), close_reason: reason }, { aggregateId: e.id, tenantId: e.labOrgId });
  if (!emitted.ok) return emitted;
  return ok(true);
}
