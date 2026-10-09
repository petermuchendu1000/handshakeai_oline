/** record.RevokeShareLink (19 §3.3; REC-7): the link shows "withdrawn by its owner" with no details from now on. */
import { RecordShareLinkRevoked } from '@pantheons/contracts/record';
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { RECORD_ERRORS } from '../domain/errors';
import { findLink, revokeLink } from '../infra/sharing';
import { fail, isPractitioner, ownPractitionerId, typed } from './_support';

export const RevokeShareLink = defineCommand({
  name: 'record.RevokeShareLink',
  input: z.object({ shareLinkId: z.uuid() }),
  output: z.object({ shareLinkId: z.uuid() }),
  consequential: false,
  errors: ['RECORD.LINK_NOT_ACTIVE'],
  authorize: isPractitioner,
  handler: async (ctx, input) => {
    const practitionerId = ownPractitionerId(ctx);
    const link = await findLink(ctx.tx, input.shareLinkId);
    if (!link || link.practitioner_id !== practitionerId) return fail(RECORD_ERRORS.notFound);
    return ctx.asWriter('record', async (w) => {
      if (!(await revokeLink(w, input.shareLinkId))) return fail(RECORD_ERRORS.linkNotActive);
      const emitted = await ctx.emit(RecordShareLinkRevoked, { share_link_id: typed.link(input.shareLinkId), by: 'owner' }, { aggregateId: input.shareLinkId, subjectPractitionerId: practitionerId });
      if (!emitted.ok) return emitted;
      return ok({ shareLinkId: input.shareLinkId });
    });
  },
});
