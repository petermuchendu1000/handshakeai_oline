/**
 * Upstream contract conformance for module 17 (33 §7.1).
 *
 * 17 imports the owner's descriptor wherever one is published, so a drift is a build break rather than a runtime
 * failure on a live surface. These tests guard the two queries where that is not yet possible: they are declared
 * locally, against a shape nobody validates, which is precisely the state that lets a shape rot unseen. Each test
 * fails the day its owner publishes, which is the signal to delete the local copy and import it.
 */
import { describe, expect, test } from 'vitest';
import * as Profile from '@pantheons/contracts/profile';
import * as Work from '@pantheons/contracts/work';
import { ProfileGetWorkAuthorisation, WorkListClosedSessions } from '../../src/infra/upstream';

const names = (owner: Record<string, unknown>): string[] =>
  Object.values(owner)
    .filter((v): v is { name: string } => typeof v === 'object' && v !== null && 'name' in v && typeof (v as { name: unknown }).name === 'string')
    .map((d) => d.name);

describe('queries 17 calls that no owner publishes yet', () => {
  /**
   * 11 publishes the work-authorisation declaration only inside `GetVerificationStatus`, which also carries
   * identity (document country, failure codes, handoff state, manual-review reasons), credentials and background
   * checks. 17 needs two declared countries. Reading the wide query would hand the pay module
   * identity-verification detail it has no reason to hold, so the gap stays open on data-minimisation grounds
   * (C15) — the wide query is available, and is the wrong contract.
   */
  test('profile.GetWorkAuthorisation — 11 owes a narrow query; do not switch to the wide one', () => {
    expect(names(Profile)).not.toContain('profile.GetWorkAuthorisation');
    expect(ProfileGetWorkAuthorisation.name).toBe('profile.GetWorkAuthorisation');
    // 17 asks for the two countries and nothing else. If this ever grows, say why in the descriptor's comment.
    expect(Object.keys(ProfileGetWorkAuthorisation.output.shape).sort()).toStrictEqual(['residenceCountry', 'taxResidenceCountry']);
    // The wide query is published, and is deliberately not what 17 reads.
    expect(names(Profile)).toContain('profile.GetVerificationStatus');
    expect(ProfileGetWorkAuthorisation).not.toBe(Profile.GetVerificationStatus);
  });

  test('work.ListClosedSessions — 15 owes it; the work-log reconciliation reports nothing until then', () => {
    expect(names(Work)).not.toContain('work.ListClosedSessions');
    expect(WorkListClosedSessions.name).toBe('work.ListClosedSessions');
  });
});

describe('a missing declaration never becomes a guessed country', () => {
  test('both countries are nullable, so "declared but blank" stays distinguishable from a value', () => {
    const parsed = ProfileGetWorkAuthorisation.output.safeParse({ residenceCountry: null, taxResidenceCountry: null });
    expect(parsed.success).toBe(true);
    // A payee row is only created from a real country (§3.11): null means accrue now, create the payee later.
    expect(parsed.success && parsed.data.residenceCountry).toBeNull();
  });
});
