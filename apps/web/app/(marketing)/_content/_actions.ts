'use server';

/**
 * Server Actions for module 23's public forms (23 §3.8, §3.9, §3.10; 37 §10): topic subscriptions (M-31 ownership,
 * S-18 subprocessors, M-41 research), prospect document requests (M-32, L-26) and press requests (M-23).
 *
 * Post / redirect / get, so every form works with JavaScript off. Errors travel as `?error=<CODE>` and the page
 * renders the catalogue text; nothing personal goes in a URL. The email address is hashed with the platform pepper
 * before the command sees it (00 §8.4): the command stores the address for the double opt-in send and the hash for
 * dedupe, and never receives a raw address it does not need.
 *
 * A subscription answers the same whether or not the address was already on the list (email enumeration), and the
 * copy says so rather than leaving the reader to infer it.
 *
 * The bot check is a real verification, not the presence of a form field: the Turnstile token is posted to the
 * provider through 23's `BotCheck` port (23 §8). A token that is absent or forged fails, and a check that cannot
 * be RUN at all — no `TURNSTILE_SECRET_KEY`, so the port is null — refuses the submission with its own outcome
 * rather than passing by default. Each outcome gets its own redirect value so the page can say which happened.
 */
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { CORRELATION_HEADER } from '@/server/correlation';
import { contentPorts, RequestDocument, Subscribe, SubmitPressRequest, verifyBotToken, type BotCheckOutcome } from '@pantheons/content';
import type { ActorContext } from '@pantheons/kernel';
import { runCommand } from '@/server/composition';

const SUBSCRIPTION_TOPICS = ['research', 'subprocessors', 'ownership', 'legal_changes'] as const;
type Topic = (typeof SUBSCRIPTION_TOPICS)[number];

function text(form: FormData, name: string): string | null {
  const value = form.get(name);
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function safeReturn(form: FormData, fallback: string): string {
  const value = text(form, 'return');
  return value !== null && value.startsWith('/') && !value.startsWith('//') ? value : fallback;
}

function anonymous(correlationId: string): ActorContext {
  return { kind: 'anonymous', userId: null, correlationId, locale: 'en', timeZone: 'UTC' };
}

async function sha256Hex(value: string): Promise<string> {
  const digest = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** The correlation id the middleware set, and the caller's IP, which Turnstile takes as `remoteip`. */
async function requestContext(): Promise<{ correlationId: string; ip: string | null }> {
  const h = await headers();
  return {
    correlationId: h.get(CORRELATION_HEADER) ?? crypto.randomUUID(),
    ip: h.get('cf-connecting-ip') ?? h.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null,
  };
}

/** Verifies the posted Turnstile token through the port; never passes on a missing provider or a failed call. */
async function checkBot(form: FormData, ip: string | null): Promise<BotCheckOutcome> {
  return verifyBotToken(contentPorts().botCheck, text(form, 'cf-turnstile-response'), ip);
}

/** `content.Subscribe` (§3.8): the double opt-in starts here; 22 sends the one confirmation email. */
export async function subscribeAction(form: FormData): Promise<void> {
  const back = safeReturn(form, '/');
  const topicRaw = text(form, 'topic') ?? '';
  const topic = (SUBSCRIPTION_TOPICS as readonly string[]).includes(topicRaw) ? (topicRaw as Topic) : null;
  const email = text(form, 'email');
  if (topic === null || email === null) redirect(`${back}?subscribe=error#subscribe`);
  const { correlationId, ip } = await requestContext();
  const bot = await checkBot(form, ip);
  if (bot !== 'passed') redirect(`${back}?subscribe=${bot === 'unavailable' ? 'check-unavailable' : 'bot'}#subscribe`);
  const result = await runCommand(Subscribe, anonymous(correlationId), {
    topic,
    email,
    emailSha256: await sha256Hex(email.toLowerCase()),
    labOrgId: null,
    botCheckPassed: true,
  });
  if (!result.ok) redirect(`${back}?subscribe=error#subscribe`);
  // One answer whether or not the address was already subscribed: a distinct "already subscribed" reply would let
  // anyone test addresses one at a time and learn who is on a list. Same pattern as M-19's waitlist, which answers
  // STAFFING.ALREADY_SUBSCRIBED exactly like a success, and the copy says so out loud.
  redirect(`${back}?subscribe=received#subscribe`);
}

/** `content.RequestDocument` (§3.9) from a public page: a prospect with a verified contact and Turnstile. */
export async function requestDocumentsAction(form: FormData): Promise<void> {
  const back = safeReturn(form, '/trust');
  const contactEmail = text(form, 'email');
  const contactName = text(form, 'name');
  if (contactEmail === null || contactName === null) redirect(`${back}?request=error#request`);
  const { correlationId, ip } = await requestContext();
  const bot = await checkBot(form, ip);
  if (bot !== 'passed') redirect(`${back}?request=${bot === 'unavailable' ? 'check-unavailable' : 'bot'}#request`);
  const result = await runCommand(RequestDocument, anonymous(correlationId), {
    requestType: 'documents',
    diligenceDocumentIds: form.getAll('document').filter((v): v is string => typeof v === 'string'),
    questionnaireFileId: null,
    contactName,
    contactEmail,
    organisationName: text(form, 'company'),
    leadId: null,
    botCheckPassed: true,
  });
  if (!result.ok) redirect(`${back}?request=error#request`);
  redirect(`${back}?request=${result.value.ref}#request`);
}

/** `content.SubmitPressRequest` (§3.10): the M-23 press desk and Open Door form. */
export async function submitPressRequestAction(form: FormData): Promise<void> {
  const back = safeReturn(form, '/press');
  const name = text(form, 'name');
  const outlet = text(form, 'outlet');
  const email = text(form, 'email');
  const topic = text(form, 'topic');
  if (name === null || outlet === null || email === null || topic === null) redirect(`${back}?press=error#press`);
  const { correlationId, ip } = await requestContext();
  const bot = await checkBot(form, ip);
  if (bot !== 'passed') redirect(`${back}?press=${bot === 'unavailable' ? 'check-unavailable' : 'bot'}#press`);
  const result = await runCommand(SubmitPressRequest, anonymous(correlationId), {
    requestKind: text(form, 'kind') === 'open_door' ? 'open_door' : 'press_desk',
    name,
    outlet,
    beat: text(form, 'beat'),
    email,
    topic,
    fieldId: null,
    deadlineOn: text(form, 'deadline'),
    botCheckPassed: true,
  });
  if (!result.ok) redirect(`${back}?press=error#press`);
  redirect(`${back}?press=${result.value.ref}#press`);
}
