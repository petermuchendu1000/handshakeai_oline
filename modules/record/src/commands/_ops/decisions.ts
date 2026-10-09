/**
 * Decision Records 19 writes (00 §12.1, 18 §4.1): one place that builds the RecordDecision input so every DR names
 * its family, subject, commitments and practitioner. Called inside `asWriter('record')` (18's kernel function is
 * granted to writer roles).
 */
import type { CommandContext, CommitmentId, RecordDecisionInput, RecordedDecision, Result } from '@pantheons/kernel';

export interface DecisionSpec {
  readonly action: `${'RECORD' | 'LEVEL'}/${string}`;
  readonly reasonCode: `${'RECORD' | 'LEVEL'}/${string}`;
  readonly reasoning: string;
  readonly subject: { type: string; id: string };
  readonly subjectPractitionerId?: string | null;
  readonly labOrgId?: string | null;
  readonly commitments: readonly CommitmentId[];
  readonly secondApproverUserId?: string | null;
  readonly authorisedByDrId?: string | null;
  readonly proposedByRule?: string;
  readonly actorFieldId?: string | null;
  readonly reviewRoute?: { type: string; slaCode: string };
  readonly facts?: Record<string, unknown>;
}

export function decide(ctx: Pick<CommandContext, 'recordDecision'>, d: DecisionSpec): Promise<Result<RecordedDecision>> {
  const input: RecordDecisionInput = {
    action: d.action,
    reasonCode: d.reasonCode,
    reasoning: d.reasoning,
    evidence: [],
    subject: d.subject,
    commitments: [...d.commitments],
    ...(d.subjectPractitionerId ? { subjectPractitionerId: d.subjectPractitionerId } : {}),
    ...(d.labOrgId ? { labOrgId: d.labOrgId } : {}),
    ...(d.secondApproverUserId ? { secondApproverUserId: d.secondApproverUserId } : {}),
    ...(d.authorisedByDrId ? { authorisedByDrId: d.authorisedByDrId } : {}),
    ...(d.proposedByRule ? { proposedByRule: d.proposedByRule } : {}),
    ...(d.actorFieldId ? { actorFieldId: d.actorFieldId } : {}),
    ...(d.reviewRoute ? { reviewRoute: d.reviewRoute } : {}),
    ...(d.facts ? { facts: d.facts } : {}),
  };
  return ctx.recordDecision(input);
}
