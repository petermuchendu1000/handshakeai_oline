/** `labs.CreateProjectScope` (13 §5.1.2, §3.3): a lab starts L-02: project `scoping` (`lab_portal`), scope `draft`, steps, workflow. */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { timeZoneSchema } from '../domain/enums';
import { labsCodes, labsFail } from '../domain/errors';
import { orgAcceptsProjects } from '../domain/project';
import { getLabOrg } from '../infra/orgs-repo';
import { isLabMember, labCan, numberParam } from './_shared';
import { setUpProject } from './_project-setup';

export const CreateProjectScope = defineCommand({
  name: 'labs.CreateProjectScope',
  // `timeZone` is the project calendar a lab member picks in L-02: refused when `Intl` cannot resolve it.
  input: z.object({ projectName: z.string().trim().min(1).max(200), objective: z.string().trim().max(4000).nullable().default(null), timeZone: timeZoneSchema.default('UTC') }),
  output: z.object({ projectId: z.uuid(), scopeId: z.uuid() }),
  consequential: false,
  errors: labsCodes('ORG_NOT_ACTIVE'),
  authorize: (actor) => isLabMember(actor),
  handler: async (ctx, input) => {
    const labOrgId = ctx.actor.labOrgId as string;
    if (!(await labCan(ctx.tx, labOrgId, 'projects:write'))) return labsFail('FORBIDDEN');
    const retention = await numberParam(ctx, 'labs.default_content_retention_days');
    if (!retention.ok) return retention;
    const cap = await numberParam(ctx, 'quality.rework_cap_rounds');
    if (!cap.ok) return cap;
    return ctx.asWriter('labs', async (w) => {
      const org = await getLabOrg(w, labOrgId);
      if (!org) return labsFail('NOT_FOUND');
      if (!orgAcceptsProjects(org.status)) return labsFail('ORG_NOT_ACTIVE', { status: org.status });
      const setup = await setUpProject(ctx, w, {
        labOrgId, name: input.projectName, codeName: null, origin: 'lab_portal', securityTier: org.defaultSecurityTier, dataRegion: org.dataRegion,
        timeZone: input.timeZone, deliveryLeadStaffUserId: null, withScope: true,
        prefill: { objective: { sectorDisclosure: org.sectorLabel as never, ...(input.objective ? { targetBehaviour: input.objective } : {}) } },
        prefilledFromLeadId: null, defaultRetentionDays: retention.value.value, reworkCapRounds: cap.value.value,
      });
      if (!setup.ok) return setup;
      return ok({ projectId: setup.value.projectId, scopeId: setup.value.scopeId as string });
    });
  },
});
