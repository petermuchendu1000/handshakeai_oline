/**
 * System commands behind 19's event handlers (19 §5.4) where the effect is more than one existing command: each is
 * idempotent on its inputs, so a redelivered event is a no-op or repeats the same result. Handlers in
 * `subscribers.ts` only parse the envelope and call these (or the item commands directly).
 * [decided in build: 19 §5.4 names the handlers and effects; these are their commands.]
 */
import { defineCommand, ok, type CommandContext, type Result } from '@pantheons/kernel';
import { z } from 'zod';
import { RECORD_ERRORS } from '../domain/errors';
import { LEVEL_CODES, isLevelCode } from '../domain/levels';
import { findEntry, findEntryBySource, listCurrentEntries, removeHiddenCredential } from '../infra/entries';
import { holderUserId } from '../infra/issue-code';
import { listApplications, setUnderReviewNote, updateApplication } from '../infra/levels';
import { listRequests } from '../infra/letters';
import { upsertHandle } from '../infra/sharing';
import { PayGetPublicPaySheet } from '../infra/upstream';
import { ApplyLevelChangeFromAppeal } from './apply-level-change-from-appeal';
import { AssignPromotionDecider } from './assign-promotion-decider';
import { CreateRecordEntry } from './create-record-entry';
import { EvaluateLevelCriteria } from './evaluate-level-criteria';
import { ReassignLetterSigner } from './reassign-letter-signer';
import { ReassignPromotionDecider } from './reassign-promotion-decider';
import { RefreshEntryFacts } from './refresh-entry-facts';
import { RestoreRecordEntry } from './restore-record-entry';
import { each } from './run-record-sweeps';
import { runSupersede } from './supersede-record-entry';
import { fail, isAnySystem } from './_support';

const HANDLE = z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/);

/** `profile.handle.claimed` → create (disabled) or rename `public_handles`, old handle kept for redirects (19 §3.4). */
export const SyncPublicHandle = defineCommand({
  name: 'record.SyncPublicHandle',
  input: z.object({ practitionerId: z.uuid(), handle: HANDLE }),
  output: z.object({ outcome: z.enum(['created', 'renamed', 'unchanged']) }),
  consequential: false,
  authorize: isAnySystem,
  handler: async (ctx, input) => ctx.asWriter('record', async (w) => ok({ outcome: await upsertHandle(w, input.practitionerId, input.handle) })),
});

/** `quality.challenge.submitted` → "Under review: may change" on the practitioner's progress (19 §4.5 item 1). */
export const NoteChallengeOpened = defineCommand({
  name: 'record.NoteChallengeOpened',
  input: z.object({ practitionerId: z.uuid() }),
  output: z.object({ noted: z.boolean() }),
  consequential: false,
  authorize: isAnySystem,
  handler: async (ctx, input) =>
    ctx.asWriter('record', async (w) => {
      await setUnderReviewNote(w, input.practitionerId, 'challenge_open');
      return ok({ noted: true });
    }),
});

/**
 * `quality.review.approved`, `quality.challenge.decided`: re-derive the practitioner's engagement entries from 16's
 * facts. Final entries whose facts changed are superseded (`challenge_outcome`, a new code); in-progress entries are
 * refreshed; the challenge note is cleared; criteria are re-evaluated (19 §4.5, §4.7).
 */
export const RefreshPractitionerRecord = defineCommand({
  name: 'record.RefreshPractitionerRecord',
  input: z.object({
    practitionerId: z.uuid(),
    reason: z.enum(['review_approved', 'challenge_decided']),
    /** The challenge decision's DR (envelope `decision_record_id`), cited by the supersession. */
    decisionRecordId: z.uuid().nullable().default(null),
  }),
  output: z.object({ refreshed: z.number().int(), superseded: z.number().int(), evaluated: z.number().int() }),
  consequential: false,
  errors: ['RECORD.UPSTREAM_UNAVAILABLE'],
  authorize: isAnySystem,
  handler: async (ctx, input) => {
    const entries = (await listCurrentEntries(ctx.tx, input.practitionerId)).filter((e) => e.entry_type === 'engagement');
    let refreshed = 0;
    let superseded = 0;
    for (const e of entries) {
      if (e.status === 'in_progress') {
        const r = await RefreshEntryFacts.handler(ctx, { entryId: e.id });
        if (!r.ok) return r;
        if (r.value.refreshed) refreshed += 1;
      } else if (e.status === 'final' && input.reason === 'challenge_decided') {
        const r = await runSupersede(ctx, { lineageId: e.lineage_id, reason: 'challenge_outcome', ...(input.decisionRecordId ? { authorisedByDrId: input.decisionRecordId } : {}) });
        if (r.ok) superseded += 1;
        else if (r.error.code !== RECORD_ERRORS.noChange.code) return r;
      }
    }
    if (input.reason === 'challenge_decided') await ctx.asWriter('record', (w) => setUnderReviewNote(w, input.practitionerId, null, 'challenge_open'));
    const evaluated = await EvaluateLevelCriteria.handler(ctx, { practitionerId: input.practitionerId, batchSize: 50 });
    return ok({ refreshed, superseded, evaluated: evaluated.ok ? evaluated.value.evaluated : 0 });
  },
});

/**
 * `quality.calibration_round.completed` with `purpose = referee_calibration` (19 §3.5, 35 R-058): stores the round on
 * the practitioner's open `calibration_pending` application; `calibrated` moves it on to a decider (under_review),
 * otherwise it stays for a retake (StartAnotherCalibrationRound).
 */
export const RecordCalibrationOutcome = defineCommand({
  name: 'record.RecordCalibrationOutcome',
  input: z.object({ practitionerId: z.uuid(), roundId: z.uuid(), calibrated: z.boolean() }),
  output: z.object({ applicationId: z.uuid().nullable(), status: z.enum(['no_application', 'retake_available', 'under_review', 'already_recorded']) }),
  consequential: false,
  errors: ['RECORD.NO_ELIGIBLE_DECIDER', 'RECORD.SLA_CLOCK_UNAVAILABLE'],
  authorize: isAnySystem,
  handler: async (ctx, input) => {
    const open = (await listApplications(ctx.tx, { practitionerId: input.practitionerId, open: true })).filter((a) => a.status === 'calibration_pending');
    const app = open[0];
    if (!app) return ok({ applicationId: null, status: 'no_application' as const });
    if (app.calibration_round_id === input.roundId && !input.calibrated) return ok({ applicationId: app.id, status: 'already_recorded' as const });
    await ctx.asWriter('record', (w) => updateApplication(w, app.id, ['calibration_pending'], { calibrationRoundId: input.roundId }));
    if (!input.calibrated) return ok({ applicationId: app.id, status: 'retake_available' as const });
    const assigned = await AssignPromotionDecider.handler(ctx, { applicationId: app.id });
    if (!assigned.ok) return assigned;
    return ok({ applicationId: app.id, status: 'under_review' as const });
  },
});

/** `profile.credential.withdrawn` → drop the ID from every `hidden_credential_ids` (19 §5.4). */
export const RemoveWithdrawnCredential = defineCommand({
  name: 'record.RemoveWithdrawnCredential',
  input: z.object({ credentialId: z.uuid() }),
  output: z.object({ settingsUpdated: z.number().int() }),
  consequential: false,
  authorize: isAnySystem,
  handler: async (ctx, input) => ctx.asWriter('record', async (w) => ok({ settingsUpdated: await removeHiddenCredential(w, input.credentialId) })),
});

/**
 * `standing.restriction.imposed` with scope `referee` or `account`: a restricted signer or decider is replaced on
 * every open letter request and promotion application (19 §5.4 `onRestriction`); each reassignment runs alone.
 */
export const RecheckAssignmentsAfterRestriction = defineCommand({
  name: 'record.RecheckAssignmentsAfterRestriction',
  input: z.object({ practitionerId: z.uuid() }),
  output: z.object({ lettersReassigned: z.number().int(), applicationsReassigned: z.number().int(), failed: z.number().int() }),
  consequential: false,
  authorize: isAnySystem,
  handler: async (ctx, input) => {
    const userId = await holderUserId(ctx, input.practitionerId);
    if (!userId) return ok({ lettersReassigned: 0, applicationsReassigned: 0, failed: 0 });
    const requests = await listRequests(ctx.tx, { signerUserId: userId, statuses: ['with_signer', 'drafting'] });
    const apps = (await listApplications(ctx.tx, { deciderUserId: userId, open: true })).filter((a) => a.status === 'under_review');
    const letters = await each(ctx, requests, (r) => ReassignLetterSigner.handler(ctx, { requestId: r.id }));
    const decisions = await each(ctx, apps, (a) => ReassignPromotionDecider.handler(ctx, { applicationId: a.id }));
    return ok({ lettersReassigned: letters.processed, applicationsReassigned: decisions.processed, failed: letters.failed + decisions.failed });
  },
});

const remedyInput = z.object({
  remedyId: z.uuid(),
  appealDecisionDrId: z.uuid(),
  practitionerId: z.uuid(),
  effectType: z.string(),
  targetType: z.string().nullable(),
  targetId: z.uuid().nullable(),
  params: z.record(z.string(), z.unknown()).nullable(),
});

function stringParam(params: Record<string, unknown> | null, ...keys: string[]): string | null {
  for (const k of keys) {
    const v = params?.[k];
    if (typeof v === 'string' && v.length > 0) return v;
  }
  return null;
}

async function applyRemedy(ctx: CommandContext, r: z.output<typeof remedyInput>): Promise<Result<{ applied: string }>> {
  switch (r.effectType) {
    case 'restore_level':
    case 'level_change': {
      const fieldId = stringParam(r.params, 'field_id', 'fieldId');
      const levelCode = stringParam(r.params, 'level_code', 'levelCode', 'to_level');
      if (!fieldId || !levelCode || !isLevelCode(levelCode)) return fail({ ...RECORD_ERRORS.remedyParamsMismatch, details: { remedy_id: r.remedyId } });
      const done = await ApplyLevelChangeFromAppeal.handler(ctx, {
        remedyId: r.remedyId,
        appealDecisionDrId: r.appealDecisionDrId,
        practitionerId: r.practitionerId,
        fieldId,
        levelCode: levelCode as (typeof LEVEL_CODES)[number],
        effectType: r.effectType,
      });
      return done.ok ? ok({ applied: done.value.alreadyApplied ? 'already_applied' : 'level_changed' }) : done;
    }
    case 'restore_record_entry': {
      if (!r.targetId) return fail({ ...RECORD_ERRORS.remedyParamsMismatch, details: { remedy_id: r.remedyId } });
      const entry = await findEntry(ctx.tx, r.targetId);
      const lineageId = entry?.lineage_id ?? r.targetId;
      const done = await RestoreRecordEntry.handler(ctx, { remedyId: r.remedyId, appealDecisionDrId: r.appealDecisionDrId, practitionerId: r.practitionerId, targetLineageId: lineageId });
      if (!done.ok && done.error.code === RECORD_ERRORS.noChange.code) return ok({ applied: 'no_change' });
      return done.ok ? ok({ applied: 'entry_restored' }) : done;
    }
    case 'remove_review_from_record': {
      // The remedy names a review; every final engagement entry of the practitioner is re-derived without it, and
      // only entries whose facts change are superseded (19 §4.5 item 2).
      const reviewId = r.targetId ?? stringParam(r.params, 'review_id', 'excluded_review_id');
      const entries = (await listCurrentEntries(ctx.tx, r.practitionerId)).filter((e) => e.entry_type === 'engagement' && e.status === 'final');
      let changed = 0;
      for (const e of entries) {
        const done = await RestoreRecordEntry.handler(ctx, {
          remedyId: r.remedyId,
          appealDecisionDrId: r.appealDecisionDrId,
          practitionerId: r.practitionerId,
          targetLineageId: e.lineage_id,
          ...(reviewId ? { excludeReviewIds: [reviewId] } : {}),
        });
        if (done.ok) changed += 1;
        else if (done.error.code !== RECORD_ERRORS.noChange.code) return done;
      }
      return ok({ applied: changed > 0 ? 'entries_restored' : 'no_change' });
    }
    default:
      return ok({ applied: 'not_for_record' });
  }
}

/**
 * `standing.appeal.decided` and `standing.remedy.retry_requested` → the remedies addressed to 19 (19 §4.5, §5.4).
 * Idempotent on `remedy_id`: an applied level change or restored entry is not applied twice.
 */
export const ApplyAppealRemedies = defineCommand({
  name: 'record.ApplyAppealRemedies',
  input: z.object({ remedies: z.array(remedyInput).max(50) }),
  output: z.object({ results: z.array(z.object({ remedyId: z.uuid(), applied: z.string() })) }),
  consequential: false,
  commitments: ['C4', 'C11', 'C18'],
  errors: ['RECORD.AUTHORISING_DR_INVALID', 'RECORD.REMEDY_PARAMS_MISMATCH', 'RECORD.LEVEL_DOWNWARD_REQUIRES_APPEAL_EFFECT'],
  authorize: isAnySystem,
  handler: async (ctx, input) => {
    const results: { remedyId: string; applied: string }[] = [];
    for (const r of input.remedies) {
      const done = await applyRemedy(ctx, r);
      if (!done.ok) return done;
      results.push({ remedyId: r.remedyId, applied: done.value.applied });
    }
    return ok({ results });
  },
});

/**
 * `pay.rate_method.published` → every level with published criteria must have a step on the new sheet (C18 "levels
 * with pay"); a missing step is recorded for A-12 (19 §5.4 "alert on missing step"; 22 has no alert type yet).
 */
export const CheckLevelRateCards = defineCommand({
  name: 'record.CheckLevelRateCards',
  input: z.object({ rateMethodVersionId: z.uuid() }),
  output: z.object({ missingLevels: z.array(z.string()) }),
  consequential: false,
  errors: ['RECORD.UPSTREAM_UNAVAILABLE'],
  authorize: isAnySystem,
  handler: async (ctx, input) => {
    const sheet = await ctx.query(PayGetPublicPaySheet, ctx.tx, {});
    if (!sheet.ok) return fail({ ...RECORD_ERRORS.upstreamUnavailable, details: { cause: sheet.error.code } });
    // 17 answers its published cards under `method`, each carrying the `level` it prices (and `method` is null
    // until a rate method is published). The local descriptor's `steps` array did not exist on the answer, so
    // this filter threw on `undefined.some` for every run of the coverage check.
    const cards = sheet.value.method?.cards ?? [];
    const missing = LEVEL_CODES.filter((code) => !cards.some((c) => c.level === code));
    if (missing.length > 0) {
      await ctx.recordAudit({ action: 'view', objectType: 'level_rate_card_check', objectId: input.rateMethodVersionId, details: { missing_levels: missing.join(',') } });
    }
    return ok({ missingLevels: [...missing] });
  },
});

/**
 * `vetting.qualification_result.issued` (`qualified`): with `supersedes_result_id` the earlier result's lineage is
 * superseded (`challenge_outcome`, the envelope DR cited); otherwise a final qualification entry is created.
 */
export const ApplyQualificationResult = defineCommand({
  name: 'record.ApplyQualificationResult',
  input: z.object({
    resultId: z.uuid(),
    practitionerId: z.uuid(),
    supersedesResultId: z.uuid().nullable().default(null),
    decisionRecordId: z.uuid().nullable().default(null),
  }),
  output: z.object({ entryId: z.uuid().nullable(), action: z.enum(['created', 'superseded', 'unchanged', 'not_qualified']) }),
  consequential: false,
  errors: ['RECORD.UPSTREAM_UNAVAILABLE'],
  authorize: isAnySystem,
  handler: async (ctx, input) => {
    if (input.supersedesResultId) {
      const earlier = await findEntryBySource(ctx.tx, 'qualification_result', input.supersedesResultId);
      if (earlier) {
        const r = await runSupersede(ctx, {
          lineageId: earlier.lineage_id,
          reason: 'challenge_outcome',
          qualificationResultId: input.resultId,
          ...(input.decisionRecordId ? { authorisedByDrId: input.decisionRecordId } : {}),
        });
        if (r.ok) return ok({ entryId: r.value.entryId, action: 'superseded' as const });
        if (r.error.code === RECORD_ERRORS.noChange.code) return ok({ entryId: null, action: 'unchanged' as const });
        return r;
      }
    }
    const created = await CreateRecordEntry.handler(ctx, { sourceType: 'qualification_result', sourceId: input.resultId, practitionerId: input.practitionerId });
    if (!created.ok) return created;
    return ok({ entryId: created.value.entryId, action: created.value.status === 'not_qualified' ? ('not_qualified' as const) : created.value.created ? ('created' as const) : ('unchanged' as const) });
  },
});
