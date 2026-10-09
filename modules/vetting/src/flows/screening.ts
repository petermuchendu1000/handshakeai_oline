/**
 * Screening conversation flows (v1, 12 §4.10; E-13; C15, R-078). Provider work around the commands: room tokens
 * (LiveKit) before the conversation, and at the end the transcript and recording are read from LiveKit's staging
 * prefix, sealed with `age` to the files identity, stored in the `screening` bucket and the staging copy deleted;
 * only then does `CompleteScreeningConversation` register them, and the attempt is submitted for a person to grade.
 */
import { fail, ok, systemActor, type ActorContext, type Result } from '@pantheons/kernel';
import { CompleteScreeningConversation, StartScreeningConversation } from '../commands/screening';
import { SubmitQualificationAttempt } from '../commands/submit-qualification-attempt';
import { sha256Hex } from '../infra/hash';
import type { VettingRuntime } from './runtime';

export const SCREENING_BUCKET = 'screening';
export const SCREENING_MAX_BYTES = 2_000_000_000;

export async function joinScreeningRoom(rt: VettingRuntime, actor: ActorContext, conversationId: string): Promise<Result<{ token: string; url: string } | null>> {
  if (!rt.screeningRoom.configured) return ok(null);
  const room = await rt.screeningRoom.createRoom(conversationId);
  if (!room.ok) return fail({ code: 'VETTING.DEPENDENCY_UNAVAILABLE', category: 'dependency', details: { provider: 'livekit' } });
  const started = await rt.command(StartScreeningConversation, actor, { conversationId, event: 'start', roomRef: room.roomRef });
  if (!started.ok) return started;
  const token = await rt.screeningRoom.issueToken({ roomRef: room.roomRef, identity: actor.userId ?? 'participant', canPublish: true });
  return token.ok ? ok({ token: token.token, url: token.url }) : fail({ code: 'VETTING.DEPENDENCY_UNAVAILABLE', category: 'dependency', details: { provider: 'livekit' } });
}

/**
 * Completes a conversation: `transcript` is the text the practitioner or interviewer produced (written format, or the
 * caption log); `roomRef` names the LiveKit room whose recording sits on the staging prefix.
 */
export async function completeScreening(rt: VettingRuntime, actor: ActorContext, input: { conversationId: string; attemptId: string; transcript: string | null; roomRef: string | null; attestationCopySha256: string }): Promise<Result<{ recordingDeleteOn: string | null }>> {
  const sealer = rt.sealer;
  const store = rt.screeningStore;
  if ((input.transcript !== null || input.roomRef !== null) && (sealer === null || store === null)) {
    // Never store screening media unsealed (R-078): without the sealer the conversation cannot complete.
    return fail({ code: 'VETTING.DEPENDENCY_UNAVAILABLE', category: 'dependency', details: { port: 'sensitive_object_sealer' } });
  }
  let transcript: { bytes: Uint8Array } | null = null;
  let recording: { bytes: Uint8Array; stagingPath: string } | null = null;
  if (input.transcript !== null && sealer) transcript = { bytes: await sealer.seal(new TextEncoder().encode(JSON.stringify({ version: 1, text: input.transcript }))) };
  if (input.roomRef !== null && sealer && store) {
    const stagingPath = rt.screeningRoom.stagingRecordingPath(input.roomRef);
    const raw = await store.read(SCREENING_BUCKET, stagingPath);
    if (raw !== null) recording = { bytes: await sealer.seal(raw), stagingPath };
  }
  const registered = await rt.command(CompleteScreeningConversation, actor, {
    conversationId: input.conversationId,
    transcript: transcript ? { sizeBytes: transcript.bytes.byteLength, sha256: await sha256Hex(transcript.bytes) } : null,
    recording: recording ? { sizeBytes: recording.bytes.byteLength, sha256: await sha256Hex(recording.bytes) } : null,
    maxSizeBytes: SCREENING_MAX_BYTES,
  });
  if (!registered.ok) return registered;
  if (store) {
    if (transcript && registered.value.transcriptPath) await store.put(SCREENING_BUCKET, registered.value.transcriptPath, transcript.bytes, 'application/octet-stream');
    if (recording && registered.value.recordingPath) {
      await store.put(SCREENING_BUCKET, registered.value.recordingPath, recording.bytes, 'application/octet-stream');
      await store.remove(SCREENING_BUCKET, recording.stagingPath);
    }
  }
  const submitted = await rt.command(SubmitQualificationAttempt, systemActor('vetting.on_screening_completed', actor.correlationId), { attemptId: input.attemptId, attestationCopySha256: input.attestationCopySha256, attested: true });
  if (!submitted.ok) return submitted;
  return ok({ recordingDeleteOn: registered.value.recordingDeleteOn });
}
