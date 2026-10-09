/**
 * Lab issues routed through Referees (16 §3.13, §4.11; L-14, L-12 "Raise with Referee", L-13; C20, AP12).
 *
 * The lab never addresses a practitioner: a pseudonym or item list only routes the issue to a Referee assigned to the
 * project; the practitioner never sees the lab's wording (the Referee restates it in a review issue). Owners are
 * shown to the lab as roles only.
 */
import { defineCommand, isSystem, ok, type CommandContext, type DbTransaction, type Result } from '@pantheons/kernel';
import { QualityLabIssueRaised, QualityLabIssueResolved } from '@pantheons/contracts/quality';
import { z } from 'zod';
import { LAB_ISSUE_CATEGORIES, RESOLUTION_TYPES, resolutionComplete, routeLabIssue, type Owner } from '../domain/lab-issues';
import { isDeliveryLead, isLabMember, isPractitioner, labCan, practitionerIdOf, staffCan } from '../infra/access';
import { insertLabIssue, insertLabIssueMessage, labIssueById, setLabIssueStatus, type LabIssueRow } from '../infra/lab-issues';
import { assignmentsForProject } from '../infra/referees';
import { guarded, q, storeText } from '../infra/sql';
import { addDays, addHours, param, qfail, tid } from './common';

/** Items of the project in the lab's tenant, with their authors and the Referees who reviewed them. */
async function itemFacts(w: DbTransaction, labOrgId: string, projectId: string, itemIds: readonly string[]): Promise<{ found: Set<string>; authors: Set<string>; reviewers: Set<string> }> {
  if (itemIds.length === 0) return { found: new Set(), authors: new Set(), reviewers: new Set() };
  const rows = await q(w)<{ item_id: string; author: string; reviewer: string | null }[]>`
    select a.item_id, a.author_practitioner_id as author, r.referee_practitioner_id as reviewer
      from quality.submission_assessments a
      left join quality.reviews r on r.assessment_id = a.id
     where a.item_id = any(${itemIds as string[]}) and a.lab_org_id = ${labOrgId}
       and a.engagement_id in (select p.engagement_id from quality.review_policies p where p.project_id = ${projectId})`;
  return { found: new Set(rows.map((r) => r.item_id)), authors: new Set(rows.map((r) => r.author)), reviewers: new Set(rows.flatMap((r) => (r.reviewer ? [r.reviewer] : []))) };
}

/**
 * The project's delivery lead: the staff member who approved its Referee assignments, else the one who activated
 * its review policy. 13 does not yet publish the account team (reported); none → the issue cannot be owned.
 */
async function deliveryLeadOf(w: DbTransaction, projectId: string): Promise<string | null> {
  const rows = await q(w)<{ u: string | null }[]>`
    select coalesce(
      (select approved_by_user_id from quality.referee_assignments where project_id = ${projectId} and approved_by_user_id is not null order by started_at desc limit 1),
      (select created_by from quality.review_policies where project_id = ${projectId} and created_by is not null order by created_at desc limit 1)) as u`;
  return rows[0]?.u ?? null;
}

async function standardsAuthorsOf(w: DbTransaction, projectId: string): Promise<string[]> {
  const rows = await q(w)<{ p: string }[]>`
    select distinct q.practitioner_id as p from quality.referee_assignments a join quality.referee_qualifications q on q.id = a.referee_qualification_id
     where a.project_id = ${projectId} and a.status = 'active' and q.status = 'active' and q.level_source in ('standards_author','panel_lead') order by 1`;
  return rows.map((r) => r.p);
}

export const RaiseLabIssue = defineCommand({
  name: 'quality.RaiseLabIssue',
  input: z.object({
    labOrgId: z.uuid(),
    projectId: z.uuid(),
    category: z.enum(LAB_ISSUE_CATEGORIES),
    title: z.string().trim().min(3).max(200),
    description: z.string().trim().min(1).max(5000),
    itemIds: z.array(z.uuid()).max(500).default([]),
    clauseId: z.uuid().optional(),
    /** "Raise with Referee" (L-12): the issue is about one practitioner's work, identified by the items only. */
    aboutOnePractitioner: z.boolean().default(false),
    origin: z.object({ module: z.string().regex(/^[a-z]+$/), ref: z.string().min(1).max(64) }).optional(),
  }),
  output: z.object({ labIssueId: z.uuid(), ref: z.string(), ownerKind: z.enum(['referee', 'delivery_lead', 'standards_author']) }),
  consequential: false,
  errors: ['QUALITY.ITEM_NOT_IN_PROJECT', 'QUALITY.LAB_ISSUE_NO_OWNER'],
  authorize: (a) => isSystem(a) || isLabMember(a) || a.kind === 'staff',
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      if (isLabMember(ctx.actor) && (ctx.actor.labOrgId !== input.labOrgId || !(await labCan(ctx.tx, input.labOrgId, 'lab_issues:write', input.projectId)))) return qfail('notFound');
      if (ctx.actor.kind === 'staff' && !(await staffCan(ctx.tx, 'quality:read', input.labOrgId))) return qfail('notFound');
      const facts = await itemFacts(w, input.labOrgId, input.projectId, input.itemIds);
      const missing = input.itemIds.filter((id) => !facts.found.has(id));
      if (missing.length > 0) return qfail('itemNotInProject', { count: missing.length });
      const aboutOne = input.aboutOnePractitioner && facts.authors.size === 1;
      if (input.aboutOnePractitioner && !aboutOne) return qfail('itemNotInProject', { reason: 'items_not_from_one_practitioner' });
      const referees = (await assignmentsForProject(w, input.projectId)).map((a) => a.practitionerId);
      const owner: Owner | null = routeLabIssue({
        category: input.category,
        aboutOnePractitioner: aboutOne,
        projectRefereeIds: [...new Set(referees)].filter((id) => !facts.authors.has(id)),
        reviewersOfAffected: facts.reviewers,
        standardsAuthorIds: (await standardsAuthorsOf(w, input.projectId)).filter((id) => !facts.authors.has(id)),
        deliveryLeadUserId: await deliveryLeadOf(w, input.projectId),
      });
      if (!owner) return qfail('labIssueNoOwner');
      const hours = await ctx.getParameter<unknown>('quality.lab_issue_first_response_hours', ctx.now);
      // No platform clock definition exists yet (16 §11 Q-11): the due time is set only when the parameter is.
      const due = hours.ok && typeof hours.value.value === 'number' ? addHours(ctx.now, hours.value.value) : null;
      return guarded(w, async (sql) => {
        const created = await insertLabIssue(sql, {
          labOrgId: input.labOrgId,
          projectId: input.projectId,
          category: input.category,
          title: input.title,
          description: input.description,
          linkedClauseId: input.clauseId ?? null,
          isAboutOnePractitioner: aboutOne,
          routedPractitionerId: aboutOne ? ([...facts.authors][0] as string) : null,
          ownerKind: owner.kind,
          ownerPractitionerId: owner.kind === 'delivery_lead' ? null : owner.practitionerId,
          ownerUserId: owner.kind === 'delivery_lead' ? owner.userId : null,
          raisedByUserId: ctx.actor.userId ?? null,
          originModule: input.origin?.module ?? null,
          originRef: input.origin?.ref ?? null,
          firstResponseDueAt: due,
          itemIds: input.itemIds,
        });
        const e = await ctx.emit(
          QualityLabIssueRaised,
          { lab_issue_id: tid('lis', created.id), project_id: tid('prj', input.projectId), category: input.category, owner_kind: owner.kind, ...(input.origin ? { origin: input.origin } : {}) },
          { aggregateId: created.id, tenantId: input.labOrgId },
        );
        if (!e.ok) return e;
        return ok({ labIssueId: created.id, ref: created.ref, ownerKind: owner.kind });
      });
    }),
});

type Side = 'lab' | 'owner' | 'staff';

async function sideOf(ctx: CommandContext, issue: LabIssueRow): Promise<Side | null> {
  if (isLabMember(ctx.actor)) return ctx.actor.labOrgId === issue.labOrgId && (await labCan(ctx.tx, issue.labOrgId, 'lab_issues:write', issue.projectId)) ? 'lab' : null;
  if (isPractitioner(ctx.actor)) return issue.ownerPractitionerId === practitionerIdOf(ctx.actor) ? 'owner' : null;
  if (ctx.actor.kind === 'staff') {
    if (issue.ownerUserId !== null && issue.ownerUserId === ctx.actor.userId) return 'owner';
    if (isDeliveryLead(ctx.actor) && (await staffCan(ctx.tx, 'quality:decide', issue.labOrgId))) return 'staff';
  }
  return null;
}

function authorKind(side: Side, issue: LabIssueRow): string {
  if (side === 'lab') return 'lab_member';
  if (side === 'staff') return 'delivery_lead';
  return issue.ownerKind;
}

async function loadIssue(ctx: CommandContext, w: DbTransaction, id: string): Promise<Result<{ issue: LabIssueRow; side: Side }>> {
  const issue = await labIssueById(w, id);
  if (!issue) return qfail('notFound');
  const side = await sideOf(ctx, issue);
  if (!side) return qfail('notFound');
  return ok({ issue, side });
}

const messageInput = z.object({ labIssueId: z.uuid(), body: z.string().trim().min(1).max(5000), visibility: z.enum(['lab_and_staff', 'internal']).default('lab_and_staff') });

export const ReplyToLabIssue = defineCommand({
  name: 'quality.ReplyToLabIssue',
  input: messageInput,
  output: z.object({ messageId: z.uuid(), status: z.string() }),
  consequential: false,
  authorize: (a) => isLabMember(a) || isPractitioner(a) || a.kind === 'staff',
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const l = await loadIssue(ctx, w, input.labIssueId);
      if (!l.ok) return l;
      const { issue, side } = l.value;
      const visibility = side === 'lab' ? 'lab_and_staff' : input.visibility;
      let next = issue.status;
      if (side !== 'lab' && issue.status === 'open' && visibility === 'lab_and_staff') next = 'in_progress';
      if (side === 'lab' && issue.status === 'awaiting_lab') next = 'in_progress';
      if (issue.status === 'resolved') return qfail('invalidTransition');
      return guarded(w, async (sql) => {
        const sha = await storeText(sql, input.body, issue.labOrgId);
        const messageId = await insertLabIssueMessage(sql, { labOrgId: issue.labOrgId, labIssueId: issue.id, authorKind: authorKind(side, issue), authorUserId: ctx.actor.userId ?? null, visibility, bodySha256: sha });
        if (next !== issue.status) await setLabIssueStatus(sql, issue.id, [issue.status], next, side !== 'lab' ? { firstRespondedAt: ctx.now } : {});
        return ok({ messageId, status: next });
      });
    }),
});

export const RequestLabClarification = defineCommand({
  name: 'quality.RequestLabClarification',
  input: messageInput.omit({ visibility: true }),
  output: z.object({ messageId: z.uuid(), status: z.literal('awaiting_lab') }),
  consequential: false,
  authorize: (a) => isPractitioner(a) || a.kind === 'staff',
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const l = await loadIssue(ctx, w, input.labIssueId);
      if (!l.ok) return l;
      const { issue, side } = l.value;
      if (side === 'lab') return qfail('notFound');
      if (!['open', 'in_progress'].includes(issue.status)) return qfail('invalidTransition');
      return guarded(w, async (sql) => {
        const sha = await storeText(sql, input.body, issue.labOrgId);
        const messageId = await insertLabIssueMessage(sql, { labOrgId: issue.labOrgId, labIssueId: issue.id, authorKind: authorKind(side, issue), authorUserId: ctx.actor.userId ?? null, visibility: 'lab_and_staff', bodySha256: sha });
        if (issue.status === 'open') await setLabIssueStatus(sql, issue.id, ['open'], 'in_progress', { firstRespondedAt: ctx.now });
        if (!(await setLabIssueStatus(sql, issue.id, ['in_progress'], 'awaiting_lab', { firstRespondedAt: ctx.now }))) return qfail('invalidTransition');
        return ok({ messageId, status: 'awaiting_lab' as const });
      });
    }),
});

export const ResolveLabIssue = defineCommand({
  name: 'quality.ResolveLabIssue',
  input: z.object({
    labIssueId: z.uuid(),
    resolutionType: z.enum(RESOLUTION_TYPES),
    note: z.string().trim().min(1).max(5000),
    reworkedItemCount: z.number().int().min(1).optional(),
    resolutionStandardVersionId: z.uuid().optional(),
  }),
  output: z.object({ labIssueId: z.uuid(), status: z.literal('resolved') }),
  consequential: false,
  errors: ['QUALITY.RESOLUTION_INCOMPLETE'],
  authorize: (a) => isPractitioner(a) || a.kind === 'staff',
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const l = await loadIssue(ctx, w, input.labIssueId);
      if (!l.ok) return l;
      const { issue, side } = l.value;
      if (side === 'lab') return qfail('notFound');
      if (!resolutionComplete({ resolutionType: input.resolutionType, reworkedItemCount: input.reworkedItemCount ?? null, resolutionStandardVersionId: input.resolutionStandardVersionId ?? null })) return qfail('resolutionIncomplete');
      if (!['open', 'in_progress'].includes(issue.status)) return qfail('invalidTransition');
      return guarded(w, async (sql) => {
        const done = await setLabIssueStatus(sql, issue.id, ['open', 'in_progress'], 'resolved', {
          firstRespondedAt: ctx.now,
          resolutionType: input.resolutionType,
          resolutionNote: input.note,
          resolutionStandardVersionId: input.resolutionStandardVersionId ?? null,
          reworkedItemCount: input.reworkedItemCount ?? null,
          resolvedAt: ctx.now,
        });
        if (!done) return qfail('invalidTransition');
        const e = await ctx.emit(
          QualityLabIssueResolved,
          { lab_issue_id: tid('lis', issue.id), resolution_type: input.resolutionType, ...(input.resolutionStandardVersionId ? { resolution_standard_version_id: tid('stv', input.resolutionStandardVersionId) } : {}) },
          { aggregateId: issue.id, tenantId: issue.labOrgId },
        );
        if (!e.ok) return e;
        return ok({ labIssueId: issue.id, status: 'resolved' as const });
      });
    }),
});

export const ReopenLabIssue = defineCommand({
  name: 'quality.ReopenLabIssue',
  input: messageInput.omit({ visibility: true }),
  output: z.object({ labIssueId: z.uuid(), status: z.literal('in_progress') }),
  consequential: false,
  errors: ['QUALITY.REOPEN_WINDOW_CLOSED'],
  authorize: isLabMember,
  handler: async (ctx, input) =>
    ctx.asWriter('quality', async (w) => {
      const l = await loadIssue(ctx, w, input.labIssueId);
      if (!l.ok) return l;
      const { issue } = l.value;
      if (issue.status !== 'resolved' || !issue.resolvedAt) return qfail('invalidTransition');
      const days = await param(ctx, 'quality.lab_issue_reopen_days');
      if (!days.ok) return days;
      if (addDays(issue.resolvedAt, days.value) < ctx.now) return qfail('reopenWindowClosed');
      return guarded(w, async (sql) => {
        const sha = await storeText(sql, input.body, issue.labOrgId);
        await insertLabIssueMessage(sql, { labOrgId: issue.labOrgId, labIssueId: issue.id, authorKind: 'lab_member', authorUserId: ctx.actor.userId ?? null, visibility: 'lab_and_staff', bodySha256: sha });
        if (!(await setLabIssueStatus(sql, issue.id, ['resolved'], 'in_progress', { reopen: true }))) return qfail('invalidTransition');
        return ok({ labIssueId: issue.id, status: 'in_progress' as const });
      });
    }),
});
