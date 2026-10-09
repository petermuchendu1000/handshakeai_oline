/**
 * Typed query descriptors for module 18 (33 §2.4 step 1; 18 §5.2), hand-written beside the generated names. Other
 * modules and the web app call Standing queries through these (`ctx.query(GetActiveRestrictions, tx, input)`);
 * Standing registers the implementations (`defineQuery(descriptor, …)` in `modules/standing/src/queries/`).
 */
import { instantSchema, queryDescriptor } from '@pantheons/kernel';
import { z } from 'zod';

const uuid = z.uuid();
const id = z.string().min(1);
const instant = instantSchema;
const civilDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const sha = z.string().regex(/^[0-9a-f]{64}$/);

// ---- Reason codes and Decision Records ----------------------------------------------------------------------

export const reasonCodeSchema = z.object({
  id: uuid,
  family: z.string(),
  code: z.string(),
  /** `FAMILY/code`, the value `RecordDecision` takes. */
  reasonCode: z.string(),
  practitionerLabelKey: z.string().nullable(),
  description: z.string(),
  requiredEvidenceTypes: z.array(z.string()),
  minEvidenceCount: z.number().int(),
  excludedSoleEvidenceSources: z.array(z.string()),
  standaloneBanned: z.boolean(),
  allowedScopes: z.array(z.string()),
  defaultCommitments: z.array(z.string()),
  inFlightPolicy: z.enum(['finish_and_pay', 'return_and_pay']).nullable(),
});

/** `ListReasonCodes` (18 §5.2): codes of the published taxonomy version; `version` is null while none is published. */
export const ListReasonCodes = queryDescriptor({
  name: 'standing.ListReasonCodes',
  input: z.object({ family: z.string().regex(/^[A-Z][A-Z0-9-]{1,31}$/).optional() }),
  output: z.object({
    version: z.object({ versionNo: z.number().int(), effectiveFrom: instant }).nullable(),
    codes: z.array(reasonCodeSchema),
  }),
});

export const decisionEvidenceSchema = z.object({
  evidenceItemId: id,
  position: z.number().int(),
  visible: z.boolean(),
  redactionReasonCode: z.string().nullable(),
  source: z.string().nullable(),
  mediaKind: z.string().nullable(),
  contentSha256: sha.nullable(),
});

export const decisionRecordCardSchema = z.object({
  decisionRecordId: id,
  ref: z.string(),
  action: z.string(),
  producerModule: z.string(),
  reasonCode: z.string(),
  reasonCodeVersionNo: z.number().int(),
  actorKind: z.string(),
  /** Role at decision time; names are not part of the card (D-40: role and level always, names per audience). */
  actorRole: z.string().nullable(),
  hasSecondApprover: z.boolean(),
  secondApproverRole: z.string().nullable(),
  subject: z.object({ type: z.string(), id: uuid }),
  case: z.object({ type: z.string(), id: uuid }).nullable(),
  commitments: z.array(z.string()),
  reviewRoute: z.object({ type: z.string(), slaCode: z.string() }).nullable(),
  reversesDrRef: z.string().nullable(),
  reversalKind: z.string().nullable(),
  reversedBy: z.array(z.object({ ref: z.string(), reversalKind: z.string() })),
  authorisedByDrRef: z.string().nullable(),
  recordedAt: instant,
  /** Staff only; null for other audiences or once erased under the retention policy. */
  reasoning: z.string().nullable(),
  reasoningErased: z.boolean(),
  snapshotSha256: sha.nullable(),
  evidence: z.array(decisionEvidenceSchema),
  chain: z.object({ chainDay: civilDate, chainSeq: z.number().int(), rowSha256: sha, dayStatus: z.string().nullable() }),
});
export type DecisionRecordCard = z.infer<typeof decisionRecordCardSchema>;

/** `GetDecisionRecord` (18 §5.2): the DR card of every ops decision page and E-40/E-41/E-43, by id or `DR-…` ref. */
export const GetDecisionRecord = queryDescriptor({
  name: 'standing.GetDecisionRecord',
  input: z.object({ decisionRecord: id }),
  output: decisionRecordCardSchema.nullable(),
});

/** `GetDecisionTrail` (18 §5.2): DRs for an object (or case) in time order, merged with the readable audit rows. */
export const GetDecisionTrail = queryDescriptor({
  name: 'standing.GetDecisionTrail',
  input: z.union([
    z.object({ subject: z.object({ type: z.string().min(1), id }) }),
    z.object({ case: z.object({ type: z.string().min(1), id }) }),
  ]),
  output: z.object({
    entries: z.array(
      z.discriminatedUnion('kind', [
        z.object({ kind: z.literal('decision'), at: instant, ref: z.string(), action: z.string(), reasonCode: z.string(), actorKind: z.string(), actorRole: z.string().nullable(), reversesDrRef: z.string().nullable() }),
        z.object({ kind: z.literal('audit'), at: instant, action: z.string(), objectType: z.string(), actorKind: z.string() }),
      ]),
    ),
  }),
});

/** `ListRecentDecisions` (18 §5.2, 35 R-035, R-109): counts by action and producer, and the latest refs; no texts. */
export const ListRecentDecisions = queryDescriptor({
  name: 'standing.ListRecentDecisions',
  input: z.object({ sinceDays: z.number().int().min(1).max(90).default(7), limit: z.number().int().min(1).max(100).default(20) }),
  output: z.object({
    counts: z.array(z.object({ action: z.string(), producerModule: z.string(), count: z.number().int() })),
    recent: z.array(z.object({ ref: z.string(), action: z.string(), producerModule: z.string(), commitments: z.array(z.string()), recordedAt: instant })),
  }),
});

/** `VerifyChainDay` (18 §5.2, 35 R-115(c)): a sealed day, its anchors and the latest verification. */
export const VerifyChainDay = queryDescriptor({
  name: 'standing.VerifyChainDay',
  input: z.object({ chainDay: civilDate }),
  output: z.object({
    day: z
      .object({ chainDay: civilDate, drCount: z.number().int(), lastRowSha256: sha, prevDayRootSha256: sha, dayRootSha256: sha, status: z.string(), sealedAt: instant })
      .nullable(),
    anchors: z.array(z.object({ provider: z.string(), attemptNo: z.number().int(), status: z.string(), receiptSha256: sha.nullable(), providerTime: instant.nullable(), failureReason: z.string().nullable(), recordedAt: instant })),
    latestVerification: z.object({ runKind: z.string(), result: z.string(), firstBadDrId: z.string().nullable(), checkedRows: z.number().int(), recordedAt: instant }).nullable(),
  }),
});

/** `GetConflictRules()` (18 §4.4 step 0, 35 R-085): the pure exclusion rules; no case data. */
export const GetConflictRules = queryDescriptor({
  name: 'standing.GetConflictRules',
  input: z.object({}),
  output: z.object({ rules: z.array(z.object({ rule: z.string(), source: z.string(), appliesTo: z.array(z.string()) })) }),
});
