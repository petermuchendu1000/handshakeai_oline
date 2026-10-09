/**
 * vetting.ConvertApplicationIntent (12 §5.1, §4.1). Turns the unexpired E-01 intents of an email hash into
 * applications once the practitioner exists. Runs as the system on `profile.practitioner.created`, or as the
 * practitioner on first sign-in with the hash of their verified session email (the flow hashes it with IAM's
 * pepper). Idempotent: a converted intent is skipped; an active application for the same target is reused
 * (`uq_applications__active_target`).
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { markIntentConverted, openIntentsForEmail } from '../infra/applications-repo';
import { startApplication } from './start-application';
import { isPractitioner, isSystemFor } from './support';

export const ConvertApplicationIntent = defineCommand({
  name: 'vetting.ConvertApplicationIntent',
  input: z.object({ practitionerId: z.uuid(), emailSha256: z.string().regex(/^[0-9a-f]{64}$/) }),
  output: z.object({ converted: z.array(z.object({ intentId: z.uuid(), applicationId: z.uuid(), ref: z.string() })) }),
  consequential: false,
  errors: [],
  authorize: (actor, input) => (isPractitioner(actor) && actor.practitionerId === input.practitionerId) || isSystemFor(actor, ['vetting.convert_intent', 'vetting.on_practitioner_created']),
  handler: async (ctx, input) => {
    // Intents are system-only (12 §6.2); a practitioner reads their own through the writer role inside the command.
    const intents = await ctx.asWriter('vetting', (w) => openIntentsForEmail(w, input.emailSha256, ctx.now));
    const converted: { intentId: string; applicationId: string; ref: string }[] = [];
    for (const intent of intents) {
      const started = await startApplication(ctx, {
        targetType: intent.targetType,
        engagementId: intent.engagementId,
        panelId: intent.panelId,
        source: intent.source,
        idempotencyKey: `intent:${intent.id}`,
        practitionerId: input.practitionerId,
      });
      let applicationId: string;
      let ref: string;
      if (started.ok) {
        applicationId = started.value.applicationId;
        ref = started.value.ref;
      } else if (started.error.code === 'VETTING.ALREADY_APPLIED') {
        applicationId = String(started.error.details?.['applicationId']);
        ref = String(started.error.details?.['ref']);
      } else {
        return started;
      }
      await ctx.asWriter('vetting', (w) => markIntentConverted(w, intent.id, applicationId));
      converted.push({ intentId: intent.id, applicationId, ref });
    }
    return ok({ converted });
  },
});
