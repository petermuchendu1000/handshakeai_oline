/**
 * Helpers every staffing command shares: recording a Decision Record through the standing kernel (00 §12.1, 37 §5)
 * and the subject and commitment facts staffing's DRs carry. Not a command file.
 */
import { ok, type CommandContext, type CommitmentId, type Result } from '@pantheons/kernel';

export interface DrInput {
  action: `${string}/${string}`;
  /** `FAMILY/code`; families seeded by 18 (R-112); codes this module needs beyond Ops §0.6 are reported. */
  reasonCode?: string;
  reasoning: string;
  subject: { type: string; id: string };
  commitments: CommitmentId[];
  subjectPractitionerId?: string | undefined;
  labOrgId?: string | undefined;
  secondApproverUserId?: string | undefined;
  proposedByRule?: string | undefined;
  authorisedByDrId?: string | undefined;
  facts?: Record<string, unknown> | undefined;
  evidence?: { evidenceItemId: string; visible: boolean }[] | undefined;
}

/** `ctx.recordDecision`; fails closed (STANDING.KERNEL_NOT_WIRED until 18 wires it) and returns the DR id. */
export async function decide(ctx: CommandContext, d: DrInput): Promise<Result<string>> {
  const recorded = await ctx.recordDecision({
    action: d.action,
    reasonCode: d.reasonCode ?? d.action,
    reasoning: d.reasoning,
    subject: d.subject,
    commitments: d.commitments,
    ...(d.subjectPractitionerId ? { subjectPractitionerId: d.subjectPractitionerId } : {}),
    ...(d.labOrgId ? { labOrgId: d.labOrgId } : {}),
    ...(d.secondApproverUserId ? { secondApproverUserId: d.secondApproverUserId } : {}),
    ...(d.proposedByRule ? { proposedByRule: d.proposedByRule } : {}),
    ...(d.authorisedByDrId ? { authorisedByDrId: d.authorisedByDrId } : {}),
    ...(d.facts ? { facts: d.facts } : {}),
    ...(d.evidence ? { evidence: d.evidence } : {}),
  });
  return recorded.ok ? ok(recorded.value.decisionRecordId) : recorded;
}

/** The civil date of the command's instant in a zone (00 §7.2). */
export function todayIn(ctx: CommandContext | { now: string }, timeZone = 'UTC'): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(ctx.now));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

