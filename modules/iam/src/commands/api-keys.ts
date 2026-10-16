/**
 * Lab API keys (10 §2.2, §3.10, §4.6, §5.1; L-17). Behind the flag `iam.lab_api` because L-17 is v1; the
 * schema ships at MVP so `ActorKind = 'api_key'` is real from day one.
 *
 * Three rules this file keeps:
 *   · **every key expires** and carries only the four L-17 scopes (I-10-12) — there is no "never expires";
 *   · the secret is shown **once**, in the command result, and is stored only as a keyed hash (I-10-13);
 *   · a failed authentication is audited and counted, but never revokes the key automatically — an automated
 *     adverse decision against a customer is exactly what AP4 forbids; the admin is notified instead.
 */
import { defineCommand, fail, formatTypedId, isSystem, ok } from '@pantheons/kernel';
import { IamApiKeyCreated, IamApiKeyRevoked } from '@pantheons/contracts/iam';
import { z } from 'zod';
import { IAM_ERRORS } from '../domain/errors';
import { apiKeyScopesSchema, checkApiKeyExpiry, ipAllowed, projectScopeInvalid } from '../domain/lab-access';
import { recordAudit } from '../infra/audit';
import {
  expireApiKeys,
  findApiKey,
  findApiKeyByPrefix,
  insertApiKey,
  listApiKeyProjects,
  revokeApiKey,
  setApiKeyProjects,
  shortenApiKeyExpiry,
  touchApiKey,
} from '../infra/api-keys-repo';
import { readNumber } from '../infra/parameters';
import { isSignedIn } from './authorize';
import type { CommandContext } from '@pantheons/kernel';

const sha256 = z.string().regex(/^[0-9a-f]{64}$/);

async function mayConfigureKeys(ctx: CommandContext, labOrgId: string): Promise<boolean> {
  if (isSystem(ctx.actor)) return true;
  if (ctx.actor.kind !== 'lab_member') return false;
  const rows = await (await import('@pantheons/db')).sqlOf(ctx.tx)<{ allowed: boolean }[]>`
    select app.has_lab_permission(${labOrgId}, 'api_keys:configure') as allowed`;
  return rows[0]?.allowed ?? false;
}

async function apiAvailable(ctx: CommandContext): Promise<boolean> {
  const flags = await ctx.flags.evaluate(['iam.lab_api'] as const);
  return flags['iam.lab_api'] === true;
}

const keyShape = z.object({
  labOrgId: z.uuid(),
  name: z.string().trim().min(1).max(80),
  keyPrefix: z.string().regex(/^pak_[0-9a-z]{8}$/),
  secretSha256: sha256,
  scopes: apiKeyScopesSchema,
  projectScope: z.enum(['all', 'selected']).default('all'),
  projectIds: z.array(z.uuid()).default([]),
  ipAllowlist: z.array(z.string().min(7).max(43)).default([]),
  expiresAt: z.string().nullable().default(null),
});

/**
 * iam.CreateApiKey (10 §3.10, §5.1). The prefix and the keyed hash of the secret come from the flow; the
 * secret itself never reaches this command, and so never reaches a log, an event or the database.
 */
export const CreateApiKey = defineCommand({
  name: 'iam.CreateApiKey',
  input: keyShape,
  output: z.object({ apiKeyId: z.uuid(), keyPrefix: z.string(), expiresAt: z.string() }),
  consequential: false,
  errors: [IAM_ERRORS.apiNotAvailable.code, IAM_ERRORS.expiryRequired.code, IAM_ERRORS.expiryTooLong.code, IAM_ERRORS.notAMember.code],
  authorize: isSignedIn,
  handler: async (ctx, input) => {
    if (!(await apiAvailable(ctx))) return fail(IAM_ERRORS.apiNotAvailable);
    if (!(await mayConfigureKeys(ctx, input.labOrgId))) return fail(IAM_ERRORS.notAMember);
    const [defaultDays, maxDays] = await Promise.all([readNumber(ctx, 'iam.api_key_default_days'), readNumber(ctx, 'iam.api_key_max_days')]);
    if (!defaultDays.ok) return defaultDays;
    if (!maxDays.ok) return maxDays;
    if (projectScopeInvalid(input.projectScope, input.projectIds)) return fail(IAM_ERRORS.expiryRequired);

    // No expiry offered means the default, never "forever" (I-10-12).
    const expiresAt = input.expiresAt ?? new Date(Date.parse(ctx.now) + defaultDays.value * 86_400_000).toISOString();
    const rule = checkApiKeyExpiry(expiresAt, ctx.now, maxDays.value);
    if (rule === 'required' || rule === 'in_the_past') return fail(IAM_ERRORS.expiryRequired);
    if (rule === 'too_long') return fail({ ...IAM_ERRORS.expiryTooLong, details: { maxDays: maxDays.value } });

    return ctx.asWriter('iam', async (w) => {
      const apiKeyId = await insertApiKey(w, { ...input, expiresAt, createdByUserId: ctx.actor.userId as string, rotatedFromId: null });
      if (input.projectScope === 'selected') await setApiKeyProjects(w, input.labOrgId, apiKeyId, input.projectIds);
      await recordAudit(w, {
        action: 'create',
        objectType: 'api_key',
        objectId: apiKeyId,
        correlationId: ctx.actor.correlationId,
        actorKind: ctx.actor.kind,
        actorUserId: ctx.actor.userId,
        labOrgId: input.labOrgId,
        details: { change: 'created', key_prefix: input.keyPrefix, scopes: input.scopes.join(','), expires_at: expiresAt },
        clientVisibility: 'visible',
      });
      const emitted = await ctx.emit(
        IamApiKeyCreated,
        {
          lab_org_id: formatTypedId('lab', input.labOrgId),
          api_key_id: formatTypedId('key', apiKeyId),
          scopes: [...input.scopes],
          expires_at: expiresAt,
          rotated_from_id: null,
        },
        { aggregateId: apiKeyId, tenantId: input.labOrgId },
      );
      if (!emitted.ok) return emitted;
      return ok({ apiKeyId, keyPrefix: input.keyPrefix, expiresAt });
    });
  },
});

/**
 * iam.RotateApiKey (10 §3.10, §5.1). A new row, and the old key's expiry pulled in to a short overlap so a
 * running pipeline is never cut off mid-call — but the old key does stop, on a date the lab can see.
 */
export const RotateApiKey = defineCommand({
  name: 'iam.RotateApiKey',
  input: z.object({ apiKeyId: z.uuid(), keyPrefix: z.string().regex(/^pak_[0-9a-z]{8}$/), secretSha256: sha256 }),
  output: z.object({ apiKeyId: z.uuid(), keyPrefix: z.string(), rotatedFromId: z.uuid(), oldKeyStopsAt: z.string() }),
  consequential: false,
  errors: [IAM_ERRORS.invalidState.code, IAM_ERRORS.notAMember.code, IAM_ERRORS.notFound.code],
  authorize: isSignedIn,
  handler: async (ctx, input) => {
    // Not gated on `iam.lab_api`: 10 §3.10 puts the flag on `CreateApiKey` alone (§5.1 lists it for Create and
    // for neither Rotate nor Revoke). A key that exists must stay rotatable whatever the flag says — with the
    // flag off, a customer with a suspected-leaked key would otherwise have only revocation, which cuts their
    // pipeline off instead of handing it a new secret with an overlap (L-17).
    const existing = await findApiKey(ctx.tx, input.apiKeyId);
    if (existing === null) return fail(IAM_ERRORS.notFound);
    if (!(await mayConfigureKeys(ctx, existing.labOrgId))) return fail(IAM_ERRORS.notAMember);
    if (existing.status !== 'active') return fail(IAM_ERRORS.invalidState);
    const [overlapHours, maxDays] = await Promise.all([readNumber(ctx, 'iam.api_key_rotation_overlap_hours'), readNumber(ctx, 'iam.api_key_max_days')]);
    if (!overlapHours.ok) return overlapHours;
    if (!maxDays.ok) return maxDays;

    // The new key keeps the old one's scope and life, capped as always.
    const remainingMs = Math.min(Date.parse(existing.expiresAt) - Date.parse(ctx.now), maxDays.value * 86_400_000);
    const expiresAt = new Date(Date.parse(ctx.now) + Math.max(remainingMs, 3_600_000)).toISOString();
    const projectIds = await listApiKeyProjects(ctx.tx, input.apiKeyId);

    return ctx.asWriter('iam', async (w) => {
      const apiKeyId = await insertApiKey(w, {
        labOrgId: existing.labOrgId,
        name: existing.name,
        keyPrefix: input.keyPrefix,
        secretSha256: input.secretSha256,
        scopes: existing.scopes,
        projectScope: existing.projectScope,
        ipAllowlist: existing.ipAllowlist,
        expiresAt,
        createdByUserId: ctx.actor.userId as string,
        rotatedFromId: input.apiKeyId,
      });
      if (existing.projectScope === 'selected') await setApiKeyProjects(w, existing.labOrgId, apiKeyId, projectIds);
      await shortenApiKeyExpiry(w, input.apiKeyId, overlapHours.value);
      const oldKeyStopsAt = new Date(Date.parse(ctx.now) + overlapHours.value * 3_600_000).toISOString();
      await recordAudit(w, {
        action: 'create',
        objectType: 'api_key',
        objectId: apiKeyId,
        correlationId: ctx.actor.correlationId,
        actorKind: ctx.actor.kind,
        actorUserId: ctx.actor.userId,
        labOrgId: existing.labOrgId,
        details: { change: 'rotated', rotated_from: input.apiKeyId, old_key_stops_at: oldKeyStopsAt },
        clientVisibility: 'visible',
      });
      const emitted = await ctx.emit(
        IamApiKeyCreated,
        {
          lab_org_id: formatTypedId('lab', existing.labOrgId),
          api_key_id: formatTypedId('key', apiKeyId),
          scopes: [...existing.scopes],
          expires_at: expiresAt,
          rotated_from_id: formatTypedId('key', input.apiKeyId),
        },
        { aggregateId: apiKeyId, tenantId: existing.labOrgId },
      );
      if (!emitted.ok) return emitted;
      return ok({ apiKeyId, keyPrefix: input.keyPrefix, rotatedFromId: input.apiKeyId, oldKeyStopsAt });
    });
  },
});

/** iam.RevokeApiKey (10 §3.10, §5.1): the row stays, greyed, so the lab can see a key existed (L-17). */
export const RevokeApiKey = defineCommand({
  name: 'iam.RevokeApiKey',
  input: z.object({ apiKeyId: z.uuid(), reason: z.enum(['user_revoked', 'rotated', 'member_removed', 'security_incident']).default('user_revoked') }),
  output: z.object({ apiKeyId: z.uuid() }),
  consequential: false,
  errors: [IAM_ERRORS.invalidState.code, IAM_ERRORS.notAMember.code, IAM_ERRORS.notFound.code],
  authorize: (actor) => isSignedIn(actor) || isSystem(actor),
  handler: async (ctx, input) => {
    const existing = await findApiKey(ctx.tx, input.apiKeyId);
    if (existing === null) return fail(IAM_ERRORS.notFound);
    // `security_admin` may revoke during an incident, which `app.staff_can` covers through the staff path.
    const staffMayRevoke = ctx.actor.kind === 'staff' && ctx.actor.aal === 'aal2';
    if (!staffMayRevoke && !(await mayConfigureKeys(ctx, existing.labOrgId))) return fail(IAM_ERRORS.notAMember);
    return ctx.asWriter('iam', async (w) => {
      if (!(await revokeApiKey(w, input.apiKeyId, input.reason, ctx.actor.userId))) return fail(IAM_ERRORS.invalidState);
      await recordAudit(w, {
        action: 'permission_change',
        objectType: 'api_key',
        objectId: input.apiKeyId,
        correlationId: ctx.actor.correlationId,
        actorKind: ctx.actor.kind,
        actorUserId: ctx.actor.userId,
        labOrgId: existing.labOrgId,
        details: { change: 'revoked', reason: input.reason, key_prefix: existing.keyPrefix },
        clientVisibility: 'visible',
      });
      const emitted = await ctx.emit(
        IamApiKeyRevoked,
        { lab_org_id: formatTypedId('lab', existing.labOrgId), api_key_id: formatTypedId('key', input.apiKeyId), reason: input.reason },
        { aggregateId: input.apiKeyId, tenantId: existing.labOrgId },
      );
      if (!emitted.ok) return emitted;
      return ok({ apiKeyId: input.apiKeyId });
    });
  },
});

/**
 * iam.AuthenticateApiKey (10 §4.6, §5.1; `/api/v1/*`). The flow has already parsed the presented key and
 * hashed its secret; this command does the lookup, the constant-time comparison against the stored hash, the
 * clock and IP checks, and the audit row — including for a **denied** attempt, which L-19 shows.
 *
 * A key inherits no user's role: its permissions are its scopes, narrowed to its listed projects.
 */
export const AuthenticateApiKey = defineCommand({
  name: 'iam.AuthenticateApiKey',
  input: z.object({ keyPrefix: z.string().min(4).max(20), secretSha256: sha256, callerIp: z.string().nullable().default(null), region: z.string().max(80).nullable().default(null) }),
  output: z.discriminatedUnion('ok', [
    z.object({ ok: z.literal(false), reason: z.enum(['unknown', 'revoked', 'expired', 'secret_mismatch', 'ip_not_allowed']) }),
    z.object({
      ok: z.literal(true),
      apiKeyId: z.uuid(),
      labOrgId: z.uuid(),
      scopes: z.array(z.string()),
      projectScope: z.enum(['all', 'selected']),
      projectIds: z.array(z.uuid()),
    }),
  ]),
  consequential: false,
  authorize: (actor) => isSystem(actor) || actor.kind === 'anonymous',
  handler: async (ctx, input) => {
    const touchSeconds = await readNumber(ctx, 'iam.api_key_touch_seconds');
    if (!touchSeconds.ok) return touchSeconds;
    return ctx.asWriter('iam', async (w) => {
      const key = await findApiKeyByPrefix(w, input.keyPrefix);
      type Denial = { readonly ok: false; readonly reason: 'unknown' | 'revoked' | 'expired' | 'secret_mismatch' | 'ip_not_allowed' };
      const deny = async (reason: Denial['reason']): Promise<Denial> => {
        await recordAudit(w, {
          action: 'view',
          objectType: 'api_key',
          objectId: key?.apiKeyId ?? null,
          correlationId: ctx.actor.correlationId,
          actorKind: 'api_key',
          actorUserId: null,
          ...(key === null ? {} : { labOrgId: key.labOrgId }),
          // The presented prefix is not a secret; the secret itself is never audited (I-10-13).
          details: { result: 'denied', reason, key_prefix: input.keyPrefix },
          clientVisibility: key === null ? 'none' : 'visible',
        });
        return { ok: false as const, reason };
      };
      if (key === null) return ok(await deny('unknown'));
      if (key.status === 'revoked') return ok(await deny('revoked'));
      if (Date.parse(key.expiresAt) <= Date.parse(ctx.now)) return ok(await deny('expired'));
      // Constant-time: the hashes are equal-length hex, so a plain length-safe comparison is enough.
      let diff = key.secretSha256.length ^ input.secretSha256.length;
      for (let i = 0; i < key.secretSha256.length; i += 1) {
        diff |= (key.secretSha256.charCodeAt(i) ?? 0) ^ (input.secretSha256.charCodeAt(i) ?? 0);
      }
      if (diff !== 0) return ok(await deny('secret_mismatch'));
      if (!ipAllowed(key.ipAllowlist, input.callerIp)) return ok(await deny('ip_not_allowed'));

      const projectIds = key.projectScope === 'selected' ? await listApiKeyProjects(w, key.apiKeyId) : [];
      await touchApiKey(w, key.apiKeyId, input.region, touchSeconds.value);
      return ok({
        ok: true as const,
        apiKeyId: key.apiKeyId,
        labOrgId: key.labOrgId,
        scopes: [...key.scopes],
        projectScope: key.projectScope,
        projectIds,
      });
    });
  },
});

/** iam.ExpireApiKeys (job `iam.expire_api_keys`, 10 §7). Authentication already refuses an expired key. */
export const ExpireApiKeys = defineCommand({
  name: 'iam.ExpireApiKeys',
  input: z.object({ batchSize: z.number().int().min(1).max(500).default(100) }),
  output: z.object({ expired: z.number().int().nonnegative() }),
  consequential: false,
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) =>
    ctx.asWriter('iam', async (w) => {
      const rows = await expireApiKeys(w, input.batchSize);
      for (const row of rows) {
        const emitted = await ctx.emit(
          IamApiKeyRevoked,
          { lab_org_id: formatTypedId('lab', row.labOrgId), api_key_id: formatTypedId('key', row.apiKeyId), reason: 'expired' },
          { aggregateId: row.apiKeyId, tenantId: row.labOrgId },
        );
        if (!emitted.ok) return emitted;
      }
      return ok({ expired: rows.length });
    }),
});
