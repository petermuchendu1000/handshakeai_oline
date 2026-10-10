/**
 * `POST /onboarding/credentials/add` (E-03): a JS-off multipart form. If a document is attached (issuers without a
 * public lookup), it is stored as evidence first; then AddCredential runs. The number is encrypted inside the flow
 * (`protectNumber`), so the clear value is never held in a command input. Redirects back to E-03.
 */
import type { NextRequest, NextResponse } from 'next/server';
import { GetTaxonomy } from '@pantheons/contracts/profile';
import { addCredential, uploadEvidence } from '@pantheons/profile';
import { runQuery } from '@/server/composition';
import { profileRuntime } from '@/server/profile-runtime';
import { backTo, errorBack, requireActorOrRedirect } from '../../../_profile/uploads';

const PATH = '/onboarding/credentials';

export async function POST(request: NextRequest): Promise<NextResponse> {
  const auth = await requireActorOrRedirect(request, PATH);
  if ('status' in auth) return auth;
  const { actor } = auth;
  const form = await request.formData();
  const get = (name: string): string => {
    const v = form.get(name);
    return typeof v === 'string' ? v.trim() : '';
  };
  const credentialTypeId = get('credentialTypeId');
  const taxonomy = await runQuery(GetTaxonomy, actor, {});
  const type = taxonomy.ok ? taxonomy.value.credentialTypes.find((x) => x.id === credentialTypeId) : undefined;
  if (!type) return backTo(request, PATH, { error: 'PROFILE.CREDENTIAL_TYPE_INACTIVE' });

  let documentFileId: string | null = null;
  const document = form.get('document');
  if (document instanceof File && document.size > 0) {
    if (document.size > 25 * 1024 * 1024) return backTo(request, PATH, { error: 'PROFILE.CV_TOO_LARGE' });
    const uploaded = await uploadEvidence(profileRuntime(), actor, 'credential_document', { name: document.name, type: document.type, bytes: new Uint8Array(await document.arrayBuffer()) }, null);
    if (!uploaded.ok) return errorBack(request, PATH, uploaded.error, actor, 'E-03');
    documentFileId = uploaded.value.fileId;
  }

  const result = await addCredential(profileRuntime(), actor, {
    credentialTypeId,
    credentialTypeCode: type.code,
    jurisdictionCode: get('jurisdictionCode') || null,
    issuerName: get('issuerName'),
    number: get('number') || null,
    nameOnCredential: get('nameOnCredential') || null,
    issuedOn: get('issuedOn') || null,
    expiresOn: get('expiresOn') || null,
    fieldId: get('fieldId') || null,
    documentFileId,
  });
  return result.ok ? backTo(request, PATH, { notice: 'added' }) : errorBack(request, PATH, result.error, actor, 'E-03');
}
