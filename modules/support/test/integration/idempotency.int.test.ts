/**
 * Retry safety for 24's commands that take an `idempotency_key` (26 §4.9 item 3, §3.3; 00 §8.5).
 *
 * These two commands declared `idempotencyKey` in their input schema and never referenced it again: the key was
 * validated by zod and discarded, so a double-submitted form, a retried Server Action or a lab client's retry wrote
 * a second row. `support.OpenTicket` has no natural key and no state guard that this command changes (the only
 * guard is the per-requester open-ticket cap), and `support.OpenPrivacyRequest` has none at all — so a retry also
 * started a SECOND statutory clock against the same C15 obligation.
 *
 * Both now go through the kernel's claim/complete (ADR-0049): the first call claims the key, the second replays the
 * stored response without running the handler.
 */
import { afterAll, describe, expect, test } from 'vitest';
import { createDbHarness } from '@pantheons/testing/db';
import { OpenTicket } from '../../src/commands/open-ticket';
import { OpenPrivacyRequest } from '../../src/commands/privacy';
import { queries } from '../../src/registry';
import { makePractitioner, upstreamFakes, type UpstreamState } from './fixtures';

const state: UpstreamState = { deliveryByUser: {}, eligibleStaff: [], articles: [] };
const { withRollback, closeDb } = createDbHarness({ name: 'support', queries: [...queries, ...upstreamFakes(state)] });
afterAll(closeDb);

/** A key the table's own check accepts (26 §2.2: `char_length(key) between 8 and 255`). */
const key = (tag: string): string => `retry-${tag}-${crypto.randomUUID()}`;

describe('support retry safety (26 §4.9 item 3)', () => {
  test('support.OpenTicket twice with one idempotency key opens ONE ticket and replays the first response', async () => {
    await withRollback(async (h) => {
      const prac = await makePractitioner(h);
      const input = {
        routeKey: 'something_else',
        subject: 'A question I submitted twice',
        body: 'The form was double-submitted.',
        originPageId: 'E-53' as const,
        links: [],
        fileIds: [],
        idempotencyKey: key('ticket'),
      };

      const first = await h.command(OpenTicket, prac.actor, input);
      expect(first.ok).toBe(true);
      if (!first.ok) return;
      const second = await h.command(OpenTicket, prac.actor, input);
      expect(second.ok).toBe(true);
      if (!second.ok) return;

      // The replay is the stored Result, not a new ticket.
      expect(second.value.ticketId).toBe(first.value.ticketId);
      expect(second.value.ref).toBe(first.value.ref);

      const tickets = await h.sql<{ n: number }>(
        'app_system',
        `select count(*)::int as n from support.tickets where requester_user_id = '${prac.userId}'`,
      );
      expect(tickets[0]?.n).toBe(1);

      // One claim row, completed, under the actor's own scope (26 §2.2 ck_idempotency_keys__scope).
      const claims = await h.sql<{ scope: string; command: string; status: string }>(
        'app_system',
        `select scope, command, status from platform.idempotency_keys where key = '${input.idempotencyKey}'`,
      );
      expect(claims).toHaveLength(1);
      expect(claims[0]?.scope).toBe(`user:${prac.userId}`);
      expect(claims[0]?.command).toBe('support.OpenTicket');
      expect(claims[0]?.status).toBe('completed');
    });
  });

  test('support.OpenPrivacyRequest twice with one key opens ONE request and ONE statutory clock (C15)', async () => {
    await withRollback(async (h) => {
      const prac = await makePractitioner(h);
      const input = {
        requestType: 'access' as const,
        regime: 'uk_gdpr' as const,
        requesterKind: 'practitioner' as const,
        description: 'Please send me a copy of my data.',
        dataCategories: [],
        idempotencyKey: key('privacy'),
      };

      const first = await h.command(OpenPrivacyRequest, prac.actor, input);
      if (!first.ok) throw new Error(first.error.code);
      const second = await h.command(OpenPrivacyRequest, prac.actor, input);
      if (!second.ok) throw new Error(second.error.code);

      expect(second.value.privacyRequestId).toBe(first.value.privacyRequestId);
      expect(second.value.ref).toBe(first.value.ref);

      const requests = await h.sql<{ n: number }>(
        'app_system',
        `select count(*)::int as n from support.privacy_requests where subject_practitioner_id = '${prac.practitionerId}'`,
      );
      expect(requests[0]?.n).toBe(1);

      // A second clock would mean two live statutory deadlines for one obligation.
      const clocks = await h.sql<{ n: number }>(
        'app_system',
        `select count(*)::int as n from platform.sla_clocks where subject_type = 'privacy_request' and subject_id = '${first.value.privacyRequestId}'`,
      );
      expect(clocks[0]?.n).toBe(1);
    });
  });

  test('the same key with a DIFFERENT request is refused and nothing is written (PLT-24)', async () => {
    await withRollback(async (h) => {
      const prac = await makePractitioner(h);
      const reused = key('reuse');
      const first = await h.command(OpenTicket, prac.actor, {
        routeKey: 'something_else', subject: 'The first subject line', body: 'First body.', originPageId: 'E-53' as const, links: [], fileIds: [], idempotencyKey: reused,
      });
      if (!first.ok) throw new Error(first.error.code);

      const changed = await h.command(OpenTicket, prac.actor, {
        routeKey: 'something_else', subject: 'A DIFFERENT subject line', body: 'Different body.', originPageId: 'E-53' as const, links: [], fileIds: [], idempotencyKey: reused,
      });
      expect(changed.ok).toBe(false);
      if (!changed.ok) expect(changed.error.code).toBe('PLATFORM.IDEMPOTENCY_KEY_REUSED');

      const tickets = await h.sql<{ n: number }>(
        'app_system',
        `select count(*)::int as n from support.tickets where requester_user_id = '${prac.userId}'`,
      );
      expect(tickets[0]?.n).toBe(1);
    });
  });
});
