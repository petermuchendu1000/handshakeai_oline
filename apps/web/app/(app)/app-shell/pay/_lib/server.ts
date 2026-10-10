/**
 * Server helpers shared by module 17's practitioner pages and their Server Actions: form readers, the outcome
 * redirect (`?notice=` / `?error=CODE&ref=`), and the pseudonymous practitioner reference the pay flows put in
 * provider metadata and in the W-8BEN footer (17 §4.13; §4 principle 4 — never the practitioner's name).
 * Same shape as `standing/_lib/server.ts` and `_profile/server.ts`.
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

export const strings = (form: FormData, name: string): string[] =>
  form.getAll(name).filter((v): v is string => typeof v === 'string' && v.trim().length > 0).map((v) => v.trim());

export const checked = (form: FormData, name: string): boolean => form.get(name) !== null;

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

/**
 * The pseudonymous reference pay puts in provider metadata and the W-8BEN footer: the first eight characters of the
 * practitioner id, the same form `pay.GetPayRun` uses for run items, so one practitioner reads the same everywhere.
 */
export function practitionerRefOf(practitionerId: string): string {
  return practitionerId.slice(0, 8);
}
