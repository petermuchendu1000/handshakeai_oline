/**
 * Server helpers shared by module 12's practitioner pages and Server Actions: form readers and the outcome
 * redirect (`?notice=` on success, `?error=CODE&ref=` on failure), mirroring the module 11 precedent
 * (`_profile/server.ts`) so every form works without JavaScript.
 */
import 'server-only';
import { redirect } from 'next/navigation';
import type { ActorContext, AppError, Result } from '@pantheons/kernel';
import { errorReference } from '@/server/composition';

export const str = (form: FormData, name: string): string => {
  const v = form.get(name);
  return typeof v === 'string' ? v.trim() : '';
};
export const strOrNull = (form: FormData, name: string): string | null => {
  const v = str(form, name);
  return v.length > 0 ? v : null;
};

export function withQuery(path: string, params: Readonly<Record<string, string>>): string {
  const q = new URLSearchParams(params).toString();
  return q.length > 0 ? `${path}${path.includes('?') ? '&' : '?'}${q}` : path;
}

export async function errorParams(error: AppError, actor: ActorContext, pageId: string): Promise<Record<string, string>> {
  const ref = await errorReference(error, actor.correlationId, pageId);
  return { error: error.code, ref };
}

/** Redirects to `next` (or `path`) with `notice` on success, or back to `path` with the error code and reference. */
export async function finish(result: Result<unknown>, actor: ActorContext, path: string, pageId: string, notice = 'saved', next?: string): Promise<never> {
  if (result.ok) redirect(withQuery(next ?? path, notice ? { notice } : {}));
  redirect(withQuery(path, await errorParams(result.error, actor, pageId)));
}

export function practitionerIdOf(actor: ActorContext): string | null {
  return actor.kind === 'practitioner' && actor.practitionerId ? actor.practitionerId : null;
}

/** A short idempotency key for a form submission (the command requires 8–100 chars). */
export function idempotencyKey(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}
