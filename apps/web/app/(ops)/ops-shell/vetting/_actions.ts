'use server';
/**
 * A-04 Server Actions (ops credential verification desk, 11 §4.4; 00 §10). Each re-resolves the staff actor and
 * redirects back to the queue, case or coverage tab with `?notice=` or `?error=CODE&ref=`. The consequential desk
 * commands (RecordCredentialVerification, ApproveForgeryReferral, DecideManualIdentityReview) record their own
 * decision rows through the kernel; when Standing is not yet wired they fail closed with STANDING.KERNEL_NOT_WIRED,
 * which the error banner renders. Document uploads (evidence for a result or a forgery referral) go through the
 * `[credentialId]/record` route handler, because a Server Action body is capped at 1 MB.
 */
import { redirect } from 'next/navigation';
import {
  ApproveForgeryReferral,
  DecideManualIdentityReview,
  ResolveTaxonomySuggestion,
  SetRegistryCoverage,
  UpsertRegistry,
} from '@pantheons/profile';
import type { ActorContext, AppError, Result } from '@pantheons/kernel';
import { requireActor } from '@/server/actor';
import { errorReference, runCommand } from '@/server/composition';

const QUEUE = '/vetting/credentials';
const casePath = (id: string) => `${QUEUE}/${id}`;

function q(path: string, params: Readonly<Record<string, string>>): string {
  const s = new URLSearchParams(params).toString();
  return s ? `${path}?${s}` : path;
}

async function errorParams(error: AppError, actor: ActorContext): Promise<Record<string, string>> {
  return { error: error.code, ref: await errorReference(error, actor.correlationId, 'A-04') };
}

async function done(result: Result<unknown>, actor: ActorContext, path: string, notice: string): Promise<never> {
  if (result.ok) redirect(q(path, { notice }));
  redirect(q(path, await errorParams(result.error, actor)));
}

const str = (form: FormData, name: string): string => {
  const v = form.get(name);
  return typeof v === 'string' ? v.trim() : '';
};

export async function approveForgeryAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(QUEUE);
  const credentialId = str(form, 'credentialId');
  await done(await runCommand(ApproveForgeryReferral, actor, { credentialId, approve: str(form, 'approve') === 'true', reasoning: str(form, 'reasoning') }), actor, casePath(credentialId), 'recorded');
}

export async function decideIdentityReviewAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(QUEUE);
  const identityVerificationId = str(form, 'identityVerificationId');
  const outcome = str(form, 'outcome');
  const reasoning = str(form, 'reasoning');
  const back = q(QUEUE, { tab: 'identity' });
  if (outcome === 'pass') {
    const sessionRef = str(form, 'sessionRef');
    const checkReference = sessionRef ? ({ kind: 'didit_session', sessionRef } as const) : ({ kind: 'live_video_check' } as const);
    await done(await runCommand(DecideManualIdentityReview, actor, { identityVerificationId, outcome: 'pass', reasoning, checkReference }), actor, back, 'recorded');
  } else if (outcome === 'request_check') {
    const code = str(form, 'requestedCheckCode');
    await done(await runCommand(DecideManualIdentityReview, actor, { identityVerificationId, outcome: 'request_check', reasoning, requestedCheckCode: code as 'didit_document_only' | 'didit_assisted' | 'live_video_check' }), actor, back, 'recorded');
  } else {
    await done(await runCommand(DecideManualIdentityReview, actor, { identityVerificationId, outcome: 'refer', reasoning, secondApproverUserId: str(form, 'secondApproverUserId') }), actor, back, 'recorded');
  }
}

export async function revealIdentityAction(form: FormData): Promise<void> {
  await requireActor(QUEUE);
  // The reveal itself (logged) runs on the case page load with `?reveal=<purpose>`, so the legal name is never put
  // in a redirect URL and no PII is held here. [decided in build: reveal-on-load keeps PII out of the URL; a refresh
  // records a fresh, intentional reveal. Reported.]
  redirect(q(casePath(str(form, 'credentialId')), { reveal: str(form, 'purpose') }));
}

export async function upsertRegistryAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(QUEUE);
  const result = await runCommand(UpsertRegistry, actor, {
    registryId: str(form, 'registryId') || null,
    name: str(form, 'name'),
    jurisdictionCode: str(form, 'jurisdictionCode'),
    kind: (str(form, 'kind') || 'manual_lookup') as 'api' | 'manual_lookup' | 'issuer_email' | 'verification_service',
    adapterKey: null,
    lookupUrl: str(form, 'lookupUrl') || null,
    requiresPaidContract: str(form, 'requiresPaidContract') === 'on',
  });
  await done(result, actor, q(QUEUE, { tab: 'coverage' }), 'saved');
}

export async function setCoverageAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(QUEUE);
  const hours = str(form, 'expectedTurnaroundHours');
  const result = await runCommand(SetRegistryCoverage, actor, {
    credentialTypeId: str(form, 'credentialTypeId'),
    registryId: str(form, 'registryId') || null,
    jurisdictionCode: str(form, 'jurisdictionCode'),
    method: str(form, 'method') as 'registry_api' | 'registry_manual' | 'issuer_email' | 'document_review',
    expectedTurnaroundHours: /^\d+$/.test(hours) ? Number(hours) : null,
    isDefault: str(form, 'isDefault') === 'on',
  });
  await done(result, actor, q(QUEUE, { tab: 'coverage' }), 'saved');
}

export async function resolveSuggestionAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(QUEUE);
  await done(await runCommand(ResolveTaxonomySuggestion, actor, { suggestionId: str(form, 'suggestionId'), outcome: 'declined', fieldId: null, versionNo: null }), actor, q(QUEUE, { tab: 'coverage' }), 'saved');
}
