/** Referral flows (v1, 14 §4.12): the random code and the keyed invitee hash are prepared outside the commands. */
import type { ActorContext, Result } from '@pantheons/kernel';
import { CreateReferralLink } from '../commands/create-referral-link';
import { SendReferralInvite } from '../commands/send-referral-invite';
import { normaliseEmail } from './waitlist';
import type { StaffingRuntime } from './runtime';

export function createReferralLink(rt: StaffingRuntime, actor: ActorContext, input: { panelId: string | null; engagementId: string | null; referrerDisplay: 'name' | 'colleague_in_field'; note: string | null }): Promise<Result<{ referralCodeId: string; code: string; monthlyUseCap: number }>> {
  return rt.command(CreateReferralLink, actor, { ...input, codeBytes: Array.from(rt.random.bytes(7)) });
}

export async function sendReferralInvite(rt: StaffingRuntime, actor: ActorContext, input: { referralCodeId: string; inviteeEmail: string }): Promise<Result<{ referralId: string }>> {
  const email = normaliseEmail(input.inviteeEmail);
  return rt.command(SendReferralInvite, actor, { referralCodeId: input.referralCodeId, inviteeEmail: email, inviteeEmailHmac: await rt.hasher.hash('email', email) });
}
