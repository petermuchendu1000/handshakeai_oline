/**
 * The pure rules of the rest of module 10 (L1; 33 §7.3): phone contact points, the C5 closure guard, the C16
 * staff-access rules and the two code-declared registries. Literals only — no clock, no database.
 */
import { describe, expect, test } from 'vitest';
import { closureBlockers, closureStatusFor, confirmationMatches, mayExecute } from '../../src/domain/closure';
import { canonicalPhoneCode, checkPhoneChallenge, generatePhoneCode, maskPhone, normalisePhone, phoneInputSchema } from '../../src/domain/phone';
import { ERASER_MODULES, EXPORTER_MODULES, exportQueryName, outstandingErasers } from '../../src/domain/registries';
import {
  checkApprover,
  breakGlassTooLong,
  grantState,
  grantTooLong,
  needsDifferentTeam,
  needsTwoPeople,
  requiresListedClients,
  scopeTooBroad,
  widensRequest,
} from '../../src/domain/staff-access';

const NOW = '2026-10-16T09:00:00.000Z';

describe('phone contact points (E-09; I-10-11)', () => {
  test('iam.phone_not_auth_factor: the phone module exposes no authentication path at all', async () => {
    // A phone number can be normalised, masked, challenged and checked — and nothing here returns a session,
    // a factor or an assurance level. If this ever changes, the export list below changes with it.
    const phone = await import('../../src/domain/phone');
    expect(Object.keys(phone).sort()).toEqual(
      [
        'E164_PATTERN',
        'PHONE_CHANNELS',
        'canonicalPhoneCode',
        'checkPhoneChallenge',
        'generatePhoneCode',
        'maskPhone',
        'normalisePhone',
        'phoneCodeSchema',
        'phoneInputSchema',
      ].sort(),
    );
  });

  test('only E.164 is accepted, and separators are stripped first', () => {
    expect(phoneInputSchema.safeParse('+44 7700 900-123').success).toBe(true);
    expect(normalisePhone('+44 (7700) 900.123')).toBe('+447700900123');
    expect(phoneInputSchema.safeParse('07700900123').success).toBe(false);
    expect(phoneInputSchema.safeParse('+0447700900123').success).toBe(false);
    expect(phoneInputSchema.safeParse('+44770').success).toBe(false);
  });

  test('a masked number shows the last four digits only', () => {
    expect(maskPhone('+447700900123')).toContain('0123');
    expect(maskPhone('+447700900123')).not.toContain('7700900');
    expect(maskPhone('')).toBe('••••');
  });

  test('a code is six digits, keeps leading zeros and is canonicalised before hashing', () => {
    expect(generatePhoneCode(() => 0)).toBe('000000');
    expect(generatePhoneCode(() => 0.1234567)).toHaveLength(6);
    expect(generatePhoneCode(() => 0.999999999)).toBe('999999');
    expect(canonicalPhoneCode('12 34-56')).toBe('123456');
  });

  test('a challenge is consumed, expired or locked before the code is ever compared', () => {
    const live = { codeSha256: 'a'.repeat(64), attemptCount: 0, expiresAt: '2026-10-16T09:10:00.000Z', consumedAt: null };
    expect(checkPhoneChallenge(live, 'a'.repeat(64), NOW, 5)).toBe('verified');
    expect(checkPhoneChallenge(live, 'b'.repeat(64), NOW, 5)).toBe('invalid');
    expect(checkPhoneChallenge({ ...live, consumedAt: NOW }, 'a'.repeat(64), NOW, 5)).toBe('consumed');
    expect(checkPhoneChallenge({ ...live, expiresAt: '2026-10-16T08:59:00.000Z' }, 'a'.repeat(64), NOW, 5)).toBe('expired');
    expect(checkPhoneChallenge({ ...live, attemptCount: 5 }, 'a'.repeat(64), NOW, 5)).toBe('locked');
  });
});

describe('the C5 closure guard (I-10-01)', () => {
  const available = { available: true as const, owed: [], holds: [], nextPayOn: null };
  const noPlacements = { available: true as const, activeCount: 0 };

  test('iam.closure_fails_closed_when_pay_unknown: an unanswered pay query blocks', () => {
    const blockers = closureBlockers({ available: false, owed: [], holds: [], nextPayOn: null }, noPlacements);
    expect(blockers.map((b) => b.kind)).toEqual(['pay_unknown']);
    expect(closureStatusFor(blockers)).toBe('blocked');
  });

  test('iam.closure_blocked_while_pay_owed: owed and held amounts each block, in two currencies', () => {
    const blockers = closureBlockers(
      {
        available: true,
        owed: [
          { owedMinor: '1200', currency: 'GBP' },
          { owedMinor: '900', currency: 'EUR' },
          { owedMinor: '0', currency: 'USD' },
        ],
        holds: [{ amountMinor: '4000', currency: 'GBP', accountReviewRef: 'AR-1182', reviewBy: '2026-11-01' }],
        nextPayOn: '2026-11-02',
      },
      noPlacements,
    );
    expect(blockers.map((b) => b.kind)).toEqual(['pay_owed', 'pay_owed', 'pay_held']);
    expect(closureStatusFor(blockers)).toBe('blocked');
  });

  test('nothing owed and no engagement means the deletion is scheduled', () => {
    expect(closureStatusFor(closureBlockers(available, noPlacements))).toBe('scheduled');
  });

  test('an unanswered placement query blocks too (fail closed, AP11)', () => {
    const blockers = closureBlockers(available, { available: false, activeCount: 0 });
    expect(blockers.map((b) => b.kind)).toEqual(['engagements_unknown']);
  });

  test('the typed confirmation is intent, not a spelling drill', () => {
    expect(confirmationMatches(' Delete ')).toBe(true);
    expect(confirmationMatches('DELETE')).toBe(true);
    expect(confirmationMatches('delete my account')).toBe(false);
    expect(confirmationMatches('')).toBe(false);
  });

  test('a closure executes only once the cooling-off has ended and it is still scheduled', () => {
    expect(mayExecute('scheduled', '2026-10-16T08:00:00.000Z', NOW)).toBe(true);
    expect(mayExecute('scheduled', '2026-10-16T10:00:00.000Z', NOW)).toBe(false);
    expect(mayExecute('blocked', '2026-10-16T08:00:00.000Z', NOW)).toBe(false);
    expect(mayExecute('cancelled', '2026-10-16T08:00:00.000Z', NOW)).toBe(false);
  });
});

describe('the C16 staff-access rules (I-10-02, I-10-03)', () => {
  test('iam.grant_above_read_requires_two_people: any verb above reading needs two people', () => {
    expect(needsTwoPeople(['accounts:read_masked', 'support:read'], false)).toBe(false);
    expect(needsTwoPeople(['accounts:read_masked', 'projects:decide'], false)).toBe(true);
    expect(needsTwoPeople(['support:read'], true)).toBe(true);
  });

  test('iam.scope_too_broad: content, PII reveal and decisions must list their tenants', () => {
    expect(requiresListedClients(['content:read'])).toBe(true);
    expect(requiresListedClients(['accounts:reveal_pii'])).toBe(true);
    expect(requiresListedClients(['projects:decide'])).toBe(true);
    // 24's own ticket data is not a tenant's, which is why support_agent may route across all clients.
    expect(requiresListedClients(['support:reveal_pii', 'accounts:read_masked'])).toBe(false);
    expect(scopeTooBroad('delivery_lead', ['content:read'], 'all')).toBe(true);
    expect(scopeTooBroad('delivery_lead', ['content:read'], 'listed')).toBe(false);
    expect(scopeTooBroad('security_admin', ['accounts:reveal_pii'], 'all')).toBe(false);
  });

  test('iam.grant_capped_at_max_days and the break-glass cap', () => {
    expect(grantTooLong(90, 90)).toBe(false);
    expect(grantTooLong(91, 90)).toBe(true);
    expect(grantTooLong(0, 90)).toBe(true);
    expect(breakGlassTooLong(4, 4)).toBe(false);
    expect(breakGlassTooLong(5, 4)).toBe(true);
  });

  test('an approver may narrow a request and never widen it', () => {
    const requested = { clientScope: 'listed' as const, clientLabOrgIds: ['a', 'b'], fieldScope: 'listed' as const, fieldIds: ['f1'], days: 30 };
    expect(widensRequest(requested, { ...requested, clientLabOrgIds: ['a'], days: 7 })).toBe(false);
    expect(widensRequest(requested, { ...requested, days: 31 })).toBe(true);
    expect(widensRequest(requested, { ...requested, clientScope: 'all', clientLabOrgIds: [] })).toBe(true);
    expect(widensRequest(requested, { ...requested, clientLabOrgIds: ['a', 'c'] })).toBe(true);
    expect(widensRequest(requested, { ...requested, fieldIds: ['f1', 'f2'] })).toBe(true);
  });

  test('iam.no_self_grant and iam.same_approver, including the different-team rule', () => {
    const base = { granteeStaffMemberId: 'g', approverStaffMemberId: 'a', firstApproverStaffMemberId: null, roleCode: 'delivery_lead', approverTeam: 'delivery', firstApproverTeam: null };
    expect(checkApprover(base)).toBeNull();
    expect(checkApprover({ ...base, approverStaffMemberId: 'g' })).toBe('self_grant');
    expect(checkApprover({ ...base, firstApproverStaffMemberId: 'a' })).toBe('same_approver');
    expect(needsDifferentTeam('finance_approver')).toBe(true);
    expect(needsDifferentTeam('delivery_lead')).toBe(false);
    expect(
      checkApprover({ ...base, roleCode: 'finance_approver', firstApproverStaffMemberId: 'b', firstApproverTeam: 'delivery' }),
    ).toBe('same_team');
    expect(
      checkApprover({ ...base, roleCode: 'finance_approver', firstApproverStaffMemberId: 'b', firstApproverTeam: 'finance' }),
    ).toBeNull();
  });

  test('the derived state of an append-only grant', () => {
    const live = { startsAt: '2026-10-16T08:00:00.000Z', expiresAt: '2026-11-16T08:00:00.000Z', revoked: false, superseded: false, now: NOW };
    expect(grantState(live)).toBe('active');
    expect(grantState({ ...live, startsAt: '2026-10-17T08:00:00.000Z' })).toBe('scheduled');
    expect(grantState({ ...live, expiresAt: '2026-10-16T08:30:00.000Z' })).toBe('expired');
    expect(grantState({ ...live, superseded: true })).toBe('superseded');
    // Revocation wins over everything: it is the fact that someone ended the access.
    expect(grantState({ ...live, revoked: true, superseded: true })).toBe('revoked');
  });
});

describe('the code-declared registries (35 R-123, R-125)', () => {
  test('iam.closure_closed_only_with_all_receipts: a module with no receipt is outstanding', () => {
    expect(outstandingErasers([...ERASER_MODULES])).toEqual([]);
    expect(outstandingErasers(['iam'])).toEqual(ERASER_MODULES.filter((m) => m !== 'iam'));
    expect(outstandingErasers([])).toEqual([...ERASER_MODULES]);
  });

  test('every eraser and exporter is a schema name, and IAM is on both lists', () => {
    expect(ERASER_MODULES).toContain('iam');
    expect(EXPORTER_MODULES).toContain('iam');
    expect(new Set(ERASER_MODULES).size).toBe(ERASER_MODULES.length);
    expect(new Set(EXPORTER_MODULES).size).toBe(EXPORTER_MODULES.length);
    expect(exportQueryName('profile')).toBe('profile.ExportPractitionerData');
  });
});
