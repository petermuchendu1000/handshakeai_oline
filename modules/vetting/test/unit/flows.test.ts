import { ok, type ActorContext } from '@pantheons/kernel';
import { describe, expect, test } from 'vitest';
import { ApplyAiAssistSummary } from '../../src/commands/ai-assist';
import { StartApplicationIntent } from '../../src/commands/start-application-intent';
import { generateAiSummaries } from '../../src/flows/ai-summary';
import { startApplicationIntentFlow } from '../../src/flows/apply';
import { completeScreening } from '../../src/flows/screening';
import { unconfiguredScheduling, unconfiguredScreeningRoom, type VettingRuntime } from '../../src/flows/runtime';
import { GetAiEvidenceBundle, ListQueuedAiSummaries } from '../../src/queries/internal';

const anon: ActorContext = { kind: 'anonymous', userId: null, correlationId: '0192f2a0-0000-7000-8000-000000000099', locale: 'en', timeZone: 'UTC' };

function runtime(over: Partial<VettingRuntime> & { calls?: { name: string; input: unknown }[] } = {}): VettingRuntime & { calls: { name: string; input: unknown }[] } {
  const calls = over.calls ?? [];
  return {
    clock: { now: () => '2026-10-09T10:00:00.000Z' as never },
    hasher: { hash: async (purpose, value) => `${purpose}:${value.length}`.padEnd(64, '0').replace(/[^0-9a-f]/g, 'a').slice(0, 64) },
    botCheck: { verify: async () => 'passed' },
    textGeneration: { generateJson: async () => ({ ok: false, failure: 'unavailable' }) },
    scheduling: unconfiguredScheduling,
    screeningRoom: unconfiguredScreeningRoom,
    sealer: null,
    screeningStore: null,
    command: async (def, _actor, input) => {
      calls.push({ name: def.name, input });
      if (def.name === StartApplicationIntent.name) return ok({ intentId: '0192f2a0-0000-7000-8000-000000000001' }) as never;
      return ok({ summaryId: 'x', status: 'ready', storedClaims: 1 }) as never;
    },
    query: async () => ok([]) as never,
    ...over,
    calls,
  };
}

describe('apply flow (E-01, M-05)', () => {
  test('the command receives hashes, never the raw email or IP', async () => {
    const rt = runtime();
    const r = await startApplicationIntentFlow(rt, anon, { ip: '203.0.113.7' }, {
      targetType: 'panel', targetId: '0192f2a0-0000-7000-8000-0000000000aa', displayName: 'Sample Applicant', email: 'Sample@Example.TEST',
      noLinkedin: true, agreementVersionId: '0192f2a0-0000-7000-8000-0000000000bb', eligibilityAck: true, botToken: null,
    });
    expect(r.ok).toBe(true);
    const sent = JSON.stringify(rt.calls[0]?.input);
    expect(sent).not.toContain('example.test');
    expect(sent).not.toContain('203.0.113.7');
    expect(r.ok && r.value.email).toBe('sample@example.test');
  });
  test('a LinkedIn URL that is not a profile URL is refused before any command', async () => {
    const rt = runtime();
    const r = await startApplicationIntentFlow(rt, anon, { ip: null }, {
      targetType: 'panel', targetId: '0192f2a0-0000-7000-8000-0000000000aa', displayName: 'Sample', email: 'a@example.test', linkedinUrl: 'https://example.test/me',
      noLinkedin: false, agreementVersionId: '0192f2a0-0000-7000-8000-0000000000bb', eligibilityAck: true, botToken: null,
    });
    expect(r.ok).toBe(false);
    expect(rt.calls).toHaveLength(0);
  });
});

describe('AI-assist flow (12 §4.8)', () => {
  const bundle = { applicationRef: 'AP-ABCDEF', fieldLabel: 'Sample field', items: [{ type: 'credential' as const, id: 'c1', facts: { status: 'verified' } }] };
  const query: VettingRuntime['query'] = async (d) => (d.name === ListQueuedAiSummaries.name ? ok([{ summaryId: '0192f2a0-0000-7000-8000-000000000010', applicationId: '0192f2a0-0000-7000-8000-000000000011' }]) : d.name === GetAiEvidenceBundle.name ? ok(bundle) : ok(null)) as never;
  test('vetting.c8_ai_summary_cannot_decide (flow): only sourced claims are stored, no outcome hint is taken from the model', async () => {
    const calls: { name: string; input: unknown }[] = [];
    const rt = runtime({ calls, query, textGeneration: { generateJson: async () => ({ ok: true, model: 'sample-model', text: JSON.stringify([{ text: 'Licence verified.', evidence_refs: [{ type: 'credential', id: 'c1' }] }, { text: 'Recommend admit.', evidence_refs: [] }]) }) } });
    const r = await generateAiSummaries(rt, anon.correlationId);
    expect(r).toEqual({ ok: true, value: { ready: 1, failed: 0 } });
    const result = calls.find((c) => c.name === ApplyAiAssistSummary.name && (c.input as { phase: string }).phase === 'result')?.input as { claims: unknown[]; outcomeHint: unknown };
    expect(result.claims).toHaveLength(1);
    expect(result.outcomeHint).toBeNull();
  });
  test('provider unavailable → failed after one retry; nothing stored', async () => {
    const calls: { name: string; input: unknown }[] = [];
    const r = await generateAiSummaries(runtime({ calls, query }), anon.correlationId);
    expect(r).toEqual({ ok: true, value: { ready: 0, failed: 1 } });
    expect(calls.map((c) => (c.input as { phase: string }).phase)).toEqual(['claim', 'failed']);
  });
});

describe('screening flow (C15, R-078)', () => {
  test('without the age sealer no screening media is registered or stored', async () => {
    const calls: { name: string; input: unknown }[] = [];
    const r = await completeScreening(runtime({ calls }), anon, { conversationId: 'c', attemptId: 'a', transcript: 'answers', roomRef: null, attestationCopySha256: '0'.repeat(64) });
    expect(r.ok).toBe(false);
    expect(calls).toHaveLength(0);
  });
  test('with the sealer: sealed bytes only, staging copy removed', async () => {
    const calls: { name: string; input: unknown }[] = [];
    const puts: { path: string; body: Uint8Array }[] = [];
    const removed: string[] = [];
    const rt = runtime({
      calls,
      sealer: { recipientRef: 'FILES_AGE_IDENTITY_V1', seal: async (b) => new Uint8Array([0x61, 0x67, 0x65, ...b.slice(0, 4)]) },
      screeningStore: { read: async () => new Uint8Array([1, 2, 3, 4, 5]), put: async (_b, path, body) => void puts.push({ path, body }), remove: async (_b, p) => void removed.push(p) },
      command: async (def, _a, input) => {
        calls.push({ name: def.name, input });
        return ok({ conversationId: 'c', attemptId: 'a', transcriptPath: 'p/x/t.age', recordingPath: 'p/x/r.age', recordingDeleteOn: '2026-11-08', resultDueOn: '2026-10-16' }) as never;
      },
    });
    const r = await completeScreening(rt, anon, { conversationId: 'c', attemptId: 'a', transcript: 'answers', roomRef: 'room-1', attestationCopySha256: '0'.repeat(64) });
    expect(r.ok).toBe(true);
    expect(puts.every((p) => p.body[0] === 0x61)).toBe(true);
    expect(removed).toEqual(['staging/room-1/recording']);
  });
});
