/**
 * `POST /vetting/credentials/:id/record` (A-04): records a credential verification result, or proposes a forgery
 * referral, with an optional evidence document (stored first as evidence, then named in the command). A route
 * handler, not a Server Action, because the evidence file can exceed the 1 MB Server Action body cap. Redirects
 * back to the case with `?notice=recorded` or the error.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { ProposeForgeryReferral, RecordCredentialVerification, uploadEvidence } from '@pantheons/profile';
import { currentActor } from '@/server/actor';
import { errorReference, runCommand } from '@/server/composition';
import { profileRuntime } from '@/server/profile-runtime';

function sameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get('origin');
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
  if (origin === null || host === null) return request.headers.get('sec-fetch-site') === 'same-origin';
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export async function POST(request: NextRequest, context: { params: Promise<{ credentialId: string }> }): Promise<NextResponse> {
  const { credentialId } = await context.params;
  const back = (params: Record<string, string>) => NextResponse.redirect(new URL(`/vetting/credentials/${credentialId}?${new URLSearchParams(params)}`, request.nextUrl.origin), 303);
  if (!sameOrigin(request)) return NextResponse.redirect(new URL('/auth', request.nextUrl.origin), 303);
  const resolved = await currentActor();
  if (resolved.status !== 'active' || resolved.actor.kind !== 'staff') return NextResponse.redirect(new URL(`/auth?next=${encodeURIComponent(`/vetting/credentials/${credentialId}`)}`, request.nextUrl.origin), 303);
  const { actor } = resolved;
  const form = await request.formData();
  const get = (name: string): string => {
    const v = form.get(name);
    return typeof v === 'string' ? v.trim() : '';
  };

  let evidenceFileId: string | null = null;
  const file = form.get('evidence');
  if (file instanceof File && file.size > 0) {
    if (file.size > 25 * 1024 * 1024) return back({ error: 'PROFILE.CV_TOO_LARGE' });
    const uploaded = await uploadEvidence(profileRuntime(), actor, 'credential_document', { name: file.name, type: file.type, bytes: new Uint8Array(await file.arrayBuffer()) }, credentialId);
    if (!uploaded.ok) return back({ error: uploaded.error.code, ref: await errorReference(uploaded.error, actor.correlationId, 'A-04') });
    evidenceFileId = uploaded.value.fileId;
  }

  if (get('action') === 'forgery') {
    if (evidenceFileId === null) return back({ error: 'PROFILE.EVIDENCE_REQUIRED' });
    const result = await runCommand(ProposeForgeryReferral, actor, { credentialId, evidenceFileId, reasoning: get('reasoning') });
    return result.ok ? back({ notice: 'referral' }) : back({ error: result.error.code, ref: await errorReference(result.error, actor.correlationId, 'A-04') });
  }

  const grade = get('evidenceGrade');
  const attentionCode = get('attentionCode');
  const result = await runCommand(RecordCredentialVerification, actor, {
    credentialId,
    method: get('method') as 'registry_api' | 'registry_manual' | 'issuer_email' | 'document_review',
    result: get('result') as 'verified' | 'verified_with_note' | 'needs_attention' | 'unverifiable',
    evidenceFileId,
    evidenceGrade: grade ? (grade as 'primary' | 'secondary') : null,
    registryId: null,
    registryCheckedAt: null,
    matchSummary: null,
    attentionCode: attentionCode ? (attentionCode as 'name_mismatch' | 'number_not_found' | 'status_not_active' | 'document_unreadable' | 'more_information') : null,
    attentionDetail: get('attentionDetail') || null,
    reasoning: get('reasoning') || 'Recorded from the primary-source check described by the method and evidence.',
  });
  return result.ok ? back({ notice: 'recorded' }) : back({ error: result.error.code, ref: await errorReference(result.error, actor.correlationId, 'A-04') });
}
