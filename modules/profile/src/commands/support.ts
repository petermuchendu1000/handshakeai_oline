/** Helpers shared by profile command handlers. */
import { fail, formatTypedId, ok, type CommandContext, type DbTransaction, type RecordDecisionInput, type RecordedDecision, type Result, type TypedIdPrefix } from '@pantheons/kernel';
import { PROFILE_ERRORS } from '../domain/errors';
import { findPractitioner, type PractitionerRow } from '../infra/practitioner-repo';

export const tid = <P extends TypedIdPrefix>(prefix: P, uuid: string) => formatTypedId(prefix, uuid);

/** The acting practitioner's own, active aggregate (the RLS owner policy makes another id invisible). */
export async function ownActivePractitioner(ctx: CommandContext): Promise<Result<PractitionerRow>> {
  const id = ctx.actor.practitionerId;
  if (!id) return fail(PROFILE_ERRORS.notFound);
  return activePractitioner(ctx.tx, id);
}

export async function activePractitioner(tx: DbTransaction, id: string): Promise<Result<PractitionerRow>> {
  const p = await findPractitioner(tx, id);
  if (!p) return fail(PROFILE_ERRORS.notFound);
  if (p.status !== 'active') return fail(PROFILE_ERRORS.practitionerClosed);
  return ok(p);
}

/** Records a Decision Record through 18's kernel (fails closed until it is wired, 37 §5). */
export async function decide(ctx: CommandContext, input: RecordDecisionInput): Promise<Result<RecordedDecision>> {
  return ctx.recordDecision(input);
}

/** Today's civil date in UTC (expiry jobs use the UTC date, 11 §2.2). */
export function utcDate(instant: string): string {
  return instant.slice(0, 10);
}

export function clockActor(ctx: CommandContext): { kind: string; id: string | null; correlationId: string } {
  return { kind: ctx.actor.kind === 'system' ? 'system' : ctx.actor.kind, id: ctx.actor.userId, correlationId: ctx.actor.correlationId };
}
