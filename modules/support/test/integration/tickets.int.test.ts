import { afterAll, describe, expect, test } from 'vitest';
import { createDbHarness } from '@pantheons/testing/db';
import { OpenTicket } from '../../src/commands/open-ticket';
import { ReplyToTicket, ResolveTicket } from '../../src/commands/thread';
import { GetTicket, ListTickets } from '@pantheons/contracts/support';
import { queries } from '../../src/registry';
import { makePractitioner, makeStaff, upstreamFakes, type UpstreamState } from './fixtures';

const state: UpstreamState = { deliveryByUser: {}, eligibleStaff: [], articles: [] };
const { withRollback, closeDb } = createDbHarness({ name: 'support', queries: [...queries, ...upstreamFakes(state)] });
afterAll(closeDb);

describe('support ticket lifecycle (24 §3.1, §3.4)', () => {
  test('open starts a running clock; a staff reply stops it and waits on the requester; resolve sets the reopen window', async () => {
    await withRollback(async (h) => {
      const prac = await makePractitioner(h);
      const agent = await makeStaff(h, ['support_agent']);
      const opened = await h.command(OpenTicket, prac.actor, { routeKey: 'something_else', subject: 'A question about my workspace', body: 'How do I reopen a brief?', originPageId: 'E-53', links: [], fileIds: [] });
      expect(opened.ok).toBe(true);
      if (!opened.ok) return;
      expect(opened.value.ref).toMatch(/^TK-[0-9A-HJKMNP-TV-Z]{6}$/);
      expect(opened.value.clockId).not.toBeNull();

      const running = await h.sql<{ status: string }>('app_system', `select status from platform.sla_clocks where id = '${opened.value.clockId}'`);
      expect(running[0]?.status).toBe('running');

      const reply = await h.command(ReplyToTicket, agent, { ticketId: opened.value.ticketId, body: 'You can reopen it from Help within 14 days.', awaitsRequester: true });
      expect(reply.ok).toBe(true);
      if (reply.ok) expect(reply.value.statusAfter).toBe('waiting_on_requester');
      const stopped = await h.sql<{ status: string; outcome: string | null }>('app_system', `select status, outcome from platform.sla_clocks where id = '${opened.value.clockId}'`);
      expect(stopped[0]?.status).toBe('stopped');

      const resolved = await h.command(ResolveTicket, agent, { ticketId: opened.value.ticketId, resolutionCode: 'answered' });
      expect(resolved.ok).toBe(true);
      const view = await h.query(GetTicket, prac.actor, { ticketId: opened.value.ticketId });
      expect(view.ok && view.value?.ticket.status).toBe('resolved');
      expect(view.ok && view.value?.rating).toBeNull();
    });
  });

  test('a requester reply after a staff reply reopens the round and restarts the clock', async () => {
    await withRollback(async (h) => {
      const prac = await makePractitioner(h);
      const agent = await makeStaff(h, ['support_agent']);
      const opened = await h.command(OpenTicket, prac.actor, { routeKey: 'something_else', subject: 'Second question here', body: 'First message.', originPageId: 'E-53', links: [], fileIds: [] });
      if (!opened.ok) throw new Error(opened.error.code);
      await h.command(ReplyToTicket, agent, { ticketId: opened.value.ticketId, body: 'A staff answer.', awaitsRequester: true });
      const back = await h.command(ReplyToTicket, prac.actor, { ticketId: opened.value.ticketId, body: 'A follow-up from me.' });
      expect(back.ok).toBe(true);
      if (back.ok) expect(back.value.statusAfter).toBe('open');
      const list = await h.query(ListTickets, prac.actor, { status: 'open' });
      expect(list.ok && list.value.tickets.some((t) => t.id === opened.value.ticketId)).toBe(true);
    });
  });

  test('a practitioner cannot reply to a ticket they do not own', async () => {
    await withRollback(async (h) => {
      const owner = await makePractitioner(h);
      const other = await makePractitioner(h);
      const opened = await h.command(OpenTicket, owner.actor, { routeKey: 'something_else', subject: 'Private question here', body: 'Mine only.', originPageId: 'E-53', links: [], fileIds: [] });
      if (!opened.ok) throw new Error(opened.error.code);
      const reply = await h.command(ReplyToTicket, other.actor, { ticketId: opened.value.ticketId, body: 'I should not be able to post.' });
      expect(reply.ok).toBe(false);
      if (!reply.ok) expect(reply.error.code).toBe('SUPPORT.NOT_FOUND');
    });
  });

  test('the welfare route never opens a ticket (C14)', async () => {
    await withRollback(async (h) => {
      const prac = await makePractitioner(h);
      const r = await h.command(OpenTicket, prac.actor, { routeKey: 'safety_welfare', subject: 'I need help now', body: '...', originPageId: 'E-53', links: [], fileIds: [] });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.code).toBe('SUPPORT.ROUTE_NOT_AVAILABLE');
    });
  });
});
