/**
 * vetting.StartApplicationIntent (12 §5.1, §4.1; E-01, M-05). Anonymous. The flow has hashed the email and IP
 * with the pepper and verified the bot check; the raw address never reaches this command. No event (personal
 * data); 10's RequestSignIn is called by the route after this commits.
 */
import { addSeconds, defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { APPLICATION_SOURCES } from '../domain/application';
import { upsertIntent } from '../infra/applications-repo';
import { checkRateLimit } from '../infra/kernel';
import { readNumbers } from '../infra/parameters';
import { callUpstream, GetLegalDocument } from '../infra/upstream';
import { resolveTarget } from './checklist';
import { errorsOf, vfail } from './support';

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

    const target = await resolveTarget(ctx, input);
    if (!target.ok) return target;
    if (!target.value.isOpen) return vfail('targetClosed', { closedOn: target.value.closedOn, panelId: target.value.panelId });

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
        engagementId: target.value.engagementId,
        panelId: target.value.targetType === 'panel' ? target.value.panelId : null,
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
