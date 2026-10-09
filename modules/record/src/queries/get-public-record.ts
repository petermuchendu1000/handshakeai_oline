/**
 * record.GetPublicRecord (19 §4.3 item 2, §5.2; `/r/<handle>`): anon, through `record.public_record(handle)` and
 * `record.public_masthead(handle)` (security definer): public sections and public entries at current versions, the
 * masthead (verified name through 11, headline level, fields), credentials minus hidden ones, robots flag (REC-6).
 * Pay never appears; hours only with both opt-ins; client names only with permission and opt-in (REC-5).
 */
import { GetPublicRecord } from '@pantheons/contracts/record';
import { defineQuery, ok } from '@pantheons/kernel';
import { publicEntryCodes, publicMasthead, publicRecord } from '../infra/sharing';
import { anyone } from './_authz';
import { masthead, publicEntry } from './_views';
import { displayCode } from '../domain/verify';

export const getPublicRecord = defineQuery(GetPublicRecord, {
  authorize: anyone,
  handler: async (ctx, input) => {
    const r = await publicRecord(ctx.tx, input.handle);
    if (r.state !== 'enabled') {
      return ok({ state: r.state, handle: r.handle, isIndexable: false, sections: [], masthead: null, entries: [], asOf: null });
    }
    const m = await publicMasthead(ctx.tx, input.handle);
    const codes = await publicEntryCodes(ctx.tx, input.handle);
    const sections = r.public_sections ?? ['masthead'];
    const head = m
      ? await masthead(ctx, m.practitioner_id, m.record_ref ?? '', m.hidden_credential_ids, m.updated_at, true, m.levels)
      : null;
    if (head && !sections.includes('credentials')) head.credentials = [];
    return ok({
      state: 'enabled' as const,
      handle: r.handle,
      isIndexable: r.is_indexable,
      sections,
      masthead: head,
      entries: (r.entries ?? []).map((e) => {
        const p = publicEntry(e);
        const code = codes.get(p.lineageId);
        return { ...p, verifyCode: code ? displayCode(code) : null };
      }),
      asOf: r.as_of,
    });
  },
});
