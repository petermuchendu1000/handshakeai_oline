/**
 * The parts of the files lifecycle that need no provider (26 §4.3, §5.1 "Files", §3.4).
 *
 * `RegisterUpload`, `FinaliseUpload`, `RequestFileDeletion` and `SetFileRetention` are already kernel functions
 * that owning modules call inside their own transactions, so they are not commands here.
 *
 * What IS here is every transition Platform decides on its own: expiring an abandoned upload, quarantining a
 * file, and resolving a quarantine. The three that must talk to Supabase Storage — `ScanFile`, `IssueSignedUrl`
 * / `StreamDecryptedFile` and `DeleteFileObject` — are NOT here: they need `StorageAdminPort`, which is the only
 * holder of the Storage admin key (ADR-0016) and is not wired in this build. Writing them against a port that
 * does not exist would mean a command that reports success without deleting an object, which for a deletion
 * receipt is the one failure C15 cannot tolerate.
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { PlatformFileScanned } from '@pantheons/contracts/platform';
import { sql } from '../infra/db';
import { ROLES, errorsOf, idempotencyKey, isStaffWith, onceForKey, pfail, reasonText } from './_shared';

interface FileRow {
  id: string;
  status: string;
  owner_module: string;
  owner_type: string;
  owner_id: string;
  lab_org_id: string | null;
  lock_version: number;
}

async function fileById(tx: Parameters<typeof sql>[0], fileId: string): Promise<FileRow | null> {
  const rows = await sql(tx)<FileRow[]>`
    select id, status, owner_module, owner_type, owner_id, lab_org_id, lock_version from platform.files where id = ${fileId}`;
  return rows[0] ?? null;
}

/**
 * ExpireAbandonedUploads (26 §5.1, §7 `platform.expire_abandoned_uploads`). A `pending_upload` row whose signed
 * upload URL expired more than an hour ago is rejected, so a half-finished upload cannot sit in the bucket
 * catalogue for ever pretending a document is on its way.
 */
export const ExpireAbandonedUploads = defineCommand({
  name: 'platform.ExpireAbandonedUploads',
  input: z.object({ batchSize: z.number().int().min(1).max(500).default(200) }),
  output: z.object({ rejectedCount: z.number().int(), changed: z.boolean() }),
  consequential: false,
  authorize: (actor) => isSystem(actor, 'platform.expire_abandoned_uploads'),
  handler: async (ctx, input) =>
    ctx.asWriter('platform', async (w) => {
      const rows = await sql(w)<{ id: string }[]>`
        update platform.files
           set status = 'rejected', scan_detail_code = 'upload_abandoned'
         where id in (
           select id from platform.files
            where status = 'pending_upload'
              and upload_expires_at is not null
              and upload_expires_at < now() - interval '1 hour'
            order by upload_expires_at
            limit ${input.batchSize}
         )
        returning id`;
      if (rows.length > 0) {
        await ctx.recordAudit({
          action: 'delete',
          objectType: 'file',
          objectId: null,
          details: { phase: 'upload_abandoned', count: rows.length },
        });
      }
      return ok({ rejectedCount: rows.length, changed: rows.length > 0 });
    }),
});

/**
 * QuarantineFile (26 §5.1, §3.4). A file already `available` is withdrawn from every download path at once; the
 * `platform.file.scanned` event with `result = blocked` tells its owning module, which decides what to show.
 */
export const QuarantineFile = defineCommand({
  name: 'platform.QuarantineFile',
  input: z.object({
    fileId: z.uuid(),
    detailCode: z.string().regex(/^[a-z][a-z0-9_]{2,60}$/),
    reason: reasonText,
    idempotencyKey,
  }),
  output: z.object({ fileId: z.uuid(), status: z.literal('quarantined') }),
  consequential: false,
  errors: errorsOf('notFound', 'conflict'),
  authorize: (actor) => isStaffWith(actor, ROLES.securityAdmin) || isSystem(actor),
  handler: async (ctx, input) => {
    const file = await fileById(ctx.tx, input.fileId);
    if (file === null) return pfail('notFound', { fileId: input.fileId });
    if (file.status === 'quarantined') return ok({ fileId: input.fileId, status: 'quarantined' as const });
    if (file.status !== 'available' && file.status !== 'scanning') return pfail('conflict', { status: file.status });
    return ctx.asWriter('platform', (w) =>
      onceForKey(ctx, w, input.idempotencyKey, input, async () => {
        const rows = await sql(w)<{ id: string }[]>`
          update platform.files
             set status = 'quarantined', scan_status = 'blocked', scan_detail_code = ${input.detailCode}
           where id = ${input.fileId} and lock_version = ${file.lock_version}
          returning id`;
        if (rows.length === 0) return pfail('conflict', { fileId: input.fileId });
        await ctx.recordAudit({
          action: 'edit',
          objectType: 'file',
          objectId: input.fileId,
          ...(file.lab_org_id !== null ? { labOrgId: file.lab_org_id, clientVisibility: 'visible' as const } : {}),
          details: { phase: 'quarantined', detail_code: input.detailCode, reason: input.reason },
        });
        const emitted = await ctx.emit(
          PlatformFileScanned,
          { file_id: input.fileId, owner_module: file.owner_module, owner_type: file.owner_type, owner_id: file.owner_id, result: 'blocked', detail_code: input.detailCode },
          { aggregateId: input.fileId },
        );
        if (!emitted.ok) return emitted;
        return ok({ fileId: input.fileId, status: 'quarantined' as const });
      }),
    );
  },
});

/**
 * ResolveQuarantine (26 §5.1, §3.4). Releasing a quarantined file back to `available` takes two people: the
 * `security_admin` who resolves it and a second approver, because a release is a decision to serve a file our
 * own scan refused. Rejecting it needs only one — refusing is the safe direction.
 */
export const ResolveQuarantine = defineCommand({
  name: 'platform.ResolveQuarantine',
  input: z.object({
    fileId: z.uuid(),
    decision: z.enum(['release', 'reject']),
    secondApproverUserId: z.uuid().nullable().default(null),
    reason: reasonText,
    idempotencyKey,
  }),
  output: z.object({ fileId: z.uuid(), status: z.enum(['available', 'rejected']) }),
  consequential: false,
  errors: errorsOf('notFound', 'conflict', 'twoPersonRequired'),
  authorize: (actor) => isStaffWith(actor, ROLES.securityAdmin),
  handler: async (ctx, input) => {
    const file = await fileById(ctx.tx, input.fileId);
    if (file === null) return pfail('notFound', { fileId: input.fileId });
    if (file.status !== 'quarantined') return pfail('conflict', { status: file.status });
    if (input.decision === 'release') {
      if (input.secondApproverUserId === null) return pfail('twoPersonRequired', { reason: 'release_needs_a_second_approver' });
      if (input.secondApproverUserId === ctx.actor.userId) return pfail('twoPersonRequired', { reason: 'approver_equals_resolver' });
    }
    const nextStatus = input.decision === 'release' ? 'available' : 'rejected';
    return ctx.asWriter('platform', (w) =>
      onceForKey(ctx, w, input.idempotencyKey, input, async () => {
        const rows = await sql(w)<{ id: string }[]>`
          update platform.files
             set status = ${nextStatus},
                 scan_status = ${input.decision === 'release' ? 'clean' : 'blocked'},
                 available_at = case when ${nextStatus} = 'available' then coalesce(available_at, now()) else available_at end
           where id = ${input.fileId} and lock_version = ${file.lock_version}
          returning id`;
        if (rows.length === 0) return pfail('conflict', { fileId: input.fileId });
        await ctx.recordAudit({
          action: 'edit',
          objectType: 'file',
          objectId: input.fileId,
          ...(file.lab_org_id !== null ? { labOrgId: file.lab_org_id, clientVisibility: 'visible' as const } : {}),
          details: { phase: `quarantine_${input.decision}`, reason: input.reason, second_approver: input.secondApproverUserId !== null },
        });
        if (input.decision === 'release') {
          // Re-emitted clean so the owning module can show the file again (26 §5.1 "re-emit clean").
          const emitted = await ctx.emit(
            PlatformFileScanned,
            { file_id: input.fileId, owner_module: file.owner_module, owner_type: file.owner_type, owner_id: file.owner_id, result: 'clean', detail_code: 'quarantine_released' },
            { aggregateId: input.fileId },
          );
          if (!emitted.ok) return emitted;
        }
        return ok({ fileId: input.fileId, status: nextStatus as 'available' | 'rejected' });
      }),
    );
  },
});
