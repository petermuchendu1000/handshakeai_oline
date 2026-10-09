/**
 * Helpers shared by Standing's case commands: typed-ID formatting for event payloads, the nil UUID for required
 * contract fields that have no value (reported: the generated payloads make optional IDs required), routes, texts.
 */
import { formatTypedId, toUuid, type CommandContext, type Result, fail, ok } from '@pantheons/kernel';
import { STANDING_ERRORS } from '../domain/errors';

/** Placeholder for a required-but-absent ID in a generated event payload (`fraud_finding_dr_id`, `revises_dr_id`). */
export const NIL_UUID = '00000000-0000-0000-0000-000000000000';

export const arv = (id: string): string => formatTypedId('arv', id);
export const apl = (id: string): string => formatTypedId('apl', id);
export const dcr = (id: string): string => formatTypedId('dcr', id);
export const rmd = (id: string): string => formatTypedId('rmd', id);
export const prc = (id: string): string => formatTypedId('prc', id);

/** Accepts a UUID or a typed ID with the expected prefix. */
export function uuidOf(value: string): string | null {
  try {
    return toUuid(value);
  } catch {
    return null;
  }
}

/**
 * E-41/E-42/E-43 routes are keyed by the reviewed subject (18 §11 Q-9): an account review (`arv_…`), or the
 * practitioner's own DR (`dcr_…`) for decisions without an account review. E-40 is `/standing/notices/:id` (14).
 */
export const subjectKey = (a: { accountReviewId: string | null; originalDrId: string }): string => (a.accountReviewId ? arv(a.accountReviewId) : dcr(a.originalDrId));
export const reviewRoute = (reviewId: string): string => `/standing/reviews/${arv(reviewId)}`;
export const appealRoute = (key: string): string => `/standing/reviews/${key}/appeal`;
export const outcomeRoute = (key: string): string => `/standing/reviews/${key}/outcome`;
export const noticeRoute = (endingNoticeId: string): string => `/standing/notices/${endingNoticeId}`;

export function locale(ctx: Pick<CommandContext, 'actor'>): string {
  return ctx.actor.locale.split('-')[0]?.toLowerCase() ?? 'en';
}

export const notFound = (): Result<never> => fail(STANDING_ERRORS.notFound);
export const conflict = (details?: Record<string, unknown>): Result<never> => fail({ ...STANDING_ERRORS.conflict, ...(details ? { details } : {}) });

/** Throws inside a writer block so the whole command rolls back with the emit's error code (PLT-1). */
export async function emitOrThrow(p: Promise<Result<unknown>>): Promise<void> {
  const r = await p;
  if (!r.ok) throw new Error(r.error.code);
}

export { ok };
