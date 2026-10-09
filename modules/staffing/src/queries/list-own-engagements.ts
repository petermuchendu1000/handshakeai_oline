/** staffing.ListOwnEngagements (E-35 MVP basic engagement list): every placement of the practitioner, newest first. */
import { defineQuery, ok } from '@pantheons/kernel';
import { ListOwnEngagements } from '@pantheons/contracts/staffing';
import { isPractitioner } from '../domain/authz';
import { engagementCards } from './_engagement-cards';

export const listOwnEngagements = defineQuery(ListOwnEngagements, {
  authorize: isPractitioner,
  handler: async (ctx) => ok({ engagements: await engagementCards(ctx.tx, ctx.actor.practitionerId as string) }),
});
