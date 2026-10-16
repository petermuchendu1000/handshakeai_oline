/**
 * The CommandEnvironment of a running command, for commands that run another staffing command in the same
 * transaction (jobs that loop, subscribers). Decisions recorded by the inner command count for the outer one.
 */
import type { CommandContext, CommandEnvironment } from '@pantheons/kernel';

export function envOf(ctx: CommandContext): CommandEnvironment {
  return {
    actor: ctx.actor,
    tx: ctx.tx,
    clock: { now: () => ctx.now },
    query: ctx.query,
    emit: ctx.emit,
    decisions: { recordDecision: (d) => ctx.recordDecision(d) },
    parameters: { getParameter: ctx.getParameter },
    flags: ctx.flags,
    audit: { recordAudit: (_tx, record) => ctx.recordAudit(record) },
    // Passed through so an inner command declaring an `idempotencyKey` is claimed rather than refused
    // (26 §4.9 item 3; ADR-0042). No staffing command declares one today, which is why this was easy to miss.
    ...(ctx.idempotency !== undefined ? { idempotency: ctx.idempotency } : {}),
  };
}
