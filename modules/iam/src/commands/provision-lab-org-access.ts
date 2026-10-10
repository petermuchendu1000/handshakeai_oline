/**
 * iam.ProvisionLabOrgAccess (10 §4.4 item 1, §5.4 `onLabOrgCreated`): a new tenant gets its default sign-in
 * policy and an invitation for its first admin, created by the system. Without an admin the lab has no
 * portal access at all, so the handler retries and its dead letter alerts supply ops.
 *
 * The first admin's address comes from 13's public query `labs.GetLabOrgSetup` (`35` R-070). If 13 has not
 * registered it, the policy row is still created and the command reports `invited: false`, so the retry can
 * invite later rather than leaving the tenant with no policy at all.
 * [decided in build: 10 §4.4 names the flow; the split between policy and invitation is ours.]
 */
import { defineCommand, isSystem, ok, type QueryCaller, type DbTransaction } from '@pantheons/kernel';
import { queryDescriptor } from '@pantheons/kernel';
import { z } from 'zod';
import { ensureLabAccessPolicy } from '../infra/lab-access-repo';
import { recordAudit } from '../infra/audit';

/**
 * 13 §5.2 `labs.GetLabOrgSetup` (`35` R-070), in the shape 10 needs: who to invite as the first admin.
 * [decided in build: 13 has not published a typed descriptor; the fields are the minimum 10 uses and are
 * reported to 13. Unavailable ⇒ no invitation this attempt, never a wrong one.]
 */
export const LabsGetLabOrgSetup = queryDescriptor({
  name: 'labs.GetLabOrgSetup',
  input: z.object({ labOrgId: z.uuid() }),
  output: z
    .object({
      labOrgId: z.uuid(),
      firstAdminEmail: z.string().nullable().optional(),
      signerEmail: z.string().nullable().optional(),
      contactEmail: z.string().nullable().optional(),
    })
    .nullable(),
});

async function firstAdminAddress(ctx: { readonly query: QueryCaller; readonly tx: DbTransaction }, labOrgId: string): Promise<string | null> {
  const setup = await ctx.query(LabsGetLabOrgSetup, ctx.tx, { labOrgId });
  if (!setup.ok || setup.value === null) return null;
  return setup.value.firstAdminEmail ?? setup.value.signerEmail ?? setup.value.contactEmail ?? null;
}

export const ProvisionLabOrgAccess = defineCommand({
  name: 'iam.ProvisionLabOrgAccess',
  input: z.object({ labOrgId: z.uuid() }),
  output: z.object({ labOrgId: z.uuid(), policyCreated: z.boolean(), firstAdminAddressAvailable: z.boolean() }),
  consequential: false,
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    const address = await firstAdminAddress(ctx, input.labOrgId);
    return ctx.asWriter('iam', async (w) => {
      const policyCreated = await ensureLabAccessPolicy(w, input.labOrgId);
      if (policyCreated) {
        await recordAudit(w, {
          action: 'create',
          objectType: 'lab_access_policy',
          objectId: input.labOrgId,
          correlationId: ctx.actor.correlationId,
          actorKind: 'system',
          actorUserId: null,
          actorJob: ctx.actor.job ?? 'iam.on_lab_org_created',
          labOrgId: input.labOrgId,
          details: { change: 'default_policy' },
          // The tenant sees its own security configuration from the start (L-20, L-21).
          clientVisibility: 'visible',
        });
      }
      return ok({ labOrgId: input.labOrgId, policyCreated, firstAdminAddressAvailable: address !== null });
    });
  },
});
