/**
 * Server helpers shared by module 13's lab-portal, ops and practitioner pages and their Server Actions: form
 * readers and the outcome redirect (`?notice=` on success, `?error=CODE&ref=` on failure), mirroring the
 * module 11/12 precedents (`_profile/server.ts`, `_vetting/server.ts`) so every form works without JavaScript.
 */
import 'server-only';
import { redirect } from 'next/navigation';
import type { ActorContext, AppError, Result } from '@pantheons/kernel';
import { requireActor, type SignedInActor } from '@/server/actor';
import { errorReference } from '@/server/composition';

export const str = (form: FormData, name: string): string => {
  const v = form.get(name);
  return typeof v === 'string' ? v.trim() : '';
};

export const strOrNull = (form: FormData, name: string): string | null => {
  const v = str(form, name);
  return v.length > 0 ? v : null;
};

export const num = (form: FormData, name: string): number | null => {
  const v = str(form, name);
  if (v.length === 0) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

export const bool = (form: FormData, name: string): boolean => form.get(name) !== null;

/** Every value posted under `name` (checkbox groups). */
export const list = (form: FormData, name: string): string[] =>
  form.getAll(name).filter((v): v is string => typeof v === 'string' && v.trim().length > 0).map((v) => v.trim());

export function withQuery(path: string, params: Readonly<Record<string, string>>): string {
  const q = new URLSearchParams(params).toString();
  return q.length > 0 ? `${path}${path.includes('?') ? '&' : '?'}${q}` : path;
}

export async function errorParams(error: AppError, actor: ActorContext, pageId: string): Promise<Record<string, string>> {
  const ref = await errorReference(error, actor.correlationId, pageId);
  return { error: error.code, ref };
}

/** Redirects to `next` (or `path`) with `notice` on success, or back to `path` with the error code and reference. */
export async function finish(
  result: Result<unknown>,
  actor: ActorContext,
  path: string,
  pageId: string,
  notice = 'saved',
  next?: string,
): Promise<never> {
  if (result.ok) redirect(withQuery(next ?? path, notice ? { notice } : {}));
  redirect(withQuery(path, await errorParams(result.error, actor, pageId)));
}

/** A short idempotency key for a form submission (commands require 8–100 characters). */
export function idempotencyKey(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

/** The single `?param` value, or null when it is absent or repeated. */
export function one(sp: Record<string, string | string[] | undefined>, name: string): string | null {
  const v = sp[name];
  return typeof v === 'string' && v.length > 0 ? v : null;
}

/**
 * The lab portal's actor. Lab roles that carry `requires_mfa` (every role except finance and guest, 10 §4.2)
 * only hold their permissions on an `aal2` session: `app.has_lab_permission` refuses an `aal1` session, so every
 * labs query comes back refused and the page would otherwise claim it could not load. When the actor view says
 * MFA is required, send the member to enrol or to the challenge, keeping `next`, as the ops console does.
 *
 * `iam.GetActorContext` does not yet read the lab role's `requires_mfa` — it reports every lab member as
 * `nudged` (its own comment says the lab-role facts arrive later) — so this gate cannot fire today. `stepUpHref`
 * below covers that gap from the refusal itself, and the page offers the step-up rather than a dead end.
 */
export async function requireLabActor(path: string): Promise<SignedInActor> {
  const signedIn = await requireActor(path);
  const { view } = signedIn;
  if (view.mfaRequirement === 'required' && view.aal !== 'aal2') {
    redirect(`/auth/mfa${view.mfaEnrolled ? '' : '/setup'}?next=${encodeURIComponent(path)}`);
  }
  return signedIn;
}

/**
 * Where to send a lab member whose query was refused while their session is `aal1`: that is exactly the state the
 * database refuses for a role carrying `requires_mfa`, and turning two-step sign-in on is the one action that
 * fixes it. Returns null when the session is already `aal2`, so a genuine missing permission is never dressed up
 * as an MFA problem.
 */
export function stepUpHref(view: SignedInActor['view'], path: string): string | null {
  if (view.aal === 'aal2') return null;
  return `/auth/mfa${view.mfaEnrolled ? '' : '/setup'}?next=${encodeURIComponent(path)}`;
}
