/**
 * record.CreateShareLink (19 §3.3, §4.3 item 3; C15): a private link (`/r/s/<token>`) or a PDF-only share with fixed
 * items, an expiry and an optional view cap. The token (≥ 128 bits) is looked up by its sha256 and kept only
 * envelope-encrypted so "Copy link" works later (R-077). Items are the owner's final entries (current lineage) and
 * signed letters; while sharing is paused, entries finalised after the pause cannot be included.
 */
import { RecordShareLinkCreated } from '@pantheons/contracts/record';
import { addSeconds, defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { RECORD_ERRORS } from '../domain/errors';
import { LINK_EXPIRY_DAYS, mayShare, normaliseSections, PUBLIC_SECTIONS } from '../domain/sharing';
import { findCurrentVersion, findSettings } from '../infra/entries';
import { hex, toBase64Url } from '../infra/issue-code';
import { findLetter, findRequest } from '../infra/letters';
import { recordPorts } from '../infra/runtime';
import { findSnapshot, insertLink, insertLinkItem } from '../infra/sharing';
import { newId } from './_ops/entries';
import { fail, isPractitioner, ownPractitionerId, typed } from './_support';

export const CreateShareLink = defineCommand({
  name: 'record.CreateShareLink',
  input: z.object({
    kind: z.enum(['private_link', 'pdf_only']),
    sections: z.array(z.enum(PUBLIC_SECTIONS)).default(['masthead']),
    items: z.array(z.object({ type: z.enum(['record_entry_lineage', 'reference_letter']), id: z.uuid(), showClientName: z.boolean().default(false) })).max(100).default([]),
    expiresInDays: z.number().int().refine((d) => (LINK_EXPIRY_DAYS as readonly number[]).includes(d), 'expiry').default(30),
    maxViews: z.number().int().min(1).max(10000).nullable().default(null),
    snapshotId: z.uuid().nullable().default(null),
  }),
  output: z.object({ shareLinkId: z.uuid(), token: z.string(), expiresAt: z.string() }),
  consequential: false,
  errors: ['RECORD.SHARE_SCOPE_EMPTY', 'RECORD.ITEM_NOT_OWN', 'RECORD.VISIBILITY_PAUSED', 'RECORD.EXPIRY_NOT_ALLOWED', 'RECORD.ENCRYPTION_UNAVAILABLE'],
  authorize: isPractitioner,
  handler: async (ctx, input) => {
    const practitionerId = ownPractitionerId(ctx);
    const sections = normaliseSections(input.sections);
    if (input.kind === 'private_link' && input.items.length === 0 && sections.length <= 1) return fail(RECORD_ERRORS.shareScopeEmpty);
    if (input.kind === 'pdf_only') {
      if (!input.snapshotId) return fail(RECORD_ERRORS.shareScopeEmpty);
      const snap = await findSnapshot(ctx.tx, input.snapshotId);
      if (!snap || snap.practitioner_id !== practitionerId) return fail(RECORD_ERRORS.itemNotOwn);
      if (snap.render_status !== 'rendered') return fail({ ...RECORD_ERRORS.shareScopeEmpty, details: { reason: 'snapshot_not_rendered' } });
    }
    const settings = await findSettings(ctx.tx, practitionerId);
    const pause = { paused: settings?.pause_new_public_sharing ?? false, pausedSince: settings?.pause_started_at ?? null };
    for (const item of input.items) {
      if (item.type === 'record_entry_lineage') {
        const e = await findCurrentVersion(ctx.tx, item.id);
        if (!e || e.practitioner_id !== practitionerId) return fail(RECORD_ERRORS.itemNotOwn);
        const verdict = mayShare({ status: e.status, finalisedAt: e.finalised_at }, pause);
        if (verdict === 'not_shareable') return fail(RECORD_ERRORS.entryNotShareable);
        if (verdict === 'paused') return fail(RECORD_ERRORS.visibilityPaused);
      } else {
        const l = await findLetter(ctx.tx, item.id);
        const r = l ? await findRequest(ctx.tx, l.request_id) : null;
        if (!l || !r || r.practitioner_id !== practitionerId || l.status !== 'signed') return fail(RECORD_ERRORS.itemNotOwn);
      }
    }
    const ports = recordPorts();
    const token = toBase64Url(ports.random.bytes(24));
    const id = newId(ctx);
    let ciphertext: Uint8Array;
    try {
      ciphertext = await ports.tokens.encrypt(token, `record.share_links.token_ciphertext:${id}`);
    } catch {
      return fail(RECORD_ERRORS.encryptionUnavailable);
    }
    const tokenSha = hex(await ports.sha256(token));
    const expiresAt = addSeconds(ctx.now, input.expiresInDays * 86400);
    return ctx.asWriter('record', async (w) => {
      await insertLink(w, { id, practitionerId, kind: input.kind, tokenSha256: tokenSha, tokenCiphertext: ciphertext, sections, expiresAt, maxViews: input.maxViews, snapshotId: input.snapshotId });
      for (const item of input.items) await insertLinkItem(w, id, item.type, item.id, item.showClientName);
      const emitted = await ctx.emit(
        RecordShareLinkCreated,
        { share_link_id: typed.link(id), kind: input.kind, item_count: input.items.length, expires_at: expiresAt, max_views: input.maxViews },
        { aggregateId: id, subjectPractitionerId: practitionerId },
      );
      if (!emitted.ok) return emitted;
      return ok({ shareLinkId: id, token, expiresAt });
    });
  },
});
