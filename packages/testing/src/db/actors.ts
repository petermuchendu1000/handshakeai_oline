/**
 * Actors and fixture values for real-Postgres tests. IDs are fresh UUIDs per call (tests share one database, rolled
 * back, so collisions would only come from reuse); hashes are deterministic 64-hex strings, never real personal
 * data (33 §3.5 canaries).
 */
import { systemActor, type ActorContext, type AssuranceLevel, type SchemaName, type StaffRole } from '@pantheons/kernel';

export interface FixtureIds {
  readonly userId: string;
  readonly sessionId: string;
  readonly correlationId: string;
}

export function fixtureIds(): FixtureIds {
  return { userId: crypto.randomUUID(), sessionId: crypto.randomUUID(), correlationId: crypto.randomUUID() };
}

/** A deterministic 64-hex value for a seed (email/IP/nonce hashes in fixtures). */
export function hex64(seed: string): string {
  let out = '';
  for (let i = 0; out.length < 64; i += 1) out += (seed.charCodeAt(i % seed.length) * (i + 7)).toString(16).padStart(2, '0');
  return out.slice(0, 64);
}

const base = (correlationId: string): Pick<ActorContext, 'correlationId' | 'locale' | 'timeZone'> => ({ correlationId, locale: 'en', timeZone: 'UTC' });

export const dbActors = {
  anonymous(correlationId: string = crypto.randomUUID()): ActorContext {
    return { kind: 'anonymous', userId: null, ...base(correlationId) };
  },
  /** A signed-in practitioner; `ids` must name a real user and session context (e.g. after IAM's CompleteSignIn). */
  practitioner(ids: FixtureIds & { practitionerId: string }, aal: AssuranceLevel = 'aal1'): ActorContext {
    return { kind: 'practitioner', userId: ids.userId, practitionerId: ids.practitionerId, sessionId: ids.sessionId, aal, ...base(ids.correlationId) };
  },
  labMember(ids: FixtureIds & { labOrgId: string }, aal: AssuranceLevel = 'aal1'): ActorContext {
    return { kind: 'lab_member', userId: ids.userId, labOrgId: ids.labOrgId, sessionId: ids.sessionId, aal, ...base(ids.correlationId) };
  },
  /** Staff permission policies (`app.staff_can`) pass only with `aal2`, the default here. */
  staff(ids: FixtureIds, roles: readonly StaffRole[], aal: AssuranceLevel = 'aal2'): ActorContext {
    return { kind: 'staff', userId: ids.userId, staffRoles: roles, sessionId: ids.sessionId, aal, ...base(ids.correlationId) };
  },
  system(job: `${SchemaName}.${string}`, correlationId: string = crypto.randomUUID()): ActorContext {
    return systemActor(job, correlationId);
  },
};
