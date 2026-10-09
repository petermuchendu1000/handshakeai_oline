/**
 * Module-internal queries the profile flows and jobs call (not part of 11 §5.2's contract; descriptors stay in this
 * module). System actors only, except `CheckIdentityStart` (the owner, before a vendor session is created).
 */
import { defineQuery, fail, isSystem, ok, queryDescriptor } from '@pantheons/kernel';
import { z } from 'zod';
import { PROFILE_ERRORS } from '../domain/errors';
import { precheckIdentityStart, vendorRetentionDays } from '../commands/identity';
import { findCredentialFull, pendingApiLookups } from '../infra/credentials-repo';
import { fileFacts } from '../infra/kernel';
import { findIdentity } from '../infra/practitioner-repo';
import { parsesToRun } from '../infra/sections-repo';
import { findCredentialType, findRegistry } from '../infra/taxonomy-repo';
import { staleSessions, vendorDeletionsDue } from '../infra/verification-repo';
import { sqlOf } from '@pantheons/db';

const uuid = z.uuid();

export const GetCvParseWork = queryDescriptor({
  name: 'profile.GetCvParseWork',
  input: z.object({ limit: z.number().int().min(1).max(50).default(5) }),
  output: z.array(z.object({ cvDocumentId: uuid, bucket: z.string(), objectPath: z.string(), mimeType: z.string() })),
});

export const getCvParseWork = defineQuery(GetCvParseWork, {
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    const rows = await parsesToRun(ctx.tx, input.limit);
    const out = [];
    for (const cv of rows) {
      const f = await fileFacts(ctx.tx, cv.fileId);
      if (f) out.push({ cvDocumentId: cv.id, bucket: f.bucket, objectPath: f.objectPath, mimeType: cv.mimeType });
    }
    return ok(out);
  },
});

export const ListPendingRegistryLookups = queryDescriptor({
  name: 'profile.ListPendingRegistryLookups',
  input: z.object({ limit: z.number().int().min(1).max(200).default(50) }),
  output: z.array(z.object({ credentialId: uuid, registryId: uuid, adapterKey: z.string(), registryStatus: z.string(), typeCode: z.string(), jurisdictionCode: z.string().nullable(), numberCiphertextBase64: z.string().nullable(), nameOnCredential: z.string().nullable(), legalName: z.string().nullable() })),
});

export const listPendingRegistryLookups = defineQuery(ListPendingRegistryLookups, {
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    const rows = await pendingApiLookups(ctx.tx, input.limit);
    const out = [];
    for (const r of rows) {
      if (!r.registryId) continue;
      const [reg, c] = await Promise.all([findRegistry(ctx.tx, r.registryId), findCredentialFull(ctx.tx, r.credentialId)]);
      if (!reg || !reg.adapterKey || !c) continue;
      const t = await findCredentialType(ctx.tx, c.credentialTypeId);
      const cipher = await sqlOf(ctx.tx)<{ n: Uint8Array | null }[]>`select number_ciphertext as n from profile.credentials where id = ${c.id}`;
      const identity = await findIdentity(ctx.tx, c.practitionerId);
      const bytes = cipher[0]?.n ?? null;
      out.push({
        credentialId: c.id, registryId: reg.id, adapterKey: reg.adapterKey, registryStatus: reg.status, typeCode: t?.code ?? '', jurisdictionCode: c.jurisdictionCode,
        numberCiphertextBase64: bytes ? btoa(String.fromCharCode(...bytes)) : null, nameOnCredential: c.nameOnCredential, legalName: identity?.legalName ?? null,
      });
    }
    return ok(out);
  },
});

const sessionRow = z.object({ identityVerificationId: uuid, provider: z.string(), vendorSessionRef: z.string(), status: z.string(), practitionerId: uuid });

export const ListStaleIdentitySessions = queryDescriptor({
  name: 'profile.ListStaleIdentitySessions',
  input: z.object({ limit: z.number().int().min(1).max(200).default(50) }),
  output: z.array(sessionRow),
});

export const listStaleIdentitySessions = defineQuery(ListStaleIdentitySessions, {
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    const after = await ctx.getParameter<number>('profile.idv_poll_after_minutes', ctx.now);
    if (!after.ok || typeof after.value.value !== 'number') return fail({ code: 'PLATFORM.PARAMETER_MISSING', category: 'precondition', details: { key: 'profile.idv_poll_after_minutes' } });
    const rows = await staleSessions(ctx.tx, after.value.value, input.limit);
    return ok(rows.filter((r) => r.provider && r.vendorSessionRef).map((r) => ({ identityVerificationId: r.id, provider: r.provider as string, vendorSessionRef: r.vendorSessionRef as string, status: r.status, practitionerId: r.practitionerId })));
  },
});

export const ListVendorDeletionsDue = queryDescriptor({
  name: 'profile.ListVendorDeletionsDue',
  input: z.object({ limit: z.number().int().min(1).max(500).default(100) }),
  output: z.array(sessionRow.extend({ erasure: z.boolean() })),
});

export const listVendorDeletionsDue = defineQuery(ListVendorDeletionsDue, {
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    const rows = await vendorDeletionsDue(ctx.tx, ctx.now.slice(0, 10), input.limit);
    const closed = new Set((await sqlOf(ctx.tx)<{ id: string }[]>`select id from profile.practitioners where status = 'closed' and id = any(${rows.map((r) => r.practitionerId)}::uuid[])`).map((r) => r.id));
    return ok(rows.map((r) => ({ identityVerificationId: r.id, provider: r.provider ?? 'didit', vendorSessionRef: r.vendorSessionRef as string, status: r.status, practitionerId: r.practitionerId, erasure: closed.has(r.practitionerId) })));
  },
});

export const CheckIdentityStart = queryDescriptor({
  name: 'profile.CheckIdentityStart',
  input: z.object({}),
  output: z.object({ attemptNo: z.number().int(), retentionDays: z.number().int() }),
  errors: [PROFILE_ERRORS.idvSessionOpen.code, PROFILE_ERRORS.idvAlreadyVerified.code, PROFILE_ERRORS.idvAttemptsExhausted.code, PROFILE_ERRORS.idvUnavailable.code],
});

export const checkIdentityStart = defineQuery(CheckIdentityStart, {
  authorize: (actor) => actor.kind === 'practitioner' && actor.practitionerId !== undefined,
  handler: async (ctx) => {
    const retention = await vendorRetentionDays(ctx as never);
    if (!retention.ok) return retention;
    const r = await precheckIdentityStart(ctx, ctx.actor.practitionerId as string);
    return r.ok ? ok({ attemptNo: r.value.attemptNo, retentionDays: retention.value }) : r;
  },
});

export const internalQueries = [getCvParseWork, listPendingRegistryLookups, listStaleIdentitySessions, listVendorDeletionsDue, checkIdentityStart] as const;
