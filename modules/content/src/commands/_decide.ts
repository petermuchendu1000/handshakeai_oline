/**
 * Decision Records 23 writes (00 §12.1; 23 §5.1). Two actions: `TERMS-CHANGE/publish` and `TERMS-CHANGE/withdraw`
 * for practitioner-facing legal versions (C19, C3), and `BENCHMARK/publish` / `BENCHMARK/retract` for research
 * numbers (C6, C16, C22), both two-person. The subject is the document or the benchmark version, never a person.
 */
import type { CommandContext, CommitmentId, RecordDecisionInput, RecordedDecision, Result } from '@pantheons/kernel';

export type ContentDecisionAction = 'TERMS-CHANGE/publish' | 'TERMS-CHANGE/withdraw' | 'BENCHMARK/publish' | 'BENCHMARK/retract';

export interface ContentDecision {
  readonly action: ContentDecisionAction;
  readonly reasonCode: string;
  readonly reasoning: string;
  readonly subject: { type: string; id: string };
  readonly commitments: readonly CommitmentId[];
  readonly secondApproverUserId?: string | null;
  readonly reversesDrId?: string | null;
  readonly facts?: Record<string, unknown>;
}

export function decide(ctx: Pick<CommandContext, 'recordDecision'>, d: ContentDecision): Promise<Result<RecordedDecision>> {
  const input: RecordDecisionInput = {
    action: d.action,
    reasonCode: d.reasonCode,
    reasoning: d.reasoning,
    evidence: [],
    subject: d.subject,
    commitments: [...d.commitments],
    ...(d.secondApproverUserId ? { secondApproverUserId: d.secondApproverUserId } : {}),
    ...(d.reversesDrId ? { reversesDrId: d.reversesDrId } : {}),
    ...(d.facts ? { facts: d.facts } : {}),
  };
  return ctx.recordDecision(input);
}
