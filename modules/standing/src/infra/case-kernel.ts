/**
 * The case kernel commands (18 §5.1): `OpenAccountReview`, `ImposeRestriction`, `LiftRestriction`, run inside the
 * caller's transaction as `writer_<calling module>` (25's ApproveRestriction, 14's quality endings, 11's credential
 * re-checks; Standing's own decision and withdrawal commands). The SQL kernel validates C4 (X5, R-108, R-110) and
 * records the DRs; this client resolves what it leaves to TypeScript: the response window and promised decision date
 * from C4 parameters and the contracting entity's business calendar, and typed IDs.
 */
import { err, fail, formatTypedId, kernelError, ok, toUuid, type ActorContext, type DbTransaction, type Instant, type ParameterReader, type Result, type SchemaName } from '@pantheons/kernel';
import { z } from 'zod';
import { addBusinessDays, calendarId } from './case-repo';
import { withKernelCall } from './kernel-sql';
import { actorRoleOf } from '../domain/record-decision';
import { endOfDayAfter } from '../domain/dates';

const id = z.string().min(1);
const evidenceRef = z.object({ evidenceItemId: id, visible: z.boolean().default(true), redactionReasonCode: z.string().optional(), redactionNote: z.string().max(2000).optional() });
const snapshot = z.object({ templateVersionId: id, channel: z.enum(['page', 'email', 'in_app', 'pdf']).default('page'), text: z.string().min(1), sha256: z.string().regex(/^[0-9a-f]{64}$/).optional() });

export const openAccountReviewInputSchema = z.object({
  practitionerId: id,
  /** The practitioner's user, excluded from deciding their own case (`is_subject`). */
  subjectUserId: id.optional(),
  kind: z.enum(['review', 'information_request']).default('review'),
  category: z.enum(['authenticity', 'identity', 'account_sharing', 'credential_mismatch', 'confidentiality', 'harassment', 'payment_fraud', 'quality_pattern', 'policy', 'information_request']),
  origin: z.object({ module: z.enum(['ops', 'quality', 'profile', 'staffing', 'pay']), refType: z.string().regex(/^[a-z_]{1,40}$/), refId: id }),
  openedByRole: z.string().min(1).max(60).optional(),
  reasoning: z.string().min(1),
  reasons: z.array(z.object({
    reasonCode: z.string().min(3),
    sentence: z.string().min(1).max(2000),
    clauseRef: z.string().min(1).max(120),
    policyDocumentVersionId: id.optional(),
    method: z.string().max(2000).optional(),
    resolutionHint: z.string().min(1).max(2000),
    affectsRecord: z.boolean().default(false),
    evidence: z.array(evidenceRef).default([]),
  })).min(1).max(10),
  linkedHoldIds: z.array(id).default([]),
  pausesNewRecordSharing: z.boolean().default(false),
  snapshot,
  secondApproverUserId: id.optional(),
  secondApproverRole: z.string().optional(),
  commitments: z.array(z.string()).optional(),
  /** IANA zone of the practitioner: the response window ends at the end of that day (18 §2.2 respond_by_at). */
  practitionerTimeZone: z.string().default('UTC'),
  commandExecutionId: id,
});
export type OpenAccountReviewInput = z.input<typeof openAccountReviewInputSchema>;

export const imposeRestrictionInputSchema = z.object({
  accountReviewId: id,
  scope: z.enum(['engagement', 'new_briefs', 'referee', 'account']),
  engagementId: id.optional(),
  fieldId: id.optional(),
  kind: z.enum(['interim', 'final', 'protective']).default('interim'),
  effectiveFrom: z.string().datetime({ offset: true }).optional(),
  reviewOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  reasonCode: z.string().regex(/^RESTRICT\/[a-z][a-z0-9_]+$/),
  reasoning: z.string().min(1),
  leastRestrictiveNote: z.string().max(2000).optional(),
  evidence: z.array(evidenceRef).min(1),
  secondApproverUserId: id.optional(),
  secondApproverRole: z.string().optional(),
  supersedesId: id.optional(),
  snapshot: snapshot.optional(),
  authorisedByDrId: id.optional(),
  commitments: z.array(z.string()).optional(),
  commandExecutionId: id,
});
export type ImposeRestrictionInput = z.input<typeof imposeRestrictionInputSchema>;

export const liftRestrictionInputSchema = z.object({
  restrictionId: id,
  liftReason: z.enum(['decision', 'withdrawn', 'moot', 'protective_cleared']).default('decision'),
  reasonCode: z.string().min(3),
  reasoning: z.string().min(1),
  authorisedByDrId: id.optional(),
  snapshot: snapshot.optional(),
  commandExecutionId: id,
});
export type LiftRestrictionInput = z.input<typeof liftRestrictionInputSchema>;

export interface CaseKernel {
  openAccountReview(input: OpenAccountReviewInput): Promise<Result<{ accountReviewId: string; ref: string; decisionRecordId: string; respondByAt: string; decisionPromisedOn: string; isExisting: boolean }>>;
  imposeRestriction(input: ImposeRestrictionInput): Promise<Result<{ restrictionId: string; decisionRecordId: string; isExisting: boolean }>>;
  liftRestriction(input: LiftRestrictionInput): Promise<Result<{ restrictionId: string; decisionRecordId: string; isExisting: boolean }>>;
}

/** The contracting entity's calendar (ADR-0015: England and Wales). */
export const CONTRACTING_ENTITY_CALENDAR = 'GB-ENG';

const invalid = (command: string, e: z.ZodError) => err(kernelError('standing', 'inputInvalid', { command, issues: e.issues.map((i) => ({ path: i.path.join('.'), code: i.code })) }));

function actorJson(actor: ActorContext): Record<string, unknown> {
  return { kind: actor.kind, userId: actor.userId, role: actorRoleOf(actor), systemJob: actor.kind === 'system' ? (actor.job ?? null) : null };
}

const u = (v: string | undefined): string | null => (v === undefined ? null : toUuid(v));
const evid = (e: z.output<typeof evidenceRef>) => ({ evidenceItemId: toUuid(e.evidenceItemId), visible: e.visible, redactionReasonCode: e.redactionReasonCode ?? null, redactionNote: e.redactionNote ?? null });

async function numberParam(p: ParameterReader, key: string, at: Instant): Promise<Result<number>> {
  const r = await p.getParameter<unknown>(key, at);
  if (!r.ok) return r;
  return typeof r.value.value === 'number' ? ok(r.value.value) : fail({ code: 'PLATFORM.PARAMETER_MISSING', category: 'precondition', details: { key } });
}

export function createCaseKernel(deps: { tx: DbTransaction; actor: ActorContext; module: SchemaName; parameters: ParameterReader; now: () => Instant }): CaseKernel {
  const correlationId = toUuid(deps.actor.correlationId);
  return {
    async openAccountReview(raw) {
      const parsed = openAccountReviewInputSchema.safeParse(raw);
      if (!parsed.success) return invalid('standing.OpenAccountReview', parsed.error);
      const input = parsed.data;
      const now = deps.now();
      const windowDays = await numberParam(deps.parameters, 'C4.account_response_window_days', now);
      if (!windowDays.ok) return windowDays;
      const slaDays = await numberParam(deps.parameters, 'C4.appeal_sla_business_days', now);
      if (!slaDays.ok) return slaDays;
      const cal = await calendarId(deps.tx, CONTRACTING_ENTITY_CALENDAR);
      if (!cal) return fail({ code: 'PLATFORM.CALENDAR_INCOMPLETE', category: 'precondition', details: { calendar: CONTRACTING_ENTITY_CALENDAR } });
      const respondByAt = endOfDayAfter(Date.parse(now), windowDays.value, input.practitionerTimeZone);
      // add_business_time returns the start of the day after the N-th business day; the promise is that N-th day.
      const after = await addBusinessDays(deps.tx, cal, respondByAt, slaDays.value);
      const decisionPromisedOn = new Date(Date.parse(after) - 86_400_000).toISOString().slice(0, 10);
      const sqlInput = {
        practitionerId: toUuid(input.practitionerId), subjectUserId: u(input.subjectUserId), kind: input.kind,
        category: input.kind === 'information_request' ? 'information_request' : input.category,
        origin: { module: input.origin.module, refType: input.origin.refType, refId: toUuid(input.origin.refId) },
        openedByRole: input.openedByRole ?? actorRoleOf(deps.actor), respondByAt, decisionPromisedOn, reasoning: input.reasoning,
        locale: deps.actor.locale.split('-')[0] ?? 'en', linkedHoldIds: input.linkedHoldIds.map((h) => toUuid(h)), pausesNewRecordSharing: input.pausesNewRecordSharing,
        reasons: input.reasons.map((r) => ({ ...r, policyDocumentVersionId: u(r.policyDocumentVersionId), evidence: r.evidence.map(evid) })),
        snapshot: { ...input.snapshot, templateVersionId: toUuid(input.snapshot.templateVersionId) },
        actor: actorJson(deps.actor), secondApproverUserId: u(input.secondApproverUserId), secondApproverRole: input.secondApproverRole ?? null,
        ...(input.commitments ? { commitments: input.commitments } : {}),
        commandExecutionId: toUuid(input.commandExecutionId), correlationId,
      };
      const result = await withKernelCall(deps.tx, deps.module, async (sql) => {
        const rows = await sql<{ account_review_id: string; account_review_ref: string; decision_record_id: string; is_existing: boolean }[]>`select * from standing.open_account_review(${sql.json(sqlInput as never)})`;
        return rows[0] as { account_review_id: string; account_review_ref: string; decision_record_id: string; is_existing: boolean };
      });
      if (!result.ok) return result;
      return ok({ accountReviewId: formatTypedId('arv', result.value.account_review_id), ref: result.value.account_review_ref, decisionRecordId: formatTypedId('dcr', result.value.decision_record_id), respondByAt, decisionPromisedOn, isExisting: result.value.is_existing });
    },

    async imposeRestriction(raw) {
      const parsed = imposeRestrictionInputSchema.safeParse(raw);
      if (!parsed.success) return invalid('standing.ImposeRestriction', parsed.error);
      const i = parsed.data;
      const sqlInput = {
        ...i, accountReviewId: toUuid(i.accountReviewId), engagementId: u(i.engagementId), fieldId: u(i.fieldId), supersedesId: u(i.supersedesId),
        authorisedByDrId: u(i.authorisedByDrId), secondApproverUserId: u(i.secondApproverUserId), evidence: i.evidence.map(evid),
        snapshot: i.snapshot ? { ...i.snapshot, templateVersionId: toUuid(i.snapshot.templateVersionId) } : null,
        actor: actorJson(deps.actor), locale: deps.actor.locale.split('-')[0] ?? 'en', commandExecutionId: toUuid(i.commandExecutionId), correlationId,
      };
      const result = await withKernelCall(deps.tx, deps.module, async (sql) => {
        const rows = await sql<{ restriction_id: string; decision_record_id: string; is_existing: boolean }[]>`select * from standing.impose_restriction(${sql.json(sqlInput as never)})`;
        return rows[0] as { restriction_id: string; decision_record_id: string; is_existing: boolean };
      });
      if (!result.ok) return result;
      return ok({ restrictionId: formatTypedId('rst', result.value.restriction_id), decisionRecordId: formatTypedId('dcr', result.value.decision_record_id), isExisting: result.value.is_existing });
    },

    async liftRestriction(raw) {
      const parsed = liftRestrictionInputSchema.safeParse(raw);
      if (!parsed.success) return invalid('standing.LiftRestriction', parsed.error);
      const i = parsed.data;
      const sqlInput = {
        ...i, restrictionId: toUuid(i.restrictionId), authorisedByDrId: u(i.authorisedByDrId),
        snapshot: i.snapshot ? { ...i.snapshot, templateVersionId: toUuid(i.snapshot.templateVersionId) } : null,
        actor: actorJson(deps.actor), locale: deps.actor.locale.split('-')[0] ?? 'en', commandExecutionId: toUuid(i.commandExecutionId), correlationId,
      };
      const result = await withKernelCall(deps.tx, deps.module, async (sql) => {
        const rows = await sql<{ restriction_id: string; decision_record_id: string; is_existing: boolean }[]>`select * from standing.lift_restriction(${sql.json(sqlInput as never)})`;
        return rows[0] as { restriction_id: string; decision_record_id: string; is_existing: boolean };
      });
      if (!result.ok) return result;
      return ok({ restrictionId: formatTypedId('rst', result.value.restriction_id), decisionRecordId: formatTypedId('dcr', result.value.decision_record_id), isExisting: result.value.is_existing });
    },
  };
}
