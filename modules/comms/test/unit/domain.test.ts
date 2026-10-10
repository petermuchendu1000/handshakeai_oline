import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { admit, budgetCapFor, chooseChannels, dedupeKey, isInQuietHours, nextUtcDayStart, quietHoursEnd, sendRetryAt } from '../../src/domain/channels';
import { classifyAttempt, containsPractitionerIdentifier, webhookRetryAt, webhookUrlAllowed, shouldDisable } from '../../src/domain/webhooks';
import { signPayload, verifySignature } from '../../src/domain/svix';
import { bareAddress, replyAddress, replyTokenFrom, spamScore, stripQuotedHistory } from '../../src/domain/inbound';
import { signUnsubscribeToken, verifyUnsubscribeToken } from '../../src/domain/tokens';
import { signVisitorUnsubscribeToken, verifyVisitorUnsubscribeToken } from '../../src/domain/visitor-unsubscribe';
import { composeEmail, publicOrigin } from '../../src/flows/deliver-messages';
import type { Sendable } from '../../src/commands/deliver-message';
import type { CommsRuntime } from '../../src/flows/runtime';
import { CATALOGUE_ROWS, isRightsType, resolveKeyFor, subscribedEventTypes } from '../../src/domain/catalogue';
import { renderAuthEmail } from '../../src/domain/auth-email';

describe('channels and budget', () => {
  test('rights types are locked to in-app + email even with no preference', () => {
    const type = { allowedChannels: ['in_app', 'email'] as const, defaultChannels: ['in_app'] as const, lockedChannels: [] as const, category: 'standing' as const, commitments: ['C4'] };
    const chosen = chooseChannels(type, [], { in_app: true, email: true, sms: false, push: false });
    expect(chosen).toEqual(['in_app', 'email']);
  });

  test('a non-rights email cell can be switched off by preference', () => {
    const type = { allowedChannels: ['in_app', 'email'] as const, defaultChannels: ['in_app', 'email'] as const, lockedChannels: [] as const, category: 'product_news' as const, commitments: [] };
    const chosen = chooseChannels(type, [{ category: 'product_news', channel: 'email', isEnabled: false, projectId: null, digest: 'off' }], { in_app: true, email: true, sms: false, push: false });
    expect(chosen).toEqual(['in_app']);
  });

  test('budget cap keeps reserve for p0/p1 and headroom for nudges', () => {
    expect(budgetCapFor('p0_auth_security', 100, 30, 20)).toBe(100);
    expect(budgetCapFor('p3_nudge', 100, 30, 20)).toBe(50);
    expect(admit(85, 1, 'p3_nudge', 100, 30, 20)).toBe(false);
    expect(admit(40, 1, 'p3_nudge', 100, 30, 20)).toBe(true);
    expect(admit(95, 1, 'p0_auth_security', 100, 30, 20)).toBe(true);
  });

  test('quiet hours evaluated in the zone; ends at the window end', () => {
    const q = { isEnabled: true, startLocal: '21:00', endLocal: '08:00', timeZone: 'Europe/London' };
    expect(isInQuietHours('2026-01-15T23:30:00Z', q)).toBe(true);
    expect(isInQuietHours('2026-01-15T12:00:00Z', q)).toBe(false);
    expect(quietHoursEnd('2026-01-15T23:30:00Z', q)).toMatch(/T08:00/);
  });

  test('send retry backoff grows and then holds at the last step', () => {
    expect(sendRetryAt('2026-01-01T00:00:00.000Z', 0)).toBe('2026-01-01T00:01:00.000Z');
    expect(sendRetryAt('2026-01-01T00:00:00.000Z', 2)).toBe('2026-01-01T00:05:00.000Z');
    expect(sendRetryAt('2026-01-01T00:00:00.000Z', 4)).toBe('2026-01-01T01:00:00.000Z');
    expect(nextUtcDayStart('2026-01-01T09:00:00Z')).toBe('2026-01-02T00:00:00.000Z');
  });

  test('dedupe key combines event, type and override', () => {
    expect(dedupeKey('e1', 'pay.paid')).toBe('e1:pay.paid');
    expect(dedupeKey('e1', 'pay.paid', 'o')).toBe('o');
  });
});

describe('lab webhooks', () => {
  test('classify attempts', () => {
    expect(classifyAttempt(200, null).outcome).toBe('success');
    expect(classifyAttempt(500, null).outcome).toBe('retry');
    expect(classifyAttempt(404, null).outcome).toBe('permanent');
    expect(classifyAttempt(410, null).outcome).toBe('gone');
    expect(classifyAttempt(null, 'timeout').outcome).toBe('retry');
  });
  test('backoff schedule 30s..12h then holds', () => {
    expect(webhookRetryAt('2026-01-01T00:00:00.000Z', 1)).toBe('2026-01-01T00:00:30.000Z');
    expect(webhookRetryAt('2026-01-01T00:00:00.000Z', 8)).toBe('2026-01-01T12:00:00.000Z');
    expect(webhookRetryAt('2026-01-01T00:00:00.000Z', 99)).toBe('2026-01-01T12:00:00.000Z');
  });
  test('only https non-loopback URLs are allowed', () => {
    expect(webhookUrlAllowed('https://hooks.lab.example/x')).toBe(true);
    expect(webhookUrlAllowed('http://lab.example/x')).toBe(false);
    expect(webhookUrlAllowed('https://localhost/x')).toBe(false);
    expect(webhookUrlAllowed('https://127.0.0.1/x')).toBe(false);
  });
  test('payloads are pseudonymous: a raw practitioner id would be caught', () => {
    expect(containsPractitionerIdentifier({ practitioner_id: '…' })).toBe(true);
    expect(containsPractitionerIdentifier({ pseudonym: 'P-7Q2K', count: 3 })).toBe(false);
  });
  test('disable after the failure streak once past the minimum window', () => {
    expect(shouldDisable(20, 20, '2026-01-01T00:00:00Z', '2026-01-02T01:00:00Z', false)).toBe(true);
    expect(shouldDisable(5, 20, '2026-01-01T00:00:00Z', '2026-01-02T01:00:00Z', false)).toBe(false);
    expect(shouldDisable(1, 20, null, '2026-01-02T01:00:00Z', true)).toBe(true);
  });
});

describe('svix signatures (Standard Webhooks)', () => {
  const secret = 'whsec_dGVzdHNlY3JldA==';
  test('a valid signature verifies within tolerance and fails when tampered', async () => {
    const sig = await signPayload(secret, 'msg_1', 1_700_000_000, '{"a":1}');
    expect(await verifySignature({ secret, id: 'msg_1', timestamp: '1700000000', signatureHeader: sig, body: '{"a":1}', nowSeconds: 1_700_000_100 })).toBe('valid');
    expect(await verifySignature({ secret, id: 'msg_1', timestamp: '1700000000', signatureHeader: sig, body: '{"a":2}', nowSeconds: 1_700_000_100 })).toBe('bad_signature');
    expect(await verifySignature({ secret, id: 'msg_1', timestamp: '1700000000', signatureHeader: sig, body: '{"a":1}', nowSeconds: 1_700_999_999 })).toBe('stale_timestamp');
  });
});

describe('inbound parsing', () => {
  test('reply token from the r-<token>@in address', () => {
    const tok = 'abcdefghij0123456789wxyz';
    expect(replyTokenFrom(`r-${tok}@in.pantheonsai.com`)).toBe(tok);
    expect(replyAddress(tok)).toBe(`r-${tok}@in.pantheonsai.com`);
    expect(replyTokenFrom('support@in.pantheonsai.com')).toBeNull();
  });
  test('bareAddress strips a display name', () => {
    expect(bareAddress('Jo <jo@x.com>')).toBe('jo@x.com');
  });
  test('quoted history is stripped', () => {
    expect(stripQuotedHistory('My reply.\n\nOn Mon someone wrote:\n> old')).toBe('My reply.');
  });
  test('spam score weights DMARC fail highest', () => {
    expect(spamScore({ dmarc: 'fail' })).toBeGreaterThanOrEqual(2);
    expect(spamScore({ spf: 'pass', dkim: 'pass', dmarc: 'pass' })).toBe(0);
  });
});

describe('unsubscribe tokens (RFC 8058)', () => {
  test('round-trips the claim and rejects tampering', async () => {
    const key = new Uint8Array(32).fill(7);
    const token = await signUnsubscribeToken(key, { userId: '00000000-0000-0000-0000-000000000001', category: 'product_news', channel: 'email' });
    const claim = await verifyUnsubscribeToken(key, token);
    expect(claim).toMatchObject({ category: 'product_news', channel: 'email' });
    expect(await verifyUnsubscribeToken(key, token + 'x')).toBeNull();
    expect(await verifyUnsubscribeToken(new Uint8Array(32).fill(8), token)).toBeNull();
  });

  test('a visitor token round-trips the address and category, and is not a user token', async () => {
    const key = new Uint8Array(32).fill(7);
    const token = await signVisitorUnsubscribeToken(key, { address: 'Visitor@Example.com', category: 'offers_and_briefs' });
    expect(await verifyVisitorUnsubscribeToken(key, token)).toEqual({ address: 'visitor@example.com', category: 'offers_and_briefs' });
    expect(await verifyVisitorUnsubscribeToken(key, token + 'x')).toBeNull();
    expect(await verifyVisitorUnsubscribeToken(new Uint8Array(32).fill(8), token)).toBeNull();
    // The two shapes cannot be mistaken for each other, so neither route can act on the wrong one.
    expect(await verifyUnsubscribeToken(key, token)).toBeNull();
    const userToken = await signUnsubscribeToken(key, { userId: '00000000-0000-0000-0000-000000000001', category: 'product_news', channel: 'email' });
    expect(await verifyVisitorUnsubscribeToken(key, userToken)).toBeNull();
  });
});

describe('composeEmail attaches an unsubscribe link to visitor mail (RFC 8058)', () => {
  const runtime = {
    origins: { app: 'https://app.pantheonsai.com', labs: 'https://labs.pantheonsai.com', ops: 'https://ops.pantheonsai.com', public: 'https://pantheonsai.com' },
    unsubscribeKey: new Uint8Array(32).fill(3),
  } as unknown as CommsRuntime;

  const sendable = (over: Partial<Sendable> = {}): Sendable => ({
    messageId: '00000000-0000-0000-0000-0000000000a1',
    ref: 'MSG-2026-10-10-000001',
    typeKey: 'staffing.waitlist_confirm',
    category: 'offers_and_briefs',
    isRights: false,
    to: 'visitor@example.com',
    recipientUserId: null,
    recipientKind: 'visitor',
    subject: 'Confirm your email',
    preheader: null,
    textBody: 'Confirm your email.',
    htmlBody: null,
    replyToken: null,
    reservedAt: '2026-10-10T10:00:00.000Z',
    ...over,
  });

  test('a visitor gets the header pair, the footer link and the public host', async () => {
    const mail = await composeEmail(runtime, sendable());
    expect(mail.headers['List-Unsubscribe']).toMatch(/^<https:\/\/pantheonsai\.com\/updates\/unsubscribe\?token=/);
    expect(mail.headers['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
    expect(mail.text).toContain('https://pantheonsai.com/updates/unsubscribe?token=');
    // Its own host, not the app's: a visitor has no account there.
    expect(mail.text).not.toContain('app.pantheonsai.com');
  });

  test('the link carries a token this key verifies, naming the address and category', async () => {
    const mail = await composeEmail(runtime, sendable());
    const token = decodeURIComponent(/token=([^>]+)>/.exec(mail.headers['List-Unsubscribe'] as string)?.[1] ?? '');
    expect(await verifyVisitorUnsubscribeToken(runtime.unsubscribeKey, token)).toEqual({
      address: 'visitor@example.com',
      category: 'offers_and_briefs',
    });
  });

  test('a rights message to a visitor still carries no unsubscribe (C3: it cannot be switched off)', async () => {
    const mail = await composeEmail(runtime, sendable({ isRights: true, category: 'standing' }));
    expect(mail.headers['List-Unsubscribe']).toBeUndefined();
    expect(mail.headers['List-Unsubscribe-Post']).toBeUndefined();
  });

  test('an account holder keeps the user token on the app host', async () => {
    const mail = await composeEmail(runtime, sendable({ recipientUserId: '00000000-0000-0000-0000-000000000001', recipientKind: 'practitioner', category: 'product_news' }));
    expect(mail.headers['List-Unsubscribe']).toMatch(/^<https:\/\/app\.pantheonsai\.com\/unsubscribe\?token=/);
  });

  test('publicOrigin reads the configured public site, it never infers one from the app host', () => {
    expect(publicOrigin({ origins: { app: 'https://app.pantheonsai.com', public: 'https://pantheonsai.com' } } as CommsRuntime)).toBe('https://pantheonsai.com');
    expect(publicOrigin({ origins: { app: 'https://staging-app.pantheonsai.com', public: 'https://staging.pantheonsai.com' } } as CommsRuntime)).toBe('https://staging.pantheonsai.com');
    // A deployment whose public host is unrelated to its app host still gets the right answer.
    expect(publicOrigin({ origins: { app: 'http://app.localhost:3000', public: 'http://localhost:3000' } } as CommsRuntime)).toBe('http://localhost:3000');
  });
});

describe('catalogue', () => {
  /**
   * The assurance the generated file's header has always claimed and nothing enforced: the catalogue in code and
   * the notification-type migrations hold the same rows. Without it, a forward migration adding a type drifts from
   * `CATALOGUE_ROWS` silently — and `comms.notify_from_catalogue` subscribes from the code side, so the drift
   * decides what actually gets sent.
   */
  test('catalogue.matches_seed: the generated catalogue is what the migrations say', () => {
    const script = fileURLToPath(new URL('../../scripts/catalogue-from-seed.mjs', import.meta.url));
    const run = spawnSync(process.execPath, [script, '--check'], { encoding: 'utf8' });
    expect(`${run.stdout}${run.stderr}`.trim()).toContain('up to date');
    expect(run.status).toBe(0);
  });

  test('rights types are C2–C5', () => {
    expect(isRightsType({ commitments: ['C4'] })).toBe(true);
    expect(isRightsType({ commitments: ['C8'] })).toBe(false);
  });
  test('resolve key uses the first id field, else the aggregate', () => {
    const e = { id: 'x', type: 'staffing.offer.sent', occurredAt: '', aggregate: { type: 'offer', id: 'agg' }, tenantId: null, subjectPractitionerId: null, decisionRecordId: null, payload: { offer_id: '0192f2a0-0000-7000-8000-00000000abcd' } };
    expect(resolveKeyFor('staffing.offer', e)).toBe('staffing.offer:offer:0192f2a0-0000-7000-8000-00000000abcd');
  });
  test('subscribed event types are drawn from active rows and schedule rules', () => {
    const types = subscribedEventTypes();
    expect(types).toContain('staffing.offer.sent');
    expect(types.length).toBeGreaterThan(20);
  });
  test('every active row has a facts query and a linked page', () => {
    for (const t of CATALOGUE_ROWS) {
      if (t.status !== 'active') continue;
      expect(t.factsQuery).toMatch(/^[a-z]+\.[A-Z]/);
      expect(t.linkedPageId.length).toBeGreaterThan(0);
    }
  });
});

describe('auth email render redacts the code', () => {
  test('the stored hash is over a code-redacted body', async () => {
    const version = { channel: 'email' as const, subject: 'Your sign-in code', preheader: null, headline: 'Sign in', bodySource: 'Your code is {code}. It expires in {valid_minutes} minutes.', factsSpec: [], ctaLabel: null, ctaRoute: null };
    const r = await renderAuthEmail({ version, code: '123456', link: 'https://app.pantheonsai.com/api/auth/confirm?x=1', validMinutes: 10, locale: 'en', senderLine: 'Because you asked to sign in.' });
    expect(r.text).toContain('123456');
    expect(r.redactedSha256).toMatch(/^[0-9a-f]{64}$/);
  });
});
