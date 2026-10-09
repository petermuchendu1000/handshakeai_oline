import { GetAppealsQueue } from '@pantheons/contracts/standing';
import { defineQuery, fail, formatTypedId, hasStaffRole, ok } from '@pantheons/kernel';
import { sqlOf } from '@pantheons/db';
import { clockState, queueOrder } from '../domain/appeals';
import { myExclusions, openAppeals, remediesOpen } from '../infra/case-repo';
import { staffCan } from '../infra/staff-repo';

/**
 * `GetAppealsQueue` (18 §5.2, §4.4; A-24, A-01). Rows are what RLS lets the reviewer read (grant scope, not excluded);
 * appeals the viewer is excluded from appear only as their existence and the rule that excludes them (§4.4 step 4).
 */
export const getAppealsQueue = defineQuery(GetAppealsQueue, {
  authorize: (actor) => actor.kind === 'staff' && (hasStaffRole(actor, 'appeals_reviewer') || hasStaffRole(actor, 'appeals_lead')),
  handler: async (ctx, input) => {
    if (!(await staffCan(ctx.tx, 'appeals:read'))) return fail({ code: 'STANDING.FORBIDDEN', category: 'forbidden' });
    const me = ctx.actor.userId as string;
    const nowMs = Date.parse(ctx.now);
    const all = queueOrder(await openAppeals(ctx.tx, 500));
    const rows = all.map((a) => ({
      appealId: formatTypedId('apl', a.id), ref: a.ref, subjectType: a.subject_type, reviewLevel: a.review_level, origin: a.origin, status: a.status, submittedAt: a.submitted_at,
      decisionDueAt: a.decision_due_at, clockState: clockState(nowMs, a.decision_due_at, 0.8, a.submitted_at), heldAmountMinor: a.held_amount_minor, heldCurrency: a.held_currency,
      assignedToMe: a.assigned_reviewer_user_id === me, assigned: a.assigned_reviewer_user_id !== null, requiresFieldQualification: a.requires_field_qualification,
    }));
    const filtered = rows.filter((r) => input.filter === 'all' || (input.filter === 'mine' && r.assignedToMe) || (input.filter === 'unassigned' && !r.assigned) || (input.filter === 'at_risk' && r.clockState !== 'on_track') || (input.filter === 'escalated' && r.status === 'escalated'));
    const excluded = (await myExclusions(ctx.tx, me)).filter((x) => x.case_type === 'appeal' || x.case_type === 'account_review');
    const lead = hasStaffRole(ctx.actor, 'appeals_lead');
    const failed = lead ? (await remediesOpen(ctx.tx, 200)).filter((r) => r.status === 'failed') : [];
    const refs = excluded.filter((x) => x.source_ref_id).map((x) => x.source_ref_id as string);
    const drRefs = new Map(refs.length ? (await sqlOf(ctx.tx)<{ id: string; ref: string }[]>`select id, ref from standing.decision_records where id = any(${refs})`).map((r) => [r.id, r.ref]) : []);
    return ok({
      counts: {
        open: rows.length, unassigned: rows.filter((r) => !r.assigned).length, atRisk: rows.filter((r) => r.clockState === 'at_risk').length,
        breached: rows.filter((r) => r.clockState === 'breached').length, escalated: rows.filter((r) => r.status === 'escalated').length, failedRemedies: failed.length,
      },
      rows: filtered,
      excluded: excluded.map((x) => ({ caseType: x.case_type, caseId: x.case_id, rule: x.rule, sourceRef: x.source_ref_id ? (drRefs.get(x.source_ref_id) ?? null) : null })),
      failedRemedies: failed.map((r) => ({ remedyId: formatTypedId('rmd', r.id), effectType: r.effect_type, targetModule: r.target_module, dueOn: r.due_on, lockVersion: r.lock_version })),
    } as never);
  },
});
