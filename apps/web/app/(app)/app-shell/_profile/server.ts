/**
 * Server helpers shared by module 11's practitioner pages, Server Actions and upload route handlers: form readers,
 * the outcome redirect (`?notice=` / `?error=CODE&ref=`), the same-origin check for route-handler posts, and the
 * step-rail progress (E §0.2) computed from the profile queries.
 */
import 'server-only';
import { redirect } from 'next/navigation';
import { GetAvailability, GetProfile, GetVerificationStatus } from '@pantheons/contracts/profile';
import type { ActorContext, AppError, Result } from '@pantheons/kernel';
import { errorReference, runQuery } from '@/server/composition';

export const str = (form: FormData, name: string): string => {
  const v = form.get(name);
  return typeof v === 'string' ? v.trim() : '';
};
export const strOrNull = (form: FormData, name: string): string | null => {
  const v = str(form, name);
  return v.length > 0 ? v : null;
};
export const bool = (form: FormData, name: string): boolean => form.get(name) === 'on' || form.get(name) === 'true';
export const intOrNull = (form: FormData, name: string): number | null => {
  const v = str(form, name);
  return /^-?\d+$/.test(v) ? Number(v) : null;
};

export function withQuery(path: string, params: Readonly<Record<string, string>>): string {
  const q = new URLSearchParams(params).toString();
  return q.length > 0 ? `${path}${path.includes('?') ? '&' : '?'}${q}` : path;
}

/** The query string for a failed result: the code always, a reference for internal and dependency errors. */
export async function errorParams(error: AppError, actor: ActorContext, pageId: string): Promise<Record<string, string>> {
  const ref = await errorReference(error, actor.correlationId, pageId);
  return { error: error.code, ref };
}

/** Redirects to `path` with `notice` on success, or with the error code and reference on failure. */
export async function finish(result: Result<unknown>, actor: ActorContext, path: string, pageId: string, notice = 'saved', next?: string): Promise<never> {
  if (result.ok) redirect(withQuery(next ?? path, notice ? { notice } : {}));
  redirect(withQuery(path, await errorParams(result.error, actor, pageId)));
}

/** A practitioner page needs the practitioner record (created on sign-up by `profile.on_user_created`). */
export function practitionerIdOf(actor: ActorContext): string | null {
  return actor.kind === 'practitioner' && actor.practitionerId ? actor.practitionerId : null;
}

/** Route handlers: a form post must come from this origin (Server Actions check this themselves). */
export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
  if (origin === null || host === null) return request.headers.get('sec-fetch-site') === 'same-origin';
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export type StepKey = 'profile' | 'credentials' | 'availability' | 'identity' | 'workAuthorisation';
export type StepState = 'not_started' | 'in_progress' | 'done' | 'attention';
export interface Progress {
  readonly states: Readonly<Record<StepKey, StepState>>;
  readonly doneAt: Readonly<Partial<Record<StepKey, string>>>;
}

/** Step-rail states from the owner's profile, verification status and availability (unavailable → not started). */
export async function loadProgress(actor: ActorContext): Promise<Progress> {
  const [profile, status, availability] = await Promise.all([runQuery(GetProfile, actor, {}), runQuery(GetVerificationStatus, actor, {}), runQuery(GetAvailability, actor, {})]);
  const p = profile.ok ? profile.value : null;
  const s = status.ok ? status.value : null;
  const a = availability.ok ? availability.value : null;
  const credentials = s?.credentials.filter((c) => c.status !== 'withdrawn') ?? [];
  const idv = s?.identity.status ?? 'not_started';
  const states: Record<StepKey, StepState> = {
    profile: p?.profileConfirmedAt ? 'done' : p?.cv || (p?.experience.length ?? 0) > 0 ? 'in_progress' : 'not_started',
    credentials: credentials.some((c) => c.status === 'needs_attention') ? 'attention' : (p?.fields.length ?? 0) > 0 && credentials.length > 0 ? 'done' : (p?.fields.length ?? 0) > 0 || credentials.length > 0 ? 'in_progress' : 'not_started',
    availability: a?.hoursBand ? 'done' : 'not_started',
    identity: idv === 'passed' ? 'done' : idv === 'failed' ? 'attention' : idv === 'not_started' || idv === 'abandoned' ? 'not_started' : 'in_progress',
    workAuthorisation: s?.workAuthorisation.status === 'current' ? 'done' : 'not_started',
  };
  const doneAt: Partial<Record<StepKey, string>> = {};
  if (p?.profileConfirmedAt) doneAt.profile = p.profileReconfirmedAt ?? p.profileConfirmedAt;
  if (s?.identity.passedAt) doneAt.identity = s.identity.passedAt;
  if (s?.workAuthorisation.declaredAt) doneAt.workAuthorisation = s.workAuthorisation.declaredAt;
  return { states, doneAt };
}
