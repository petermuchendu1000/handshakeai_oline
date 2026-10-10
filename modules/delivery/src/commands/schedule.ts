/**
 * Delivery schedule (21 §3.2, §5.1). Planned from the SOW on `labs.sow.signed` (system), revised or cancelled by the
 * delivery lead with a reason. `delivery.schedule.revised` carries the changed entry ids.
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { DeliveryScheduleRevised } from '@pantheons/contracts/delivery';
import { z } from 'zod';
import { isStaff, staffCan } from '../infra/access';
import { insertSchedule, reviseSchedule, scheduleById, schedulesForProject, setScheduleStatus } from '../infra/repo';
import { guarded } from '../infra/sql';
import { callUpstream, LabsGetProject, LabsGetSow } from '../infra/upstream';
import { dfail, tid } from './common';

export const PlanScheduleFromSow = defineCommand({
  name: 'delivery.PlanScheduleFromSow',
  input: z.object({ projectId: z.uuid(), sowVersionId: z.uuid() }),
  output: z.object({ projectId: z.uuid(), entries: z.number().int() }),
  consequential: false,
  authorize: (a) => isSystem(a),
  handler: async (ctx, input) => {
    const project = await callUpstream(ctx.query, ctx.tx, LabsGetProject, { projectId: input.projectId });
    if (!project.ok) return project;
    const sow = await callUpstream(ctx.query, ctx.tx, LabsGetSow, { projectId: input.projectId });
    if (!sow.ok) return sow;
    const schedule = (sow.value.version.terms.delivery_schedule ?? sow.value.version.terms.deliverySchedule ?? []) as { planned_on?: string; plannedOn?: string; planned_item_count?: number; plannedItemCount?: number; brief_types?: string[]; briefTypes?: string[] }[];
    const parsed = Array.isArray(schedule) ? schedule : [];
    return ctx.asWriter('delivery', async (w) =>
      guarded(w, async (sql) => {
        const ids: string[] = [];
        let seq = 0;
        for (const entry of parsed) {
          seq += 1;
          const plannedOn = entry.planned_on ?? entry.plannedOn;
          const count = entry.planned_item_count ?? entry.plannedItemCount ?? 0;
          const briefTypes = entry.brief_types ?? entry.briefTypes ?? [];
          if (!plannedOn || count < 1 || briefTypes.length === 0) continue;
          const id = await insertSchedule(sql, { labOrgId: project.value.project.labOrgId, projectId: input.projectId, sowVersionId: input.sowVersionId, sequenceNo: seq, plannedOn, plannedItemCount: count, briefTypes });
          if (id) ids.push(id);
        }
        if (ids.length > 0) {
          const e = await ctx.emit(DeliveryScheduleRevised, { project_id: tid('prj', input.projectId), entry_ids: ids.map((i) => tid('dsc', i)), change: 'planned' }, { aggregateId: input.projectId, tenantId: project.value.project.labOrgId });
          if (!e.ok) return e;
        }
        return ok({ projectId: input.projectId, entries: ids.length });
      }),
    );
  },
});

export const ReviseScheduledDelivery = defineCommand({
  name: 'delivery.ReviseScheduledDelivery',
  input: z.object({ entryId: z.uuid(), revisedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), reason: z.string().trim().min(1).max(500) }),
  output: z.object({ entryId: z.uuid() }),
  consequential: false,
  errors: ['DELIVERY.REASON_REQUIRED'],
  authorize: isStaff,
  handler: async (ctx, input) =>
    ctx.asWriter('delivery', async (w) => {
      const entry = await scheduleById(w, input.entryId);
      if (!entry || !(await staffCan(ctx.tx, 'deliveries:write', entry.labOrgId))) return dfail('notFound');
      return guarded(w, async (sql) => {
        if (!(await reviseSchedule(sql, entry.id, input.revisedOn, input.reason, ctx.actor.userId as string))) return dfail('invalidTransition');
        const e = await ctx.emit(DeliveryScheduleRevised, { project_id: tid('prj', entry.projectId), entry_ids: [tid('dsc', entry.id)], change: 'revised' }, { aggregateId: entry.projectId, tenantId: entry.labOrgId });
        if (!e.ok) return e;
        return ok({ entryId: entry.id });
      });
    }),
});

export const CancelScheduledDelivery = defineCommand({
  name: 'delivery.CancelScheduledDelivery',
  input: z.object({ entryId: z.uuid(), reason: z.string().trim().min(1).max(500) }),
  output: z.object({ entryId: z.uuid(), status: z.literal('cancelled') }),
  consequential: false,
  authorize: isStaff,
  handler: async (ctx, input) =>
    ctx.asWriter('delivery', async (w) => {
      const entry = await scheduleById(w, input.entryId);
      if (!entry || !(await staffCan(ctx.tx, 'deliveries:write', entry.labOrgId))) return dfail('notFound');
      return guarded(w, async (sql) => {
        await reviseSchedule(sql, entry.id, entry.plannedOn, input.reason, ctx.actor.userId as string);
        if (!(await setScheduleStatus(sql, entry.id, ['planned', 'in_production'], 'cancelled'))) return dfail('invalidTransition');
        const e = await ctx.emit(DeliveryScheduleRevised, { project_id: tid('prj', entry.projectId), entry_ids: [tid('dsc', entry.id)], change: 'cancelled' }, { aggregateId: entry.projectId, tenantId: entry.labOrgId });
        if (!e.ok) return e;
        return ok({ entryId: entry.id, status: 'cancelled' as const });
      });
    }),
});

void schedulesForProject;
