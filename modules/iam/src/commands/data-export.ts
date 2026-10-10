/**
 * The E-49 data export (10 §3.12, §4.8, §5.1; C15, I-10-16).
 *
 * The promise is 48 hours for the **whole** archive, so `due_at` is stored at request time and never
 * extended: a workflow that will miss it shows the honest state and a support route instead (E-53). A
 * registered exporter that fails blocks `ready` rather than shipping a smaller archive.
 */
import { defineCommand, fail, formatTypedId, isSystem, ok } from '@pantheons/kernel';
import { IamDataExportReady, IamDataExportRequested } from '@pantheons/contracts/iam';
import { z } from 'zod';
import { IAM_ERRORS } from '../domain/errors';
import { isStepUpRecent, stepUpWindowSeconds } from '../domain/step-up';
import {
  countExportDownload,
  expireExportLinks,
  findExport,
  findLatestExport,
  findOpenExport,
  findUserAccount,
  markExportFailed,
  markExportPreparing,
  markExportReady,
  insertExportRequest,
} from '../infra/account-repo';
import { recordAudit } from '../infra/audit';
import { readNumber } from '../infra/parameters';
import { readStepUpAt } from '../infra/staff-directory-repo';
import { isSignedIn } from './authorize';

export const RequestDataExport = defineCommand({
  name: 'iam.RequestDataExport',
  input: z.object({}),
  output: z.object({ requestId: z.uuid(), dueAt: z.string() }),
  consequential: false,
  errors: [IAM_ERRORS.exportInProgress.code, IAM_ERRORS.rateLimited.code],
  authorize: isSignedIn,
  handler: async (ctx) => {
    const userId = ctx.actor.userId as string;
    const [dueHours, minInterval] = await Promise.all([
      readNumber(ctx, 'iam.data_export_due_hours'),
      readNumber(ctx, 'iam.data_export_min_interval_hours'),
    ]);
    if (!dueHours.ok) return dueHours;
    if (!minInterval.ok) return minInterval;

    // One open request per user (also a unique index, so a double submit cannot create two).
    if ((await findOpenExport(ctx.tx, userId)) !== null) return fail(IAM_ERRORS.exportInProgress);
    const latest = await findLatestExport(ctx.tx, userId);
    if (latest !== null && Date.parse(ctx.now) - Date.parse(latest.requestedAt) < minInterval.value * 3_600_000) {
      return fail({ ...IAM_ERRORS.rateLimited, details: { retryAt: new Date(Date.parse(latest.requestedAt) + minInterval.value * 3_600_000).toISOString() } });
    }
    const account = await findUserAccount(ctx.tx, userId);
    if (account === null) return fail(IAM_ERRORS.notFound);

    return ctx.asWriter('iam', async (w) => {
      const request = await insertExportRequest(w, { userId, practitionerId: account.practitionerId, dueHours: dueHours.value });
      await recordAudit(w, {
        action: 'create',
        objectType: 'data_export_request',
        objectId: request.requestId,
        correlationId: ctx.actor.correlationId,
        actorKind: ctx.actor.kind,
        actorUserId: userId,
        subjectUserId: userId,
        details: { due_at: request.dueAt },
      });
      const emitted = await ctx.emit(
        IamDataExportRequested,
        { request_id: formatTypedId('dex', request.requestId), user_id: formatTypedId('usr', userId), due_at: request.dueAt },
        { aggregateId: request.requestId, ...(account.practitionerId === null ? {} : { subjectPractitionerId: account.practitionerId }) },
      );
      if (!emitted.ok) return emitted;
      return ok({ requestId: request.requestId, dueAt: request.dueAt });
    });
  },
});

/** iam.StartDataExport: the workflow's first step moves `requested` → `preparing` and counts the attempt. */
export const StartDataExport = defineCommand({
  name: 'iam.StartDataExport',
  input: z.object({ requestId: z.uuid() }),
  output: z.object({ requestId: z.uuid(), started: z.boolean(), attempt: z.number().int().nonnegative(), practitionerId: z.uuid().nullable() }),
  consequential: false,
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    const request = await findExport(ctx.tx, input.requestId);
    if (request === null) return fail(IAM_ERRORS.notFound);
    return ctx.asWriter('iam', async (w) => {
      const started = await markExportPreparing(w, input.requestId);
      return ok({ requestId: input.requestId, started, attempt: request.attemptCount + (started ? 1 : 0), practitionerId: request.practitionerId });
    });
  },
});

/** iam.MarkDataExportReady (10 §5.1; the workflow's `FinaliseDataExport` step). */
export const MarkDataExportReady = defineCommand({
  name: 'iam.MarkDataExportReady',
  input: z.object({ requestId: z.uuid(), fileId: z.uuid(), fileSha256: z.string().regex(/^[0-9a-f]{64}$/) }),
  output: z.object({ requestId: z.uuid(), linkExpiresAt: z.string(), onTime: z.boolean() }),
  consequential: false,
  errors: [IAM_ERRORS.invalidState.code, IAM_ERRORS.notFound.code],
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    const linkDays = await readNumber(ctx, 'iam.data_export_link_days');
    if (!linkDays.ok) return linkDays;
    const existing = await findExport(ctx.tx, input.requestId);
    if (existing === null) return fail(IAM_ERRORS.notFound);
    return ctx.asWriter('iam', async (w) => {
      const request = await markExportReady(w, input.requestId, input.fileId, input.fileSha256, linkDays.value);
      if (request === null) return fail(IAM_ERRORS.invalidState);
      const onTime = Date.parse(request.readyAt ?? ctx.now) <= Date.parse(request.dueAt);
      await recordAudit(w, {
        action: 'edit',
        objectType: 'data_export_request',
        objectId: input.requestId,
        correlationId: ctx.actor.correlationId,
        actorKind: 'system',
        actorUserId: null,
        actorJob: ctx.actor.job ?? 'iam.data_export',
        subjectUserId: request.userId,
        // The honest metric: whether the 48-hour promise was kept for this request (I-10-16).
        details: { change: 'ready', on_time: onTime, due_at: request.dueAt },
      });
      const emitted = await ctx.emit(
        IamDataExportReady,
        {
          request_id: formatTypedId('dex', input.requestId),
          user_id: formatTypedId('usr', request.userId),
          link_expires_at: request.linkExpiresAt ?? request.dueAt,
        },
        { aggregateId: input.requestId, ...(request.practitionerId === null ? {} : { subjectPractitionerId: request.practitionerId }) },
      );
      if (!emitted.ok) return emitted;
      return ok({ requestId: input.requestId, linkExpiresAt: request.linkExpiresAt ?? request.dueAt, onTime });
    });
  },
});

/** iam.MarkDataExportFailed (10 §5.1): the person sees the honest state and a route to a person (E-53). */
export const MarkDataExportFailed = defineCommand({
  name: 'iam.MarkDataExportFailed',
  input: z.object({ requestId: z.uuid(), failureCode: z.string().min(1).max(100) }),
  output: z.object({ requestId: z.uuid(), failed: z.boolean() }),
  consequential: false,
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    const request = await findExport(ctx.tx, input.requestId);
    if (request === null) return fail(IAM_ERRORS.notFound);
    return ctx.asWriter('iam', async (w) => {
      const failed = await markExportFailed(w, input.requestId, input.failureCode);
      if (failed) {
        await recordAudit(w, {
          action: 'edit',
          objectType: 'data_export_request',
          objectId: input.requestId,
          correlationId: ctx.actor.correlationId,
          actorKind: 'system',
          actorUserId: null,
          actorJob: ctx.actor.job ?? 'iam.data_export',
          subjectUserId: request.userId,
          details: { change: 'failed', failure_code: input.failureCode },
        });
      }
      return ok({ requestId: input.requestId, failed });
    });
  },
});

/**
 * iam.DownloadDataExport (10 §3.12, §5.1; E-49). Needs a recent two-step check (`35` R-081): the archive is
 * everything we hold about a person, so a borrowed session must not be enough to take it.
 */
export const DownloadDataExport = defineCommand({
  name: 'iam.DownloadDataExport',
  input: z.object({ requestId: z.uuid() }),
  output: z.object({ requestId: z.uuid(), fileId: z.uuid(), fileSha256: z.string(), downloadCount: z.number().int().positive() }),
  consequential: false,
  errors: [IAM_ERRORS.reauthRequired.code, IAM_ERRORS.linkExpired.code, IAM_ERRORS.notFound.code],
  authorize: isSignedIn,
  handler: async (ctx, input) => {
    const stepUpSeconds = await readNumber(ctx, 'iam.step_up_max_age_seconds');
    if (!stepUpSeconds.ok) return stepUpSeconds;
    const session = await readStepUpAt(ctx.tx, ctx.actor.sessionId as string);
    const window = stepUpWindowSeconds(stepUpSeconds.value, null);
    if (session === null || session.aal !== 'aal2' || !isStepUpRecent(session.aal2ReachedAt, ctx.now, window)) {
      return fail(IAM_ERRORS.reauthRequired);
    }
    // RLS restricts the row to its owner, so a request found here belongs to the actor.
    const request = await findExport(ctx.tx, input.requestId);
    if (request === null) return fail(IAM_ERRORS.notFound);
    if (request.status !== 'ready' || request.fileId === null || request.fileSha256 === null) return fail(IAM_ERRORS.linkExpired);
    if (request.linkExpiresAt !== null && Date.parse(request.linkExpiresAt) <= Date.parse(ctx.now)) return fail(IAM_ERRORS.linkExpired);
    const fileId = request.fileId;
    const fileSha256 = request.fileSha256;

    return ctx.asWriter('iam', async (w) => {
      if (!(await countExportDownload(w, input.requestId))) return fail(IAM_ERRORS.linkExpired);
      await recordAudit(w, {
        action: 'view',
        objectType: 'data_export_request',
        objectId: input.requestId,
        correlationId: ctx.actor.correlationId,
        actorKind: ctx.actor.kind,
        actorUserId: ctx.actor.userId,
        subjectUserId: request.userId,
        details: { change: 'downloaded' },
      });
      return ok({ requestId: input.requestId, fileId, fileSha256, downloadCount: request.downloadCount + 1 });
    });
  },
});

/** iam.ExpireDataExportLinks (job `iam.expire_data_export_links`, 10 §7). File deletion is 26's policy. */
export const ExpireDataExportLinks = defineCommand({
  name: 'iam.ExpireDataExportLinks',
  input: z.object({ batchSize: z.number().int().min(1).max(500).default(100) }),
  output: z.object({ expired: z.number().int().nonnegative() }),
  consequential: false,
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) =>
    ctx.asWriter('iam', async (w) => ok({ expired: (await expireExportLinks(w, input.batchSize)).length })),
});
