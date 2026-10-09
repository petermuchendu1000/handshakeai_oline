/**
 * iam.ExpireGrants, run by job `iam.expire_grants` every 5 minutes (10 §7). Access already ended at `expires_at`
 * because the RLS helpers read the clock; this records the fact: one `iam.staff_access.expired` per grant and one
 * client-visible audit row per tenant in the grant's scope (C16, I-10-15 `iam.grant_mirrors_to_client_audit`).
 * Idempotent per grant: a grant whose event exists is not selected again.
 * [decided in build: 10 §7 describes the job's effect; this is its command.]
 */
import { defineCommand, formatTypedId, isSystem, ok } from '@pantheons/kernel';
import { IamStaffAccessExpired } from '@pantheons/contracts/iam';
import { z } from 'zod';
import { recordAudit } from '../infra/audit';
import { findNewlyExpiredGrants } from '../infra/grants-repo';

export const EXPIRE_GRANTS_JOB = 'iam.expire_grants';

export const ExpireGrants = defineCommand({
  name: 'iam.ExpireGrants',
  input: z.object({ batchSize: z.number().int().min(1).max(500).default(100) }),
  output: z.object({ expired: z.number().int().nonnegative() }),
  consequential: false,
  authorize: (actor) => isSystem(actor, EXPIRE_GRANTS_JOB),
  handler: async (ctx, input) => {
    // Runs as app_system: reads iam and platform tables; append_outbox and record_audit accept app_system.
    const grants = await findNewlyExpiredGrants(ctx.tx, input.batchSize);
    for (const grant of grants) {
      const emitted = await ctx.emit(
        IamStaffAccessExpired,
        { grant_id: formatTypedId('grt', grant.grantId), staff_member_id: formatTypedId('stf', grant.staffMemberId) },
        { aggregateId: grant.grantId },
      );
      if (!emitted.ok) return emitted;
      const tenants = grant.clientLabOrgIds.length > 0 ? grant.clientLabOrgIds : [null];
      for (const labOrgId of tenants) {
        await recordAudit(ctx.tx, {
          action: 'permission_change',
          objectType: 'access_grant',
          objectId: grant.grantId,
          correlationId: ctx.actor.correlationId,
          actorKind: 'system',
          actorUserId: null,
          actorJob: EXPIRE_GRANTS_JOB,
          accessGrantId: grant.grantId,
          labOrgId,
          details: { change: 'expired' },
          clientVisibility: labOrgId === null ? 'none' : 'visible',
        });
      }
    }
    return ok({ expired: grants.length });
  },
});
