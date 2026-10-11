/**
 * Lab account teams (24 §3.5, L-25) and the Practitioner Advocate ledger (24 §4.8, D-49). Advocate assignment and
 * account-team changes are not Decision Records (no change to a person's access, money, record or terms); they are
 * audited. Advocate assignment fails closed if 18 lists the staff member as excluded on an open case (35 R-085).
 */
import { SupportAccountTeamChanged, SupportAdvocateAssigned } from '@pantheons/contracts/support';
import { defineCommand, fail, ok, timeZoneSchema, type CommandContext } from '@pantheons/kernel';
import { z } from 'zod';
import { SUPPORT_ERRORS } from '../domain/errors';
import { labCan, staffCan } from '../infra/authz';
import { endMember, insertAdvocateRow, insertMember, insertTeam, memberById, membersOf, setTeam, teamOf, updateMember } from '../infra/teams-repo';
import { isLabMember, isStaff, isSupportSystem, hasRole } from './authorize';

export const SetAccountTeam = defineCommand({
  name: 'support.SetAccountTeam',
  input: z.object({ labOrgId: z.uuid() }),
  output: z.object({ accountTeamId: z.uuid(), created: z.boolean() }),
  consequential: false,
  errors: [SUPPORT_ERRORS.accountTeamExists.code],
  authorize: (actor) => isStaff(actor) || isSupportSystem(actor),
  handler: async (ctx, input) => {
    if (!isSupportSystem(ctx.actor) && !(await staffCan(ctx.tx, 'account_teams:configure', input.labOrgId))) return fail(SUPPORT_ERRORS.memberGrantMissing);
    const existing = await teamOf(ctx.tx, input.labOrgId);
    if (existing !== null) return ok({ accountTeamId: existing.id, created: false });
    return ctx.asWriter('support', async (w) => {
      const id = await insertTeam(w, input.labOrgId);
      await ctx.recordAudit({ action: 'create', objectType: 'account_team', objectId: id, labOrgId: input.labOrgId });
      return ok({ accountTeamId: id, created: true });
    });
  },
});

export const ArchiveAccountTeam = defineCommand({
  name: 'support.ArchiveAccountTeam',
  input: z.object({ labOrgId: z.uuid() }),
  output: z.object({ archived: z.literal(true) }),
  consequential: false,
  errors: [SUPPORT_ERRORS.openTicketsBlockArchive.code],
  authorize: (actor) => isStaff(actor),
  handler: async (ctx, input) => {
    if (!(await staffCan(ctx.tx, 'account_teams:configure', input.labOrgId))) return fail(SUPPORT_ERRORS.memberGrantMissing);
    const team = await teamOf(ctx.tx, input.labOrgId);
    if (team === null) return fail(SUPPORT_ERRORS.notFound);
    const { ticketsWhere } = await import('../infra/tickets-repo');
    if ((await ticketsWhere(ctx.tx, `t.lab_org_id = $1 and t.status in ('open','reopened','waiting_on_requester')`, [input.labOrgId], 1)).length > 0) return fail(SUPPORT_ERRORS.openTicketsBlockArchive);
    return ctx.asWriter('support', async (w) => {
      await setTeam(w, team.id, { status: 'archived' });
      await ctx.recordAudit({ action: 'edit', objectType: 'account_team', objectId: team.id, labOrgId: input.labOrgId, details: { status: 'archived' } });
      return ok({ archived: true as const });
    });
  },
});

const slot = z.enum(['delivery_lead', 'research_liaison', 'security_contact', 'account_executive']);

export const SetAccountTeamMember = defineCommand({
  name: 'support.SetAccountTeamMember',
  input: z.object({
    labOrgId: z.uuid(), slot, projectId: z.uuid().optional(), memberKind: z.enum(['staff', 'practitioner']),
    staffMemberId: z.uuid().optional(), practitionerId: z.uuid().optional(), namedToClientConsentId: z.uuid().optional(),
    isDeputy: z.boolean().default(false), deputyForMemberId: z.uuid().optional(),
    workingDays: z.array(z.number().int().min(1).max(7)).default([1, 2, 3, 4, 5]), hoursStart: z.string().regex(/^\d{2}:\d{2}$/).default('09:00'), hoursEnd: z.string().regex(/^\d{2}:\d{2}$/).default('17:00'),
    // The member's own working hours, set by a staff member who can still correct them, and read by
    // `availableNow` and the "hours" line L-25 shows a lab: refused, not coerced to UTC, which would quietly
    // move a liaison's day. The `.default` only applies when the field is absent.
    timeZone: timeZoneSchema.default('Europe/London'), preferredChannel: z.enum(['in_app', 'email', 'shared_channel']).default('in_app'), bookingUrl: z.string().url().optional(),
  }),
  output: z.object({ memberId: z.uuid() }),
  consequential: false,
  errors: [SUPPORT_ERRORS.memberGrantMissing.code, SUPPORT_ERRORS.practitionerNameNeedsConsent.code],
  authorize: (actor) => isStaff(actor),
  handler: async (ctx, input) => {
    if (!(await staffCan(ctx.tx, 'account_teams:configure', input.labOrgId))) return fail(SUPPORT_ERRORS.memberGrantMissing);
    if (input.memberKind === 'practitioner' && input.slot !== 'research_liaison') return fail({ ...SUPPORT_ERRORS.memberGrantMissing, details: { reason: 'practitioner_only_research_liaison' } });
    const labDisplayMode = input.memberKind === 'practitioner' && input.namedToClientConsentId === undefined ? 'role_and_pseudonym' : 'name';
    const team = (await teamOf(ctx.tx, input.labOrgId)) ?? null;
    const accountTeamId = team?.id ?? null;
    if (accountTeamId === null) return fail(SUPPORT_ERRORS.notFound);
    return ctx.asWriter('support', async (w) => {
      // Replace the active holder of the slot (same project scope) — the trigger enforces the unique slot.
      for (const m of await membersOf(w, input.labOrgId, true)) {
        if (m.slot === input.slot && !m.isDeputy && (m.projectId ?? null) === (input.projectId ?? null)) await endMember(w, m.id);
      }
      const id = await insertMember(w, {
        accountTeamId, labOrgId: input.labOrgId, slot: input.slot, projectId: input.projectId ?? null, memberKind: input.memberKind, staffMemberId: input.staffMemberId ?? null,
        practitionerId: input.practitionerId ?? null, labDisplayMode, namedToClientConsentId: input.namedToClientConsentId ?? null, isDeputy: input.isDeputy, deputyForMemberId: input.deputyForMemberId ?? null,
        workingDays: input.workingDays, hoursStart: input.hoursStart, hoursEnd: input.hoursEnd, timeZone: input.timeZone, preferredChannel: input.preferredChannel, bookingUrl: input.bookingUrl ?? null,
      });
      await ctx.recordAudit({ action: 'edit', objectType: 'account_team_member', objectId: id, labOrgId: input.labOrgId, details: { slot: input.slot } });
      const e = await ctx.emit(SupportAccountTeamChanged, { lab_org_id: input.labOrgId, slot: input.slot, ...(input.projectId ? { project_id: input.projectId } : {}), change: 'member_set' }, { aggregateId: input.labOrgId, tenantId: input.labOrgId });
      if (!e.ok) return e;
      return ok({ memberId: id });
    });
  },
});

export const EndAccountTeamMember = defineCommand({
  name: 'support.EndAccountTeamMember',
  input: z.object({ memberId: z.uuid() }),
  output: z.object({ ended: z.boolean() }),
  consequential: false,
  authorize: (actor) => isStaff(actor) || isSupportSystem(actor),
  handler: async (ctx, input) => {
    const m = await memberById(ctx.tx, input.memberId);
    if (m === null) return fail(SUPPORT_ERRORS.notFound);
    if (!isSupportSystem(ctx.actor) && !(await staffCan(ctx.tx, 'account_teams:configure', m.labOrgId))) return fail(SUPPORT_ERRORS.memberGrantMissing);
    return ctx.asWriter('support', async (w) => {
      const ended = await endMember(w, input.memberId);
      if (ended) {
        await ctx.recordAudit({ action: 'edit', objectType: 'account_team_member', objectId: input.memberId, labOrgId: m.labOrgId, details: { status: 'ended' } });
        const e = await ctx.emit(SupportAccountTeamChanged, { lab_org_id: m.labOrgId, slot: m.slot, ...(m.projectId ? { project_id: m.projectId } : {}), change: 'member_ended' }, { aggregateId: m.labOrgId, tenantId: m.labOrgId });
        if (!e.ok) return e;
      }
      return ok({ ended });
    });
  },
});

export const SetAwayPeriod = defineCommand({
  name: 'support.SetAwayPeriod',
  input: z.object({ memberId: z.uuid(), awayFromOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(), awayUntilOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable() }),
  output: z.object({ updated: z.boolean() }),
  consequential: false,
  errors: [SUPPORT_ERRORS.deputyRequired.code],
  authorize: (actor) => isStaff(actor),
  handler: async (ctx, input) => {
    const m = await memberById(ctx.tx, input.memberId);
    if (m === null) return fail(SUPPORT_ERRORS.notFound);
    if (!(await staffCan(ctx.tx, 'account_teams:configure', m.labOrgId))) return fail(SUPPORT_ERRORS.memberGrantMissing);
    if (input.awayFromOn !== null) {
      const deputy = (await membersOf(ctx.tx, m.labOrgId, true)).some((x) => x.isDeputy && x.deputyForMemberId === m.id);
      if (!deputy) return fail(SUPPORT_ERRORS.deputyRequired);
    }
    return ctx.asWriter('support', async (w) => ok({ updated: await updateMember(w, input.memberId, { awayFromOn: input.awayFromOn, awayUntilOn: input.awayUntilOn }) }));
  },
});

export const UpdateMemberHours = defineCommand({
  name: 'support.UpdateMemberHours',
  // `timeZone` is the same chosen working-hours zone as in `SetAccountTeamMember`; `coalesce` in `updateMember`
  // leaves it untouched when absent, so an absent field and an unresolvable one are not the same thing.
  input: z.object({ memberId: z.uuid(), workingDays: z.array(z.number().int().min(1).max(7)).optional(), hoursStart: z.string().regex(/^\d{2}:\d{2}$/).optional(), hoursEnd: z.string().regex(/^\d{2}:\d{2}$/).optional(), timeZone: timeZoneSchema.optional(), preferredChannel: z.enum(['in_app', 'email', 'shared_channel']).optional(), bookingUrl: z.string().url().nullable().optional() }),
  output: z.object({ updated: z.boolean() }),
  consequential: false,
  authorize: (actor) => isStaff(actor),
  handler: async (ctx, input) => {
    const m = await memberById(ctx.tx, input.memberId);
    if (m === null) return fail(SUPPORT_ERRORS.notFound);
    if (!(await staffCan(ctx.tx, 'account_teams:configure', m.labOrgId))) return fail(SUPPORT_ERRORS.memberGrantMissing);
    const { memberId: _id, ...patch } = input;
    return ctx.asWriter('support', async (w) => ok({ updated: await updateMember(w, input.memberId, patch) }));
  },
});

export const SetSharedChannel = defineCommand({
  name: 'support.SetSharedChannel',
  input: z.object({ kind: z.enum(['none', 'slack', 'teams']), label: z.string().max(120).optional(), acknowledged: z.boolean().default(false) }),
  output: z.object({ kind: z.string() }),
  consequential: false,
  errors: [SUPPORT_ERRORS.sharedChannelAckRequired.code],
  authorize: (actor) => isLabMember(actor),
  handler: async (ctx, input) => {
    const labOrgId = ctx.actor.labOrgId as string;
    if (!(await labCan(ctx.tx, labOrgId, 'account_team:configure'))) return fail(SUPPORT_ERRORS.memberGrantMissing);
    if (input.kind !== 'none' && !input.acknowledged) return fail(SUPPORT_ERRORS.sharedChannelAckRequired);
    const team = await teamOf(ctx.tx, labOrgId);
    if (team === null) return fail(SUPPORT_ERRORS.notFound);
    return ctx.asWriter('support', async (w) => {
      await setTeam(w, team.id, { sharedChannelKind: input.kind, sharedChannelLabel: input.kind === 'none' ? null : input.label ?? null, acknowledgedBy: ctx.actor.userId });
      await ctx.recordAudit({ action: 'edit', objectType: 'account_team', objectId: team.id, labOrgId, details: { shared_channel_kind: input.kind } });
      const e = await ctx.emit(SupportAccountTeamChanged, { lab_org_id: labOrgId, slot: 'shared_channel', change: 'shared_channel' }, { aggregateId: labOrgId, tenantId: labOrgId });
      if (!e.ok) return e;
      return ok({ kind: input.kind });
    });
  },
});

const reasonCode = z.enum(['new_case', 'first_contact', 'rebalance', 'conflict_detected', 'advocate_left', 'practitioner_request', 'account_closed', 'rule_change']);

export const AssignAdvocate = defineCommand({
  name: 'support.AssignAdvocate',
  input: z.object({ scopeKind: z.enum(['practitioner', 'field', 'default']), practitionerId: z.uuid().optional(), fieldId: z.uuid().optional(), advocateStaffMemberId: z.uuid(), reasonCode }),
  output: z.object({ assignmentId: z.uuid() }),
  consequential: false,
  errors: [SUPPORT_ERRORS.advocateExcluded.code, SUPPORT_ERRORS.advocateGrantMissing.code],
  authorize: (actor) => hasRole(actor, ['practitioner_advocate']) || isSupportSystem(actor),
  handler: async (ctx, input) => assignAdvocateCore(ctx, input),
});

export async function assignAdvocateCore(ctx: CommandContext, input: { scopeKind: 'practitioner' | 'field' | 'default'; practitionerId?: string | undefined; fieldId?: string | undefined; advocateStaffMemberId: string; reasonCode: string }) {
  if (!isSupportSystem(ctx.actor) && !(await staffCan(ctx.tx, 'advocacy:write'))) return fail(SUPPORT_ERRORS.advocateGrantMissing);
  if (input.scopeKind === 'practitioner' && input.practitionerId === undefined) return fail({ ...SUPPORT_ERRORS.advocateGrantMissing, details: { reason: 'practitioner_required' } });
  // Fail closed on 18's exclusions for the practitioner's open cases (35 R-085): the Advocate never decides.
  if (input.scopeKind === 'practitioner' && input.practitionerId !== undefined) {
    const { GetConflictExclusions } = await import('@pantheons/contracts/standing');
    for (const caseType of ['account_review', 'appeal'] as const) {
      const { openCasesOf } = await import('../infra/cases');
      for (const caseId of await openCasesOf(ctx.tx, caseType, input.practitionerId)) {
        const ex = await ctx.query(GetConflictExclusions, ctx.tx, { caseType, caseId });
        if (!ex.ok) return fail({ ...SUPPORT_ERRORS.advocateExcluded, details: { reason: 'exclusions_unavailable' } });
        // The exclusions name user ids; the advocate's staff member maps to a user — fail closed if excluded.
        const { advocateUserId } = await import('../infra/cases');
        const userId = await advocateUserId(ctx.tx, input.advocateStaffMemberId);
        if (userId !== null && ex.value.some((e) => e.userId === userId)) return fail({ ...SUPPORT_ERRORS.advocateExcluded, details: { caseId } });
      }
    }
  }
  return ctx.asWriter('support', async (w) => {
    const id = await insertAdvocateRow(w, { scopeKind: input.scopeKind, practitionerId: input.practitionerId ?? null, fieldId: input.fieldId ?? null, advocateStaffMemberId: input.advocateStaffMemberId, action: 'assign', reasonCode: input.reasonCode, effectiveAt: ctx.now, recordedBy: ctx.actor.userId });
    await ctx.recordAudit({ action: 'edit', objectType: 'advocate_assignment', objectId: id, ...(input.practitionerId ? { subjectPractitionerId: input.practitionerId } : {}), details: { scope_kind: input.scopeKind, reason_code: input.reasonCode } });
    if (input.scopeKind === 'practitioner' && input.practitionerId !== undefined) {
      const e = await ctx.emit(SupportAdvocateAssigned, { practitioner_id: input.practitionerId, advocate_staff_member_id: input.advocateStaffMemberId, reason_code: input.reasonCode }, { aggregateId: input.practitionerId, subjectPractitionerId: input.practitionerId });
      if (!e.ok) return e;
    }
    return ok({ assignmentId: id });
  });
}

export const EndAdvocateAssignment = defineCommand({
  name: 'support.EndAdvocateAssignment',
  input: z.object({ scopeKind: z.enum(['practitioner', 'field', 'default']), practitionerId: z.uuid().optional(), fieldId: z.uuid().optional(), advocateStaffMemberId: z.uuid(), reasonCode }),
  output: z.object({ assignmentId: z.uuid() }),
  consequential: false,
  authorize: (actor) => hasRole(actor, ['practitioner_advocate']) || isSupportSystem(actor),
  handler: async (ctx, input) => {
    if (!isSupportSystem(ctx.actor) && !(await staffCan(ctx.tx, 'advocacy:write'))) return fail(SUPPORT_ERRORS.advocateGrantMissing);
    return ctx.asWriter('support', async (w) => {
      const id = await insertAdvocateRow(w, { scopeKind: input.scopeKind, practitionerId: input.practitionerId ?? null, fieldId: input.fieldId ?? null, advocateStaffMemberId: input.advocateStaffMemberId, action: 'end', reasonCode: input.reasonCode, effectiveAt: ctx.now, recordedBy: ctx.actor.userId });
      await ctx.recordAudit({ action: 'edit', objectType: 'advocate_assignment', objectId: id, ...(input.practitionerId ? { subjectPractitionerId: input.practitionerId } : {}), details: { action: 'end', reason_code: input.reasonCode } });
      return ok({ assignmentId: id });
    });
  },
});

export const SetAdvocateRule = defineCommand({
  name: 'support.SetAdvocateRule',
  input: z.object({ scopeKind: z.enum(['field', 'default']), fieldId: z.uuid().optional(), advocateStaffMemberId: z.uuid(), reasonCode }),
  output: z.object({ assignmentId: z.uuid() }),
  consequential: false,
  authorize: (actor) => hasRole(actor, ['practitioner_advocate']),
  handler: async (ctx, input) => assignAdvocateCore(ctx, input),
});
