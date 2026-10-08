/**
 * Decision Records (00 §12.1) and the client for 18's kernel command `standing.RecordDecision`
 * (18 §5.1). A consequential command calls `ctx.recordDecision` in its own transaction.
 */
import { z } from 'zod';
import type { Result } from './result';

/** C1–C22 (playbook §3.4). */
export const COMMITMENT_ID_PATTERN = /^C(?:[1-9]|1[0-9]|2[0-2])$/;
export type CommitmentId = `C${number}`;
export const commitmentIdSchema = z.string().regex(COMMITMENT_ID_PATTERN) as unknown as z.ZodType<CommitmentId, string>;

/** `<REASON-FAMILY>/<action>`, e.g. `RESTRICT/impose`, `ENG-END/notice` (00 §12.1). */
export const DECISION_ACTION_PATTERN = /^[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*\/[a-z][a-z0-9_]*$/;
export type DecisionAction = `${string}/${string}`;

/** The reason-code family of an action (`RESTRICT/impose` → `RESTRICT`). */
export function reasonFamilyOf(action: string): string {
  const family = action.split('/')[0] ?? '';
  if (!DECISION_ACTION_PATTERN.test(action)) throw new RangeError(`Not a decision action: ${action}`);
  return family;
}

const uuidOrTyped = z.string().min(1);

/** Input of `standing.RecordDecision`, field for field from 18 §5.1. */
export const recordDecisionInputSchema = z.object({
  action: z.string().regex(DECISION_ACTION_PATTERN) as unknown as z.ZodType<DecisionAction, string>,
  reasonCode: z.string().min(1),
  /** ≥ 1 sentence; stored as erasable text by hash (00 §8.4). Minimum length is 18's per-family parameter. */
  reasoning: z.string().min(1),
  evidence: z
    .array(
      z.object({
        evidenceItemId: uuidOrTyped,
        visible: z.boolean(),
        redactionReasonCode: z.string().optional(),
        redactionNote: z.string().optional(),
      }),
    )
    .default([]),
  subject: z.object({ type: z.string().min(1), id: uuidOrTyped }),
  subjectPractitionerId: uuidOrTyped.optional(),
  labOrgId: uuidOrTyped.optional(),
  case: z.object({ type: z.string().min(1), id: uuidOrTyped }).optional(),
  secondApproverUserId: uuidOrTyped.optional(),
  commitments: z.array(commitmentIdSchema),
  snapshot: z
    .object({ templateVersionId: uuidOrTyped, channel: z.string().min(1), text: z.string().min(1), sha256: z.string().regex(/^[0-9a-f]{64}$/) })
    .optional(),
  reviewRoute: z.object({ type: z.string().min(1), slaCode: z.string().min(1) }).optional(),
  reversesDrId: uuidOrTyped.optional(),
  reversalKind: z.string().optional(),
  authorisedByDrId: uuidOrTyped.optional(),
  proposedByRule: z.string().optional(),
  actorFieldId: uuidOrTyped.optional(),
  facts: z.record(z.string(), z.unknown()).optional(),
  commandExecutionId: uuidOrTyped.optional(),
});

export type RecordDecisionInput = z.input<typeof recordDecisionInputSchema>;

export interface RecordedDecision {
  /** `standing.decision_records.id` (typed `dcr`). */
  readonly decisionRecordId: string;
  /** `DR-YYYY-MM-DD-NNNNNN`. */
  readonly ref: string;
}

/** Client interface; the implementation calls 18's `security definer` function in the caller's transaction. */
export interface DecisionRecorder {
  recordDecision(input: RecordDecisionInput): Promise<Result<RecordedDecision>>;
}
