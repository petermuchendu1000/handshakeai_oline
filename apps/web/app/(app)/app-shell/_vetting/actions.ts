'use server';
/**
 * Server Actions for module 12's practitioner pages (00 §10: one action per command; each re-resolves the actor and
 * redirects with `?notice=` or `?error=CODE&ref=`, so every form works without JavaScript).
 */
import { ProvideRequestedInformation, StartApplication, WithdrawApplication } from '@pantheons/vetting';
import { requireActor } from '@/server/actor';
import { runCommand } from '@/server/composition';
import { finish, idempotencyKey, str } from './server';

const E01 = (engagementId: string) => `/apply/${engagementId}`;
const E05 = (applicationId: string) => `/applications/${applicationId}`;

export async function startApplicationAction(formData: FormData): Promise<void> {
  const engagementId = str(formData, 'engagementId');
  const { actor } = await requireActor(E01(engagementId));
  const result = await runCommand(StartApplication, actor, {
    targetType: 'engagement',
    engagementId,
    panelId: null,
    source: 'listing',
    idempotencyKey: idempotencyKey('apply'),
  });
  if (result.ok) finish(result, actor, E01(engagementId), 'E-01', 'started', E05(result.value.applicationId));
  await finish(result, actor, E01(engagementId), 'E-01');
}

export async function withdrawApplicationAction(formData: FormData): Promise<void> {
  const applicationId = str(formData, 'applicationId');
  const { actor } = await requireActor(E05(applicationId));
  const result = await runCommand(WithdrawApplication, actor, { applicationId });
  await finish(result, actor, E05(applicationId), 'E-05', 'withdrawn');
}

export async function provideInformationAction(formData: FormData): Promise<void> {
  const applicationId = str(formData, 'applicationId');
  const responseText = str(formData, 'responseText');
  const { actor } = await requireActor(E05(applicationId));
  const result = await runCommand(ProvideRequestedInformation, actor, {
    applicationId,
    responseText,
    fileIds: [],
    idempotencyKey: idempotencyKey('info'),
  });
  await finish(result, actor, E05(applicationId), 'E-05', 'sent');
}
