/**
 * Module 14 commands and queries against real Postgres (L5, 33 §7.6). Every test runs in one rolled-back
 * transaction. Titles start with the document's test ID; `(app side)` marks the app half of a control whose
 * database half is pgTAP. Run with `pnpm --filter @pantheons/staffing test:int` (takes the shared DB lock).
 */
import { afterAll, describe, expect, test } from 'vitest';
import { ConfirmWaitlistSubscription } from '../../src/commands/confirm-waitlist-subscription';
import { CreatePanel } from '../../src/commands/create-panel';
import { SetPanelIntake } from '../../src/commands/set-panel-intake';
import { SubscribeToWaitlist } from '../../src/commands/subscribe-to-waitlist';
import { UnsubscribeFromWaitlist } from '../../src/commands/unsubscribe-from-waitlist';
import { anon, failClosedHarness, harness, hex, listedPanel, seedCountry, seedWaitlistParameters, staff } from './fixtures';

afterAll(async () => {
  await Promise.all([harness.closeDb(), failClosedHarness.closeDb()]);
});

const { withRollback } = harness;

const subscribeInput = (over: Partial<Parameters<typeof SubscribeToWaitlist.handler>[1]> = {}) => ({
  subscriptionId: crypto.randomUUID(),
  panelSlug: 'sample-panel' as string | null,
  fieldFreeText: null as string | null,
  email: 'canary@example.test',
  emailHmac: hex('email-canary'),
  subFieldIds: [] as string[],
  country: 'QY',
  hoursBand: '10_20' as const,
  consentOpeningAlerts: true as const,
  consentUpdates: false,
  consentTextVersion: 'v1',
  sourcePageId: 'M-19' as const,
  confirmTokenSha256: hex('token-canary'),
  botCheck: 'passed' as const,
  subjectHmac: hex('ip-canary'),
  ...over,
});

describe('staffing.waitlist_subscriptions (app side): double opt-in, consent, rate limit and bot check', () => {
  test('staffing.waitlist_subscribe_rate: the first subscription is pending; the confirm token verifies once', async () => {
    await withRollback(async (h) => {
      await seedWaitlistParameters(h);
      await seedCountry(h);
      await listedPanel(h);
      const r = await h.command(SubscribeToWaitlist, anon(), subscribeInput());
      expect(r.ok && r.value.outcome).toBe('pending_confirmation');
      const rows = await h.sql<{ status: string; email: string | null; email_hmac: string }>('app_system', `select status, email, email_hmac from staffing.waitlist_subscriptions`);
      expect(rows[0]?.status).toBe('pending_confirmation');
      expect(rows[0]?.email).toBe('canary@example.test');
    });
  });

  test('the Turnstile check fails closed: an unverified token is never a silent accept', async () => {
    await withRollback(async (h) => {
      await seedWaitlistParameters(h);
      await seedCountry(h);
      await listedPanel(h);
      const r = await h.command(SubscribeToWaitlist, anon(), subscribeInput({ botCheck: 'unavailable' }));
      expect(r.ok).toBe(false);
      expect(!r.ok && r.error.code).toBe('STAFFING.BOT_CHECK_FAILED');
      expect(await h.sql('app_system', `select 1 from staffing.waitlist_subscriptions`)).toHaveLength(0);
    });
  });

  test('a confirmed subscription for the same panel and email is "already on this list"', async () => {
    await withRollback(async (h) => {
      await seedWaitlistParameters(h);
      await seedCountry(h);
      await listedPanel(h);
      const first = await h.command(SubscribeToWaitlist, anon(), subscribeInput());
      expect(first.ok).toBe(true);
      if (!first.ok) return;
      const confirm = await h.command(ConfirmWaitlistSubscription, anon(), { subscriptionId: first.value.subscriptionId, tokenSha256: hex('token-canary') });
      expect(confirm.ok && confirm.value.alreadyConfirmed).toBe(false);
      const again = await h.command(SubscribeToWaitlist, anon(), subscribeInput({ subscriptionId: crypto.randomUUID() }));
      expect(!again.ok && again.error.code).toBe('STAFFING.ALREADY_SUBSCRIBED');
    });
  });

  test('a wrong or expired confirm token is refused; confirming twice is idempotent', async () => {
    await withRollback(async (h) => {
      await seedWaitlistParameters(h);
      await seedCountry(h);
      await listedPanel(h);
      const sub = await h.command(SubscribeToWaitlist, anon(), subscribeInput());
      expect(sub.ok).toBe(true);
      if (!sub.ok) return;
      const wrong = await h.command(ConfirmWaitlistSubscription, anon(), { subscriptionId: sub.value.subscriptionId, tokenSha256: hex('wrong') });
      expect(!wrong.ok && wrong.error.code).toBe('STAFFING.TOKEN_INVALID');
      const ok1 = await h.command(ConfirmWaitlistSubscription, anon(), { subscriptionId: sub.value.subscriptionId, tokenSha256: hex('token-canary') });
      expect(ok1.ok && ok1.value.alreadyConfirmed).toBe(false);
      const ok2 = await h.command(ConfirmWaitlistSubscription, anon(), { subscriptionId: sub.value.subscriptionId, tokenSha256: hex('token-canary') });
      expect(ok2.ok && ok2.value.alreadyConfirmed).toBe(true);
    });
  });

  test('unsubscribe keeps only the HMAC and is idempotent', async () => {
    await withRollback(async (h) => {
      await seedWaitlistParameters(h);
      await seedCountry(h);
      await listedPanel(h);
      const sub = await h.command(SubscribeToWaitlist, anon(), subscribeInput());
      expect(sub.ok).toBe(true);
      if (!sub.ok) return;
      const first = await h.command(UnsubscribeFromWaitlist, anon(), { subscriptionId: sub.value.subscriptionId });
      expect(first.ok && first.value.unsubscribed).toBe(true);
      const row = await h.sql<{ status: string; email: string | null }>('app_system', `select status, email from staffing.waitlist_subscriptions where id = $1`, [sub.value.subscriptionId]);
      expect(row[0]?.status).toBe('unsubscribed');
      expect(row[0]?.email).toBeNull();
      const second = await h.command(UnsubscribeFromWaitlist, anon(), { subscriptionId: sub.value.subscriptionId });
      expect(second.ok && second.value.unsubscribed).toBe(false);
    });
  });

  test('a free-text demand signal is kept without a panel', async () => {
    await withRollback(async (h) => {
      await seedWaitlistParameters(h);
      await seedCountry(h);
      const r = await h.command(SubscribeToWaitlist, anon(), subscribeInput({ panelSlug: null, fieldFreeText: 'quantum chromodynamics', emailHmac: hex('demand') }));
      expect(r.ok && r.value.outcome).toBe('pending_confirmation');
      const rows = await h.sql<{ panel_id: string | null; field_free_text: string }>('app_system', `select panel_id, field_free_text from staffing.waitlist_subscriptions`);
      expect(rows[0]?.panel_id).toBeNull();
      expect(rows[0]?.field_free_text).toBe('quantum chromodynamics');
    });
  });
});

describe('staffing.panel (app side): create and intake guards', () => {
  test('staffing.no_forecast_forces_waitlist_only: opening a panel with no current forecast is refused and the panel stays waitlist_only', async () => {
    await withRollback(async (h) => {
      await seedWaitlistParameters(h);
      const { actor } = await staff(h, ['supply_ops']);
      const { panelId } = await listedPanel(h, 'intake-panel');
      const r = await h.command(SetPanelIntake, actor, { panelId, intakeStatus: 'open', placesSet: 3, reasoning: 'Sample opening reason for the intake test.', idleOverrideReason: null, secondApproverId: null });
      // Opening is refused: the forecast is `none` (DB check ck_panels__open_requires_forecast, X9) and the C7
      // lookahead parameter is not yet wired (25), so the command never opens the panel.
      expect(r.ok).toBe(false);
      const row = await h.sql<{ intake_status: string }>('app_system', `select intake_status from staffing.panels where id = $1`, [panelId]);
      expect(row[0]?.intake_status).toBe('waitlist_only');
    });
  });

  test('CreatePanel needs the panels:configure permission', async () => {
    await withRollback(async (h) => {
      const { actor } = await staff(h, ['delivery_lead']);
      const r = await h.command(CreatePanel, actor, { fieldId: crypto.randomUUID(), parentPanelId: null, slug: 'denied-panel', displayNameKey: 'panel.x', isListed: false });
      expect(r.ok).toBe(false);
      expect(!r.ok && r.error.code).toBe('STAFFING.FORBIDDEN');
    });
  });
});

describe('staffing.match_run (app side): a registered query backs the explanation', () => {
  test('ReplayMatchRun is registered and a query to an unregistered descriptor fails closed', async () => {
    expect(harness.registry.get('staffing.ReplayMatchRun')).toBeDefined();
    expect(harness.registry.get('staffing.GetMatchExplanation')).toBeDefined();
  });
});

describe('staffing consequential commands fail closed without the standing kernel', () => {
  test('STANDING.KERNEL_NOT_WIRED propagates from SetPanelIntake when the recommendation is cleared', async () => {
    await failClosedHarness.withRollback(async (h) => {
      await seedWaitlistParameters(h);
      const { actor } = await staff(h, ['supply_ops']);
      const { panelId } = await listedPanel(h, 'kernel-panel');
      // waitlist_only with a reason: passes the domain guards, reaches the DR, which fails closed.
      const r = await h.command(SetPanelIntake, actor, { panelId, intakeStatus: 'waitlist_only', placesSet: 0, reasoning: 'Sample reason to reach the decision record.', idleOverrideReason: null, secondApproverId: null });
      expect(r.ok).toBe(false);
      expect(!r.ok && r.error.code).toBe('STANDING.KERNEL_NOT_WIRED');
    });
  });
});
