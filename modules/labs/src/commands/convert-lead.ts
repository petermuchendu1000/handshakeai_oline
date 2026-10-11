/**
 * `labs.ConvertLead` (13 §5.1.1, §4.1 item 6): lab org `onboarding`, project `scoping` (`lead_conversion`), scope with
 * steps prefilled from the lead, default workflow; lead `converted`; `labs.lab_org.created`, `labs.project.created`.
 */
import { LabsLabOrgCreated } from '@pantheons/contracts/labs';
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { sectorLabelSchema, timeZoneSchema } from '../domain/enums';
import { labsCodes, labsFail } from '../domain/errors';
import { leadAllows, scopePrefillFromLead } from '../domain/leads';
import { stopClock } from '../infra/clocks';
import { activeOrgsForDomain, getLead, insertLabOrg, moveLead } from '../infra/orgs-repo';
import { isStaffWith, numberParam, staffCan, tid, userOf } from './_shared';
import { setUpProject } from './_project-setup';

export const ConvertLead = defineCommand({
  name: 'labs.ConvertLead',
  input: z.object({
    leadId: z.uuid(),
    labName: z.string().trim().min(1).max(200),
    sectorLabel: sectorLabelSchema,
    sectorRegion: z.string().regex(/^[A-Z]{2}$/).nullable().default(null),
    dataRegion: z.string().regex(/^[a-z0-9-]{2,40}$/),
    defaultSecurityTier: z.enum(['standard', 'restricted']),
    projectName: z.string().trim().min(1).max(200),
    // Chosen in the conversion form; the default only applies when the field is absent.
    timeZone: timeZoneSchema.default('Europe/London'),
    confirmNewTenant: z.boolean().default(false),
  }),
  output: z.object({ labOrgId: z.uuid(), projectId: z.uuid(), scopeId: z.uuid() }),
  consequential: false,
  errors: labsCodes('LEAD_NOT_FOUND', 'LEAD_NOT_CONVERTIBLE', 'TENANT_DOMAIN_EXISTS'),
  authorize: (actor) => isStaffWith(actor, ['delivery_lead']),
  handler: async (ctx, input) => {
    if (!(await staffCan(ctx.tx, 'leads:write'))) return labsFail('FORBIDDEN');
    const retention = await numberParam(ctx, 'labs.default_content_retention_days');
    if (!retention.ok) return retention;
    const cap = await numberParam(ctx, 'quality.rework_cap_rounds');
    if (!cap.ok) return cap;
    return ctx.asWriter('labs', async (w) => {
      const lead = await getLead(w, input.leadId);
      if (!lead) return labsFail('LEAD_NOT_FOUND');
      if (!leadAllows('convert', lead.status)) return labsFail('LEAD_NOT_CONVERTIBLE', { status: lead.status });
      const existing = await activeOrgsForDomain(w, lead.emailDomain);
      if (existing.length > 0 && !input.confirmNewTenant) return labsFail('TENANT_DOMAIN_EXISTS', { labOrgIds: existing });
      const labOrgId = await insertLabOrg(w, { name: input.labName, sectorLabel: input.sectorLabel, sectorRegion: input.sectorRegion, dataRegion: input.dataRegion, defaultSecurityTier: input.defaultSecurityTier, sourceLeadId: lead.id });
      const created = await ctx.emit(LabsLabOrgCreated, { lab_org_id: tid('lab', labOrgId), sector_label: input.sectorLabel, source_lead_id: tid('lea', lead.id) }, { aggregateId: labOrgId, tenantId: labOrgId });
      if (!created.ok) return created;
      const setup = await setUpProject(ctx, w, {
        labOrgId, name: input.projectName, codeName: null, origin: 'lead_conversion', securityTier: input.defaultSecurityTier, dataRegion: input.dataRegion,
        timeZone: input.timeZone, deliveryLeadStaffUserId: userOf(ctx.actor), withScope: true,
        prefill: scopePrefillFromLead({ organisationType: lead.organisationType as never, needs: lead.needs, fieldIds: lead.fieldIds, securityNeed: lead.securityNeed }),
        prefilledFromLeadId: lead.id, defaultRetentionDays: retention.value.value, reworkCapRounds: cap.value.value,
      });
      if (!setup.ok) return setup;
      if (!(await moveLead(w, lead.id, ['contacted', 'qualified'], { status: 'converted', convertedLabOrgId: labOrgId }))) return labsFail('LEAD_NOT_CONVERTIBLE');
      if (lead.slaClockId && lead.status === 'new') await stopClock(w, lead.slaClockId, 'converted', { kind: 'staff', id: ctx.actor.userId, correlationId: ctx.actor.correlationId });
      await ctx.recordAudit({ action: 'create', objectType: 'lab_org', objectId: labOrgId, labOrgId, details: { from: 'lead' } });
      return ok({ labOrgId, projectId: setup.value.projectId, scopeId: setup.value.scopeId as string });
    });
  },
});
