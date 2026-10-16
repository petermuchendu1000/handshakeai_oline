/**
 * work.SubmitBrief and work.ResubmitBrief (15 §4.6, §4.6.1; W-01–W-04, W-06, E-12). One transaction: idempotency
 * key seen → the existing submission; the server draft's RFC 8785 hash must equal the hash the practitioner saw
 * (what was seen is what is kept); the PINNED plugin version validates against the PINNED Standard version (I14);
 * the submission and its erasable payload are stored, the draft deleted, the round's session closed with its time
 * (C1), item counters moved and events emitted. A queued offline submission whose brief went back to the queue is
 * accepted only when plausible, flagged `is_late_offline`.
 */
import { defineCommand, fail, instantSchema, ok, toUuid, type CommandContext, type DbTransaction } from '@pantheons/kernel';
import { z } from 'zod';
import { contentManifestSchema } from '../domain/brief-types/content';
import { pluginByKey } from '../domain/brief-types/registry';
import { WORK_ERRORS } from '../domain/errors';
import { answersSha256 } from '../domain/jcs';
import { lateOfflinePlausible } from '../domain/reservation';
import { WorkBriefResubmitted, WorkBriefSubmitted, WorkItemAuthored } from '../events';
import {
  briefsWhere,
  completeSlot,
  deleteDraft,
  draftAnswers,
  findBrief,
  findDraft,
  findItem,
  findSubmissionByIdempotencyKey,
  insertSubmission,
  submissionsOfBrief,
  updateBrief,
} from '../infra/briefs';
import { findConfig, refreshQueueCounts } from '../infra/catalogue';
import { readNumbers } from '../infra/parameters';
import type { BriefRow } from '../infra/rows';
import { latestSessionOf, openSessionOf } from '../infra/sessions';
import { standardVersion, paySubjectFor } from '../infra/upstream';
import { briefSessionContext, closeSession, failNotFound, failTransition, isPractitioner, practitionerIdOf, typed, workLogParams } from './_shared';

/** Attestation copy when the configuration names none (C16; template key and version, `ck_submissions__attestation_key`). */
export const DEFAULT_ATTESTATION_KEY = 'work.attestation.own_work@1';

const submitInput = z.object({
  briefId: z.uuid(),
  idempotencyKey: z.uuid(),
  answersSha256: z.string().regex(/^[0-9a-f]{64}$/),
  attested: z.boolean().default(false),
  tabId: z.uuid().nullable().default(null),
  clientSubmittedAt: instantSchema.nullable().default(null),
  isOfflineQueued: z.boolean().default(false),
});
const submitOutput = z.object({
  submissionId: z.uuid(),
  briefId: z.uuid(),
  revisionNo: z.number().int().positive(),
  replayed: z.boolean(),
  isLateOffline: z.boolean(),
  advice: z.array(z.string()),
});

async function submit(ctx: CommandContext, input: z.output<typeof submitInput>, kind: 'initial' | 'rework') {
  const pid = practitionerIdOf(ctx);
  const replay = await findSubmissionByIdempotencyKey(ctx.tx, input.idempotencyKey);
  if (replay) {
    if (replay.briefId !== input.briefId || replay.practitionerId !== pid) return failNotFound();
    return ok({ submissionId: replay.id, briefId: replay.briefId, revisionNo: replay.revisionNo, replayed: true, isLateOffline: false, advice: [] });
  }
  const visible = await findBrief(ctx.tx, input.briefId);
  if (!visible || visible.practitionerId !== pid) return failNotFound();
  const params = await workLogParams(ctx);
  if (!params.ok) return params;
  const p = await readNumbers(ctx, ['work.offline_submission_grace_minutes', 'work.offline_submission_max_age_hours']);
  if (!p.ok) return p;

  return ctx.asWriter('work', async (w) => {
    const brief = await findBrief(w, input.briefId, true);
    if (!brief) return failNotFound();
    const lateOffline = brief.status === 'returned';
    if (brief.status !== 'in_progress' && !(lateOffline && input.isOfflineQueued)) return fail({ ...WORK_ERRORS.briefNotOpen, details: { status: brief.status } });
    if (kind === 'initial' && brief.reworkRound > 0) return failTransition(brief.status, 'submitted');
    if (kind === 'rework' && brief.reworkRound === 0) return failTransition(brief.status, 'submitted');

    const draft = await findDraft(w, brief.id, true);
    if (!draft) return fail({ ...WORK_ERRORS.staleDraftHash, details: { reason: 'no_draft' } });
    if (!lateOffline && input.tabId !== null && draft.leaseTabId !== input.tabId) return fail(WORK_ERRORS.leaseLost);

    // Step 1: the server draft is exactly what the practitioner saw.
    const answers = Object.fromEntries((await draftAnswers(w, brief.id)).map((a) => [a.questionKey, a.value]));
    const serverHash = await answersSha256(answers);
    const hashMatches = serverHash === input.answersSha256;
    if (!hashMatches) return fail({ ...WORK_ERRORS.staleDraftHash, details: { server_answers_sha256: serverHash } });

    // §4.6.1 plausibility for a submission queued offline past the reservation.
    if (lateOffline) {
      const last = await latestSessionOf(w, 'brief', brief.id);
      const plausible =
        input.clientSubmittedAt !== null &&
        brief.returnedAt !== null &&
        lateOfflinePlausible(
          {
            clientSubmittedAt: input.clientSubmittedAt,
            receivedAt: ctx.now,
            lastActivityAt: brief.lastActivityAt,
            returnedAt: brief.returnedAt,
            lastHeartbeatAt: last?.lastHeartbeatAt ?? null,
            reservedUntilAtReturn: brief.reservedUntil,
            draftHashMatches: hashMatches,
          },
          p.value['work.offline_submission_grace_minutes'],
          p.value['work.offline_submission_max_age_hours'],
        );
      if (!plausible) return fail({ ...WORK_ERRORS.offlineSubmissionImplausible, details: { returned_at: brief.returnedAt, client_submitted_at: input.clientSubmittedAt } });
    }

    // Step 2: the pinned plugin and the pinned Standard (I14).
    const config = await findConfig(w, brief.briefConfigVersionId);
    const plugin = config ? pluginByKey(config.validatorKey) : null;
    if (!config || !plugin) return fail(WORK_ERRORS.rendererUnresolved);
    const parsedConfig = plugin.configSchema.safeParse(config.config);
    if (!parsedConfig.success) return fail(WORK_ERRORS.configInvalid);
    const item = await findItem(w, brief.itemId);
    const content = contentManifestSchema.safeParse(item?.contentManifest ?? null);
    if (!content.success) return fail({ ...WORK_ERRORS.submissionInvalid, details: { issues: [{ questionKey: null, code: 'WORK.CONTENT_UNAVAILABLE' }] as never } });
    const cited = plugin.citations(parsedConfig.data, answers);
    let clauseIds = new Set<string>();
    if (cited.clauseIds.length > 0) {
      // Clause citations are checked against the pinned version; unverifiable citations are not accepted blind.
      const standard = await standardVersion(ctx.query, w, { standardVersionId: brief.standardVersionId });
      if (!standard.ok) return fail({ ...WORK_ERRORS.standardUnresolved, details: { cause: standard.code } });
      clauseIds = new Set(standard.value.clauses.map((c) => toUuid(c.clauseId)));
    }
    const issues = plugin.validateSubmission(
      { config: parsedConfig.data, content: content.data, standard: { versionId: brief.standardVersionId, clauseIds }, attestationRequired: config.requiresAttestation, attested: input.attested },
      answers,
    );
    const blocking = issues.filter((i) => i.severity === 'blocking');
    if (blocking.length > 0) {
      return fail({ ...WORK_ERRORS.submissionInvalid, details: { issues: blocking.map((i) => ({ questionKey: i.questionKey, code: i.code, ...(i.details ?? {}) })) as never } });
    }
    const advice = [...new Set(issues.filter((i) => i.severity === 'advice').map((i) => i.code))];

    // Step 3: close the round's session (C1) before storing, so the submission carries the session total.
    let sessionId: string;
    if (lateOffline) {
      const last = await latestSessionOf(w, 'brief', brief.id);
      if (!last) return failNotFound();
      sessionId = last.id;
    } else {
      const open = await openSessionOf(w, 'brief', brief.id);
      const target = open ?? (await latestSessionOf(w, 'brief', brief.id));
      if (!target) return failNotFound();
      sessionId = target.id;
      if (open) {
        const closed = await closeSession(ctx, w, params.value, open.id, 'submitted', { present: true, tabId: input.tabId, extra: await briefSessionContext(w, brief) });
        if (!closed.ok) return closed;
      }
    }

    const attestationKey = input.attested ? ((parsedConfig.data.attestation_text_key as string | undefined) ?? DEFAULT_ATTESTATION_KEY) : null;
    const submissionId = await insertSubmission(w, {
      brief_id: brief.id,
      idempotency_key: input.idempotencyKey,
      answers,
      answers_sha256: serverHash,
      answers_schema_version: plugin.major,
      work_session_id: sessionId,
      clause_citation_ids: cited.clauseIds,
      anchor_count: cited.anchorCount,
      attestation_key: attestationKey,
      attested_at: attestationKey ? ctx.now : null,
      validation_advice: advice,
      client_submitted_at: input.clientSubmittedAt,
      is_offline_queued: input.isOfflineQueued,
      tab_id: input.tabId,
    });
    const revisions = await submissionsOfBrief(w, brief.id);
    const current = revisions.find((s) => s.id === submissionId);
    if (!current) return failNotFound();

    const moved = await updateBrief(w, brief.id, [brief.status], {
      status: 'submitted',
      current_submission_id: submissionId,
      first_submitted_at: brief.firstSubmittedAt ?? ctx.now,
      is_late_offline: lateOffline,
      last_activity_at: ctx.now,
    });
    if (!moved) return failTransition(brief.status, 'submitted');
    await deleteDraft(w, brief.id);

    // Step 4: item counters; `authored` when every required authoring is in (a late one may be surplus, I17).
    const isFirstRevision = current.revisionNo === 1;
    const itemAfter = isFirstRevision ? await completeSlot(w, brief.itemId, !lateOffline) : await findItem(w, brief.itemId);

    const base = {
      brief_id: typed.brief(brief.id),
      submission_id: typed.submission(submissionId),
      revision_no: current.revisionNo,
      item_id: typed.item(brief.itemId),
      engagement_id: brief.engagementId,
      brief_type_code: config.briefTypeCode,
      purpose: brief.purpose,
      // The 17 pay subject the unit prices under; null for measurement purposes that carry no pay (AP11).
      pay_subject: paySubjectFor(brief.purpose, config.briefTypeCode),
      ...(brief.qualificationAttemptId ? { qualification_attempt_id: brief.qualificationAttemptId } : {}),
      ...(brief.calibrationRoundId ? { calibration_round_id: brief.calibrationRoundId } : {}),
      standard_version_id: brief.standardVersionId,
      submitted_at: current.submittedAt,
      client_submitted_at: input.clientSubmittedAt,
      is_offline_queued: input.isOfflineQueued,
      is_late_offline: lateOffline,
    };
    const meta = { aggregateId: brief.id, tenantId: brief.labOrgId, subjectPractitionerId: pid };
    const emitted =
      kind === 'initial'
        ? await ctx.emit(WorkBriefSubmitted, base, meta)
        : await ctx.emit(
            WorkBriefResubmitted,
            { ...base, rework_round: brief.reworkRound, supersedes_submission_id: current.supersedesSubmissionId ? typed.submission(current.supersedesSubmissionId) : null, rework_review_id: current.reworkReviewId },
            meta,
          );
    if (!emitted.ok) return emitted;

    if (isFirstRevision && itemAfter && itemAfter.status === 'authored' && itemAfter.authoringsSubmitted === itemAfter.authoringsRequired) {
      const authored = await authoredEvent(ctx, w, brief);
      if (!authored.ok) return authored;
    }
    if (brief.engagementId) await refreshQueueCounts(w, brief.engagementId, ctx.now);
    return ok({ submissionId, briefId: brief.id, revisionNo: current.revisionNo, replayed: false, isLateOffline: lateOffline, advice });
  });
}

async function authoredEvent(ctx: CommandContext, w: DbTransaction, brief: BriefRow) {
  const briefs = await briefsWhere(w, { itemId: brief.itemId, statuses: ['submitted', 'in_review', 'rework_requested', 'accepted'] });
  const submissionIds = briefs.flatMap((b) => (b.currentSubmissionId ? [typed.submission(b.currentSubmissionId)] : []));
  return ctx.emit(WorkItemAuthored, { item_id: typed.item(brief.itemId), engagement_id: brief.engagementId, submission_ids: submissionIds }, { aggregateId: brief.itemId, tenantId: brief.labOrgId });
}

const errors = [
  WORK_ERRORS.submissionInvalid.code,
  WORK_ERRORS.staleDraftHash.code,
  WORK_ERRORS.attestationRequired.code,
  WORK_ERRORS.offlineSubmissionImplausible.code,
  WORK_ERRORS.leaseLost.code,
  WORK_ERRORS.briefNotOpen.code,
];

export const SubmitBrief = defineCommand({
  name: 'work.SubmitBrief',
  input: submitInput,
  output: submitOutput,
  consequential: false,
  /**
   * Its own natural key: `uq_submissions__idem (idempotency_key)` plus the `findSubmissionByIdempotencyKey`
   * replay above. Stronger than a platform claim here, and load-bearing in the CONTRACT: `submitOutput`
   * carries a `replayed` boolean whose whole job is to tell the workspace this submission already
   * existed. A kernel claim replays the FIRST call's stored response (26 §3.3), in which `replayed` is
   * false, so the flag could never be true again and the output would be lying. The unique index also has
   * no 24-hour TTL, so it still refuses a duplicate after the platform key has been purged.
   */
  idempotency: 'handler',
  errors,
  authorize: isPractitioner,
  handler: (ctx, input) => submit(ctx, input, 'initial'),
});

export const ResubmitBrief = defineCommand({
  name: 'work.ResubmitBrief',
  input: submitInput,
  output: submitOutput,
  consequential: false,
  /**
   * Its own natural key: `uq_submissions__idem (idempotency_key)` plus the `findSubmissionByIdempotencyKey`
   * replay above. Stronger than a platform claim here, and load-bearing in the CONTRACT: `submitOutput`
   * carries a `replayed` boolean whose whole job is to tell the workspace this submission already
   * existed. A kernel claim replays the FIRST call's stored response (26 §3.3), in which `replayed` is
   * false, so the flag could never be true again and the output would be lying. The unique index also has
   * no 24-hour TTL, so it still refuses a duplicate after the platform key has been purged.
   */
  idempotency: 'handler',
  errors,
  authorize: isPractitioner,
  handler: (ctx, input) => submit(ctx, input, 'rework'),
});
