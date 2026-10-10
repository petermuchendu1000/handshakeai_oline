import { describe, expect, test } from 'vitest';
import { actorClaims, actorContextSchema, baseRoleFor, hasStaffRole, idempotencyScopeFor, systemActor, type ActorContext } from '../src/index';

const U = '0192f1c4-7a3e-7c21-9b8e-2f6d0c1a9e55';
const P = '0192f1c4-7a3e-7c21-9b8e-2f6d0c1a9e56';
const C = '0192f1c4-7a3e-7c21-9b8e-2f6d0c1a9e57';

const practitioner: ActorContext = { kind: 'practitioner', userId: U, practitionerId: P, correlationId: C, locale: 'en', timeZone: 'Europe/London', sessionId: U };

describe('ActorContext (00 §5.1)', () => {
  test('each actor kind carries the fields 00 §5.1 requires', () => {
    expect(actorContextSchema.safeParse(practitioner).success).toBe(true);
    expect(actorContextSchema.safeParse({ ...practitioner, practitionerId: undefined }).success).toBe(false);
    expect(actorContextSchema.safeParse(systemActor('pay.prepare_pay_run', C)).success).toBe(true);
    expect(actorContextSchema.safeParse({ ...systemActor('pay.prepare_pay_run', C), userId: U }).success).toBe(false);
    expect(actorContextSchema.safeParse({ ...practitioner, onBehalfOf: U }).success).toBe(false);
  });

  test('claims carry actor_kind, user_id, practitioner_id, session_id, aal plus sub and role', () => {
    expect(actorClaims(practitioner)).toEqual({ sub: U, role: 'authenticated', actor_kind: 'practitioner', user_id: U, practitioner_id: P, session_id: U, aal: null });
    const staff: ActorContext = { kind: 'staff', userId: U, staffRoles: [], sessionId: U, aal: 'aal2', correlationId: C, locale: 'en', timeZone: 'UTC' };
    expect(actorClaims(staff).aal).toBe('aal2');
    expect(actorContextSchema.safeParse(staff).success).toBe(true);
    expect(actorContextSchema.safeParse({ ...staff, aal: 'aal3' }).success).toBe(false);
  });

  test('base database role: anon, app_system for jobs, authenticated otherwise (00 §5.2)', () => {
    expect(baseRoleFor({ kind: 'anonymous', userId: null, correlationId: C, locale: 'en', timeZone: 'UTC' })).toBe('anon');
    expect(baseRoleFor(systemActor('platform.relay_outbox', C))).toBe('app_system');
    expect(baseRoleFor(practitioner)).toBe('authenticated');
  });

  // `ck_idempotency_keys__scope`: scope ~ '^(user|api_key):[0-9a-f-]{36}$' or scope = 'system'.
  const SCOPE = /^(user|api_key):[0-9a-f-]{36}$/;
  test('idempotency scope is the shape ck_idempotency_keys__scope accepts, never a bare id', () => {
    const staff: ActorContext = { kind: 'staff', userId: U, staffRoles: ['ts_lead'], sessionId: U, aal: 'aal2', correlationId: C, locale: 'en', timeZone: 'UTC' };
    const apiKey: ActorContext = { kind: 'api_key', userId: null, apiKeyId: P, labOrgId: U, correlationId: C, locale: 'en', timeZone: 'UTC' };
    expect(idempotencyScopeFor(staff)).toBe(`user:${U}`);
    expect(idempotencyScopeFor(practitioner)).toBe(`user:${U}`);
    expect(idempotencyScopeFor(apiKey)).toBe(`api_key:${P}`);
    // A job actor's scope is the literal `system`, never the job name, which would fail the constraint.
    expect(idempotencyScopeFor(systemActor('ops.recompute_claimability', C))).toBe('system');
    for (const actor of [staff, practitioner, apiKey]) expect(idempotencyScopeFor(actor)).toMatch(SCOPE);
    // No form exists for an anonymous caller, so none is invented: null, for the caller to refuse.
    expect(idempotencyScopeFor({ kind: 'anonymous', userId: null, correlationId: C, locale: 'en', timeZone: 'UTC' })).toBeNull();
  });

  test('hasStaffRole only for staff actors', () => {
    const staff: ActorContext = { kind: 'staff', userId: U, staffRoles: ['finance_approver'], correlationId: C, locale: 'en', timeZone: 'UTC' };
    expect(hasStaffRole(staff, 'finance_approver')).toBe(true);
    expect(hasStaffRole(staff, 'finance_preparer')).toBe(false);
    expect(hasStaffRole(practitioner, 'finance_approver')).toBe(false);
  });
});
