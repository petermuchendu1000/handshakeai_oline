/** Clock rounds of a ticket (24 §3.4): start a new round, stop the running one, supersede on re-route. */
import { fail, ok, type CommandContext, type DbTransaction, type Result } from '@pantheons/kernel';
import { SUPPORT_ERRORS } from '../domain/errors';
import { CLOCK_TARGET_PARAMETER } from '../domain/routes';
import { clockById, previewDueAt, startClock, stopClock } from '../infra/clocks';
import { readNumberWithRef } from '../infra/parameters';
import { insertEvent, type TicketRow } from '../infra/tickets-repo';

function actorKind(ctx: CommandContext): string {
  return ctx.actor.kind === 'api_key' ? 'system' : ctx.actor.kind;
}

/** Starts round n+1 with the ticket's tier code; `fromStartedAt` keeps the original start (re-route, I-6). */
export async function startRound(ctx: CommandContext, w: DbTransaction, t: Pick<TicketRow, 'id' | 'labOrgId' | 'requesterPractitionerId' | 'clockRound'>, code: string | null, fromStartedAt: string | null = null, sameRound = false): Promise<Result<{ currentClockId: string | null; replyDueAt: string | null; clockRound: number }>> {
  if (code === null) return ok({ currentClockId: null, replyDueAt: null, clockRound: t.clockRound });
  const key = CLOCK_TARGET_PARAMETER[code];
  if (!key) return fail({ ...SUPPORT_ERRORS.parameterNotSet, details: { clockCode: code } });
  const target = await readNumberWithRef(ctx, key);
  if (!target.ok) return target;
  const dueAt = fromStartedAt ? await previewDueAt(w, code, fromStartedAt, target.value.value) : null;
  const started = await startClock(w, { clockCode: code, subjectType: 'ticket', subjectId: t.id, targetValue: target.value.value, parameterVersionRef: target.value.versionRef, labOrgId: t.labOrgId, practitionerId: t.requesterPractitionerId, dueAt, actor: ctx.actor });
  if (!started.ok) return started;
  const round = sameRound ? Math.max(1, t.clockRound) : t.clockRound + 1;
  await insertEvent(w, { ticketId: t.id, eventType: 'clock_started', clockId: started.value.clockId, clockRound: round, detail: { clock_code: code }, actorKind: actorKind(ctx), actorId: ctx.actor.userId });
  return ok({ currentClockId: started.value.clockId, replyDueAt: started.value.dueAt, clockRound: round });
}

export async function stopRound(ctx: CommandContext, w: DbTransaction, t: Pick<TicketRow, 'id' | 'currentClockId' | 'clockRound'>, reason: 'staff_replied' | 'resolved' | 'superseded'): Promise<Result<'met' | 'missed' | 'none'>> {
  const outcome = await stopClock(w, t.currentClockId, reason, ctx.actor);
  if (!outcome.ok) return outcome;
  if (outcome.value !== 'none') {
    await insertEvent(w, { ticketId: t.id, eventType: 'clock_stopped', clockId: t.currentClockId, clockRound: t.clockRound, detail: { stop_reason: reason, outcome: outcome.value }, actorKind: actorKind(ctx), actorId: ctx.actor.userId });
  }
  return outcome;
}

/** Re-route / priority change: stop as superseded, restart under the new code from the round's original start. */
export async function supersedeRound(ctx: CommandContext, w: DbTransaction, t: TicketRow, newCode: string | null): Promise<Result<{ currentClockId: string | null; replyDueAt: string | null; clockRound: number }>> {
  if (t.status !== 'open' && t.status !== 'reopened') return ok({ currentClockId: t.currentClockId, replyDueAt: t.replyDueAt, clockRound: t.clockRound });
  const running = await clockById(w, t.currentClockId);
  const stopped = await stopRound(ctx, w, t, 'superseded');
  if (!stopped.ok) return stopped;
  return startRound(ctx, w, t, newCode, running?.startedAt ?? ctx.now, true);
}
