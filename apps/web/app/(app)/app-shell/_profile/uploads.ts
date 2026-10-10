/**
 * Shared body of module 11's upload route handlers (CV import E-02, credential document E-03). A JS-off multipart
 * form posts here; the file is read into memory (the flow checks type and size), the flow stores it and runs the
 * command, and the response redirects back to the page with `?notice=` or `?error=CODE&ref=`. Route handlers, not
 * Server Actions, because a Server Action body is capped at 1 MB.
 */
import 'server-only';
import { NextResponse, type NextRequest } from 'next/server';
import type { ActorContext, AppError } from '@pantheons/kernel';
import { currentActor } from '@/server/actor';
import { errorReference } from '@/server/composition';
import { CORRELATION_HEADER, uuidV7 } from '@/server/correlation';
import { sameOrigin, withQuery } from './server';

export interface UploadFile {
  readonly name: string;
  readonly type: string;
  readonly bytes: Uint8Array;
}

/** Reads the posted file (field `file`) with a hard 25 MB cap so an oversized body can't exhaust memory. */
export async function readUpload(request: NextRequest, field = 'file'): Promise<UploadFile | null> {
  const form = await request.formData();
  const file = form.get(field);
  if (!(file instanceof File) || file.size === 0 || file.size > 25 * 1024 * 1024) return null;
  return { name: file.name, type: file.type, bytes: new Uint8Array(await file.arrayBuffer()) };
}

export async function requireActorOrRedirect(request: NextRequest, path: string): Promise<{ actor: ActorContext } | NextResponse> {
  if (!sameOrigin(request)) return NextResponse.redirect(new URL('/auth', request.nextUrl.origin), 303);
  const resolved = await currentActor();
  if (resolved.status !== 'active') return NextResponse.redirect(new URL(`/auth?next=${encodeURIComponent(path)}`, request.nextUrl.origin), 303);
  return { actor: resolved.actor };
}

export function backTo(request: NextRequest, path: string, params: Readonly<Record<string, string>>): NextResponse {
  return NextResponse.redirect(new URL(withQuery(path, params), request.nextUrl.origin), 303);
}

export async function errorBack(request: NextRequest, path: string, error: AppError, actor: ActorContext, pageId: string): Promise<NextResponse> {
  const ref = await errorReference(error, actor.correlationId, pageId);
  return backTo(request, path, { error: error.code, ref });
}

export function correlationId(request: NextRequest): string {
  return request.headers.get(CORRELATION_HEADER) ?? uuidV7();
}
