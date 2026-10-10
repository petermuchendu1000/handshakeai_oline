/**
 * The public-form bot check (23 §8). The rule under test is that nothing but an actual verification lets a public
 * write through — a forged token, an absent token and an unconfigured provider are all refused, and each is
 * distinguishable so the form can say which happened rather than silently dropping the submission.
 */
import { describe, expect, test, vi } from 'vitest';
import type { BotCheck } from '../../src/domain/ports';
import { botCheckPassed, verifyBotToken } from '../../src/flows/bot-check';

/** A provider that accepts exactly one token, the way Turnstile accepts exactly the one it issued. */
const provider = (valid: string): BotCheck => ({ verify: (token) => Promise.resolve(token === valid) });

describe('content.bot_check_never_passes_without_verification', () => {
  test('only the token the provider verifies passes', async () => {
    expect(await verifyBotToken(provider('real-token'), 'real-token', null)).toBe('passed');
  });

  test('a forged token is refused', async () => {
    expect(await verifyBotToken(provider('real-token'), 'forged', null)).toBe('failed');
  });

  test('an absent or blank token is refused without calling the provider', async () => {
    const verify = vi.fn(() => Promise.resolve(true));
    expect(await verifyBotToken({ verify }, null, null)).toBe('failed');
    expect(await verifyBotToken({ verify }, '', null)).toBe('failed');
    expect(await verifyBotToken({ verify }, '   ', null)).toBe('failed');
    expect(verify).not.toHaveBeenCalled();
  });

  test('merely POSTING the field does not pass: the old presence check would have let this through', async () => {
    // The whole exploit was `botCheckPassed: form.get('cf-turnstile-response') !== null`.
    expect(await verifyBotToken(provider('real-token'), 'anything-at-all', null)).toBe('failed');
  });

  test('an unconfigured provider is unavailable, never an implicit pass', async () => {
    expect(await verifyBotToken(null, 'real-token', null)).toBe('unavailable');
    expect(await verifyBotToken(null, null, null)).toBe('unavailable');
  });

  test('a provider that throws is unavailable, never a pass', async () => {
    const throwing: BotCheck = { verify: () => Promise.reject(new Error('network')) };
    expect(await verifyBotToken(throwing, 'real-token', null)).toBe('unavailable');
  });

  test('a provider that answers false is a failed check, not an unavailable one', async () => {
    expect(await verifyBotToken({ verify: () => Promise.resolve(false) }, 'token', null)).toBe('failed');
  });

  test('the caller IP is passed to the provider as Turnstile remoteip', async () => {
    const verify = vi.fn(() => Promise.resolve(true));
    await verifyBotToken({ verify }, 'token', '198.51.100.7');
    expect(verify).toHaveBeenCalledWith('token', '198.51.100.7');
  });

  test('only `passed` lets a public write through', () => {
    expect(botCheckPassed('passed')).toBe(true);
    expect(botCheckPassed('failed')).toBe(false);
    expect(botCheckPassed('unavailable')).toBe(false);
  });
});
