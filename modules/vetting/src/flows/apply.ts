/**
 * E-01 / M-05 apply flow (12 §4.1). The Server Action hands the form here; this flow normalises and hashes the
 * email and IP with IAM's pepper (the raw values never reach a vetting command or table), checks the bot token,
 * records the intent, and returns the normalised email so the action can call IAM's sign-in flow (S-02) after the
 * commit. On first sign-in, `convertPendingIntents` turns the intents of the verified email into applications.
 */
import { fail, ok, type ActorContext, type Result } from '@pantheons/kernel';
import { z } from 'zod';
import { ConvertApplicationIntent } from '../commands/convert-application-intent';
import { StartApplication } from '../commands/start-application';
import { StartApplicationIntent } from '../commands/start-application-intent';
import { APPLICATION_SOURCES } from '../domain/application';
import type { VettingRuntime } from './runtime';

export const applyFormSchema = z.object({
  targetType: z.enum(['engagement', 'panel']),
  targetId: z.uuid(),
  displayName: z.string().trim().min(1).max(120),
  email: z.string().trim().toLowerCase().email().max(320),
  linkedinUrl: z.string().trim().max(300).optional(),
  noLinkedin: z.boolean(),
  registryUrl: z.string().trim().max(300).optional(),
  agreementVersionId: z.uuid(),
  eligibilityAck: z.boolean(),
  source: z.enum(APPLICATION_SOURCES).default('listing'),
  botToken: z.string().nullable(),
});
export type ApplyForm = z.input<typeof applyFormSchema>;

export async function startApplicationIntentFlow(rt: VettingRuntime, actor: ActorContext, req: { ip: string | null }, form: ApplyForm): Promise<Result<{ intentId: string; email: string }>> {
  const parsed = applyFormSchema.safeParse(form);
  if (!parsed.success) return fail({ code: 'VETTING.INPUT_INVALID', category: 'validation', details: { fields: parsed.error.issues.map((i) => i.path.join('.')) } });
  const f = parsed.data;
  if (!f.eligibilityAck) return fail({ code: 'VETTING.INPUT_INVALID', category: 'validation', details: { fields: ['eligibilityAck'] } });
  const linkedin = f.linkedinUrl ? f.linkedinUrl : null;
  if (linkedin !== null && !/^https:\/\/(www\.)?linkedin\.com\/in\//.test(linkedin)) return fail({ code: 'VETTING.INPUT_INVALID', category: 'validation', details: { fields: ['linkedinUrl'] } });
  const registry = f.registryUrl ? f.registryUrl : null;
  if (registry !== null && !/^https:\/\//.test(registry)) return fail({ code: 'VETTING.INPUT_INVALID', category: 'validation', details: { fields: ['registryUrl'] } });
  const [emailSha256, ipSha256, botCheck] = await Promise.all([rt.hasher.hash('email', f.email), rt.hasher.hash('ip', req.ip ?? 'unknown'), rt.botCheck.verify(f.botToken, req.ip)]);
  const started = await rt.command(StartApplicationIntent, actor, {
    targetType: f.targetType,
    engagementId: f.targetType === 'engagement' ? f.targetId : null,
    panelId: f.targetType === 'panel' ? f.targetId : null,
    displayName: f.displayName,
    emailSha256,
    ipSha256,
    linkedinUrl: linkedin,
    declaresNoLinkedin: f.noLinkedin,
    registryUrl: registry,
    agreementVersionId: f.agreementVersionId,
    eligibilityAck: true,
    source: f.source,
    botCheck,
  });
  if (!started.ok) return started;
  return ok({ intentId: started.value.intentId, email: f.email });
}

/** First sign-in: the verified session email's hash converts the visitor's intents (S-02 → E-05). */
export async function convertPendingIntents(rt: VettingRuntime, actor: ActorContext, verifiedEmail: string): Promise<Result<{ applicationIds: string[] }>> {
  if (actor.kind !== 'practitioner' || !actor.practitionerId) return ok({ applicationIds: [] });
  const emailSha256 = await rt.hasher.hash('email', verifiedEmail.trim().toLowerCase());
  const converted = await rt.command(ConvertApplicationIntent, actor, { practitionerId: actor.practitionerId, emailSha256 });
  if (!converted.ok) return converted;
  return ok({ applicationIds: converted.value.converted.map((c) => c.applicationId) });
}

/** E-01 / E-16 signed in: apply directly. */
export async function applySignedIn(rt: VettingRuntime, actor: ActorContext, target: { targetType: 'engagement' | 'panel'; targetId: string; source: (typeof APPLICATION_SOURCES)[number] }, idempotencyKey: string) {
  return rt.command(StartApplication, actor, {
    targetType: target.targetType,
    engagementId: target.targetType === 'engagement' ? target.targetId : null,
    panelId: target.targetType === 'panel' ? target.targetId : null,
    source: target.source,
    idempotencyKey,
  });
}
