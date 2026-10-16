/**
 * The anchoring flow (18 §4.7 steps 1–4; 31 §6.4): the ORDER of its steps, that the provider calls happen BETWEEN
 * the transactions rather than inside one, and that one chain day whose receipts cannot be recorded does not cost
 * every other day its anchor. An unanchored day is an unverifiable day (C6 reproducibility, C21), so "the run
 * stopped at the first bad day" is the failure this flow may not have.
 */
import { fail, ok, type ActorContext, type Result } from '@pantheons/kernel';
import { describe, expect, test } from 'vitest';
import { runChainAnchoring } from '../../src/flows/chain-anchoring';
import { ListPendingOtsUpgrades } from '../../src/queries/descriptors';
import type { StandingRuntime } from '../../src/flows/runtime';
import type { AnchorOutcome, TimestampAnchorPort } from '../../src/domain/ports';

const ROOT = 'a'.repeat(64);
const dayId = (n: number): string => `00000000-0000-4000-8000-00000000d00${n}`;
const request = (n: number) => ({
  chainDay: `2026-10-0${n}`,
  chainDayId: dayId(n),
  dayRootSha256: ROOT,
  attempts: [{ provider: 'freetsa_rfc3161' as const, attemptNo: 1 }, { provider: 'opentimestamps' as const, attemptNo: 1 }],
});

type Answer = (input: Record<string, unknown>) => Result<Record<string, unknown>>;

function anchor(provider: TimestampAnchorPort['provider'], log: string[], outcome: AnchorOutcome, upgrade?: AnchorOutcome | null): TimestampAnchorPort {
  const port: TimestampAnchorPort = {
    provider,
    requestToken: async () => {
      log.push(`${provider}.requestToken`);
      return outcome;
    },
    ...(upgrade === undefined
      ? {}
      : {
          upgrade: async () => {
            log.push(`${provider}.upgrade`);
            return upgrade;
          },
        }),
  };
  return port;
}

const granted: AnchorOutcome = { ok: true, status: 'granted', receipt: Uint8Array.of(1, 2, 3), providerTime: '2026-10-09T00:36:00.000Z' };
const pendingProof: AnchorOutcome = { ok: true, status: 'pending_confirmation', receipt: Uint8Array.of(4, 5, 6), providerTime: null };

function harness(options: {
  requests?: Result<Record<string, unknown>>;
  record?: Answer;
  upgrades?: Result<{ chainDayId: string; chainDay: string; dayRootSha256: string; receiptBase64: string }[]>;
  saveUpgrade?: Answer;
  otsUpgrade?: AnchorOutcome | null;
}): { rt: StandingRuntime; log: string[] } {
  const log: string[] = [];
  const answers: Record<string, Answer> = {
    'standing.RequestChainAnchors': () => options.requests ?? ok({ requests: [request(1), request(2)] }),
    'standing.RecordChainAnchorResults': options.record ?? (() => ok({ status: 'anchored' })),
    'standing.UpgradeOtsReceipt': options.saveUpgrade ?? (() => ok({ dayStatus: 'confirmed' })),
  };
  const rt: StandingRuntime = {
    command: (async (definition: { name: string }, _actor: ActorContext, input: Record<string, unknown>) => {
      log.push(`${definition.name}(${String(input['chainDayId'] ?? '')})`);
      const answer = answers[definition.name];
      if (!answer) throw new Error(`the flow called an unexpected command: ${definition.name}`);
      return answer(input);
    }) as StandingRuntime['command'],
    query: (async (descriptor: { name: string }) => {
      log.push(descriptor.name);
      if (descriptor.name !== ListPendingOtsUpgrades.name) throw new Error(`the flow called an unexpected query: ${descriptor.name}`);
      return options.upgrades ?? ok([]);
    }) as StandingRuntime['query'],
    anchors: {
      freetsa: anchor('freetsa_rfc3161', log, granted),
      opentimestamps: anchor('opentimestamps', log, pendingProof, options.otsUpgrade ?? null),
    },
  };
  return { rt, log };
}

describe('standing.anchor_chain_day flow', () => {
  test('one provider round and one record transaction per sealed day, in that order', async () => {
    const { rt, log } = harness({});
    const summary = await runChainAnchoring(rt, 'c-1');
    expect(summary.ok).toBe(true);
    expect(log).toEqual([
      'standing.RequestChainAnchors()',
      'freetsa_rfc3161.requestToken',
      'opentimestamps.requestToken',
      `standing.RecordChainAnchorResults(${dayId(1)})`,
      'freetsa_rfc3161.requestToken',
      'opentimestamps.requestToken',
      `standing.RecordChainAnchorResults(${dayId(2)})`,
      'standing.ListPendingOtsUpgrades',
    ]);
    if (summary.ok) expect(summary.value).toMatchObject({ requested: 2, anchored: ['2026-10-01', '2026-10-02'], unrecorded: [] });
  });

  test('a day whose receipts cannot be recorded does not cost the other days their anchor', async () => {
    const { rt, log } = harness({
      record: (input) => (input['chainDayId'] === dayId(1) ? fail({ code: 'STANDING.CONFLICT', category: 'conflict' }) : ok({ status: 'anchored' })),
    });
    const summary = await runChainAnchoring(rt, 'c-2');
    // Day 2 still got its own provider round and its own transaction.
    expect(log).toContain(`standing.RecordChainAnchorResults(${dayId(2)})`);
    // The run fails with the cause, and the summary of what DID anchor travels with it.
    expect(summary.ok).toBe(false);
    if (!summary.ok) {
      expect(summary.error.code).toBe('STANDING.CONFLICT');
      expect(summary.error.details).toMatchObject({ anchored: ['2026-10-02'], unrecorded: ['2026-10-01'] });
    }
  });

  test('step 1 refusing means nothing was attempted: no provider is called at all', async () => {
    const { rt, log } = harness({ requests: fail({ code: 'STANDING.DEPENDENCY_UNAVAILABLE', category: 'dependency' }) });
    const summary = await runChainAnchoring(rt, 'c-3');
    expect(summary.ok).toBe(false);
    expect(log).toEqual(['standing.RequestChainAnchors()']);
  });

  test('a day left anchor_failed by its providers is reported as failed, not as anchored (C21)', async () => {
    const { rt } = harness({ record: () => ok({ status: 'anchor_failed' }) });
    const summary = await runChainAnchoring(rt, 'c-4');
    expect(summary.ok).toBe(true);
    if (summary.ok) expect(summary.value).toMatchObject({ anchored: [], failed: ['2026-10-01', '2026-10-02'] });
  });

  test('an OTS upgrade that cannot be saved leaves the next pending day its own attempt', async () => {
    const pending = [
      { chainDayId: dayId(1), chainDay: '2026-10-01', dayRootSha256: ROOT, receiptBase64: 'AQID' },
      { chainDayId: dayId(2), chainDay: '2026-10-02', dayRootSha256: ROOT, receiptBase64: 'AQID' },
    ];
    const { rt, log } = harness({
      requests: ok({ requests: [] }),
      upgrades: ok(pending),
      otsUpgrade: { ok: true, status: 'confirmed', receipt: Uint8Array.of(7), providerTime: null },
      saveUpgrade: (input) => (input['chainDayId'] === dayId(1) ? fail({ code: 'STANDING.CONFLICT', category: 'conflict' }) : ok({ dayStatus: 'confirmed' })),
    });
    const summary = await runChainAnchoring(rt, 'c-5');
    expect(log.filter((l) => l === 'opentimestamps.upgrade')).toHaveLength(2);
    expect(summary.ok).toBe(false);
    if (!summary.ok) expect(summary.error.details).toMatchObject({ upgraded: ['2026-10-02'], confirmed: ['2026-10-02'], unrecorded: ['2026-10-01'] });
  });

  test('the upgrade listing failing still reports the days this run anchored', async () => {
    const { rt } = harness({ upgrades: fail({ code: 'STANDING.DEPENDENCY_UNAVAILABLE', category: 'dependency' }) });
    const summary = await runChainAnchoring(rt, 'c-6');
    expect(summary.ok).toBe(false);
    if (!summary.ok) {
      expect(summary.error.code).toBe('STANDING.DEPENDENCY_UNAVAILABLE');
      expect(summary.error.details).toMatchObject({ anchored: ['2026-10-01', '2026-10-02'] });
    }
  });

  test('an unconfigured anchor pair still runs the pass: the day is failed and retried, never reported anchored', async () => {
    const { rt, log } = harness({ record: () => ok({ status: 'anchor_failed' }) });
    const down: TimestampAnchorPort = { provider: 'freetsa_rfc3161', requestToken: async () => ({ ok: false, failureReason: 'provider_not_configured' }) };
    const summary = await runChainAnchoring({ ...rt, anchors: { freetsa: down, opentimestamps: { provider: 'opentimestamps', requestToken: async () => ({ ok: false, failureReason: 'provider_not_configured' }) } } }, 'c-7');
    expect(summary.ok).toBe(true);
    if (summary.ok) expect(summary.value.anchored).toEqual([]);
    expect(log).toContain(`standing.RecordChainAnchorResults(${dayId(2)})`);
  });
});
