/**
 * Decision Records 23 writes (00 §12.1; 23 §5.1): `TERMS-CHANGE/publish` and `TERMS-CHANGE/withdraw` for a
 * material change to practitioner-facing legal terms (C19, C3). The subject is the legal document or its version,
 * never a person. Benchmarks write no Decision Record: 23 §5.1 gives them none and a research number is not one of
 * 00 §12.1's consequential subjects; their two-person rule is enforced in the command and recorded in the audit.
 */
import type { CommandContext, CommitmentId, RecordDecisionInput, RecordedDecision, Result } from '@pantheons/kernel';

export type ContentDecisionAction = 'TERMS-CHANGE/publish' | 'TERMS-CHANGE/withdraw';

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
