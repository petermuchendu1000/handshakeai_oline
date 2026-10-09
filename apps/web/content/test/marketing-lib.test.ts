import { describe, expect, it } from 'vitest';
import { combinedClaimability, commitmentClaimability } from '../../app/(marketing)/_lib/commitments';
import { isFormName, notOpenLocation } from '../../app/(marketing)/_lib/forms';
import { COMMITMENT_IDS } from '../schema';

describe('copy gates fail closed', () => {
  it('every commitment is pre-live until the Commitment Register exists', () => {
    for (const c of COMMITMENT_IDS) expect(commitmentClaimability(c)).not.toBe('claimed');
    expect(combinedClaimability(['C2', 'C4', 'C5'])).toBe('not_claimable');
  });
});

describe('not-open form endpoint helpers', () => {
  it('accepts known forms only', () => {
    expect(isFormName('waitlist')).toBe(true);
    expect(isFormName('anything')).toBe(false);
  });
  it('redirects to the originating page with the not-open status', () => {
    expect(notOpenLocation('/panels/law/notify')).toBe('/panels/law/notify?status=not-open#form');
  });
  it('refuses open redirects and odd paths', () => {
    for (const bad of ['//evil.example', 'https://evil.example', '/x?y=1', '/x/../../y', 42, null]) {
      expect(notOpenLocation(bad)).toBe('/?status=not-open#form');
    }
  });
});
