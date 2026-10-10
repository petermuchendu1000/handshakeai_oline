'use server';

/**
 * L-26 Server Actions (23 §3.9; 37 §10): a signed-in lab member files a document request and subscribes to
 * ownership changes. Post / redirect / get, so both work with JavaScript off.
 */
import { redirect } from 'next/navigation';
import { RequestDocument, Subscribe } from '@pantheons/content';
import { requireActor } from '@/server/actor';
import { runCommand } from '@/server/composition';

function text(form: FormData, name: string): string | null {
  const value = form.get(name);
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

async function sha256Hex(value: string): Promise<string> {
  const digest = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function requestDiligenceDocumentsAction(form: FormData): Promise<void> {
  const { actor } = await requireActor('/diligence');
  const requestType = text(form, 'requestType');
  const result = await runCommand(RequestDocument, actor, {
    requestType: requestType === 'questionnaire' || requestType === 'diligence_call' ? requestType : 'documents',
    diligenceDocumentIds: form.getAll('document').filter((v): v is string => typeof v === 'string'),
    questionnaireFileId: text(form, 'questionnaireFileId'),
    contactName: null,
    contactEmail: null,
    organisationName: text(form, 'organisationName'),
    leadId: null,
    botCheckPassed: true,
  });
  if (!result.ok) redirect(`/diligence?error=${encodeURIComponent(result.error.code)}#request`);
  redirect(`/diligence?request=${result.value.ref}#requests`);
}

export async function subscribeOwnershipAction(form: FormData): Promise<void> {
  const { actor } = await requireActor('/diligence');
  const email = text(form, 'email');
  if (email === null) redirect('/diligence?subscribe=error#subscribe');
  const result = await runCommand(Subscribe, actor, {
    topic: 'ownership',
    email,
    emailSha256: await sha256Hex(email.toLowerCase()),
    labOrgId: actor.labOrgId ?? null,
    botCheckPassed: true,
  });
  if (!result.ok) redirect('/diligence?subscribe=error#subscribe');
  // One answer either way: the form takes any address, so a distinct "already subscribed" reply would let a signed-in
  // member test whether a colleague's or an outsider's address is on the list.
  redirect('/diligence?subscribe=received#subscribe');
}
