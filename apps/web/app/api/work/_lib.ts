/**
 * Shared plumbing for the workspace API routes (15 §4.2): session-authenticated JSON endpoints for autosave, the
 * offline flush, Work log events and heartbeats. Unlike a page these never redirect — an anonymous or expired
 * request gets a JSON 401, so the client shell can re-auth in place (S-10) without losing the draft.
 */
import { NextResponse } from 'next/server';
import { HTTP_STATUS, type AppError, type CommandDefinition, type Result } from '@pantheons/kernel';
import type { z } from 'zod';
import { currentActor } from '@/server/actor';
import { runCommand } from '@/server/composition';

type AnyCommand = CommandDefinition<string, z.ZodType, unknown>;

/** The JSON body of a request, or `null` when it is absent or malformed (the route answers 422 itself). */
export async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await request.json();
    return body !== null && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  } catch {
    return null;
  }
}

export function errorBody(error: AppError): NextResponse {
  return NextResponse.json(
    { error: { code: error.code, message_key: error.messageKey, details: error.details ?? {}, ref: error.refCode } },
    { status: HTTP_STATUS[error.category] },
  );
}

const UNAUTHENTICATED = NextResponse.json({ error: { code: 'IAM.UNAUTHENTICATED', message_key: 'errors.session', ref: 'ERR-000000' } }, { status: 401 });
const BAD_JSON = NextResponse.json({ error: { code: 'WORK.ANSWER_INVALID', message_key: 'errors.invalid', ref: 'ERR-000000' } }, { status: 422 });

/**
 * Resolves the signed-in actor, parses JSON, merges in route params (e.g. `briefId`) and runs one command, mapping
 * the Result to a JSON response. The command's own authorize/guards do the real checks; a forged id does nothing.
 */
export async function runCommandRoute<C extends AnyCommand>(
  request: Request,
  command: C,
  extra: Record<string, unknown>,
  shape: (body: Record<string, unknown>, params: Record<string, unknown>) => Record<string, unknown>,
): Promise<NextResponse> {
  const resolved = await currentActor();
  if (resolved.status !== 'active') return UNAUTHENTICATED;
  const body = await readJson(request);
  if (body === null) return BAD_JSON;
  // The command's own Zod input schema validates and coerces the raw JSON (422 on a bad shape); the route only names
  // the fields, so each handler's `shape` returns an open record cast to the command's input at the boundary.
  const result = (await runCommand(command, resolved.actor, shape(body, extra) as z.input<C['input']>)) as Result<unknown>;
  return result.ok ? NextResponse.json(result.value) : errorBody(result.error);
}
