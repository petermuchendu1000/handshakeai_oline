/**
 * record.ResolveShareLink (19 §4.3 item 3, §5.2; `/r/s/<token>`): an active link counts the view and shows its fixed
 * items at current versions; revoked and expired links return the fixed pattern with no name, entry or count (REC-7).
 */
import { ResolveShareLink } from '@pantheons/contracts/record';
import { defineQuery, ok } from '@pantheons/kernel';
import { resolveLink } from '../infra/sharing';
import { anyone } from './_authz';
import { masthead, publicEntry } from './_views';
import { displayCode } from '../domain/verify';

export const resolveShareLink = defineQuery(ResolveShareLink, {
  authorize: anyone,
  handler: async (ctx, input) => {
    const r = await resolveLink(ctx.tx, input.token);
    if (r.state !== 'active' || !r.practitioner_id) {
      return ok({ state: r.state, kind: null, sections: [], masthead: null, entries: [], letters: [] });
    }
    const items = r.items ?? [];
    const head = await masthead(ctx, r.practitioner_id, r.record_ref ?? '', [], null, true, []);
    if (!(r.sections ?? []).includes('credentials')) head.credentials = [];
    return ok({
      state: 'active' as const,
      kind: (r.kind as 'private_link' | 'pdf_only' | null) ?? null,
      sections: r.sections ?? [],
      masthead: head,
      entries: items.filter((i) => i['item_type'] === 'record_entry_lineage').map(publicEntry),
      letters: items
        .filter((i) => i['item_type'] === 'reference_letter')
        .map((i) => ({
          letterId: i['item_id'] as string,
          signerRoleLabel: (i['signer_role_label'] as string | null) ?? null,
          signedOn: (i['signed_on'] as string | null) ?? null,
          verifyCode: typeof i['verify_code'] === 'string' ? displayCode(i['verify_code'] as string) : null,
        })),
    });
  },
});
