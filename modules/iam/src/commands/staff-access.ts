/**
 * Staff access: request, two-person grant, break-glass, revocation and the quarterly review
 * (10 §3.7–§3.9, §4.5, §5.1; A-29; C16, I-10-02, I-10-03, I-10-15).
 *
 * Every grant here is consequential: it changes who can see a lab's data, so each writes a Decision Record
 * through `standing.RecordDecision` and a **client-visible** audit row for every tenant in scope, which is
 * what the lab reads in L-19 (`35` R-003, I-10-15 `iam.grant_mirrors_to_client_audit`).
 */
import { defineCommand, fail, formatTypedId, isSystem, ok, toUuid, type CommandContext, type DbTransaction } from '@pantheons/kernel';
import { IamAccessRequestSubmitted, IamAccessReviewOpened, IamBreakGlassInvoked, IamStaffAccessGranted, IamStaffAccessRevoked } from '@pantheons/contracts/iam';
import { z } from 'zod';
import { IAM_ERRORS } from '../domain/errors';
import { checkApprover, grantTooLong, breakGlassTooLong, needsTwoPeople, scopeTooBroad, widensRequest } from '../domain/staff-access';
import { recordAudit } from '../infra/audit';
import { readNumber } from '../infra/parameters';
import { startBreakGlassReviewClock } from '../infra/clocks';
import { revokeSessionsOnHost } from '../infra/account-repo';
import {
  closeCompletedReviews,
  decideReviewItem,
  findAccessRequest,
  findGrant,
  findLapsedAccessRequests,
  findLapsedReviewItems,
  findReviewItem,
  findStaffMember,
  findStaffMemberByUser,
  findStaffRole,
  insertAccessGrant,
  insertAccessRequest,
  insertAccessReview,
  insertAccessReviewItems,
  insertGrantRevocation,
  insertStaffMember,
  listActiveGrantIds,
  markRequestApproved,
  markRequestClosed,
  markStaffOffboarded,
  setRequestFirstApprover,
} from '../infra/staff-access-repo';

const scopeInput = z.object({
  clientScope: z.enum(['all', 'listed']),
  clientLabOrgIds: z.array(z.uuid()).default([]),
  fieldScope: z.enum(['all', 'listed']),
  fieldIds: z.array(z.uuid()).default([]),
});

/**
 * A Decision Record reason code, in the only shape `standing.record_decision` resolves: `FAMILY/code`.
 *
 * Every command in this file records an `ACCESS/*` action, and `ACCESS` is the one family those actions admit
 * (`standing.decision_action_types.allowed_families`), so the family is fixed here rather than left to a caller.
 * It was `z.string().min(1).max(64)` with BARE defaults (`role_needed_for_work`, `offboarding`,
 * `review_confirmed`, `review_not_confirmed`), and the function splits `reasonCode` on '/'
 * (`20261008200100_standing_create_kernel_commands.sql` step 2), so a bare code resolved to the family
 * `role_needed_for_work` and the EMPTY code, matched nothing, and every one of these commands failed
 * `STANDING.REASON_CODE_NOT_CURRENT` — no staff access could be granted, revoked, confirmed or lapsed at all.
 * The codes themselves were right and published under `ACCESS` all along; only the prefix was missing.
 *
 * The regex is the same guard labs, ops, profile and standing already put on their own reason codes, and it is
 * what keeps the next bare default from compiling into a dead command.
 */
const accessReasonCode = z.string().regex(/^ACCESS\/[a-z][a-z0-9_]{1,55}$/);

/** A staff actor acting on A-29 must be an active staff member on an `aal2` session (I-10-05). */
const isAal2Staff = (actor: { kind: string; aal?: string }): boolean => actor.kind === 'staff' && actor.aal === 'aal2';

/**
 * The client-visible audit rows a grant, revocation or expiry writes: one per tenant in scope, so the lab
 * sees "who, which role, from when to when, and the justification reference" in L-19 (C16, I-10-15). A grant
 * with client scope `all` has no listed tenant, so it writes one internal row instead.
 */
async function auditPerTenant(
  w: DbTransaction,
  ctx: CommandContext,
  args: {
    readonly action: 'permission_change';
    readonly grantId: string;
    readonly labOrgIds: readonly string[];
    readonly subjectUserId: string | null;
    readonly details: Record<string, string | number | boolean | null>;
  },
): Promise<void> {
  const tenants: (string | null)[] = args.labOrgIds.length > 0 ? [...args.labOrgIds] : [null];
  for (const labOrgId of tenants) {
    await recordAudit(w, {
      action: args.action,
      objectType: 'access_grant',
      objectId: args.grantId,
      correlationId: ctx.actor.correlationId,
      actorKind: ctx.actor.kind,
      actorUserId: ctx.actor.userId,
      ...(ctx.actor.job === undefined ? {} : { actorJob: ctx.actor.job }),
      subjectUserId: args.subjectUserId,
      accessGrantId: args.grantId,
      labOrgId,
      details: args.details,
      clientVisibility: labOrgId === null ? 'none' : 'visible',
    });
  }
}

/** iam.CreateStaffMember (10 §5.1; A-29). A staff record on its own grants nothing: access needs a grant. */
export const CreateStaffMember = defineCommand({
  name: 'iam.CreateStaffMember',
  input: z.object({
    userId: z.uuid(),
    displayName: z.string().trim().min(1).max(120),
    team: z.enum(['vetting', 'supply', 'delivery', 'qa', 'finance', 'trust_safety', 'welfare', 'appeals', 'data', 'comms', 'legal', 'security', 'support', 'advocacy', 'content', 'external']),
    isExternal: z.boolean().default(false),
    fieldIds: z.array(z.uuid()).default([]),
    managerStaffMemberId: z.uuid().nullable().default(null),
    githubLogin: z.string().trim().min(1).max(80).nullable().default(null),
    externalAffiliation: z.string().trim().max(200).nullable().default(null),
    startedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  }),
  output: z.object({ staffMemberId: z.uuid() }),
  consequential: false,
  errors: [IAM_ERRORS.alreadyStaff.code],
  authorize: (actor) => isAal2Staff(actor) || isSystem(actor),
  handler: async (ctx, input) =>
    ctx.asWriter('iam', async (w) => {
      const staffMemberId = await insertStaffMember(w, { ...input, fieldIds: input.fieldIds });
      if (staffMemberId === null) return fail(IAM_ERRORS.alreadyStaff);
      await recordAudit(w, {
        action: 'create',
        objectType: 'staff_member',
        objectId: staffMemberId,
        correlationId: ctx.actor.correlationId,
        actorKind: ctx.actor.kind,
        actorUserId: ctx.actor.userId,
        subjectUserId: input.userId,
        details: { team: input.team, is_external: input.isExternal },
      });
      return ok({ staffMemberId });
    }),
});

/** iam.RequestStaffAccess (10 §3.7, §5.1; A-29 and "Request access to this project" on any ops page). */
export const RequestStaffAccess = defineCommand({
  name: 'iam.RequestStaffAccess',
  input: scopeInput.extend({
    roleCode: z.string().min(1).max(64),
    days: z.number().int().min(1).max(365),
    /**
     * This text becomes the Decision Record's `reasoning` when the request is approved, and
     * `standing.decision_action_types.min_reasoning_chars` for `ACCESS/grant` is 40. A shorter justification
     * would be accepted here and then refused at the grant, which is the worst place to find out.
     */
    justification: z.string().trim().min(40).max(1000),
    justificationRef: z.string().trim().max(200).nullable().default(null),
  }),
  output: z.object({ requestId: z.uuid(), roleCode: z.string() }),
  consequential: false,
  errors: [IAM_ERRORS.grantTooLong.code, IAM_ERRORS.scopeTooBroad.code, IAM_ERRORS.notFound.code],
  authorize: isAal2Staff,
  handler: async (ctx, input) => {
    const [maxDays, ttlDays] = await Promise.all([readNumber(ctx, 'iam.staff_grant_max_days'), readNumber(ctx, 'iam.access_request_ttl_days')]);
    if (!maxDays.ok) return maxDays;
    if (!ttlDays.ok) return ttlDays;
    const role = await findStaffRole(ctx.tx, input.roleCode);
    if (role === null) return fail(IAM_ERRORS.notFound);
    const requester = await findStaffMemberByUser(ctx.tx, ctx.actor.userId as string);
    if (requester === null || requester.status !== 'active') return fail(IAM_ERRORS.notFound);
    if (grantTooLong(input.days, maxDays.value)) return fail({ ...IAM_ERRORS.grantTooLong, details: { maxDays: maxDays.value } });
    if (scopeTooBroad(role.code, role.permissions, input.clientScope)) return fail(IAM_ERRORS.scopeTooBroad);
    if (input.clientScope === 'listed' && input.clientLabOrgIds.length === 0) return fail(IAM_ERRORS.scopeTooBroad);
    if (input.fieldScope === 'listed' && input.fieldIds.length === 0) return fail(IAM_ERRORS.scopeTooBroad);

    return ctx.asWriter('iam', async (w) => {
      const requestId = await insertAccessRequest(w, {
        requesterStaffMemberId: requester.staffMemberId,
        roleId: role.roleId,
        clientScope: input.clientScope,
        clientLabOrgIds: input.clientLabOrgIds,
        fieldScope: input.fieldScope,
        fieldIds: input.fieldIds,
        requestedDays: input.days,
        justification: input.justification,
        justificationRef: input.justificationRef,
        ttlDays: ttlDays.value,
      });
      await recordAudit(w, {
        action: 'create',
        objectType: 'access_request',
        objectId: requestId,
        correlationId: ctx.actor.correlationId,
        actorKind: ctx.actor.kind,
        actorUserId: ctx.actor.userId,
        details: { role_code: role.code, client_scope: input.clientScope, days: input.days },
      });
      const emitted = await ctx.emit(
        IamAccessRequestSubmitted,
        { request_id: formatTypedId('acq', requestId), role_code: role.code, stage: 'requested' },
        { aggregateId: requestId },
      );
      if (!emitted.ok) return emitted;
      return ok({ requestId, roleCode: role.code });
    });
  },
});

/** iam.WithdrawStaffAccessRequest (10 §5.1): only the requester, only while it is still open. */
export const WithdrawStaffAccessRequest = defineCommand({
  name: 'iam.WithdrawStaffAccessRequest',
  input: z.object({ requestId: z.uuid() }),
  output: z.object({ requestId: z.uuid() }),
  consequential: false,
  errors: [IAM_ERRORS.invalidState.code, IAM_ERRORS.notFound.code],
  authorize: isAal2Staff,
  handler: async (ctx, input) => {
    const request = await findAccessRequest(ctx.tx, input.requestId);
    if (request === null) return fail(IAM_ERRORS.notFound);
    const me = await findStaffMemberByUser(ctx.tx, ctx.actor.userId as string);
    if (me === null || me.staffMemberId !== request.requesterStaffMemberId) return fail(IAM_ERRORS.notFound);
    return ctx.asWriter('iam', async (w) => {
      if (!(await markRequestClosed(w, input.requestId, 'withdrawn', null))) return fail(IAM_ERRORS.invalidState);
      return ok({ requestId: input.requestId });
    });
  },
});

/** iam.DenyStaffAccess (10 §5.1): an approver says no, with a note the requester sees. */
export const DenyStaffAccess = defineCommand({
  name: 'iam.DenyStaffAccess',
  input: z.object({ requestId: z.uuid(), note: z.string().trim().min(1).max(1000) }),
  output: z.object({ requestId: z.uuid() }),
  consequential: false,
  errors: [IAM_ERRORS.invalidState.code, IAM_ERRORS.notFound.code, IAM_ERRORS.selfAction.code],
  authorize: isAal2Staff,
  handler: async (ctx, input) => {
    const request = await findAccessRequest(ctx.tx, input.requestId);
    if (request === null) return fail(IAM_ERRORS.notFound);
    const me = await findStaffMemberByUser(ctx.tx, ctx.actor.userId as string);
    if (me === null) return fail(IAM_ERRORS.notFound);
    if (me.staffMemberId === request.requesterStaffMemberId) return fail(IAM_ERRORS.selfAction);
    return ctx.asWriter('iam', async (w) => {
      if (!(await markRequestClosed(w, input.requestId, 'denied', input.note))) return fail(IAM_ERRORS.invalidState);
      await recordAudit(w, {
        action: 'permission_change',
        objectType: 'access_request',
        objectId: input.requestId,
        correlationId: ctx.actor.correlationId,
        actorKind: ctx.actor.kind,
        actorUserId: ctx.actor.userId,
        details: { decision: 'denied', role_code: request.roleCode },
      });
      return ok({ requestId: input.requestId });
    });
  },
});

const grantOverrides = z
  .object({
    clientScope: z.enum(['all', 'listed']).optional(),
    clientLabOrgIds: z.array(z.uuid()).optional(),
    fieldScope: z.enum(['all', 'listed']).optional(),
    fieldIds: z.array(z.uuid()).optional(),
    days: z.number().int().min(1).max(365).optional(),
  })
  .default({});

/**
 * iam.GrantStaffAccess (10 §3.7, §4.5, §5.1). A read-only role is granted at once; a role with any verb above
 * reading goes to `awaiting_second_approval` and needs `ApproveStaffAccessSecond` (I-10-03). An approver may
 * narrow the request, never widen it.
 */
export const GrantStaffAccess = defineCommand({
  name: 'iam.GrantStaffAccess',
  input: z.object({ requestId: z.uuid(), reasonCode: accessReasonCode.default('ACCESS/role_needed_for_work'), overrides: grantOverrides }),
  output: z.object({
    requestId: z.uuid(),
    stage: z.enum(['granted', 'awaiting_second_approval']),
    grantId: z.uuid().nullable(),
    decisionRecordId: z.uuid().nullable(),
  }),
  // Not declared `consequential`, because one of its two outcomes decides nothing: a two-person role stops at
  // "first approver recorded" and the Decision Record belongs to `ApproveStaffAccessSecond`. The path that
  // does grant records `ACCESS/grant` below, and `iam.access_grants.decision_record_id` is `not null`, so a
  // grant without a DR is impossible either way (I-10-03).
  consequential: false,
  errors: [IAM_ERRORS.selfGrant.code, IAM_ERRORS.widenNotAllowed.code, IAM_ERRORS.invalidState.code, IAM_ERRORS.notFound.code, IAM_ERRORS.grantTooLong.code],
  authorize: isAal2Staff,
  handler: async (ctx, input) => {
    const maxDays = await readNumber(ctx, 'iam.staff_grant_max_days');
    if (!maxDays.ok) return maxDays;
    const request = await findAccessRequest(ctx.tx, input.requestId);
    if (request === null) return fail(IAM_ERRORS.notFound);
    if (request.status !== 'requested') return fail(IAM_ERRORS.invalidState);
    const role = await findStaffRole(ctx.tx, request.roleCode);
    if (role === null) return fail(IAM_ERRORS.notFound);
    const approver = await findStaffMemberByUser(ctx.tx, ctx.actor.userId as string);
    if (approver === null || approver.status !== 'active') return fail(IAM_ERRORS.notFound);
    const grantee = await findStaffMember(ctx.tx, request.requesterStaffMemberId);
    if (grantee === null || grantee.status !== 'active') return fail(IAM_ERRORS.notFound);

    const refusal = checkApprover({
      granteeStaffMemberId: grantee.staffMemberId,
      approverStaffMemberId: approver.staffMemberId,
      firstApproverStaffMemberId: null,
      roleCode: role.code,
      approverTeam: approver.team,
      firstApproverTeam: null,
    });
    if (refusal === 'self_grant') return fail(IAM_ERRORS.selfGrant);

    const requested = {
      clientScope: request.clientScope,
      clientLabOrgIds: request.clientLabOrgIds,
      fieldScope: request.fieldScope,
      fieldIds: request.fieldIds,
      days: request.requestedDays,
    };
    const candidate = {
      clientScope: input.overrides.clientScope ?? request.clientScope,
      clientLabOrgIds: input.overrides.clientLabOrgIds ?? request.clientLabOrgIds,
      fieldScope: input.overrides.fieldScope ?? request.fieldScope,
      fieldIds: input.overrides.fieldIds ?? request.fieldIds,
      days: input.overrides.days ?? request.requestedDays,
    };
    if (widensRequest(requested, candidate)) return fail(IAM_ERRORS.widenNotAllowed);
    if (grantTooLong(candidate.days, maxDays.value)) return fail({ ...IAM_ERRORS.grantTooLong, details: { maxDays: maxDays.value } });
    if (scopeTooBroad(role.code, role.permissions, candidate.clientScope)) return fail(IAM_ERRORS.scopeTooBroad);

    // Two-person roles stop here and wait for a second, different person (C16).
    if (needsTwoPeople(role.permissions, role.isTwoPersonGrant)) {
      return ctx.asWriter('iam', async (w) => {
        if (!(await setRequestFirstApprover(w, input.requestId, approver.staffMemberId))) return fail(IAM_ERRORS.invalidState);
        await recordAudit(w, {
          action: 'permission_change',
          objectType: 'access_request',
          objectId: input.requestId,
          correlationId: ctx.actor.correlationId,
          actorKind: ctx.actor.kind,
          actorUserId: ctx.actor.userId,
          details: { stage: 'awaiting_second_approval', role_code: role.code },
        });
        const emitted = await ctx.emit(
          IamAccessRequestSubmitted,
          { request_id: formatTypedId('acq', input.requestId), role_code: role.code, stage: 'awaiting_second_approval' },
          { aggregateId: input.requestId },
        );
        if (!emitted.ok) return emitted;
        return ok({ requestId: input.requestId, stage: 'awaiting_second_approval' as const, grantId: null, decisionRecordId: null });
      });
    }

    const dr = await ctx.recordDecision({
      action: 'ACCESS/grant',
      reasonCode: input.reasonCode,
      reasoning: request.justification,
      subject: { type: 'staff_member', id: grantee.staffMemberId },
      commitments: ['C16'],
      facts: { role_code: role.code, client_scope: candidate.clientScope, days: candidate.days, request_id: input.requestId },
    });
    if (!dr.ok) return dr;
    // `ctx.recordDecision` answers the **typed** id `dcr_…` (00 §9.1), and every sink below takes a uuid:
    // `access_grants.decision_record_id`, `platform.start_clock`'s `::uuid` cast and this command's own
    // `z.uuid()` output. Converted once, here, so only one form of the id exists in the function — two forms
    // of one id inside a single function is how a missed conversion survives a reading.
    const decisionRecordId = toUuid(dr.value.decisionRecordId);

    return ctx.asWriter('iam', async (w) => {
      const grantId = await insertAccessGrant(w, {
        staffMemberId: grantee.staffMemberId,
        roleId: role.roleId,
        clientScope: candidate.clientScope,
        clientLabOrgIds: candidate.clientLabOrgIds,
        fieldScope: candidate.fieldScope,
        fieldIds: candidate.fieldIds,
        days: candidate.days,
        isBreakGlass: false,
        breakGlassReasonCode: null,
        incidentRef: null,
        accessRequestId: input.requestId,
        accessReviewItemId: null,
        supersedesGrantId: null,
        grantedByStaffMemberId: approver.staffMemberId,
        secondApproverStaffMemberId: null,
        decisionRecordId: decisionRecordId,
        recordedBy: ctx.actor.userId as string,
      });
      if (!(await markRequestApproved(w, input.requestId, grantId, approver.staffMemberId, null))) return fail(IAM_ERRORS.invalidState);
      await auditPerTenant(w, ctx, {
        action: 'permission_change',
        grantId,
        labOrgIds: candidate.clientLabOrgIds,
        subjectUserId: grantee.userId,
        details: {
          change: 'granted',
          role_code: role.code,
          days: candidate.days,
          // The lab sees the reason code and the ticket reference, never the staff-written justification text.
          reason_code: input.reasonCode,
          justification_ref: request.justificationRef,
        },
      });
      const emitted = await ctx.emit(
        IamStaffAccessGranted,
        {
          grant_id: formatTypedId('grt', grantId),
          staff_member_id: formatTypedId('stf', grantee.staffMemberId),
          role_code: role.code,
          client_scope: candidate.clientScope,
          client_lab_org_ids: [...candidate.clientLabOrgIds],
          field_scope: candidate.fieldScope,
          field_ids: [...candidate.fieldIds],
          expires_at: new Date(Date.parse(ctx.now) + candidate.days * 86_400_000).toISOString(),
          is_break_glass: false,
        },
        { aggregateId: grantId },
      );
      if (!emitted.ok) return emitted;
      return ok({ requestId: input.requestId, stage: 'granted' as const, grantId, decisionRecordId: decisionRecordId });
    });
  },
});

/**
 * iam.ApproveStaffAccessSecond (10 §3.7, §5.1). The second approver must differ from the first and from the
 * grantee, and for `finance_approver`, `ts_lead`, `appeals_lead` and `security_admin` must come from a
 * different team (Ops §0.5). Both approvers are named on the grant and on the Decision Record.
 */
export const ApproveStaffAccessSecond = defineCommand({
  name: 'iam.ApproveStaffAccessSecond',
  input: z.object({ requestId: z.uuid(), reasonCode: accessReasonCode.default('ACCESS/role_needed_for_work') }),
  output: z.object({ requestId: z.uuid(), grantId: z.uuid(), decisionRecordId: z.uuid() }),
  consequential: true,
  reasonFamily: 'ACCESS',
  errors: [IAM_ERRORS.sameApprover.code, IAM_ERRORS.selfGrant.code, IAM_ERRORS.invalidState.code, IAM_ERRORS.notFound.code],
  authorize: isAal2Staff,
  handler: async (ctx, input) => {
    const request = await findAccessRequest(ctx.tx, input.requestId);
    if (request === null) return fail(IAM_ERRORS.notFound);
    if (request.status !== 'awaiting_second_approval' || request.firstApproverStaffMemberId === null) return fail(IAM_ERRORS.invalidState);
    const role = await findStaffRole(ctx.tx, request.roleCode);
    const second = await findStaffMemberByUser(ctx.tx, ctx.actor.userId as string);
    const first = await findStaffMember(ctx.tx, request.firstApproverStaffMemberId);
    const grantee = await findStaffMember(ctx.tx, request.requesterStaffMemberId);
    if (role === null || second === null || first === null || grantee === null) return fail(IAM_ERRORS.notFound);
    if (second.status !== 'active') return fail(IAM_ERRORS.notFound);

    const refusal = checkApprover({
      granteeStaffMemberId: grantee.staffMemberId,
      approverStaffMemberId: second.staffMemberId,
      firstApproverStaffMemberId: first.staffMemberId,
      roleCode: role.code,
      approverTeam: second.team,
      firstApproverTeam: first.team,
    });
    if (refusal === 'self_grant') return fail(IAM_ERRORS.selfGrant);
    if (refusal !== null) return fail({ ...IAM_ERRORS.sameApprover, details: { reason: refusal } });

    const dr = await ctx.recordDecision({
      action: 'ACCESS/grant',
      reasonCode: input.reasonCode,
      reasoning: request.justification,
      subject: { type: 'staff_member', id: grantee.staffMemberId },
      commitments: ['C16'],
      secondApproverUserId: second.userId,
      facts: { role_code: role.code, client_scope: request.clientScope, days: request.requestedDays, request_id: input.requestId },
    });
    if (!dr.ok) return dr;
    // `ctx.recordDecision` answers the **typed** id `dcr_…` (00 §9.1), and every sink below takes a uuid:
    // `access_grants.decision_record_id`, `platform.start_clock`'s `::uuid` cast and this command's own
    // `z.uuid()` output. Converted once, here, so only one form of the id exists in the function — two forms
    // of one id inside a single function is how a missed conversion survives a reading.
    const decisionRecordId = toUuid(dr.value.decisionRecordId);

    return ctx.asWriter('iam', async (w) => {
      const grantId = await insertAccessGrant(w, {
        staffMemberId: grantee.staffMemberId,
        roleId: role.roleId,
        clientScope: request.clientScope,
        clientLabOrgIds: request.clientLabOrgIds,
        fieldScope: request.fieldScope,
        fieldIds: request.fieldIds,
        days: request.requestedDays,
        isBreakGlass: false,
        breakGlassReasonCode: null,
        incidentRef: null,
        accessRequestId: input.requestId,
        accessReviewItemId: null,
        supersedesGrantId: null,
        grantedByStaffMemberId: first.staffMemberId,
        secondApproverStaffMemberId: second.staffMemberId,
        decisionRecordId: decisionRecordId,
        recordedBy: ctx.actor.userId as string,
      });
      if (!(await markRequestApproved(w, input.requestId, grantId, first.staffMemberId, second.staffMemberId))) return fail(IAM_ERRORS.invalidState);
      await auditPerTenant(w, ctx, {
        action: 'permission_change',
        grantId,
        labOrgIds: request.clientLabOrgIds,
        subjectUserId: grantee.userId,
        details: { change: 'granted', role_code: role.code, days: request.requestedDays, reason_code: input.reasonCode, justification_ref: request.justificationRef, two_person: true },
      });
      const emitted = await ctx.emit(
        IamStaffAccessGranted,
        {
          grant_id: formatTypedId('grt', grantId),
          staff_member_id: formatTypedId('stf', grantee.staffMemberId),
          role_code: role.code,
          client_scope: request.clientScope,
          client_lab_org_ids: [...request.clientLabOrgIds],
          field_scope: request.fieldScope,
          field_ids: [...request.fieldIds],
          expires_at: new Date(Date.parse(ctx.now) + request.requestedDays * 86_400_000).toISOString(),
          is_break_glass: false,
        },
        { aggregateId: grantId },
      );
      if (!emitted.ok) return emitted;
      return ok({ requestId: input.requestId, grantId, decisionRecordId: decisionRecordId });
    });
  },
});

/**
 * iam.RevokeStaffAccess (10 §3.8, §5.1). `staff_access:approve` revokes anyone's grant; a grantee may always
 * relinquish their own. When no active grant remains, the person's ops sessions end.
 */
export const RevokeStaffAccess = defineCommand({
  name: 'iam.RevokeStaffAccess',
  input: z.object({
    grantId: z.uuid(),
    reasonCode: accessReasonCode,
    kind: z.enum(['manual', 'review_not_confirmed', 'offboarding', 'security_incident']).default('manual'),
    note: z.string().trim().max(1000).nullable().default(null),
  }),
  output: z.object({ grantId: z.uuid(), decisionRecordId: z.uuid(), sessionsRevoked: z.number().int().nonnegative() }),
  consequential: true,
  reasonFamily: 'ACCESS',
  errors: [IAM_ERRORS.notActive.code, IAM_ERRORS.notFound.code],
  authorize: (actor) => isAal2Staff(actor) || isSystem(actor),
  handler: async (ctx, input) => {
    const grant = await findGrant(ctx.tx, input.grantId);
    if (grant === null) return fail(IAM_ERRORS.notFound);
    if (grant.revoked || Date.parse(grant.expiresAt) <= Date.parse(ctx.now)) return fail(IAM_ERRORS.notActive);
    const grantee = await findStaffMember(ctx.tx, grant.staffMemberId);
    if (grantee === null) return fail(IAM_ERRORS.notFound);
    const actingStaff = ctx.actor.userId === null ? null : await findStaffMemberByUser(ctx.tx, ctx.actor.userId);

    const dr = await ctx.recordDecision({
      action: 'ACCESS/revoke',
      reasonCode: input.reasonCode,
      // A default long enough to be recordable: `ACCESS/revoke` asks for 40 characters, and "Access revoked
      // (manual)." is 25. A DR that cannot be written is a revocation that cannot be made.
      reasoning: input.note ?? `This access grant is revoked (${input.kind}); the role is no longer needed for the work it was granted for.`,
      subject: { type: 'access_grant', id: input.grantId },
      commitments: ['C16'],
      facts: { role_code: grant.roleCode, kind: input.kind },
    });
    if (!dr.ok) return dr;
    // `ctx.recordDecision` answers the **typed** id `dcr_…` (00 §9.1), and every sink below takes a uuid:
    // `access_grants.decision_record_id`, `platform.start_clock`'s `::uuid` cast and this command's own
    // `z.uuid()` output. Converted once, here, so only one form of the id exists in the function — two forms
    // of one id inside a single function is how a missed conversion survives a reading.
    const decisionRecordId = toUuid(dr.value.decisionRecordId);

    return ctx.asWriter('iam', async (w) => {
      if (!(await insertGrantRevocation(w, {
        accessGrantId: input.grantId,
        kind: input.kind,
        reasonCode: input.reasonCode,
        revokedByStaffMemberId: actingStaff?.staffMemberId ?? null,
        decisionRecordId: decisionRecordId,
        recordedBy: ctx.actor.userId,
      }))) {
        return fail(IAM_ERRORS.notActive);
      }
      await auditPerTenant(w, ctx, {
        action: 'permission_change',
        grantId: input.grantId,
        labOrgIds: grant.clientLabOrgIds,
        subjectUserId: grantee.userId,
        details: { change: 'revoked', role_code: grant.roleCode, kind: input.kind, reason_code: input.reasonCode },
      });
      // No grant left means no reason to be in the ops console.
      const remaining = await listActiveGrantIds(w, grant.staffMemberId);
      const sessions = remaining.length === 0 ? await revokeSessionsOnHost(w, grantee.userId, 'ops', 'grant_revoked') : [];
      const emitted = await ctx.emit(
        IamStaffAccessRevoked,
        { grant_id: formatTypedId('grt', input.grantId), staff_member_id: formatTypedId('stf', grant.staffMemberId), kind: input.kind },
        { aggregateId: input.grantId },
      );
      if (!emitted.ok) return emitted;
      return ok({ grantId: input.grantId, decisionRecordId: decisionRecordId, sessionsRevoked: sessions.length });
    });
  },
});

/**
 * iam.InvokeBreakGlass (10 §3.8, §4.5 item 4, §5.1). Immediate access for at most
 * `iam.break_glass_max_hours`, with a reason code and an incident reference, no second approver up front and
 * a 24-hour post-hoc review clock. The affected tenants' security contacts are notified by 22 "per contract".
 */
export const InvokeBreakGlass = defineCommand({
  name: 'iam.InvokeBreakGlass',
  input: z.object({
    roleCode: z.string().min(1).max(64),
    labOrgIds: z.array(z.uuid()).default([]),
    reasonCode: accessReasonCode,
    incidentRef: z.string().trim().min(1).max(200),
    hours: z.number().int().min(1).max(72),
    /** The DR's `reasoning`: `ACCESS/break_glass` asks for 40 characters (`min_reasoning_chars`). */
    justification: z.string().trim().min(40).max(1000),
  }),
  output: z.object({ grantId: z.uuid(), decisionRecordId: z.uuid(), expiresInHours: z.number().int().positive(), reviewClockId: z.uuid() }),
  consequential: true,
  reasonFamily: 'ACCESS',
  errors: [IAM_ERRORS.breakGlassNotAllowed.code, IAM_ERRORS.notFound.code],
  authorize: isAal2Staff,
  handler: async (ctx, input) => {
    const maxHours = await readNumber(ctx, 'iam.break_glass_max_hours');
    if (!maxHours.ok) return maxHours;
    const reviewHours = await ctx.getParameter<number>('iam.break_glass_review_hours', ctx.now);
    if (!reviewHours.ok) return reviewHours;
    const allowedRoles = await ctx.getParameter<unknown>('iam.break_glass_roles', ctx.now);
    if (!allowedRoles.ok) return allowedRoles;
    const roles = Array.isArray(allowedRoles.value.value) ? (allowedRoles.value.value as unknown[]).map(String) : [];
    if (!roles.includes(input.roleCode)) return fail({ ...IAM_ERRORS.breakGlassNotAllowed, details: { reason: 'role_not_in_break_glass_roles' } });
    if (breakGlassTooLong(input.hours, maxHours.value)) return fail({ ...IAM_ERRORS.breakGlassNotAllowed, details: { maxHours: maxHours.value } });

    const role = await findStaffRole(ctx.tx, input.roleCode);
    const me = ctx.actor.userId === null ? null : await findStaffMemberByUser(ctx.tx, ctx.actor.userId);
    if (role === null || me === null || me.status !== 'active') return fail(IAM_ERRORS.notFound);

    const dr = await ctx.recordDecision({
      action: 'ACCESS/break_glass',
      reasonCode: input.reasonCode,
      reasoning: input.justification,
      subject: { type: 'staff_member', id: me.staffMemberId },
      commitments: ['C16'],
      facts: { role_code: role.code, incident_ref: input.incidentRef, hours: input.hours },
    });
    if (!dr.ok) return dr;
    // `ctx.recordDecision` answers the **typed** id `dcr_…` (00 §9.1), and every sink below takes a uuid:
    // `access_grants.decision_record_id`, `platform.start_clock`'s `::uuid` cast and this command's own
    // `z.uuid()` output. Converted once, here, so only one form of the id exists in the function — two forms
    // of one id inside a single function is how a missed conversion survives a reading.
    const decisionRecordId = toUuid(dr.value.decisionRecordId);

    return ctx.asWriter('iam', async (w) => {
      const grantId = await insertAccessGrant(w, {
        staffMemberId: me.staffMemberId,
        roleId: role.roleId,
        clientScope: input.labOrgIds.length > 0 ? 'listed' : 'all',
        clientLabOrgIds: input.labOrgIds,
        fieldScope: 'all',
        fieldIds: [],
        hours: input.hours,
        isBreakGlass: true,
        breakGlassReasonCode: input.reasonCode,
        incidentRef: input.incidentRef,
        accessRequestId: null,
        accessReviewItemId: null,
        supersedesGrantId: null,
        // Break-glass has no granter: the person takes the access and answers for it afterwards.
        grantedByStaffMemberId: null,
        secondApproverStaffMemberId: null,
        decisionRecordId: decisionRecordId,
        recordedBy: ctx.actor.userId as string,
      });
      // The 24-hour post-hoc review clock starts now, not when someone remembers (10 §4.5 item 4, R-136).
      const clockId = await startBreakGlassReviewClock(w, {
        grantId,
        targetHours: Number(reviewHours.value.value),
        parameterVersionRef: `iam.break_glass_review_hours@${reviewHours.value.versionNo}`,
        labOrgId: input.labOrgIds[0] ?? null,
        decisionRecordId: decisionRecordId,
        actor: ctx.actor,
      });
      await auditPerTenant(w, ctx, {
        action: 'permission_change',
        grantId,
        labOrgIds: input.labOrgIds,
        subjectUserId: me.userId,
        details: { change: 'break_glass', role_code: role.code, incident_ref: input.incidentRef, hours: input.hours, reason_code: input.reasonCode, clock_id: clockId },
      });
      const emitted = await ctx.emit(
        IamBreakGlassInvoked,
        {
          grant_id: formatTypedId('grt', grantId),
          staff_member_id: formatTypedId('stf', me.staffMemberId),
          client_lab_org_ids: [...input.labOrgIds],
          incident_ref: input.incidentRef,
          clock_id: clockId,
        },
        { aggregateId: grantId },
      );
      if (!emitted.ok) return emitted;
      return ok({ grantId, decisionRecordId: decisionRecordId, expiresInHours: input.hours, reviewClockId: clockId });
    });
  },
});

/** iam.OffboardStaffMember (10 §4.5 item 6, §5.1): every active grant ends, sessions end, status offboarded. */
export const OffboardStaffMember = defineCommand({
  name: 'iam.OffboardStaffMember',
  input: z.object({ staffMemberId: z.uuid(), endedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), reasonCode: accessReasonCode.default('ACCESS/offboarding') }),
  output: z.object({ staffMemberId: z.uuid(), grantsRevoked: z.number().int().nonnegative(), sessionsRevoked: z.number().int().nonnegative() }),
  consequential: true,
  reasonFamily: 'ACCESS',
  errors: [IAM_ERRORS.selfAction.code, IAM_ERRORS.notFound.code],
  authorize: (actor) => isAal2Staff(actor) || isSystem(actor),
  handler: async (ctx, input) => {
    const subject = await findStaffMember(ctx.tx, input.staffMemberId);
    if (subject === null) return fail(IAM_ERRORS.notFound);
    if (subject.userId === ctx.actor.userId) return fail(IAM_ERRORS.selfAction);
    const grantIds = await listActiveGrantIds(ctx.tx, input.staffMemberId);

    const dr = await ctx.recordDecision({
      action: 'ACCESS/revoke',
      reasonCode: input.reasonCode,
      // Never "offboarding": the word is banned in every audience (playbook §5.2, lexicon `offboard`), and the
      // recorder lints the reasoning, so the DR — and with it the revocation — was refused outright.
      reasoning: `This staff member's last day is ${input.endedOn}; every active grant of theirs ends with it.`,
      subject: { type: 'staff_member', id: input.staffMemberId },
      commitments: ['C16'],
      facts: { grants: grantIds.length },
    });
    if (!dr.ok) return dr;
    // `ctx.recordDecision` answers the **typed** id `dcr_…` (00 §9.1), and every sink below takes a uuid:
    // `access_grants.decision_record_id`, `platform.start_clock`'s `::uuid` cast and this command's own
    // `z.uuid()` output. Converted once, here, so only one form of the id exists in the function — two forms
    // of one id inside a single function is how a missed conversion survives a reading.
    const decisionRecordId = toUuid(dr.value.decisionRecordId);

    const actingStaff = ctx.actor.userId === null ? null : await findStaffMemberByUser(ctx.tx, ctx.actor.userId);
    return ctx.asWriter('iam', async (w) => {
      let revoked = 0;
      for (const grantId of grantIds) {
        const grant = await findGrant(w, grantId);
        if (grant === null) continue;
        if (
          await insertGrantRevocation(w, {
            accessGrantId: grantId,
            kind: 'offboarding',
            reasonCode: input.reasonCode,
            revokedByStaffMemberId: actingStaff?.staffMemberId ?? null,
            decisionRecordId: decisionRecordId,
            recordedBy: ctx.actor.userId,
          })
        ) {
          revoked += 1;
          await auditPerTenant(w, ctx, {
            action: 'permission_change',
            grantId,
            labOrgIds: grant.clientLabOrgIds,
            subjectUserId: subject.userId,
            details: { change: 'revoked', kind: 'offboarding', role_code: grant.roleCode },
          });
          const emitted = await ctx.emit(
            IamStaffAccessRevoked,
            { grant_id: formatTypedId('grt', grantId), staff_member_id: formatTypedId('stf', input.staffMemberId), kind: 'offboarding' },
            { aggregateId: grantId },
          );
          if (!emitted.ok) return emitted;
        }
      }
      await markStaffOffboarded(w, input.staffMemberId, input.endedOn);
      const sessions = await revokeSessionsOnHost(w, subject.userId, 'ops', 'grant_revoked');
      return ok({ staffMemberId: input.staffMemberId, grantsRevoked: revoked, sessionsRevoked: sessions.length });
    });
  },
});

/** iam.OpenQuarterlyAccessReview (10 §4.5 item 5, §5.1; cron on the first day of each quarter). */
export const OpenQuarterlyAccessReview = defineCommand({
  name: 'iam.OpenQuarterlyAccessReview',
  input: z.object({ periodLabel: z.string().regex(/^\d{4}-Q[1-4]$/).optional() }),
  output: z.object({ accessReviewId: z.uuid().nullable(), periodLabel: z.string(), items: z.number().int().nonnegative() }),
  consequential: false,
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    const windowDays = await readNumber(ctx, 'iam.access_review_window_days');
    if (!windowDays.ok) return windowDays;
    const now = new Date(Date.parse(ctx.now));
    const periodLabel = input.periodLabel ?? `${now.getUTCFullYear()}-Q${Math.floor(now.getUTCMonth() / 3) + 1}`;
    return ctx.asWriter('iam', async (w) => {
      const accessReviewId = await insertAccessReview(w, periodLabel, windowDays.value);
      // Already open for this quarter: the job is idempotent per period label.
      if (accessReviewId === null) return ok({ accessReviewId: null, periodLabel, items: 0 });
      const items = await insertAccessReviewItems(w, accessReviewId);
      await recordAudit(w, {
        action: 'create',
        objectType: 'access_review',
        objectId: accessReviewId,
        correlationId: ctx.actor.correlationId,
        actorKind: 'system',
        actorUserId: null,
        actorJob: ctx.actor.job ?? 'iam.open_quarterly_access_review',
        details: { period_label: periodLabel, items },
      });
      const emitted = await ctx.emit(
        IamAccessReviewOpened,
        { review_id: formatTypedId('acr', accessReviewId), period_label: periodLabel, due_at: new Date(Date.parse(ctx.now) + windowDays.value * 86_400_000).toISOString() },
        { aggregateId: accessReviewId },
      );
      if (!emitted.ok) return emitted;
      return ok({ accessReviewId, periodLabel, items });
    });
  },
});

/**
 * iam.ConfirmAccessReviewItem (10 §3.9, §5.1): the reviewer confirms the access is still needed, which
 * **supersedes** the old grant with a fresh expiry rather than extending it (the history stays append-only).
 * A reviewer never confirms their own grant.
 */
export const ConfirmAccessReviewItem = defineCommand({
  name: 'iam.ConfirmAccessReviewItem',
  input: z.object({ itemId: z.uuid(), days: z.number().int().min(1).max(365).optional(), note: z.string().trim().max(500).nullable().default(null), reasonCode: accessReasonCode.default('ACCESS/review_confirmed') }),
  output: z.object({ itemId: z.uuid(), replacementGrantId: z.uuid(), decisionRecordId: z.uuid() }),
  consequential: true,
  reasonFamily: 'ACCESS',
  errors: [IAM_ERRORS.selfAction.code, IAM_ERRORS.invalidState.code, IAM_ERRORS.notFound.code, IAM_ERRORS.grantTooLong.code],
  authorize: isAal2Staff,
  handler: async (ctx, input) => {
    const [maxDays, defaultDays] = await Promise.all([readNumber(ctx, 'iam.staff_grant_max_days'), readNumber(ctx, 'iam.staff_grant_default_days')]);
    if (!maxDays.ok) return maxDays;
    if (!defaultDays.ok) return defaultDays;
    // Each refusal names the lookup that came back empty. Four reads here can answer "not found" and they are
    // read **as the actor**, so RLS is one of the reasons: without the detail, "the item does not exist",
    // "the grant is not visible to you" and "you have no staff record" are one indistinguishable code.
    const item = await findReviewItem(ctx.tx, input.itemId);
    if (item === null) return fail({ ...IAM_ERRORS.notFound, details: { missing: 'access_review_item' } });
    if (item.outcome !== 'pending') return fail(IAM_ERRORS.invalidState);
    const grant = await findGrant(ctx.tx, item.accessGrantId);
    const reviewer = ctx.actor.userId === null ? null : await findStaffMemberByUser(ctx.tx, ctx.actor.userId);
    if (reviewer === null) return fail({ ...IAM_ERRORS.notFound, details: { missing: 'reviewer_staff_member' } });
    if (grant === null) return fail({ ...IAM_ERRORS.notFound, details: { missing: 'access_grant' } });
    if (reviewer.staffMemberId === grant.staffMemberId) return fail(IAM_ERRORS.selfAction);
    const grantee = await findStaffMember(ctx.tx, grant.staffMemberId);
    if (grantee === null) return fail({ ...IAM_ERRORS.notFound, details: { missing: 'grantee_staff_member' } });
    const days = input.days ?? defaultDays.value;
    if (grantTooLong(days, maxDays.value)) return fail({ ...IAM_ERRORS.grantTooLong, details: { maxDays: maxDays.value } });

    const dr = await ctx.recordDecision({
      action: 'ACCESS/confirm',
      reasonCode: input.reasonCode,
      reasoning: input.note ?? `Confirmed in the ${item.periodLabel} access review: this access is still needed for the work it was granted for.`,
      subject: { type: 'access_grant', id: item.accessGrantId },
      commitments: ['C16'],
      facts: { period_label: item.periodLabel, days },
    });
    if (!dr.ok) return dr;
    // `ctx.recordDecision` answers the **typed** id `dcr_…` (00 §9.1), and every sink below takes a uuid:
    // `access_grants.decision_record_id`, `platform.start_clock`'s `::uuid` cast and this command's own
    // `z.uuid()` output. Converted once, here, so only one form of the id exists in the function — two forms
    // of one id inside a single function is how a missed conversion survives a reading.
    const decisionRecordId = toUuid(dr.value.decisionRecordId);

    return ctx.asWriter('iam', async (w) => {
      const replacementGrantId = await insertAccessGrant(w, {
        staffMemberId: grant.staffMemberId,
        roleId: grant.roleId,
        clientScope: grant.clientScope,
        clientLabOrgIds: grant.clientLabOrgIds,
        fieldScope: grant.fieldScope,
        fieldIds: grant.fieldIds,
        days,
        isBreakGlass: false,
        breakGlassReasonCode: null,
        incidentRef: null,
        accessRequestId: null,
        accessReviewItemId: input.itemId,
        supersedesGrantId: item.accessGrantId,
        grantedByStaffMemberId: reviewer.staffMemberId,
        secondApproverStaffMemberId: null,
        decisionRecordId: decisionRecordId,
        recordedBy: ctx.actor.userId as string,
      });
      if (!(await decideReviewItem(w, input.itemId, 'confirmed', replacementGrantId, input.note))) return fail(IAM_ERRORS.invalidState);
      await auditPerTenant(w, ctx, {
        action: 'permission_change',
        grantId: replacementGrantId,
        labOrgIds: grant.clientLabOrgIds,
        subjectUserId: grantee.userId,
        details: { change: 'review_confirmed', role_code: grant.roleCode, days, supersedes: item.accessGrantId },
      });
      const emitted = await ctx.emit(
        IamStaffAccessGranted,
        {
          grant_id: formatTypedId('grt', replacementGrantId),
          staff_member_id: formatTypedId('stf', grant.staffMemberId),
          role_code: grant.roleCode,
          client_scope: grant.clientScope,
          client_lab_org_ids: [...grant.clientLabOrgIds],
          field_scope: grant.fieldScope,
          field_ids: [...grant.fieldIds],
          expires_at: new Date(Date.parse(ctx.now) + days * 86_400_000).toISOString(),
          is_break_glass: false,
        },
        { aggregateId: replacementGrantId },
      );
      if (!emitted.ok) return emitted;
      await closeCompletedReviews(w);
      return ok({ itemId: input.itemId, replacementGrantId, decisionRecordId: decisionRecordId });
    });
  },
});

/** iam.RevokeAccessReviewItem (10 §3.9, §5.1): the reviewer says the access is no longer needed. */
export const RevokeAccessReviewItem = defineCommand({
  name: 'iam.RevokeAccessReviewItem',
  input: z.object({ itemId: z.uuid(), reasonCode: accessReasonCode.default('ACCESS/review_not_confirmed'), note: z.string().trim().max(500).nullable().default(null) }),
  output: z.object({ itemId: z.uuid(), grantId: z.uuid(), decisionRecordId: z.uuid() }),
  consequential: true,
  reasonFamily: 'ACCESS',
  errors: [IAM_ERRORS.selfAction.code, IAM_ERRORS.invalidState.code, IAM_ERRORS.notFound.code],
  authorize: isAal2Staff,
  handler: async (ctx, input) => {
    const item = await findReviewItem(ctx.tx, input.itemId);
    if (item === null) return fail({ ...IAM_ERRORS.notFound, details: { missing: 'access_review_item' } });
    if (item.outcome !== 'pending') return fail(IAM_ERRORS.invalidState);
    const grant = await findGrant(ctx.tx, item.accessGrantId);
    const reviewer = ctx.actor.userId === null ? null : await findStaffMemberByUser(ctx.tx, ctx.actor.userId);
    if (reviewer === null) return fail({ ...IAM_ERRORS.notFound, details: { missing: 'reviewer_staff_member' } });
    if (grant === null) return fail({ ...IAM_ERRORS.notFound, details: { missing: 'access_grant' } });
    /**
     * Reviewer ≠ grantee, exactly as for `ConfirmAccessReviewItem` (10 §5.1 lists `IAM.SELF_ACTION` for both
     * commands, and §3.9 marks each "not own"). Nobody decides their own access, and here the guard also
     * keeps the reviewer able to finish: `app.staff_can` treats a grant with any revocation row as inert, so
     * revoking one's own grant mid-review silently strips `staff_access:approve` from the person doing the
     * review — every remaining item then reads as IAM.NOT_FOUND under RLS and the review cannot be closed.
     */
    if (reviewer.staffMemberId === grant.staffMemberId) return fail(IAM_ERRORS.selfAction);
    const grantee = await findStaffMember(ctx.tx, grant.staffMemberId);
    if (grantee === null) return fail({ ...IAM_ERRORS.notFound, details: { missing: 'grantee_staff_member' } });

    const dr = await ctx.recordDecision({
      action: 'ACCESS/revoke',
      reasonCode: input.reasonCode,
      reasoning: input.note ?? `Not confirmed in the ${item.periodLabel} access review: the reviewer did not say this access is still needed.`,
      subject: { type: 'access_grant', id: item.accessGrantId },
      commitments: ['C16'],
      facts: { period_label: item.periodLabel },
    });
    if (!dr.ok) return dr;
    // `ctx.recordDecision` answers the **typed** id `dcr_…` (00 §9.1), and every sink below takes a uuid:
    // `access_grants.decision_record_id`, `platform.start_clock`'s `::uuid` cast and this command's own
    // `z.uuid()` output. Converted once, here, so only one form of the id exists in the function — two forms
    // of one id inside a single function is how a missed conversion survives a reading.
    const decisionRecordId = toUuid(dr.value.decisionRecordId);

    return ctx.asWriter('iam', async (w) => {
      await insertGrantRevocation(w, {
        accessGrantId: item.accessGrantId,
        kind: 'review_not_confirmed',
        reasonCode: input.reasonCode,
        revokedByStaffMemberId: reviewer.staffMemberId,
        decisionRecordId: decisionRecordId,
        recordedBy: ctx.actor.userId,
      });
      if (!(await decideReviewItem(w, input.itemId, 'revoked', null, input.note))) return fail(IAM_ERRORS.invalidState);
      await auditPerTenant(w, ctx, {
        action: 'permission_change',
        grantId: item.accessGrantId,
        labOrgIds: grant.clientLabOrgIds,
        subjectUserId: grantee.userId,
        details: { change: 'revoked', kind: 'review_not_confirmed', role_code: grant.roleCode },
      });
      const emitted = await ctx.emit(
        IamStaffAccessRevoked,
        { grant_id: formatTypedId('grt', item.accessGrantId), staff_member_id: formatTypedId('stf', grant.staffMemberId), kind: 'review_not_confirmed' },
        { aggregateId: item.accessGrantId },
      );
      if (!emitted.ok) return emitted;
      const remaining = await listActiveGrantIds(w, grant.staffMemberId);
      if (remaining.length === 0) await revokeSessionsOnHost(w, grantee.userId, 'ops', 'grant_revoked');
      await closeCompletedReviews(w);
      return ok({ itemId: input.itemId, grantId: item.accessGrantId, decisionRecordId: decisionRecordId });
    });
  },
});

/**
 * iam.LapseUnconfirmedReviewItems (job, 10 §3.9, §7). An item nobody confirmed by `due_at` lapses and the
 * grant is revoked by the system, with a Decision Record whose actor is the job (A-29 "unconfirmed grants
 * expire"). Silence is not confirmation.
 */
export const LapseUnconfirmedReviewItems = defineCommand({
  name: 'iam.LapseUnconfirmedReviewItems',
  input: z.object({ batchSize: z.number().int().min(1).max(200).default(50) }),
  output: z.object({ lapsed: z.number().int().nonnegative() }),
  consequential: true,
  reasonFamily: 'ACCESS',
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    const items = await findLapsedReviewItems(ctx.tx, input.batchSize);
    if (items.length === 0) {
      // Nothing to decide, so no Decision Record is owed — and that is now DECLARED rather than left implicit.
      // Returning `ok` in silence made the kernel answer `IAM.DECISION_RECORD_MISSING` (`consequential` is a
      // property of the command, not of the run), so this sweep reported an internal error on every tick that
      // had nothing to lapse — which is most of them, and which the dispatch door now correctly records as a
      // failed job run. The alternative, recording a Decision Record for "nothing happened", would put a false
      // entry in an append-only record to satisfy a check.
      ctx.noDecisionOwed('no access review item passed its due date, so no access was revoked and nothing was decided');
      return ok({ lapsed: 0 });
    }
    const dr = await ctx.recordDecision({
      action: 'ACCESS/revoke',
      // `FAMILY/code`: `standing.record_decision` splits `reasonCode` on '/' and looks the halves up in the
      // published taxonomy, so the bare `review_not_confirmed` resolved to the family `review_not_confirmed`
      // and the empty code — `STANDING.REASON_CODE_NOT_CURRENT`, and no access could ever be lapsed.
      reasonCode: 'ACCESS/review_not_confirmed',
      reasoning: 'The quarterly access review closed without a confirmation, so the access ends (A-29).',
      subject: { type: 'access_review_item', id: items[0]?.itemId as string },
      commitments: ['C16'],
      facts: { items: items.length },
    });
    if (!dr.ok) return dr;
    // `ctx.recordDecision` answers the **typed** id `dcr_…` (00 §9.1), and every sink below takes a uuid:
    // `access_grants.decision_record_id`, `platform.start_clock`'s `::uuid` cast and this command's own
    // `z.uuid()` output. Converted once, here, so only one form of the id exists in the function — two forms
    // of one id inside a single function is how a missed conversion survives a reading.
    const decisionRecordId = toUuid(dr.value.decisionRecordId);
    return ctx.asWriter('iam', async (w) => {
      let lapsed = 0;
      for (const item of items) {
        const grant = await findGrant(w, item.accessGrantId);
        await insertGrantRevocation(w, {
          accessGrantId: item.accessGrantId,
          // `kind` is the revocation's own enum (`ck_access_grant_revocations__kind`); `reasonCode` is the
          // Decision Record's, so it carries the family, matching the DR above and every other path here.
          kind: 'review_not_confirmed',
          reasonCode: 'ACCESS/review_not_confirmed',
          revokedByStaffMemberId: null,
          decisionRecordId: decisionRecordId,
          recordedBy: null,
        });
        if (await decideReviewItem(w, item.itemId, 'lapsed', null, null)) lapsed += 1;
        if (grant !== null) {
          const grantee = await findStaffMember(w, grant.staffMemberId);
          await auditPerTenant(w, ctx, {
            action: 'permission_change',
            grantId: item.accessGrantId,
            labOrgIds: grant.clientLabOrgIds,
            subjectUserId: grantee?.userId ?? null,
            details: { change: 'revoked', kind: 'review_not_confirmed', by: 'system' },
          });
          const emitted = await ctx.emit(
            IamStaffAccessRevoked,
            { grant_id: formatTypedId('grt', item.accessGrantId), staff_member_id: formatTypedId('stf', grant.staffMemberId), kind: 'review_not_confirmed' },
            { aggregateId: item.accessGrantId },
          );
          if (!emitted.ok) return emitted;
        }
      }
      await closeCompletedReviews(w);
      return ok({ lapsed });
    });
  },
});

/** iam.ExpireAccessRequests (job `iam.expire_access_requests`, 10 §7): a request nobody decided lapses. */
export const ExpireAccessRequests = defineCommand({
  name: 'iam.ExpireAccessRequests',
  input: z.object({ batchSize: z.number().int().min(1).max(500).default(100) }),
  output: z.object({ expired: z.number().int().nonnegative() }),
  consequential: false,
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    const ids = await findLapsedAccessRequests(ctx.tx, input.batchSize);
    return ctx.asWriter('iam', async (w) => {
      let expired = 0;
      for (const requestId of ids) {
        if (await markRequestClosed(w, requestId, 'expired', null)) expired += 1;
      }
      return ok({ expired });
    });
  },
});
