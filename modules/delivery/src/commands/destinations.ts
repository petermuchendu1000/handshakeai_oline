/**
 * Destination lifecycle (21 §3.1, §5.1). Configuring or changing a destination needs `deliveries:configure` and
 * recent MFA (R-081); a Restricted-scope destination needs a `lab_security_reviewer` who is not the configurer to
 * approve it before verification. `download`/`api` verify immediately; bucket destinations need the verify probe
 * (v1, gated off at MVP). None of these is consequential: they write audit, never Decision Records.
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { DeliveryDestinationFailed, DeliveryDestinationVerified } from '@pantheons/contracts/delivery';
import { z } from 'zod';
import { hasRecentMfa, isLabMember, isStaff, labCan, staffCan } from '../infra/access';
import { destinationById, destinationInUse, insertDestination, schemaById, setDestinationStatus } from '../infra/repo';
import { guarded } from '../infra/sql';
import { deliveryPorts } from '../runtime';
import { dfail, param, tid } from './common';

const RESTRICTED_SCOPE = 'restricted';

export const ConfigureDestination = defineCommand({
  name: 'delivery.ConfigureDestination',
  input: z.object({
    labOrgId: z.uuid(),
    projectId: z.uuid().nullable().default(null),
    name: z.string().trim().min(1).max(120),
    kind: z.enum(['download', 'api', 'bucket']),
    format: z.enum(['jsonl', 'parquet', 'hf_dataset']),
    exportSchemaId: z.uuid(),
    encryptionMode: z.enum(['platform_managed', 'lab_key', 'sse_kms']).default('platform_managed'),
    recipientPublicKeys: z.array(z.string().min(1)).max(10).nullable().default(null),
    bucketName: z.string().trim().max(200).nullable().default(null),
    securityTier: z.enum(['standard', 'restricted']).default('standard'),
    destinationId: z.uuid().optional(),
  }),
  output: z.object({ destinationId: z.uuid(), status: z.string() }),
  consequential: false,
  errors: ['DELIVERY.INVALID_DESTINATION', 'DELIVERY.SCHEMA_NOT_PUBLISHED', 'DELIVERY.MFA_REQUIRED', 'DELIVERY.FEATURE_OFF'],
  authorize: (a) => isLabMember(a) || isStaff(a),
  handler: async (ctx, input) =>
    ctx.asWriter('delivery', async (w) => {
      if (isLabMember(ctx.actor) && (ctx.actor.labOrgId !== input.labOrgId || !(await labCan(ctx.tx, input.labOrgId, 'deliveries:configure', input.projectId)))) return dfail('notFound');
      if (isStaff(ctx.actor) && !(await staffCan(ctx.tx, 'deliveries:read', input.labOrgId))) return dfail('notFound');
      if (input.kind !== 'download' && !deliveryPorts().bucketDestinationsEnabled) return dfail('featureOff', { kind: input.kind, reason: 'v1_download_only_at_mvp' });
      const mfaMax = await param(ctx, 'delivery.restricted_reauth_max_age_seconds');
      if (!mfaMax.ok) return mfaMax;
      if (!(await hasRecentMfa(ctx.tx, mfaMax.value))) return dfail('mfaRequired');
      const schema = await schemaById(ctx.tx, input.exportSchemaId);
      if (!schema) return dfail('invalidDestination', { reason: 'schema_unknown' });
      if (schema.status !== 'published') return dfail('schemaNotPublished');
      if (input.securityTier === RESTRICTED_SCOPE && input.encryptionMode === 'platform_managed') return dfail('restrictedRequiresLabKey');
      const fingerprints = input.recipientPublicKeys ? input.recipientPublicKeys.map((k) => deliveryPorts().age?.fingerprint(k) ?? null).filter((f): f is string => f !== null) : null;
      if (input.encryptionMode === 'lab_key' && (!fingerprints || fingerprints.length === 0)) return dfail('invalidDestination', { reason: 'no_valid_recipient_key' });
      return guarded(w, async (sql) => {
        const id = await insertDestination(sql, {
          labOrgId: input.labOrgId, projectId: input.projectId, name: input.name, kind: input.kind, format: input.format, exportSchemaId: input.exportSchemaId,
          encryptionMode: input.encryptionMode, recipientPublicKeys: input.recipientPublicKeys, recipientFingerprints: fingerprints, bucketName: input.bucketName,
          requiresSecurityApproval: input.securityTier === RESTRICTED_SCOPE, configuredBy: ctx.actor.userId as string,
        });
        await ctx.recordAudit({ action: 'config_change', objectType: 'delivery_destination', objectId: id, labOrgId: input.labOrgId, projectId: input.projectId, clientVisibility: 'visible', details: { kind: input.kind, security_tier: input.securityTier } });
        return ok({ destinationId: id, status: 'pending_verification' });
      });
    }),
});

export const ApproveDestination = defineCommand({
  name: 'delivery.ApproveDestination',
  input: z.object({ destinationId: z.uuid() }),
  output: z.object({ destinationId: z.uuid(), approved: z.boolean() }),
  consequential: false,
  errors: ['DELIVERY.SAME_PERSON'],
  authorize: isLabMember,
  handler: async (ctx, input) =>
    ctx.asWriter('delivery', async (w) => {
      const d = await destinationById(w, input.destinationId);
      if (!d || ctx.actor.labOrgId !== d.labOrgId || !(await labCan(ctx.tx, d.labOrgId, 'deliveries:decide', d.projectId))) return dfail('notFound');
      if (d.configuredBy === ctx.actor.userId) return dfail('samePerson');
      return guarded(w, async (sql) => {
        await setDestinationStatus(sql, d.id, ['pending_verification'], 'pending_verification', { securityApprovedBy: ctx.actor.userId as string });
        await ctx.recordAudit({ action: 'config_change', objectType: 'delivery_destination', objectId: d.id, labOrgId: d.labOrgId, clientVisibility: 'visible', details: { approved: true } });
        return ok({ destinationId: d.id, approved: true });
      });
    }),
});

export const VerifyDestination = defineCommand({
  name: 'delivery.VerifyDestination',
  input: z.object({ destinationId: z.uuid() }),
  output: z.object({ destinationId: z.uuid(), status: z.enum(['verified', 'failed']) }),
  consequential: false,
  authorize: (a) => isSystem(a),
  handler: async (ctx, input) =>
    ctx.asWriter('delivery', async (w) => {
      const d = await destinationById(w, input.destinationId);
      if (!d) return dfail('notFound');
      if (d.requiresSecurityApproval && d.securityApprovedBy === null) return dfail('invalidDestination', { reason: 'awaiting_security_approval' });
      // download/api: immediate. bucket probe is a v1 feature, gated off at MVP, so a bucket destination fails closed.
      const canVerify = d.kind === 'download' || (d.kind === 'api' && deliveryPorts().bucketDestinationsEnabled) || (d.kind === 'bucket' && deliveryPorts().bucketDestinationsEnabled && deliveryPorts().objectStore !== null);
      return guarded<{ destinationId: string; status: 'verified' | 'failed' }>(w, async (sql) => {
        if (canVerify) {
          await setDestinationStatus(sql, d.id, ['pending_verification'], 'verified', { verifiedAt: ctx.now, lastVerificationError: null });
          const e = await ctx.emit(DeliveryDestinationVerified, { destination_id: tid('dst', d.id), kind: d.kind }, { aggregateId: d.id, tenantId: d.labOrgId });
          if (!e.ok) return e;
          return ok({ destinationId: d.id, status: 'verified' as const });
        }
        await setDestinationStatus(sql, d.id, ['pending_verification'], 'failed', { lastVerificationError: 'bucket_push_disabled_at_mvp' });
        const e = await ctx.emit(DeliveryDestinationFailed, { destination_id: tid('dst', d.id), provider_error_code: 'feature_off' }, { aggregateId: d.id, tenantId: d.labOrgId });
        if (!e.ok) return e;
        return ok({ destinationId: d.id, status: 'failed' as const });
      });
    }),
});

export const DisableDestination = defineCommand({
  name: 'delivery.DisableDestination',
  input: z.object({ destinationId: z.uuid() }),
  output: z.object({ destinationId: z.uuid(), status: z.literal('disabled') }),
  consequential: false,
  errors: ['DELIVERY.DESTINATION_IN_USE'],
  authorize: (a) => a.kind === 'system' || isLabMember(a) || isStaff(a),
  handler: async (ctx, input) =>
    ctx.asWriter('delivery', async (w) => {
      const d = await destinationById(w, input.destinationId);
      if (!d) return dfail('notFound');
      if (isLabMember(ctx.actor) && (ctx.actor.labOrgId !== d.labOrgId || !(await labCan(ctx.tx, d.labOrgId, 'deliveries:configure', d.projectId)))) return dfail('notFound');
      if (await destinationInUse(w, d.id)) return dfail('destinationInUse');
      return guarded(w, async (sql) => {
        if (!(await setDestinationStatus(sql, d.id, ['pending_verification', 'verified', 'failed'], 'disabled'))) return dfail('invalidTransition');
        await ctx.recordAudit({ action: 'config_change', objectType: 'delivery_destination', objectId: d.id, labOrgId: d.labOrgId, clientVisibility: 'visible', details: { disabled: true } });
        return ok({ destinationId: d.id, status: 'disabled' as const });
      });
    }),
});
