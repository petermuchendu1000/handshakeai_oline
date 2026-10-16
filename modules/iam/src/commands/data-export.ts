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
  finaliseExportFile,
  findExport,
  findLatestExport,
  findOpenExport,
  findStartableExports,
  findUserAccount,
  markExportFailed,
  markExportPreparing,
  markExportReady,
  insertExportRequest,
  registerExportFile,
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

/**
 * iam.StartDataExport: the workflow's first step, `requested` or `failed` → `preparing`, counting the attempt.
 *
 * With no `requestId` it **claims** the next startable request instead — the one closest to its 48-hour
 * promise, still under `iam.data_export_max_attempts`. That is how the sweep runs the workflow without a queue
 * to carry `iam.data_export.requested`: the claim and the status change are one statement, so two runs of the
 * sweep cannot both pick up the same request.
 *
 * `excludeRequestIds` is how the sweep says "not these again, I have already tried them this run". A retry
 * belongs to the **next** sweep (see `flows/data-export.ts`), so that one transient storage or exporter
 * failure cannot spend all `iam.data_export_max_attempts` within seconds and break the E-49 48-hour promise.
 */
export const StartDataExport = defineCommand({
  name: 'iam.StartDataExport',
  input: z.object({ requestId: z.uuid().optional(), excludeRequestIds: z.array(z.uuid()).max(50).default([]) }),
  output: z.object({
    requestId: z.uuid().nullable(),
    started: z.boolean(),
    attempt: z.number().int().nonnegative(),
    practitionerId: z.uuid().nullable(),
    userId: z.uuid().nullable(),
    requestedAt: z.string().nullable(),
    dueAt: z.string().nullable(),
  }),
  consequential: false,
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    const maxAttempts = await readNumber(ctx, 'iam.data_export_max_attempts');
    if (!maxAttempts.ok) return maxAttempts;
    const nothing = { requestId: null, started: false, attempt: 0, practitionerId: null, userId: null, requestedAt: null, dueAt: null };

    const candidates =
      input.requestId === undefined
        ? await findStartableExports(ctx.tx, maxAttempts.value, 1, input.excludeRequestIds)
        : [await findExport(ctx.tx, input.requestId)].filter((r): r is NonNullable<typeof r> => r !== null);
    const request = candidates[0];
    if (request === undefined) return input.requestId === undefined ? ok(nothing) : fail(IAM_ERRORS.notFound);

    return ctx.asWriter('iam', async (w) => {
      const started = await markExportPreparing(w, request.requestId);
      if (!started && input.requestId === undefined) return ok(nothing);
      return ok({
        requestId: request.requestId,
        started,
        attempt: request.attemptCount + (started ? 1 : 0),
        practitionerId: request.practitionerId,
        userId: request.userId,
        requestedAt: request.requestedAt,
        dueAt: request.dueAt,
      });
    });
  },
});

/**
 * iam.RegisterDataExportFile: the workflow's step between "the archive bytes exist" and "the person may have
 * them". 26 owns file rows and paths, so the registration is a kernel call in IAM's own transaction (26 §4.3),
 * and the object path is built there rather than here (00 §4).
 *
 * A request with no practitioner record cannot be registered: the `data-exports` bucket holds
 * practitioner-scoped objects only (ADR-0007), so there is no path to put the archive on. The workflow reports
 * that as a stated failure code rather than inventing a scope the bucket catalogue does not have.
 */
export const RegisterDataExportFile = defineCommand({
  name: 'iam.RegisterDataExportFile',
  input: z.object({ requestId: z.uuid(), sizeBytes: z.number().int().positive(), maxSizeBytes: z.number().int().positive() }),
  output: z.object({ fileId: z.uuid(), bucket: z.string(), objectPath: z.string(), uploadExpiresAt: z.string() }),
  consequential: false,
  errors: [IAM_ERRORS.notFound.code, IAM_ERRORS.invalidState.code],
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    const request = await findExport(ctx.tx, input.requestId);
    if (request === null) return fail(IAM_ERRORS.notFound);
    if (request.status !== 'preparing') return fail(IAM_ERRORS.invalidState);
    const practitionerId = request.practitionerId;
    if (practitionerId === null) return fail({ ...IAM_ERRORS.notFound, details: { reason: 'no_practitioner_record' } });
    return ctx.asWriter('iam', async (w) =>
      ok(await registerExportFile(w, { requestId: input.requestId, practitionerId, sizeBytes: input.sizeBytes, maxSizeBytes: input.maxSizeBytes, userId: request.userId })),
    );
  },
});

/** iam.MarkDataExportReady (10 §5.1; the workflow's `FinaliseDataExport` step). */
export const MarkDataExportReady = defineCommand({
  name: 'iam.MarkDataExportReady',
  input: z.object({
    requestId: z.uuid(),
    fileId: z.uuid(),
    fileSha256: z.string().regex(/^[0-9a-f]{64}$/),
    /** Given by the workflow: the file is finalised in this transaction, so `ready` means the bytes are there. */
    fileSizeBytes: z.number().int().positive().nullable().default(null),
  }),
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
      // `ready` promises a complete file: finalising it here means the size and checksum 26 holds are the ones
      // this command recorded, in one transaction, and a rollback leaves the upload pending rather than ready.
      if (input.fileSizeBytes !== null) await finaliseExportFile(w, input.fileId, input.fileSizeBytes, input.fileSha256);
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
