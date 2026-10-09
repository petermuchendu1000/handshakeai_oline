/**
 * Screening conversation commands (v1; 12 §5.1, §3.6, §4.10; E-13, A-03; C1, C8, C15). Behind the flag
 * `vetting.screening_conversations`. The written format is always available; AI-assisted only with
 * `vetting.ai_screening` (D-76); live person through Cal.com bookings (webhook → ScheduleScreeningConversation).
 * Provider calls (LiveKit tokens, sealing and moving recordings) happen in flows/screening.ts around these
 * commands, never inside them.
 */
import { defineCommand, ok, type CommandContext } from '@pantheons/kernel';
import { VettingScreeningConversationBooked, VettingScreeningConversationCompleted } from '@pantheons/contracts/vetting';
import { z } from 'zod';
import { addDays, utcDate } from '../domain/dates';
import { canTransitionScreening, FLAG_REASONS, formatAvailable, initialStatus, SCREENING_FORMATS, type ScreeningStatus } from '../domain/screening';
import { getAttempt } from '../infra/attempts-repo';
import { finaliseUpload, registerUpload } from '../infra/kernel';
import { getScreening, insertScreening, recordingFileId, updateScreening } from '../infra/other-repos';
import { flagOn, readNumber } from '../infra/parameters';
import { getVersion } from '../infra/qualifications-repo';
import { errorsOf, isPractitioner, isStaffWith, staffCan, vfail } from './support';

const QUESTION_SET_VERSION = 1;

async function screeningEnabled(ctx: CommandContext): Promise<boolean> {
  return flagOn(ctx.flags, 'vetting.screening_conversations');
}

async function ownConversationAttempt(ctx: CommandContext, attemptId: string) {
  const attempt = await getAttempt(ctx.tx, attemptId, true);
  if (!attempt) return null;
  if (ctx.actor.kind === 'practitioner' && attempt.practitionerId !== ctx.actor.practitionerId) return null;
  const version = await getVersion(ctx.tx, attempt.qualificationVersionId);
  return version?.format === 'conversation' ? { attempt, version } : null;
}

export const ChooseScreeningFormat = defineCommand({
  name: 'vetting.ChooseScreeningFormat',
  input: z.object({ attemptId: z.uuid(), format: z.enum(SCREENING_FORMATS), accommodationRequested: z.boolean().default(false), schedulingConfigured: z.boolean().default(false) }),
  output: z.object({ conversationId: z.uuid().nullable(), status: z.string(), needsBooking: z.boolean() }),
  consequential: false,
  errors: errorsOf('formatUnavailable', 'invalidState', 'notFound'),
  authorize: isPractitioner,
  handler: async (ctx, input) => {
    if (!(await screeningEnabled(ctx))) return vfail('formatUnavailable', { reason: 'flag_off' });
    const own = await ownConversationAttempt(ctx, input.attemptId);
    if (!own) return vfail('notFound');
    if (own.attempt.status !== 'in_progress') return vfail('invalidState', { status: own.attempt.status });
    if (!formatAvailable(input.format, { aiScreening: await flagOn(ctx.flags, 'vetting.ai_screening'), schedulingConfigured: input.schedulingConfigured })) return vfail('formatUnavailable');
    const existing = await getScreening(ctx.tx, { attemptId: own.attempt.id }, true);
    const start = initialStatus(input.format);
    return ctx.asWriter('vetting', async (w) => {
      if (existing) {
        // Switching format (accommodation or choice) carries no penalty: booked/ready conversations restart.
        if (existing.status !== 'booked' && existing.status !== 'ready' && existing.status !== 'cancelled' && existing.status !== 'flagged') return vfail('invalidState', { status: existing.status });
        await updateScreening(w, existing.id, { format: input.format, status: (start ?? 'cancelled') as ScreeningStatus, accommodationRequested: input.accommodationRequested || existing.accommodationRequested, scheduledAt: null, bookingRef: null, currentQuestionNo: existing.currentQuestionNo });
        return ok({ conversationId: existing.id, status: start ?? 'awaiting_booking', needsBooking: start === null });
      }
      if (start === null) return ok({ conversationId: null, status: 'awaiting_booking', needsBooking: true });
      const id = await insertScreening(w, { attemptId: own.attempt.id, format: input.format, status: start, questionSetVersion: QUESTION_SET_VERSION, accommodationRequested: input.accommodationRequested });
      return ok({ conversationId: id, status: start, needsBooking: false });
    });
  },
});

export const ScheduleScreeningConversation = defineCommand({
  name: 'vetting.ScheduleScreeningConversation',
  input: z.object({ attemptId: z.uuid(), bookingRef: z.string().min(1).max(200), scheduledAt: z.string(), interviewerStaffId: z.uuid().nullable().default(null), kind: z.enum(['created', 'rescheduled', 'cancelled']).default('created') }),
  output: z.object({ conversationId: z.uuid().nullable(), status: z.string() }),
  consequential: false,
  errors: errorsOf('bookingUnknown', 'invalidState'),
  authorize: (actor) => actor.kind === 'system',
  handler: async (ctx, input) => {
    const attempt = await getAttempt(ctx.tx, input.attemptId, true);
    if (!attempt) return vfail('bookingUnknown');
    const existing = (await getScreening(ctx.tx, { bookingRef: input.bookingRef }, true)) ?? (await getScreening(ctx.tx, { attemptId: attempt.id }, true));
    return ctx.asWriter('vetting', async (w) => {
      if (input.kind === 'cancelled') {
        if (!existing) return vfail('bookingUnknown');
        if (canTransitionScreening(existing.status, 'cancelled')) await updateScreening(w, existing.id, { status: 'cancelled' });
        return ok({ conversationId: existing.id, status: 'cancelled' });
      }
      if (attempt.status !== 'in_progress') return vfail('invalidState', { status: attempt.status });
      let id = existing?.id ?? null;
      if (existing) await updateScreening(w, existing.id, { format: 'live_person', status: 'booked', bookingRef: input.bookingRef, scheduledAt: input.scheduledAt as never, interviewerStaffId: input.interviewerStaffId });
      else id = await insertScreening(w, { attemptId: attempt.id, format: 'live_person', status: 'booked', questionSetVersion: QUESTION_SET_VERSION, accommodationRequested: false, scheduledAt: input.scheduledAt as never, bookingRef: input.bookingRef, interviewerStaffId: input.interviewerStaffId });
      const emitted = await ctx.emit(VettingScreeningConversationBooked, { conversation_id: id as string, attempt_id: attempt.id, scheduled_at: new Date(input.scheduledAt).toISOString() }, { aggregateId: id as string, subjectPractitionerId: attempt.practitionerId });
      if (!emitted.ok) return emitted;
      return ok({ conversationId: id, status: 'booked' });
    });
  },
});

/** Moves a conversation through its room states (start, interrupt, resume, question progress). */
export const StartScreeningConversation = defineCommand({
  name: 'vetting.StartScreeningConversation',
  input: z.object({ conversationId: z.uuid(), event: z.enum(['start', 'interrupted', 'resumed', 'next_question']).default('start'), roomRef: z.string().max(200).nullable().default(null), lockVersion: z.number().int().optional() }),
  output: z.object({ conversationId: z.uuid(), status: z.string(), currentQuestionNo: z.number().int() }),
  consequential: false,
  errors: errorsOf('invalidState', 'notFound', 'formatUnavailable'),
  authorize: (actor) => isPractitioner(actor) || isStaffWith(actor, ['vetting_reviewer']) || actor.kind === 'system',
  handler: async (ctx, input) => {
    if (!(await screeningEnabled(ctx))) return vfail('formatUnavailable', { reason: 'flag_off' });
    const conv = await getScreening(ctx.tx, { id: input.conversationId }, true);
    if (!conv) return vfail('notFound');
    const attempt = await getAttempt(ctx.tx, conv.attemptId);
    if (!attempt || (ctx.actor.kind === 'practitioner' && attempt.practitionerId !== ctx.actor.practitionerId)) return vfail('notFound');
    if (ctx.actor.kind === 'staff' && conv.interviewerStaffId !== ctx.actor.userId) return vfail('notFound');
    let to: ScreeningStatus = conv.status;
    let question = conv.currentQuestionNo;
    if (input.event === 'start') to = conv.status === 'booked' ? 'ready' : 'in_progress';
    if (input.event === 'start' && conv.status === 'booked') to = 'in_progress';
    if (input.event === 'interrupted') to = 'interrupted';
    if (input.event === 'resumed') to = 'in_progress';
    if (input.event === 'next_question') question += 1;
    const path: ScreeningStatus[] = conv.status === 'booked' && to === 'in_progress' ? ['ready', 'in_progress'] : [to];
    let from = conv.status;
    for (const step of path) {
      if (step !== from && !canTransitionScreening(from, step)) return vfail('invalidState', { from, to: step });
      from = step;
    }
    return ctx.asWriter('vetting', async (w) => {
      await updateScreening(w, conv.id, { status: to, currentQuestionNo: question, ...(input.roomRef ? { roomRef: input.roomRef } : {}) });
      return ok({ conversationId: conv.id, status: to, currentQuestionNo: question });
    });
  },
});

/**
 * CompleteScreeningConversation: registers the sealed transcript and recording (bucket `screening`, `pii:sensitive`,
 * `age`-encrypted before upload, R-078) and sets the recording deletion date (`C15.screening_recording_retention_days`,
 * provisional). The attempt is then submitted by `SubmitQualificationAttempt` (flow).
 */
export const CompleteScreeningConversation = defineCommand({
  name: 'vetting.CompleteScreeningConversation',
  input: z.object({
    conversationId: z.uuid(),
    transcript: z.object({ sizeBytes: z.number().int().positive(), sha256: z.string().regex(/^[0-9a-f]{64}$/) }).nullable(),
    recording: z.object({ sizeBytes: z.number().int().positive(), sha256: z.string().regex(/^[0-9a-f]{64}$/) }).nullable(),
    maxSizeBytes: z.number().int().positive(),
  }),
  output: z.object({ conversationId: z.uuid(), attemptId: z.uuid(), transcriptPath: z.string().nullable(), recordingPath: z.string().nullable(), recordingDeleteOn: z.string().nullable() }),
  consequential: false,
  errors: errorsOf('invalidState', 'notFound'),
  authorize: (actor) => isPractitioner(actor) || actor.kind === 'system',
  handler: async (ctx, input) => {
    const conv = await getScreening(ctx.tx, { id: input.conversationId }, true);
    if (!conv) return vfail('notFound');
    const attempt = await getAttempt(ctx.tx, conv.attemptId);
    if (!attempt || (ctx.actor.kind === 'practitioner' && attempt.practitionerId !== ctx.actor.practitionerId)) return vfail('notFound');
    if (!(conv.status === 'in_progress' || conv.status === 'flagged' || (conv.format === 'written' && conv.status === 'ready'))) return vfail('invalidState', { status: conv.status });
    let deleteOn: string | null = null;
    if (input.recording) {
      const days = await readNumber(ctx, 'C15.screening_recording_retention_days');
      if (!days.ok) return days;
      deleteOn = addDays(utcDate(ctx.now), days.value);
    }
    return ctx.asWriter('vetting', async (w) => {
      let transcriptPath: string | null = null;
      let recordingPath: string | null = null;
      let transcriptId: string | null = null;
      let recordingId: string | null = null;
      if (input.transcript) {
        const f = await registerUpload(w, { ownerType: 'screening_conversation', ownerId: conv.id, practitionerId: attempt.practitionerId, mimeType: 'application/octet-stream', sizeBytes: input.transcript.sizeBytes, maxSizeBytes: input.maxSizeBytes, extension: 'age' });
        await finaliseUpload(w, f.fileId, input.transcript.sizeBytes, input.transcript.sha256, 'application/octet-stream');
        transcriptId = f.fileId;
        transcriptPath = f.objectPath;
      }
      if (input.recording) {
        const f = await registerUpload(w, { ownerType: 'screening_conversation', ownerId: conv.id, practitionerId: attempt.practitionerId, mimeType: 'application/octet-stream', sizeBytes: input.recording.sizeBytes, maxSizeBytes: input.maxSizeBytes, extension: 'age' });
        await finaliseUpload(w, f.fileId, input.recording.sizeBytes, input.recording.sha256, 'application/octet-stream');
        recordingId = f.fileId;
        recordingPath = f.objectPath;
      }
      const from = conv.status === 'ready' ? 'in_progress' : conv.status;
      if (!canTransitionScreening(from, 'completed')) return vfail('invalidState', { status: conv.status });
      await updateScreening(w, conv.id, { status: 'completed', transcriptFileId: transcriptId, recordingFileId: recordingId, recordingDeleteOn: deleteOn });
      const emitted = await ctx.emit(VettingScreeningConversationCompleted, { conversation_id: conv.id, attempt_id: attempt.id, ...(deleteOn ? { recording_delete_on: deleteOn } : {}) }, { aggregateId: conv.id, subjectPractitionerId: attempt.practitionerId });
      if (!emitted.ok) return emitted;
      return ok({ conversationId: conv.id, attemptId: attempt.id, transcriptPath, recordingPath, recordingDeleteOn: deleteOn });
    });
  },
});

export const FlagScreeningConversation = defineCommand({
  name: 'vetting.FlagScreeningConversation',
  input: z.object({ conversationId: z.uuid(), flaggedReason: z.enum(FLAG_REASONS) }),
  output: z.object({ conversationId: z.uuid(), status: z.literal('flagged') }),
  consequential: false,
  errors: errorsOf('invalidState', 'notFound'),
  authorize: isPractitioner,
  handler: async (ctx, input) => {
    const conv = await getScreening(ctx.tx, { id: input.conversationId }, true);
    if (!conv) return vfail('notFound');
    const attempt = await getAttempt(ctx.tx, conv.attemptId);
    if (!attempt || attempt.practitionerId !== ctx.actor.practitionerId) return vfail('notFound');
    if (!canTransitionScreening(conv.status, 'flagged')) return vfail('invalidState', { status: conv.status });
    return ctx.asWriter('vetting', async (w) => {
      await updateScreening(w, conv.id, { status: 'flagged', flaggedReason: input.flaggedReason, accommodationRequested: input.flaggedReason === 'accessibility' || conv.accommodationRequested });
      return ok({ conversationId: conv.id, status: 'flagged' as const });
    });
  },
});

export const ResolveScreeningFlag = defineCommand({
  name: 'vetting.ResolveScreeningFlag',
  input: z.object({ conversationId: z.uuid(), resolution: z.enum(['continue_review', 'offer_new_format']) }),
  output: z.object({ conversationId: z.uuid(), status: z.string() }),
  consequential: false,
  errors: errorsOf('invalidState', 'notFound'),
  authorize: (actor) => isStaffWith(actor, ['vetting_reviewer', 'qa_lead']),
  handler: async (ctx, input) => {
    const conv = await getScreening(ctx.tx, { id: input.conversationId }, true);
    if (!conv) return vfail('notFound');
    if (conv.status !== 'flagged') return vfail('invalidState', { status: conv.status });
    if (!(await staffCan(ctx, 'screening:read', null))) return vfail('notFound');
    // `offer_new_format`: the practitioner chooses again with no penalty (12 §3.6); nothing is counted.
    const to: ScreeningStatus = input.resolution === 'continue_review' ? 'completed' : 'cancelled';
    return ctx.asWriter('vetting', async (w) => {
      await updateScreening(w, conv.id, { status: to });
      await ctx.recordAudit({ action: 'edit', objectType: 'screening_conversation', objectId: conv.id, details: { resolution: input.resolution } });
      return ok({ conversationId: conv.id, status: to });
    });
  },
});

export const CancelScreeningConversation = defineCommand({
  name: 'vetting.CancelScreeningConversation',
  input: z.object({ conversationId: z.uuid() }),
  output: z.object({ conversationId: z.uuid(), status: z.literal('cancelled') }),
  consequential: false,
  errors: errorsOf('invalidState', 'notFound'),
  authorize: (actor) => isPractitioner(actor) || actor.kind === 'system',
  handler: async (ctx, input) => {
    const conv = await getScreening(ctx.tx, { id: input.conversationId }, true);
    if (!conv) return vfail('notFound');
    const attempt = await getAttempt(ctx.tx, conv.attemptId);
    if (!attempt || (ctx.actor.kind === 'practitioner' && attempt.practitionerId !== ctx.actor.practitionerId)) return vfail('notFound');
    if (!canTransitionScreening(conv.status, 'cancelled')) return vfail('invalidState', { status: conv.status });
    return ctx.asWriter('vetting', async (w) => {
      await updateScreening(w, conv.id, { status: 'cancelled' });
      return ok({ conversationId: conv.id, status: 'cancelled' as const });
    });
  },
});

/**
 * RevealScreeningRecording (C15, R-078): staff with `screening:reveal_pii` and a purpose get the recording file id
 * to stream through 26's decrypting route `platform.StreamDecryptedFile`, never a signed URL to ciphertext. Every
 * reveal is audited with its purpose.
 */
export const RevealScreeningRecording = defineCommand({
  name: 'vetting.RevealScreeningRecording',
  input: z.object({ conversationId: z.uuid(), purpose: z.enum(['verification', 'appeal_review', 'legal_request', 'safety']) }),
  output: z.object({ fileId: z.uuid() }),
  consequential: false,
  errors: errorsOf('recordingDeleted', 'notFound'),
  authorize: (actor) => isStaffWith(actor, ['vetting_reviewer', 'ts_lead']),
  handler: async (ctx, input) => {
    if (!(await staffCan(ctx, 'screening:reveal_pii', null))) return vfail('notFound');
    const conv = await getScreening(ctx.tx, { id: input.conversationId });
    if (!conv) return vfail('notFound');
    return ctx.asWriter('vetting', async (w) => {
      const fileId = await recordingFileId(w, conv.id);
      if (fileId === null || conv.recordingDeletedAt !== null) return vfail('recordingDeleted');
      await ctx.recordAudit({ action: 'reveal_pii', objectType: 'screening_recording', objectId: fileId, purposeCode: input.purpose, details: { conversation_id: conv.id } });
      return ok({ fileId });
    });
  },
});
