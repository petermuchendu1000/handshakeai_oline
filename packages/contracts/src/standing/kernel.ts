/**
 * Standing kernel commands (03 §2.6 rule 3) as typed descriptors. Inputs are 18 §5.1's "Input (key
 * fields)" column; outputs the documents do not specify are left open (`z.unknown()`).
 */
import { commandDescriptor, recordDecisionInputSchema } from '@pantheons/kernel';
import { z } from 'zod';

/** `standing.RecordDecision` (18 §5.1, §4.1 step 2). */
export const RecordDecision = commandDescriptor({
  name: 'standing.RecordDecision',
  input: recordDecisionInputSchema,
  output: z.object({ decisionRecordId: z.string().min(1), ref: z.string().regex(/^DR-\d{4}-\d{2}-\d{2}-\d{6}$/) }),
  kernel: true,
  errors: [
    'STANDING.UNKNOWN_ACTION',
    'STANDING.REASON_CODE_NOT_CURRENT',
    'STANDING.REASON_CODE_FAMILY_MISMATCH',
    'STANDING.REASONING_TOO_SHORT',
    'STANDING.BANNED_WORDS',
    'STANDING.STANDALONE_REASON_BANNED',
    'STANDING.EVIDENCE_REQUIRED',
    'STANDING.REDACTION_REASON_REQUIRED',
    'STANDING.REVIEW_ROUTE_REQUIRED',
    'STANDING.SECOND_APPROVER_REQUIRED',
    'STANDING.SECOND_APPROVER_SAME_AS_ACTOR',
    'STANDING.ACTOR_EXCLUDED_BY_CONFLICT',
    'STANDING.AUTOMATED_ACTOR_NOT_ALLOWED',
    'STANDING.FIELD_QUALIFICATION_REQUIRED',
    'STANDING.SNAPSHOT_REQUIRED',
    'STANDING.COMMITMENTS_REMOVED',
    'STANDING.REVERSAL_TARGET_INVALID',
    'STANDING.CHAIN_DAY_SEALED',
  ],
});

/** `standing.LiftRestriction` (18 §5.1). */
export const LiftRestriction = commandDescriptor({
  name: 'standing.LiftRestriction',
  input: z.object({ restrictionId: z.string().min(1), reasonCode: z.string().min(1), reasoning: z.string().min(1), authorisedByDrId: z.string().min(1).optional() }),
  output: z.unknown(),
  kernel: true,
  consequential: true,
  errors: ['STANDING.RESTRICTION_NOT_ACTIVE'],
});

export const kernelCommands = [RecordDecision, LiftRestriction] as const;
