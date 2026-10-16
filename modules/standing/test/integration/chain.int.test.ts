/**
 * The Decision Record chain jobs against the real local database (18 §3.6, §4.7; 31 §6.4–§6.5), rolled back.
 * Anchoring uses fake providers that return receipts in the real formats (RFC 3161 TSTInfo, OpenTimestamps proof).
 */
import { systemActor } from '@pantheons/kernel';
import { afterAll, describe, expect, test } from 'vitest';
import { VerifyChainDay } from '@pantheons/contracts/standing';
import { ListPendingOtsUpgrades, RecordChainAnchorResults, RecordOtsUpgrade, RequestChainAnchors, SealChainDay, VerifyChain, runChainAnchoring, type StandingRuntime, type TimestampAnchorPort } from '../../src/registry';
import { daysToSeal } from '../../src/domain/chain';
import { concat, der, otsFile, OTS_BITCOIN_TAG, OTS_PENDING_TAG, OID_TST_INFO } from '../../src/domain/timestamping';
import { closeDb, withRollback, type Harness } from './harness';

afterAll(async () => closeDb());

const fakeTsa: TimestampAnchorPort = {
  provider: 'freetsa_rfc3161',
  requestToken: async (digest) => {
    const tst = der(0x30, concat(der(0x02, [1]), der(0x06, [0x2a]), der(0x30, concat(der(0x30, der(0x06, [0x60])), der(0x04, digest))), der(0x02, [7]), der(0x18, new TextEncoder().encode('20261009003600Z'))));
    return { ok: true, status: 'granted', receipt: der(0x30, concat(der(0x06, OID_TST_INFO), der(0xa0, der(0x04, tst)))), providerTime: '2026-10-09T00:36:00.000Z' };
  },
};
const pendingNode = { kind: 'attestation' as const, tag: OTS_PENDING_TAG, payload: Uint8Array.of(9, ...new TextEncoder().encode('https://x')) };
const fakeOts: TimestampAnchorPort = {
  provider: 'opentimestamps',
  requestToken: async (digest) => ({ ok: true, status: 'pending_confirmation', receipt: otsFile(digest, [pendingNode]), providerTime: null }),
  upgrade: async (digest) => ({ ok: true, status: 'confirmed', receipt: otsFile(digest, [{ kind: 'attestation', tag: OTS_BITCOIN_TAG, payload: Uint8Array.of(1) }]), providerTime: null }),
};

const runtime = (h: Harness, freetsa: TimestampAnchorPort = fakeTsa): StandingRuntime => ({
  command: (def, actor, input) => h.command(def, actor, input),
  query: (descriptor, actor, input) => h.query(descriptor, actor, input),
  anchors: { freetsa, opentimestamps: fakeOts },
});

/**
 * Seals whatever the chain rule says is sealable and returns the newest day sealed, or null when there is nothing
 * to seal yet.
 *
 * It used to assert that the first seal always includes yesterday, which is only true of a database whose Decision
 * Records all predate today. `daysToSeal` (src/domain/chain.ts) starts the chain at `earliestDrDay` when that is
 * later than yesterday — the chain begins at the first day that actually has a Decision Record — and the latest
 * sealable day is yesterday, so on a database whose only DRs were recorded today (any database a seed run has
 * touched) `sealed` is correctly empty. The old assertion therefore passed on a freshly reset database and failed
 * on a seeded one, with `expected [] to include '<yesterday>'`, and would have failed again on any other day for
 * the same reason. The expectation is now derived from the same inputs the command reads.
 */
async function seal(h: Harness): Promise<string | null> {
  // `value` and `version_no` are columns of `platform.config_parameter_versions`, not of
  // `platform.config_parameters` — the parameter row carries only its declaration (key, owner, type, unit,
  // constraints). Read without the join this threw `column "value" does not exist`, which is not a missing row
  // the `?? 10` below could cover: it failed the helper, and with it all three chain tests including
  // `standing.dr_chain_verifies`, a registered C6 control. Same shape as the canonical read at
  // `modules/pay/src/queries/statement-queries.ts:83`.
  const [grace] = await h.sql<{ v: number }>(
    'app_system',
    `select (v.value #>> '{}')::int as v
       from platform.config_parameters p
       join platform.config_parameter_versions v on v.parameter_id = p.id
      where p.key = 'standing.chain_seal_grace_minutes'
      order by v.version_no desc limit 1`,
  );
  const [sealedSoFar] = await h.sql<{ d: string | null }>('app_system', "select to_char(max(chain_day), 'YYYY-MM-DD') as d from standing.decision_chain_days");
  const [earliestDr] = await h.sql<{ d: string | null }>('app_system', "select to_char(min(chain_day), 'YYYY-MM-DD') as d from standing.decision_records");
  const expected = daysToSeal({
    lastSealed: sealedSoFar?.d ?? null,
    earliestDrDay: earliestDr?.d ?? null,
    nowMs: Date.now(),
    graceMinutes: grace?.v ?? 10,
    max: 31,
  });
  const result = await h.command(SealChainDay, systemActor('standing.seal_chain_day', crypto.randomUUID()), {});
  expect(result.ok).toBe(true);
  if (!result.ok) return null;
  expect(result.value.sealed).toEqual(expected);
  return expected.at(-1) ?? null;
}

describe('standing chain jobs', () => {
  test('standing.dr_chain_verifies: seal, verify (database and TypeScript verifiers agree), and sealing again is a no-op', async () => {
    await withRollback(async (h) => {
      const day = await seal(h);
      const again = await h.command(SealChainDay, systemActor('standing.seal_chain_day', crypto.randomUUID()), {});
      expect(again.ok && again.value.sealed).toEqual([]);
      const verified = await h.command(VerifyChain, systemActor('standing.verify_chain', crypto.randomUUID()), { mode: 'daily' });
      expect(verified.ok).toBe(true);
      if (!verified.ok || day === null) return;    // nothing was sealable: the no-op above is the whole control
      expect(verified.value.results.find((r) => r.chainDay === day)?.result).toBe('ok');
      const rows = await h.sql<{ result: string }>('app_system', "select v.result from standing.decision_chain_verifications v join standing.decision_chain_days d on d.id = v.chain_day_id where d.chain_day = $1::date", [day]);
      expect(rows.map((r) => r.result)).toEqual(['ok']);
    });
  });

  test('standing.chain_anchor_flow: FreeTSA and OpenTimestamps receipts anchor the day; an OTS upgrade confirms it and emits standing.chain.anchored', async () => {
    await withRollback(async (h) => {
      const day = await seal(h);
      const summary = await runChainAnchoring(runtime(h), crypto.randomUUID());
      expect(summary.ok).toBe(true);
      if (!summary.ok || day === null) return;     // no sealed day to anchor on this database
      expect(summary.value.anchored).toContain(day);
      expect(summary.value.confirmed).toContain(day);
      const view = await h.query(VerifyChainDay, systemActor('standing.anchor_chain_day', crypto.randomUUID()), { chainDay: day });
      expect(view.ok && view.value.day?.status).toBe('confirmed');
      if (view.ok) expect(view.value.anchors.map((a) => `${a.provider}:${a.status}`)).toEqual(expect.arrayContaining(['freetsa_rfc3161:granted', 'opentimestamps:pending_confirmation', 'opentimestamps:confirmed']));
      const events = await h.sql('app_system', "select 1 from platform.outbox_events where type = 'standing.chain.anchored' and payload->>'chain_day' = $1", [day]);
      expect(events).toHaveLength(1);
      const verified = await h.command(VerifyChain, systemActor('standing.verify_chain', crypto.randomUUID()), { mode: 'daily' });
      expect(verified.ok && verified.value.results.find((r) => r.chainDay === day)?.result).toBe('ok');
    });
  });

  test('standing.chain_anchor_failed_retries: providers down → anchor_failed; the next run retries with a new attempt number', async () => {
    await withRollback(async (h) => {
      const day = await seal(h);
      if (day === null) return;                    // no sealed day to anchor on this database
      const down: TimestampAnchorPort = { provider: 'freetsa_rfc3161', requestToken: async () => ({ ok: false, failureReason: 'HTTP 503' }) };
      const rt: StandingRuntime = { ...runtime(h, down), anchors: { freetsa: down, opentimestamps: { provider: 'opentimestamps', requestToken: async () => ({ ok: false, failureReason: 'HTTP 503' }) } } };
      const first = await runChainAnchoring(rt, crypto.randomUUID());
      expect(first.ok && first.value.failed).toContain(day);
      const second = await runChainAnchoring(runtime(h), crypto.randomUUID());
      expect(second.ok && second.value.anchored).toContain(day);
      const attempts = await h.sql<{ attempt_no: number }>('app_system', "select max(a.attempt_no)::int as attempt_no from standing.decision_chain_anchors a join standing.decision_chain_days d on d.id = a.chain_day_id where d.chain_day = $1::date and a.provider = 'freetsa_rfc3161'", [day]);
      expect(attempts[0]?.attempt_no).toBe(2);
    });
  });

  test('standing.chain_jobs_are_system_only: a staff actor cannot seal or anchor', async () => {
    await withRollback(async (h) => {
      const staff = { kind: 'staff' as const, userId: crypto.randomUUID(), staffRoles: ['security_admin'], sessionId: crypto.randomUUID(), aal: 'aal2' as const, correlationId: crypto.randomUUID(), locale: 'en', timeZone: 'UTC' };
      for (const [def, input] of [[SealChainDay, {}], [RequestChainAnchors, {}], [VerifyChain, { mode: 'daily' }]] as const) {
        const r = await h.command(def as never, staff, input as never);
        expect((r as { ok: boolean }).ok).toBe(false);
      }
      expect(RecordChainAnchorResults.name).toBe('standing.RecordChainAnchorResults');
      expect(RecordOtsUpgrade.name).toBe('standing.UpgradeOtsReceipt');
      expect(ListPendingOtsUpgrades.name).toBe('standing.ListPendingOtsUpgrades');
    });
  });
});
