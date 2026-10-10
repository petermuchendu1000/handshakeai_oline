/**
 * `POST /onboarding/profile/upload` (E-02 CV import): a JS-off multipart form. The flow stores the bytes and runs
 * ImportCv + FinaliseCvUpload; 26's structural scan and the parse job take it from `scanning` (reported). Redirects
 * back to E-02 with `?notice=uploaded` or the error.
 */
import type { NextRequest, NextResponse } from 'next/server';
import { uploadCv } from '@pantheons/profile';
import { profileRuntime } from '@/server/profile-runtime';
import { backTo, errorBack, readUpload, requireActorOrRedirect } from '../../../_profile/uploads';

const PATH = '/onboarding/profile';

export async function POST(request: NextRequest): Promise<NextResponse> {
  const auth = await requireActorOrRedirect(request, PATH);
  if ('status' in auth) return auth;
  const file = await readUpload(request);
  if (file === null) return backTo(request, PATH, { error: 'PROFILE.CV_TOO_LARGE' });
  const result = await uploadCv(profileRuntime(), auth.actor, file);
  return result.ok ? backTo(request, PATH, { notice: 'uploaded' }) : errorBack(request, PATH, result.error, auth.actor, 'E-02');
}
