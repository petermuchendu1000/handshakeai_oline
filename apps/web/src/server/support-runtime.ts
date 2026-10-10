/**
 * Module 24's runtime (support flows/runtime.ts) assembled from configuration (37 §5, §8), for `draftAiAnswer`
 * (E-53's instant answer, A-31's staff draft) and 24's Server Actions.
 *
 * Every provider port fails closed, and the module supplies the closed form rather than this file inventing one:
 *   - no `SUPPORT_WORKERS_AI_*` → `unavailableAnswerModel`, so `DraftAiAnswer` records `failed` and the page keeps
 *     its honest "no instant answer" line while sending a ticket stays enabled (24 §4.6). That behaviour predates
 *     this wiring and must survive it: an unwired model is a missing convenience, never a blocked contact.
 *   - no `TURNSTILE_SECRET_KEY` → `unavailableBotCheck`, which verifies nothing, so a visitor form is REFUSED
 *     rather than silently accepted (24 §4.2, 00 §10).
 *   - no `IAM_HASH_PEPPER` → `unavailableEmailHasher`, which rejects, so an address is never stored as a
 *     guessable digest (R-070).
 *
 * Variables (all optional, already declared in env.ts): SUPPORT_WORKERS_AI_ACCOUNT_ID, SUPPORT_WORKERS_AI_API_TOKEN,
 * TURNSTILE_SECRET_KEY, IAM_HASH_PEPPER. Secrets come from the environment (ADR-0031), never the repository.
 */
import 'server-only';
import { systemClock } from '@pantheons/adapters';
import {
  configureSupport,
  WorkersAiAnswerModel,
  type SupportPorts,
  type SupportRuntime,
} from '@pantheons/support';
import { runCommand, runQuery } from './composition';

const env = (name: string): string | undefined => {
  const v = process.env[name];
  return v && v.trim().length > 0 ? v : undefined;
};

/** Workers AI answers support questions (ADR-0012); absent credentials leave the module's unavailable model. */
function answerModel(): SupportPorts['answerModel'] {
  const accountId = env('SUPPORT_WORKERS_AI_ACCOUNT_ID');
  const apiToken = env('SUPPORT_WORKERS_AI_API_TOKEN');
  if (!accountId || !apiToken) return undefined;
  return new WorkersAiAnswerModel({ accountId, apiToken });
}

/**
 * Cloudflare Turnstile. A verification that cannot be completed returns false, so the form shows its retry state:
 * an unreachable bot check must never read as a pass.
 */
function botCheck(): SupportPorts['botCheck'] {
  const secret = env('TURNSTILE_SECRET_KEY');
  if (!secret) return undefined;
  return {
    async verify(token, remoteIp) {
      if (!token) return false;
      try {
        const body = new URLSearchParams({ secret, response: token, ...(remoteIp ? { remoteip: remoteIp } : {}) });
        const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body });
        if (!response.ok) return false;
        return ((await response.json()) as { success?: boolean }).success === true;
      } catch {
        return false;
      }
    },
  };
}

/** 10's keyed hash of a normalised address (R-070): HMAC-SHA-256 of `email:<address>`, the construction 22 uses. */
function hasher(): SupportPorts['hasher'] {
  const pepper = env('IAM_HASH_PEPPER');
  if (!pepper || pepper.length < 32) return undefined;
  const key = crypto.subtle.importKey('raw', new TextEncoder().encode(pepper), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return {
    async hash(normalisedAddress: string): Promise<string> {
      const mac = await crypto.subtle.sign('HMAC', await key, new TextEncoder().encode(`email:${normalisedAddress}`));
      return Array.from(new Uint8Array(mac), (b) => b.toString(16).padStart(2, '0')).join('');
    },
  };
}

let runtime: SupportRuntime | undefined;

export function supportRuntime(): SupportRuntime {
  if (runtime) return runtime;
  const model = answerModel();
  const bots = botCheck();
  const hash = hasher();
  runtime = configureSupport({
    clock: systemClock,
    command: runCommand,
    query: runQuery,
    ...(model ? { answerModel: model } : {}),
    ...(bots ? { botCheck: bots } : {}),
    ...(hash ? { hasher: hash } : {}),
  });
  return runtime;
}
