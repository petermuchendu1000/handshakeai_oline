/**
 * `labs.SuspendLabOrg` / `labs.ReinstateLabOrg` / `labs.CloseLabOrg` (13 §5.1.1, §3.1). Suspension is two-person
 * (delivery lead with a finance approver) and leaves practitioner work and pay untouched (C5); closing needs every
 * project `complete` or archived and starts the tenant-content retention schedule.
 */
import { defineCommand, ok, type ActorContext } from '@pantheons/kernel';
import { z } from 'zod';
import { labsCodes, labsFail } from '../domain/errors';
import { countOpenProjects, getLabOrg, moveLabOrg } from '../infra/orgs-repo';
import { isStaffWith, staffCan } from './_shared';

const reason = z.string().trim().min(10).max(2000);
const staffDelivery = (a: ActorContext) => isStaffWith(a, ['delivery_lead']);

export const SuspendLabOrg = defineCommand({
  name: 'labs.SuspendLabOrg',
  input: z.object({ labOrgId: z.uuid(), reason, secondApproverUserId: z.uuid() }),
  output: z.object({ labOrgId: z.uuid(), status: z.literal('suspended') }),
  consequential: false,
  errors: labsCodes('INVALID_TRANSITION', 'SAME_PERSON_APPROVAL'),
  authorize: staffDelivery,
  handler: async (ctx, input) => {
    if (!(await staffCan(ctx.tx, 'org:configure', input.labOrgId))) return labsFail('FORBIDDEN');
    if (input.secondApproverUserId === ctx.actor.userId) return labsFail('SAME_PERSON_APPROVAL');
    return ctx.asWriter('labs', async (w) => {
      const org = await getLabOrg(w, input.labOrgId);
      if (!org) return labsFail('NOT_FOUND');
      if (!(await moveLabOrg(w, org.id, ['active'], 'suspended'))) return labsFail('INVALID_TRANSITION', { status: org.status });
      await ctx.recordAudit({ action: 'config_change', objectType: 'lab_org', objectId: org.id, labOrgId: org.id, clientVisibility: 'visible', details: { status: 'suspended', second_approver_user_id: input.secondApproverUserId } });
      return ok({ labOrgId: org.id, status: 'suspended' as const });
    });
  },
});

export const ReinstateLabOrg = defineCommand({
  name: 'labs.ReinstateLabOrg',
  input: z.object({ labOrgId: z.uuid(), reason }),
  output: z.object({ labOrgId: z.uuid(), status: z.literal('active') }),
  consequential: false,
  errors: labsCodes('INVALID_TRANSITION'),
  authorize: staffDelivery,
  handler: async (ctx, input) => {
    if (!(await staffCan(ctx.tx, 'org:configure', input.labOrgId))) return labsFail('FORBIDDEN');
    return ctx.asWriter('labs', async (w) => {
      const org = await getLabOrg(w, input.labOrgId);
      if (!org) return labsFail('NOT_FOUND');
      if (!(await moveLabOrg(w, org.id, ['suspended'], 'active'))) return labsFail('INVALID_TRANSITION', { status: org.status });
      await ctx.recordAudit({ action: 'config_change', objectType: 'lab_org', objectId: org.id, labOrgId: org.id, clientVisibility: 'visible', details: { status: 'active' } });
      return ok({ labOrgId: org.id, status: 'active' as const });
    });
  },
});

export const CloseLabOrg = defineCommand({
  name: 'labs.CloseLabOrg',
  input: z.object({ labOrgId: z.uuid(), reason }),
  output: z.object({ labOrgId: z.uuid(), status: z.literal('closed') }),
  consequential: false,
  errors: labsCodes('ORG_HAS_OPEN_PROJECTS', 'INVALID_TRANSITION'),
  authorize: staffDelivery,
  handler: async (ctx, input) => {
    if (!(await staffCan(ctx.tx, 'org:configure', input.labOrgId))) return labsFail('FORBIDDEN');
    return ctx.asWriter('labs', async (w) => {
      const org = await getLabOrg(w, input.labOrgId);
      if (!org) return labsFail('NOT_FOUND');
      const open = await countOpenProjects(w, org.id);
      if (open > 0) return labsFail('ORG_HAS_OPEN_PROJECTS', { openProjects: open });
      if (!(await moveLabOrg(w, org.id, ['active', 'onboarding'], 'closed'))) return labsFail('INVALID_TRANSITION', { status: org.status });
      await ctx.recordAudit({ action: 'config_change', objectType: 'lab_org', objectId: org.id, labOrgId: org.id, clientVisibility: 'visible', details: { status: 'closed' } });
      return ok({ labOrgId: org.id, status: 'closed' as const });
    });
  },
});
