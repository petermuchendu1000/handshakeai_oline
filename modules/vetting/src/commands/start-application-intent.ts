/**
 * vetting.StartApplicationIntent (12 §5.1, §4.1; E-01, M-05). Anonymous. The flow has hashed the email and IP
 * with the pepper and verified the bot check; the raw address never reaches this command. No event (personal
 * data); 10's RequestSignIn is called by the route after this commits.
 *
 * Because the actor is anonymous, every upstream read here must be one an anonymous caller is entitled to make —
 * the kernel runs a callee with the caller's actor. That is why the engagement target is gated on 13's
 * `GetPublicEngagementFacts` and not on `GetEngagementTerms`; see `engagementIsOpen` below.
 */
import { addSeconds, defineCommand, ok, type CommandContext, type Result } from '@pantheons/kernel';
import { z } from 'zod';
import { APPLICATION_SOURCES } from '../domain/application';
import { upsertIntent } from '../infra/applications-repo';
import { checkRateLimit } from '../infra/kernel';
import { readNumbers } from '../infra/parameters';
import { callUpstream, GetLegalDocument, GetPublicEngagementFacts } from '../infra/upstream';
import { resolveTarget } from './checklist';
import { errorsOf, vfail } from './support';

/**
 * "Target open" for an **engagement** target, as 12 §5.1 states the one precondition of this command, read the
 * only way an anonymous caller can read it.
 *
 * This used to go through `resolveTarget`, which asks 13 for `labs.GetEngagementTerms` and 14 for the field panel.
 * Neither is readable without an account: 13 §5.2 lists the terms' callers as engaged practitioners, the tenant,
 * staff and modules 12, 14 and 19 as **system**, 13 §8 dashes anonymous out of the row, and the terms' output
 * requires four columns the `anon` role has no select on at all (`…410200_labs_create_engagements.sql:437`). Since
 * the kernel runs a callee with the caller's actor, every anonymous Apply refused with
 * `VETTING.DEPENDENCY_UNAVAILABLE {query: labs.GetEngagementTerms, code: LABS.UNAUTHENTICATED}` — E-01's first
 * command, for the only target type the public listing offers. 13 now publishes the gate itself
 * (`labs.GetPublicEngagementFacts`, 13 §5.2) from the public read model behind M-04 and M-05.
 *
 * The panel and the field are deliberately not resolved here. `vetting.application_intents` has no field column,
 * and `ck_application_intents__target` wants `engagement_id` for an engagement target while this command stores
 * `panel_id` as null for one — so the panel `resolveTarget` used to compute was discarded on the way to the insert.
 * It is `StartApplication` that must have one (`vetting.applications.panel_id` is `not null`), and that command
 * runs as the practitioner or as system, both of which may ask 14.
 */
async function engagementIsOpen(
  ctx: Pick<CommandContext, 'query' | 'tx'>,
  engagementId: string,
): Promise<Result<{ isOpen: boolean; closedOn: string | null }>> {
  const answer = await callUpstream(ctx.query, ctx.tx, GetPublicEngagementFacts, { engagementId });
  if (!answer.available) return vfail('dependencyUnavailable', { query: 'labs.GetPublicEngagementFacts', code: answer.code });
  const f = answer.value.facts;
  // 13 answers null when no live or closed listing carries this engagement. There is nothing an anonymous visitor
  // could have applied to, and 13 has told us so without a refusal, so this is a closed target and not an outage.
  if (f === null) return vfail('targetClosed', { closedOn: null, reason: 'no_public_listing' });
  // Open means both: the lab's engagement is open, and its listing is still live. A `closed` listing stays
  // readable through D-70's redirect window, and applying to it is exactly what E-01's "filled its places" state
  // is for.
  return ok({ isOpen: f.engagementStatus === 'open' && f.listingStatus === 'live', closedOn: f.closedAt !== null ? f.closedAt.slice(0, 10) : f.closesOn });
}

const sha256 = z.string().regex(/^[0-9a-f]{64}$/);

export const StartApplicationIntent = defineCommand({
  name: 'vetting.StartApplicationIntent',
  input: z.object({
    targetType: z.enum(['engagement', 'panel']),
    engagementId: z.uuid().nullable(),
    panelId: z.uuid().nullable(),
    displayName: z.string().trim().min(1).max(120),
    emailSha256: sha256,
    ipSha256: sha256,
    linkedinUrl: z.string().regex(/^https:\/\/(www\.)?linkedin\.com\/in\//).max(300).nullable(),
    declaresNoLinkedin: z.boolean(),
    registryUrl: z.string().regex(/^https:\/\//).max(300).nullable(),
    agreementVersionId: z.uuid(),
    eligibilityAck: z.literal(true),
    source: z.enum(APPLICATION_SOURCES),
    botCheck: z.enum(['passed', 'failed', 'unavailable']),
  }),
  output: z.object({ intentId: z.uuid() }),
  consequential: false,
  errors: errorsOf('targetClosed', 'agreementVersionStale', 'linkedinOrDeclarationRequired', 'rateLimited', 'dependencyUnavailable'),
  authorize: (actor) => actor.kind === 'anonymous',
  handler: async (ctx, input) => {
    if (input.botCheck === 'failed') return vfail('rateLimited', { reason: 'bot_check' });
    if (input.linkedinUrl === null && !input.declaresNoLinkedin) return vfail('linkedinOrDeclarationRequired');

    // [decided in build] The intent shares the sign-in throttles that the same form submission triggers (10 §4.1).
    const limits = await readNumbers(ctx, ['iam.otp_requests_per_email_per_10min', 'iam.otp_requests_per_ip_per_hour', 'vetting.intent_ttl_days']);
    if (!limits.ok) return limits;
    const byEmail = await checkRateLimit(ctx.tx, 'vetting.intent_email', { kind: 'email', hash: input.emailSha256 }, limits.value['iam.otp_requests_per_email_per_10min'], 600);
    const byIp = await checkRateLimit(ctx.tx, 'vetting.intent_ip', { kind: 'ip', hash: input.ipSha256 }, limits.value['iam.otp_requests_per_ip_per_hour'], 3600);
    if (!byEmail.allowed || !byIp.allowed) return vfail('rateLimited', { retryAt: byEmail.retryAt ?? byIp.retryAt });

    // An engagement target is gated on 13's public facts; a panel target still goes through `resolveTarget`, which
    // asks 14 for the panel's field and intake state. 14 gates `GetPanelField` and `GetPanelCapacity` on
    // `isSystemActor`, so the panel half of E-01 (M-19 sign-ups) still refuses an anonymous caller — reported to 14.
    let engagementId: string | null = null;
    let isOpen: boolean;
    let closedOn: string | null;
    let panelId: string | null = null;
    if (input.targetType === 'engagement') {
      if (input.engagementId === null) return vfail('engagementNotFound');
      const gate = await engagementIsOpen(ctx, input.engagementId);
      if (!gate.ok) return gate;
      engagementId = input.engagementId;
      ({ isOpen, closedOn } = gate.value);
    } else {
      const target = await resolveTarget(ctx, input);
      if (!target.ok) return target;
      engagementId = target.value.engagementId;
      panelId = target.value.panelId;
      ({ isOpen, closedOn } = target.value);
    }
    if (!isOpen) return vfail('targetClosed', { closedOn, panelId });

    // C19: the agreement shown beside the button must be the version in force.
    const agreement = await callUpstream(ctx.query, ctx.tx, GetLegalDocument, { documentKey: 'practitioner_agreement' });
    if (!agreement.available) return vfail('dependencyUnavailable', { query: 'content.GetLegalDocument', code: agreement.code });
    // 23's answer is nullable: no version of the agreement is in force, so there is nothing to accept (C19).
    if (agreement.value === null) return vfail('dependencyUnavailable', { query: 'content.GetLegalDocument', reason: 'no_version_in_force' });
    if (agreement.value.versionId !== input.agreementVersionId) return vfail('agreementVersionStale');

    const expiresAt = addSeconds(ctx.now, limits.value['vetting.intent_ttl_days'] * 86_400);
    const intentId = await ctx.asWriter('vetting', (w) =>
      upsertIntent(w, {
        emailSha256: input.emailSha256,
        targetType: input.targetType,
        engagementId,
        panelId: input.targetType === 'panel' ? panelId : null,
        displayName: input.displayName,
        linkedinUrl: input.linkedinUrl,
        declaresNoLinkedin: input.declaresNoLinkedin,
        registryUrl: input.registryUrl,
        agreementVersionId: input.agreementVersionId,
        source: input.source,
        expiresAt,
      }),
    );
    return ok({ intentId });
  },
});
