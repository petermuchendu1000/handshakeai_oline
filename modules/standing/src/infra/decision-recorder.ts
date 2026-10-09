/**
 * The kernel command `standing.RecordDecision` (18 §4.1, §5.1) as the kernel's `DecisionRecorder` port. The
 * composition root builds one per transaction and puts it in the CommandEnvironment, so every consequential command
 * in every module records its Decision Record in its own transaction through `ctx.recordDecision` (37 §5).
 *
 * Which command is recording (the DR's `producer_module` and `command_name`) comes from, in order: the second
 * argument (`meta`, when the kernel passes it), the command the environment was built for (`bound`), or nothing:
 * then the recorder fails closed with `STANDING.KERNEL_COMMAND_UNBOUND` rather than write a DR that names no
 * command. The database fences the rest: under `writer_<module>` only that module's actions are accepted.
 */
import {
  err,
  fail,
  formatTypedId,
  isParameterKey,
  kernelError,
  ok,
  recordDecisionInputSchema,
  type ActorContext,
  type DbTransaction,
  type DecisionRecorder,
  type IdGenerator,
  type Instant,
  type ParameterReader,
  type RecordDecisionInput,
  type RecordedDecision,
  type Result,
} from '@pantheons/kernel';
import { STANDING_ERRORS } from '../domain/errors';
import {
  checkReasoningLength,
  isGuardFailure,
  lintReasoning,
  reasoningMinCharsKey,
  toKernelSqlInput,
  type GuardFailure,
  type RecordingCommand,
} from '../domain/record-decision';
import { withKernelCall } from './kernel-sql';

export interface DecisionRecorderDeps {
  readonly tx: DbTransaction;
  readonly actor: ActorContext;
  readonly ids: IdGenerator;
  readonly now: () => Instant;
  readonly parameters?: ParameterReader;
  readonly release?: string | null;
  readonly bound?: RecordingCommand;
}

/** `DecisionRecorder` with the optional recording-command argument the kernel may pass. */
export interface StandingDecisionRecorder extends DecisionRecorder {
  recordDecision(input: RecordDecisionInput, meta?: RecordingCommand): Promise<Result<RecordedDecision>>;
}

const asFailure = (g: GuardFailure): Result<never> =>
  fail({ code: g.error.code, category: g.error.category, ...(g.details ? { details: g.details } : {}) });

async function minReasoningChars(deps: DecisionRecorderDeps, action: string): Promise<number | null> {
  if (!deps.parameters) return null;
  const key = reasoningMinCharsKey(action);
  if (!isParameterKey(key)) return null;
  const resolved = await deps.parameters.getParameter<number>(key, deps.now());
  // The parameter is an optional per-family override (18 §2.2); the action's floor is enforced in the database.
  return resolved.ok && typeof resolved.value.value === 'number' ? resolved.value.value : null;
}

export function createDecisionRecorder(deps: DecisionRecorderDeps): StandingDecisionRecorder {
  return {
    async recordDecision(raw, meta) {
      const parsed = recordDecisionInputSchema.safeParse(raw);
      if (!parsed.success) {
        return err(kernelError('standing', 'inputInvalid', { command: 'standing.RecordDecision', issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), code: i.code })) }));
      }
      const input = parsed.data as RecordDecisionInput;
      const recording = meta ?? deps.bound;
      if (!recording) return fail({ code: STANDING_ERRORS.kernelCommandUnbound.code, category: STANDING_ERRORS.kernelCommandUnbound.category });

      const banned = lintReasoning(input);
      if (banned) return asFailure(banned);
      const tooShort = checkReasoningLength(input.reasoning, await minReasoningChars(deps, input.action));
      if (tooShort) return asFailure(tooShort);

      const sqlInput = toKernelSqlInput({
        input,
        actor: deps.actor,
        recording,
        commandExecutionId: input.commandExecutionId ?? deps.ids.newId(),
        release: deps.release ?? null,
      });
      if (isGuardFailure(sqlInput)) return asFailure(sqlInput);

      const call = () =>
        withKernelCall(deps.tx, recording.module, async (sql) => {
          const rows = await sql<{ decision_record_id: string; decision_record_ref: string }[]>`
            select decision_record_id, decision_record_ref from standing.record_decision(${sql.json(sqlInput as never)})`;
          const row = rows[0];
          if (!row) throw new Error('standing.record_decision returned no row');
          return row;
        });
      let result = await call();
      // A transaction straddling midnight plus the seal grace lands on the next day on retry (18 §4.1 step 3).
      if (!result.ok && result.error.code === STANDING_ERRORS.chainDaySealed.code) result = await call();
      if (!result.ok) return result;
      return ok({ decisionRecordId: formatTypedId('dcr', result.value.decision_record_id), ref: result.value.decision_record_ref });
    },
  };
}

/** The port when Standing is not reachable: fails closed (00 §12.1). */
export const unwiredDecisionRecorder: DecisionRecorder = {
  recordDecision: async () => fail({ code: STANDING_ERRORS.kernelNotWired.code, category: STANDING_ERRORS.kernelNotWired.category }),
};
