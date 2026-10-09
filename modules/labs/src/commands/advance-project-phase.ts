/**
 * `labs.AdvanceProjectPhase` (13 §5.1.2, §3.4, §4.4): command-driven transitions by the delivery lead, and the
 * event-driven ones from `quality.pilot.decided` (system, referencing the lab's pilot DR, never inventing one, AP4).
 * Into `winding_down`: open engagements close (intake stops) and the pause clears, but no placement ends (14 does
 * endings with notice and wind-down pay, C2, L14). Into `complete`: 14 reports no placement other than ended, 21 no
 * unsettled batch, the final invoice is issued; engagements end; tenant-content retention is scheduled by the
 * `labs.schedule_content_deletion` consumer of the phase event. DR `ENG-END/project_wind_down` / `project_complete`
 * for human transitions into those phases.
 *
 * [decided in build] `consequential: false` with the DR recorded where 13 §3.4 requires it: the system path takes the
 * pilot's DR from the event, and `pilot`/`production` moves carry none, so a kernel-forced DR would be wrong (reported).
 */
import { LabsProjectPhaseChanged } from '@pantheons/contracts/labs';
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { projectPhaseSchema, type ProjectPhase } from '../domain/enums';
import { labsCodes, labsFail } from '../domain/errors';
import { isPhaseTransitionAllowed, phaseGuardOutstanding, phaseNeedsDecision, reasonActionForPhase } from '../domain/project';
import { listEngagementsForProject, setEngagementStatus } from '../infra/engagements-repo';
import { getProject, getWorkflowForProject, insertPhaseChange, phaseChangeExists, setPhase } from '../infra/projects-repo';
import { listStandardsForProject } from '../infra/standards-repo';
import { signedVersionForProject } from '../infra/sow-repo';
import { sqlOf } from '../infra/sql';
import { DeliveryListDeliveries, deliveriesShape, upstream } from '../queries/upstream';
import { isStaffWith, isSystemActor, staffCan, tid } from './_shared';
import { closeEngagementInTx } from './_engagement-close';
import { staffingCounts } from './_staffing';

export const PILOT_DECIDED_CONSUMER = 'labs.on_pilot_decided';
const UNSETTLED_BATCH_STATUSES = ['preparing', 'ready', 'delivered', 'rework_requested'];

export const AdvanceProjectPhase = defineCommand({
  name: 'labs.AdvanceProjectPhase',
  input: z.object({
    projectId: z.uuid(),
    toPhase: projectPhaseSchema,
    reasonCode: z.string().regex(/^ENG-END\/[a-z0-9_]+$/).nullable().default(null),
    reasoning: z.string().trim().min(1).max(4000).nullable().default(null),
    causeEventId: z.uuid().nullable().default(null),
    /** System path only: the DR carried by the causing event's envelope. */
    eventDecisionRecordId: z.uuid().nullable().default(null),
  }),
  output: z.object({ projectId: z.uuid(), fromPhase: projectPhaseSchema, toPhase: projectPhaseSchema, phaseChangeId: z.uuid().nullable(), replayed: z.boolean() }),
  consequential: false,
  errors: labsCodes('PHASE_TRANSITION_INVALID', 'PHASE_GUARD_FAILED'),
  authorize: (actor) => isStaffWith(actor, ['delivery_lead']) || isSystemActor(actor, PILOT_DECIDED_CONSUMER),
  handler: async (ctx, input) => {
    const system = ctx.actor.kind === 'system';
    if (system && (input.causeEventId === null || input.eventDecisionRecordId === null)) return labsFail('PHASE_GUARD_FAILED', { missing: 'event_decision' });
    if (!system && phaseNeedsDecision(input.toPhase) && (input.reasonCode === null || input.reasoning === null)) return labsFail('PHASE_GUARD_FAILED', { missing: 'reason' });
    const head = await getProject(ctx.tx, input.projectId);
    if (!head) return labsFail('NOT_FOUND');
    if (!system && !(await staffCan(ctx.tx, 'projects:decide', head.labOrgId))) return labsFail('FORBIDDEN');
    if (await phaseChangeExists(ctx.tx, head.id, input.toPhase, input.causeEventId)) {
      if (input.causeEventId !== null) return ok({ projectId: head.id, fromPhase: head.phase, toPhase: input.toPhase, phaseChangeId: null, replayed: true });
    }
    const from: ProjectPhase = head.phase;
    if (head.archivedAt !== null || !isPhaseTransitionAllowed(from, input.toPhase)) return labsFail('PHASE_TRANSITION_INVALID', { from, to: input.toPhase });
    if (!system && (from === 'scoping' || from === 'contracting')) return labsFail('PHASE_TRANSITION_INVALID', { from, to: input.toPhase, via: 'SendSow/SignSow' });
    if (system && !(from === 'pilot' && (input.toPhase === 'production' || input.toPhase === 'winding_down'))) return labsFail('PHASE_TRANSITION_INVALID', { from, to: input.toPhase });

    const engagements = await listEngagementsForProject(ctx.tx, head.id);
    let placementsNotEnded: number | null = null;
    let unsettledBatches: number | null = null;
    let finalInvoiceIssued = false;
    if (input.toPhase === 'complete') {
      const counts = await staffingCounts(ctx, engagements.map((e) => e.id));
      placementsNotEnded = counts.ok ? [...counts.value.values()].reduce((s, c) => s + c.placementsNotEnded, 0) : null;
      const deliveries = await upstream(ctx.query, ctx.tx, DeliveryListDeliveries, { projectId: head.id }, deliveriesShape);
      unsettledBatches = deliveries.ok ? deliveries.value.batches.filter((b) => UNSETTLED_BATCH_STATUSES.includes(b.status)).length : null;
      const rows = await sqlOf(ctx.tx)<{ issued: boolean; unbilled: boolean }[]>`
        select exists (select 1 from labs.invoice_lines l join labs.invoices i on i.id = l.invoice_id
                        where l.project_id = ${head.id} and i.status in ('issued','overdue','paid') and i.kind = 'invoice') as issued,
               exists (select 1 from labs.usage_records u where u.project_id = ${head.id}
                        and not exists (select 1 from labs.usage_allocations a where a.usage_record_id = u.id and a.allocation_kind = 'bill'
                                          and not exists (select 1 from labs.usage_allocations r where r.reverses_allocation_id = a.id))) as unbilled`;
      const usageCount = await sqlOf(ctx.tx)<{ n: number }[]>`select count(*)::int as n from labs.usage_records where project_id = ${head.id}`;
      // [decided in build] "final invoice issued": no unbilled usage remains and, when the project had usage, an invoice was issued.
      finalInvoiceIssued = rows[0]?.unbilled === false && ((usageCount[0]?.n ?? 0) === 0 || rows[0]?.issued === true);
    }
    const standards = await listStandardsForProject(ctx.tx, head.id);
    const workflow = await getWorkflowForProject(ctx.tx, head.id);
    const signed = await signedVersionForProject(ctx.tx, head.id);
    const ac = (signed?.terms.acceptance_criteria ?? {}) as Record<string, unknown>;
    const outstanding = phaseGuardOutstanding(from, input.toPhase, {
      isPaused: head.isPaused,
      standardHasLiveVersion: standards.some((s) => s.liveVersionId !== null),
      workflowActive: workflow?.activeVersionId != null,
      panelSpecConfirmed: head.panelSpecConfirmedAt !== null,
      sowWaivesPilot: signed !== null && signed.terms.pilot_price_minor === null && (ac['pilot'] === 'none' || ac['no_pilot'] === true),
      placementsNotEnded, unsettledBatches, finalInvoiceIssued,
    });
    if (outstanding.length > 0) return labsFail('PHASE_GUARD_FAILED', { outstanding });

    return ctx.asWriter('labs', async (w) => {
      let decisionRecordId: string | null = system ? input.eventDecisionRecordId : null;
      const action = reasonActionForPhase(input.toPhase);
      if (!system && action !== null) {
        const dr = await ctx.recordDecision({
          action, reasonCode: input.reasonCode as string, reasoning: input.reasoning as string, subject: { type: 'project', id: head.id }, labOrgId: head.labOrgId, commitments: ['C2'],
        });
        if (!dr.ok) return dr;
        decisionRecordId = dr.value.decisionRecordId;
      }
      if (!(await setPhase(w, head.id, from, input.toPhase, input.toPhase === 'winding_down'))) return labsFail('PHASE_TRANSITION_INVALID', { from, to: input.toPhase });
      const reasonCode = phaseNeedsDecision(input.toPhase) ? (input.reasonCode ?? action) : input.reasonCode;
      const phaseChangeId = await insertPhaseChange(w, {
        labOrgId: head.labOrgId, projectId: head.id, changeKind: 'phase', fromPhase: from, toPhase: input.toPhase, cause: system ? 'pilot_decided' : 'command',
        causeEventId: input.causeEventId, reasonCode, decisionRecordId, actorKind: system ? 'system' : 'staff', recordedBy: ctx.actor.userId,
      });
      if (input.toPhase === 'winding_down') {
        for (const e of engagements) if (e.status === 'open') {
          const closed = await closeEngagementInTx(ctx, w, e, 'project_winding_down');
          if (!closed.ok) return closed;
        }
      }
      if (input.toPhase === 'complete') {
        for (const e of engagements) if (e.status === 'closed') await setEngagementStatus(w, e.id, ['closed'], 'ended');
      }
      const emitted = await ctx.emit(
        LabsProjectPhaseChanged,
        { project_id: tid('prj', head.id), from_phase: from, to_phase: input.toPhase, cause: system ? 'pilot_decided' : 'command', phase_change_id: tid('phc', phaseChangeId) },
        { aggregateId: head.id, tenantId: head.labOrgId, decisionRecordId, causationId: input.causeEventId },
      );
      if (!emitted.ok) return emitted;
      await ctx.recordAudit({ action: 'edit', objectType: 'project', objectId: head.id, labOrgId: head.labOrgId, projectId: head.id, decisionRecordId, clientVisibility: 'visible', details: { from_phase: from, to_phase: input.toPhase } });
      return ok({ projectId: head.id, fromPhase: from, toPhase: input.toPhase, phaseChangeId, replayed: false });
    });
  },
});
