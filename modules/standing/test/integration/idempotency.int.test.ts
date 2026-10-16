/**
 * Retry safety for 18's commands that take an `idempotency_key` (26 §4.9 item 3, §3.3; 00 §8.5).
 *
 * `standing.AddAppealInformation` declared `idempotencyKey` in its input schema and never referenced it again.
 * It is a pure append — `insertMessage` with no natural key — and the only guards it has (decision published,
 * thread withdrawn) are states IT DOES NOT CHANGE, so unlike its neighbour `AcceptFinding` there was nothing
 * else standing between a retried request and a second row. A double-submitted "Add information" form on E-41
 * therefore posted the practitioner's message twice onto a C4 appeal thread — a record the practitioner reads
 * back verbatim, and one of the three things the Open Ledger publishes.
 *
 * `standing.RecordPractitionerResponse` is the same shape (append, with a status guard that admits the status it
 * sets) and is covered by the same kernel claim, which now runs for every command whose parsed input carries a
 * key (ADR-0049).
 */
import { defineCommand, ok, toUuid } from '@pantheons/kernel';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { AddAppealInformation, createCaseKernel } from '../../src/registry';
import { approveC4, c4Parameters, evidence, makePractitioner, makeStaff, publishTaxonomy, registerUpstreamFakes } from './fixtures';
import { closeDb, withRollback } from './harness';

beforeAll(() => registerUpstreamFakes());
afterAll(async () => closeDb());

const snapshot = { templateVersionId: '00000000-0000-7000-8000-00000000c0de', channel: 'page' as const, text: 'Sample notice text for the account review.' };

/** Opens an account review through 18's kernel, as 25's ApproveRestriction would, so there is a thread to post on. */
const OpenReview = defineCommand({
  name: 'standing.TestOpenReviewForRetry',
  consequential: false,
  input: z.object({ practitionerId: z.uuid(), subjectUserId: z.uuid(), evidenceId: z.uuid() }),
  authorize: () => true,
  handler: async (ctx, input) => {
    const kernel = createCaseKernel({ tx: ctx.tx, actor: ctx.actor, module: 'standing', parameters: { getParameter: ctx.getParameter }, now: () => ctx.now });
    const opened = await kernel.openAccountReview({
      practitionerId: input.practitionerId, subjectUserId: input.subjectUserId, category: 'authenticity',
      origin: { module: 'ops', refType: 'ts_case', refId: crypto.randomUUID() },
      reasoning: 'Two submissions on the sample engagement show the same unusual passages as an external source.',
      reasons: [{
        reasonCode: 'RESTRICT/undisclosed_ai_use',
        sentence: 'Two sample submissions repeat passages from an external source without disclosure.',
        clauseRef: 'M-12 §7.2',
        method: 'Flagged by the authenticity check, then examined by a trust and safety investigator.',
        resolutionHint: 'Drafts or notes that show your own work would help.',
        evidence: [{ evidenceItemId: input.evidenceId, visible: true }],
      }],
      snapshot, commandExecutionId: crypto.randomUUID(),
    });
    if (!opened.ok) return opened;
    return ok({ accountReviewId: opened.value.accountReviewId });
  },
});

describe('standing retry safety (26 §4.9 item 3)', () => {
  test('AddAppealInformation twice with one idempotency key posts ONE message and replays the first response', async () => {
    await withRollback(async (h) => {
      c4Parameters();
      await publishTaxonomy(h);
      await approveC4(h);
      const prac = await makePractitioner(h);
      const lead = await makeStaff(h, ['ts_lead']);
      const evidenceId = await evidence(h, prac.practitionerId);

      const opened = await h.command(OpenReview, lead, { practitionerId: prac.practitionerId, subjectUserId: prac.userId, evidenceId });
      if (!opened.ok) throw new Error(opened.error.code);
      // The kernel answers a typed id (`arv_01M…`); SQL columns take the uuid it encodes.
      const accountReviewId = opened.value.accountReviewId;
      const reviewUuid = toUuid(accountReviewId);

      const input = {
        thread: { type: 'account_review' as const, id: accountReviewId },
        body: 'Here are the notes that show the work is mine. I submitted this form twice by accident.',
        attachments: [],
        // A bare uuid, not a readable `retry-…` label: this command is one of the 52 that still declare
        // `z.uuid()`, which is NARROWER than 26 §2.2's `char_length(key) between 8 and 255`. A readable key
        // is refused here with `STANDING.INPUT_INVALID` — the same drift `tooling/seed` ran into.
        idempotencyKey: crypto.randomUUID(),
      };

      const first = await h.command(AddAppealInformation, prac, input);
      if (!first.ok) throw new Error(first.error.code);
      const second = await h.command(AddAppealInformation, prac, input);
      if (!second.ok) throw new Error(second.error.code);

      // A replay returns the stored Result, so the caller cannot tell a retry from the original.
      expect(second.value.messageId).toBe(first.value.messageId);

      const messages = await h.sql<{ n: number }>(
        'app_system',
        `select count(*)::int as n from standing.appeal_messages
          where account_review_id = '${reviewUuid}' and kind = 'add_information'`,
      );
      expect(messages[0]?.n).toBe(1);

      const claims = await h.sql<{ scope: string; command: string; status: string }>(
        'app_system',
        `select scope, command, status from platform.idempotency_keys where key = '${input.idempotencyKey}'`,
      );
      expect(claims).toHaveLength(1);
      expect(claims[0]?.scope).toBe(`user:${prac.userId}`);
      expect(claims[0]?.command).toBe('standing.AddAppealInformation');
      expect(claims[0]?.status).toBe('completed');
    });
  });
});
