/** SQL helpers: database guard errors (`SUPPORT.X: …`, `PLATFORM.X: …`) become Results inside a savepoint. */
import { sqlOf } from '@pantheons/db';
import { fail, uuidV7FromParts, webCryptoRandom, type DbTransaction, type ErrorCategory, type ErrorCode, type Result } from '@pantheons/kernel';

type TransactionSql = Parameters<Parameters<ReturnType<typeof sqlOf>['savepoint']>[0]>[0];

const CATEGORY_BY_REASON: Readonly<Record<string, ErrorCategory>> = {
  INVALID_STATE: 'conflict', ROUTE_RETIRED: 'precondition', ROUTE_NOT_AVAILABLE: 'precondition', REOPEN_WINDOW_CLOSED: 'precondition',
  LINK_KIND_FORBIDDEN_FOR_LAB: 'precondition', ESCALATION_TARGET_NOT_ALLOWED: 'precondition', AI_NOT_ALLOWED_FOR_ROUTE: 'precondition',
  ALREADY_RECORDED: 'conflict', RATING_NOT_REQUESTER: 'forbidden', AI_DRAFT_MISMATCH: 'validation', ROUTE_PINNED: 'conflict',
  DEFINITION_MISSING: 'internal', PARAMETER_MISSING: 'precondition', CLOCK_ALREADY_OPEN: 'conflict', CLOCK_OWNER_MISMATCH: 'internal',
  EXPLICIT_DUE_AT_NOT_ALLOWED: 'internal', CALENDAR_INCOMPLETE: 'internal', EXTENSION_REASON_NOT_ALLOWED: 'precondition', VALUE_INVALID: 'validation',
};

export async function guarded<T>(tx: DbTransaction, fn: (s: TransactionSql) => Promise<T>): Promise<Result<T>> {
  try {
    const value = (await sqlOf(tx).savepoint(async (sp) => fn(sp))) as T;
    return { ok: true, value };
  } catch (error) {
    const e = error as { code?: string; message?: string };
    const m = typeof e?.message === 'string' ? /^(SUPPORT|PLATFORM)\.([A-Z_]+)/.exec(e.message) : null;
    if (m) return fail({ code: `${m[1]}.${m[2]}` as ErrorCode, category: CATEGORY_BY_REASON[m[2] ?? ''] ?? 'conflict', details: { detail: e.message } });
    if (e?.code === '23505') return fail({ code: 'SUPPORT.CONFLICT', category: 'conflict' });
    if (e?.code === '40001' || (typeof e?.message === 'string' && e.message.startsWith('CONFLICT'))) return fail({ code: 'SUPPORT.CONFLICT', category: 'conflict' });
    throw error;
  }
}

export function iso(v: Date | string | null | undefined): string | null {
  if (v === null || v === undefined) return null;
  return v instanceof Date ? v.toISOString() : new Date(v).toISOString();
}

/** UUIDv7 from the command instant (00 §3.1). */
export function newUuid(nowIso: string): string {
  return uuidV7FromParts(Date.parse(nowIso), webCryptoRandom.bytes(10));
}
