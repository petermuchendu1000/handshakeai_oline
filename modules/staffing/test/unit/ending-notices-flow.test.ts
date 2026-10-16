/**
 * The IssueEndingNoticesWorkflow flow (14 §4.10, §7, `35` R-134): the ORDER of its steps, that every step is a
 * SEPARATE call through the runtime (one transaction each, 00 §10), and that one practitioner's notice failing
 * never costs anyone else theirs. These are the rules that make the difference between a C2 notice period that is
 * kept and one that is reported as kept.
 */
import { fail, ok, type ActorContext, type Result } from '@pantheons/kernel';
import { describe, expect, test } from 'vitest';
import {
  BeginEndingNoticeBatch,
  BlockEndingNotice,
  IssueEndingNotice,
  ListEndingNoticeWork,
  SettleEndingNoticeBatch,
  runIssueEndingNotices,
} from '../../src/registry';
import type { StaffingRuntime } from '../../src/flows/runtime';

type Work = { batchId: string; labOrgId: string; status: 'approved' | 'issuing' | 'partially_blocked'; noticeIds: string[] };
type Answer = (input: Record<string, unknown>) => Result<Record<string, unknown>>;

const LAB = '00000000-0000-4000-8000-00000000f000';
const batchId = (n: number): string => `00000000-0000-4000-8000-00000000b00${n}`;
const noticeId = (n: number): string => `00000000-0000-4000-8000-00000000e00${n}`;

/** A port the flow must never touch: it works only through `command` and `query`. */
const unusable = <T>(what: string): T => new Proxy({}, { get: () => () => { throw new Error(`the flow used ${what}`); } }) as T;

function harness(options: {
  work?: Result<Work[]>;
  begin?: Answer;
  issue?: Answer;
  block?: Answer;
  settle?: Answer;
}): { rt: StaffingRuntime; log: string[] } {
  const log: string[] = [];
  const answers: Record<string, Answer> = {
    'staffing.BeginEndingNoticeBatch': options.begin ?? (() => ok({ status: 'issuing', begun: true })),
    'staffing.IssueEndingNotice': options.issue ?? (() => ok({ issued: true })),
    'staffing.BlockEndingNotice': options.block ?? (() => ok({ blocked: true })),
    'staffing.SettleEndingNoticeBatch': options.settle ?? (() => ok({ status: 'issued', issued: 0, blocked: 0, pending: 0 })),
  };
  const rt: StaffingRuntime = {
    hasher: unusable('hasher'),
    tokens: unusable('tokens'),
    botCheck: unusable('botCheck'),
    random: unusable('random'),
    command: (async (definition: { name: string }, _actor: ActorContext, input: Record<string, unknown>) => {
      log.push(`${definition.name}(${String(input['batchId'] ?? input['endingNoticeId'] ?? '')})`);
      const answer = answers[definition.name];
      if (!answer) throw new Error(`the flow called an unexpected command: ${definition.name}`);
      return answer(input);
    }) as StaffingRuntime['command'],
    query: (async (descriptor: { name: string }) => {
      log.push(descriptor.name);
      if (descriptor.name !== ListEndingNoticeWork.name) throw new Error(`the flow called an unexpected query: ${descriptor.name}`);
      return options.work ?? ok([]);
    }) as StaffingRuntime['query'],
  };
  return { rt, log };
}

const twoBatches: Work[] = [
  { batchId: batchId(1), labOrgId: LAB, status: 'approved', noticeIds: [noticeId(1), noticeId(2)] },
  { batchId: batchId(2), labOrgId: LAB, status: 'approved', noticeIds: [noticeId(3)] },
];

describe('staffing.issue_ending_notices flow', () => {
  test('one step per notice, in its own call: list, begin, a command per notice, settle — per batch', async () => {
    const { rt, log } = harness({ work: ok(twoBatches) });
    const summary = await runIssueEndingNotices(rt, 'c-1');
    expect(log).toEqual([
      'staffing.ListEndingNoticeWork',
      `staffing.BeginEndingNoticeBatch(${batchId(1)})`,
      `staffing.IssueEndingNotice(${noticeId(1)})`,
      `staffing.IssueEndingNotice(${noticeId(2)})`,
      `staffing.SettleEndingNoticeBatch(${batchId(1)})`,
      `staffing.BeginEndingNoticeBatch(${batchId(2)})`,
      `staffing.IssueEndingNotice(${noticeId(3)})`,
      `staffing.SettleEndingNoticeBatch(${batchId(2)})`,
    ]);
    expect(summary.errorCode).toBeNull();
    expect({ batches: summary.batches, issued: summary.issued, blocked: summary.blocked }).toEqual({ batches: 2, issued: 3, blocked: 0 });
  });

  test('a refused notice is recorded blocked with its code and the next practitioner still gets theirs', async () => {
    const { rt, log } = harness({
      work: ok(twoBatches),
      issue: (input) => (input['endingNoticeId'] === noticeId(1) ? fail({ code: 'STAFFING.WIND_DOWN_UNAVAILABLE', category: 'dependency' }) : ok({ issued: true })),
      block: () => ok({ blocked: true }),
    });
    const summary = await runIssueEndingNotices(rt, 'c-2');
    expect(log).toContain(`staffing.BlockEndingNotice(${noticeId(1)})`);
    // The other two notices of this batch and the next one were still attempted.
    expect(log).toContain(`staffing.IssueEndingNotice(${noticeId(2)})`);
    expect(log).toContain(`staffing.IssueEndingNotice(${noticeId(3)})`);
    expect({ issued: summary.issued, blocked: summary.blocked }).toEqual({ issued: 2, blocked: 1 });
    // Fail-closed per notice is the DESIGNED outcome (§4.10 item 3), not a job failure: A-10 lists it with retry.
    expect(summary.errorCode).toBeNull();
  });

  test('the code the notice refused with is the code recorded on it', async () => {
    const seen: string[] = [];
    const { rt } = harness({
      work: ok([twoBatches[1] as Work]),
      issue: () => fail({ code: 'STAFFING.ACCOUNT_REVIEW_UNAVAILABLE', category: 'dependency' }),
      block: (input) => {
        seen.push(String(input['errorCode']));
        return ok({ blocked: true });
      },
    });
    await runIssueEndingNotices(rt, 'c-3');
    expect(seen).toEqual(['STAFFING.ACCOUNT_REVIEW_UNAVAILABLE']);
  });

  test('a refused batch step does not abort the pass: the next batch still runs, and the run fails with a cause', async () => {
    const { rt, log } = harness({
      work: ok(twoBatches),
      begin: (input) => (input['batchId'] === batchId(1) ? fail({ code: 'STAFFING.CONFLICT', category: 'conflict' }) : ok({ status: 'issuing', begun: true })),
    });
    const summary = await runIssueEndingNotices(rt, 'c-4');
    expect(log).not.toContain(`staffing.IssueEndingNotice(${noticeId(1)})`);
    expect(log).toContain(`staffing.IssueEndingNotice(${noticeId(3)})`);
    expect(summary.issued).toBe(1);
    expect(summary.errorCode).toBe('STAFFING.CONFLICT');
    expect(summary.outcomes[0]?.skipped).toBe(2);
  });

  test('a notice that cannot even be recorded as blocked is reported, not lost, and the pass goes on', async () => {
    const { rt, log } = harness({
      work: ok([twoBatches[0] as Work]),
      issue: (input) => (input['endingNoticeId'] === noticeId(1) ? fail({ code: 'STAFFING.WIND_DOWN_UNAVAILABLE', category: 'dependency' }) : ok({ issued: true })),
      block: () => fail({ code: 'STAFFING.CONFLICT', category: 'conflict' }),
    });
    const summary = await runIssueEndingNotices(rt, 'c-5');
    expect(log).toContain(`staffing.IssueEndingNotice(${noticeId(2)})`);
    expect({ issued: summary.issued, blocked: summary.blocked, unrecorded: summary.unrecorded }).toEqual({ issued: 1, blocked: 0, unrecorded: 1 });
    expect(summary.errorCode).toBe('STAFFING.CONFLICT');
  });

  test('a batch that is no longer issuing is skipped without touching a notice', async () => {
    const { rt, log } = harness({ work: ok([twoBatches[0] as Work]), begin: () => ok({ status: 'cancelled', begun: false }) });
    const summary = await runIssueEndingNotices(rt, 'c-6');
    expect(log).toEqual(['staffing.ListEndingNoticeWork', `staffing.BeginEndingNoticeBatch(${batchId(1)})`]);
    expect(summary.outcomes[0]).toMatchObject({ status: 'cancelled', skipped: 2, errorCode: null });
    expect(summary.errorCode).toBeNull();
  });

  test('a settle that refuses leaves the batch reported as issuing and fails the run', async () => {
    const { rt } = harness({ work: ok([twoBatches[1] as Work]), settle: () => fail({ code: 'STAFFING.CONFLICT', category: 'conflict' }) });
    const summary = await runIssueEndingNotices(rt, 'c-7');
    expect(summary.outcomes[0]?.status).toBe('issuing');
    expect(summary.errorCode).toBe('STAFFING.CONFLICT');
    expect(summary.issued).toBe(1);
  });

  test('nothing could be listed → nothing was attempted, and the run says why', async () => {
    const { rt, log } = harness({ work: fail({ code: 'STAFFING.DEPENDENCY_UNAVAILABLE', category: 'dependency' }) });
    const summary = await runIssueEndingNotices(rt, 'c-8');
    expect(log).toEqual(['staffing.ListEndingNoticeWork']);
    expect(summary).toMatchObject({ batches: 0, issued: 0, blocked: 0, errorCode: 'STAFFING.DEPENDENCY_UNAVAILABLE' });
  });

  test('an already-issued notice is counted as skipped, not as a fresh notice', async () => {
    const { rt } = harness({ work: ok([twoBatches[1] as Work]), issue: () => ok({ issued: false }) });
    const summary = await runIssueEndingNotices(rt, 'c-9');
    expect({ issued: summary.issued, skipped: summary.skipped }).toEqual({ issued: 0, skipped: 1 });
    expect(summary.errorCode).toBeNull();
  });

  test('the steps the flow calls are exactly the four it documents', () => {
    expect([BeginEndingNoticeBatch.name, IssueEndingNotice.name, BlockEndingNotice.name, SettleEndingNoticeBatch.name]).toEqual([
      'staffing.BeginEndingNoticeBatch',
      'staffing.IssueEndingNotice',
      'staffing.BlockEndingNotice',
      'staffing.SettleEndingNoticeBatch',
    ]);
    expect(ListEndingNoticeWork.name).toBe('staffing.ListEndingNoticeWork');
  });
});
