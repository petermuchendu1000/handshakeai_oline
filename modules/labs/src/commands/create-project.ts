/** `labs.CreateProject` (13 §5.1.2): A-06 "New internal project", for an existing tenant or a new one. */
import { LabsLabOrgCreated } from '@pantheons/contracts/labs';
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { sectorLabelSchema } from '../domain/enums';
import { labsCodes, labsFail } from '../domain/errors';
import { orgAcceptsProjects } from '../domain/project';
import { codeNameTaken } from '../infra/projects-repo';
import { getLabOrg, insertLabOrg } from '../infra/orgs-repo';
import { isStaffWith, numberParam, staffCan, tid, userOf } from './_shared';
import { setUpProject } from './_project-setup';

export const CreateProject = defineCommand({
  name: 'labs.CreateProject',
  input: z.object({
    labOrgId: z.uuid().nullable().default(null),
    newTenant: z.object({ name: z.string().trim().min(1).max(200), sectorLabel: sectorLabelSchema, sectorRegion: z.string().regex(/^[A-Z]{2}$/).nullable().default(null), dataRegion: z.string().regex(/^[a-z0-9-]{2,40}$/) }).nullable().default(null),
    name: z.string().trim().min(1).max(200),
    codeName: z.string().trim().min(1).max(60).nullable().default(null),
    securityTier: z.enum(['standard', 'restricted']),
    timeZone: z.string().min(1).max(64),
    withScope: z.boolean().default(false),
  }).refine((v) => (v.labOrgId === null) !== (v.newTenant === null), { message: 'labOrgId or newTenant' }),
  output: z.object({ labOrgId: z.uuid(), projectId: z.uuid(), codeName: z.string() }),
  consequential: false,
  errors: labsCodes('CODE_NAME_TAKEN', 'ORG_NOT_ACTIVE'),
  authorize: (actor) => isStaffWith(actor, ['delivery_lead']),
  handler: async (ctx, input) => {
    if (!(await staffCan(ctx.tx, 'projects:write', input.labOrgId))) return labsFail('FORBIDDEN');
    const retention = await numberParam(ctx, 'labs.default_content_retention_days');
    if (!retention.ok) return retention;
    const cap = await numberParam(ctx, 'quality.rework_cap_rounds');
    if (!cap.ok) return cap;
    return ctx.asWriter('labs', async (w) => {
      if (input.codeName !== null && (await codeNameTaken(w, input.codeName))) return labsFail('CODE_NAME_TAKEN');
      let labOrgId = input.labOrgId;
      let dataRegion: string;
      if (labOrgId === null) {
        const t = input.newTenant as NonNullable<typeof input.newTenant>;
        labOrgId = await insertLabOrg(w, { name: t.name, sectorLabel: t.sectorLabel, sectorRegion: t.sectorRegion, dataRegion: t.dataRegion, defaultSecurityTier: input.securityTier, sourceLeadId: null });
        dataRegion = t.dataRegion;
        // [decided in build] the generated contract types `source_lead_id` as required; an internal tenant has no lead (reported).
        const created = await ctx.emit(LabsLabOrgCreated, { lab_org_id: tid('lab', labOrgId), sector_label: t.sectorLabel, source_lead_id: null as never }, { aggregateId: labOrgId, tenantId: labOrgId });
        if (!created.ok) return created;
      } else {
        const org = await getLabOrg(w, labOrgId);
        if (!org) return labsFail('NOT_FOUND');
        if (!orgAcceptsProjects(org.status)) return labsFail('ORG_NOT_ACTIVE');
        dataRegion = org.dataRegion;
      }
      const setup = await setUpProject(ctx, w, {
        labOrgId, name: input.name, codeName: input.codeName, origin: 'internal', securityTier: input.securityTier, dataRegion, timeZone: input.timeZone,
        deliveryLeadStaffUserId: userOf(ctx.actor), withScope: input.withScope, prefill: {}, prefilledFromLeadId: null,
        defaultRetentionDays: retention.value.value, reworkCapRounds: cap.value.value,
      });
      if (!setup.ok) return setup;
      return ok({ labOrgId, projectId: setup.value.projectId, codeName: setup.value.codeName });
    });
  },
});
