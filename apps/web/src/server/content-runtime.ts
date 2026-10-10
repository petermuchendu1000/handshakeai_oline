/**
 * Module 23's ports (23 §8), configured once per isolate. `executeCommand` carries no module ports, so the
 * composition root calls `configureContentPorts()` at module load and 23 reads them through `contentPorts()`.
 *
 * Every port fails closed, and "fails closed" here means NULL, not a stub that pretends: a null port makes the
 * caller answer `CONTENT.DEPENDENCY_UNAVAILABLE` (or, for `GetLegalDocumentText`, `CONTENT.LEGAL_TEXT_UNAVAILABLE`)
 * and the page shows its honest "could not be read just now" state. None of these is a guess or a placeholder:
 *
 *   - `source` (ContentSourcePort) is null. It must return the RENDERED body of a legal version matched by
 *     `sourceSha256`, and the precomputed version-to-version diff artefact. The release carries neither: the
 *     architecture's source format is MDX (02 row 27) and the app has no MDX compiler (`apps/web/content/schema.ts`
 *     says so), so `apps/web/content/legal/*.json` carries structured sections with no `sha256` and no HTML, and
 *     nothing builds a diff at deploy time. The legal PAGES render from those JSON catalogues directly and are
 *     unaffected; only `GetLegalDocumentText` and `GetLegalDiff` degrade. Wiring this needs the MDX pipeline and the
 *     deploy-time diff step, not a line here. [reported]
 *   - `cache` (CacheRevalidator) is null. Next 16's `revalidateTag(tag, profile)` needs a configured cache profile
 *     and may only be called from a Server Action; `next.config.ts` configures no `cacheLife` profiles and no
 *     tag-based ISR, and 23's commands also run from `/api/jobs/*`. Pages expire on their own max-age meanwhile,
 *     which is what 23's `revalidate()` already documents. [reported]
 *   - `botCheck` (Turnstile) is live as soon as `TURNSTILE_SECRET_KEY` is set, and null otherwise. A missing key
 *     must never read as "passed".
 *   - `nda` (Documenso envelopes) is null: no Documenso account or API token exists (02 §3), and an `nda_request`
 *     diligence item must stay pending rather than claim an envelope that was never sent. [reported]
 *   - `hasher` is the platform keyed hash over `IAM_HASH_PEPPER` (00 §8.4, R-070), null without it, so an address
 *     is never stored as a bare SHA-256.
 *
 * Variables (all optional, declared in env.ts): TURNSTILE_SECRET_KEY, IAM_HASH_PEPPER. Secrets come from the
 * environment (ADR-0031), never the repository.
 */
import 'server-only';
import { configureContent, type BotCheck, type ContentHasher } from '@pantheons/content';

const env = (name: string): string | undefined => {
  const v = process.env[name];
  return v && v.trim().length > 0 ? v : undefined;
};

/**
 * HMAC-SHA-256 of `<kind>:<value>` under the shared pepper — the same construction 10 uses (R-070) and 22 uses for
 * bounce suppression, so one email address hashes identically everywhere and the hashes can be matched across
 * modules. Built lazily so an isolate that never hashes never imports a key.
 */
class PepperedContentHasher implements ContentHasher {
  readonly #key: Promise<CryptoKey>;

  constructor(pepper: string) {
    this.#key = crypto.subtle.importKey('raw', new TextEncoder().encode(pepper), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  }

  async hash(kind: 'email' | 'session' | 'text', value: string): Promise<string> {
    const mac = await crypto.subtle.sign('HMAC', await this.#key, new TextEncoder().encode(`${kind}:${value}`));
    return Array.from(new Uint8Array(mac), (b) => b.toString(16).padStart(2, '0')).join('');
  }
}

function hasher(): ContentHasher | null {
  const pepper = env('IAM_HASH_PEPPER');
  if (!pepper || pepper.length < 32) return null;
  return new PepperedContentHasher(pepper);
}

/**
 * Cloudflare Turnstile (23 §8). A verification that cannot be completed returns false: a public form then shows its
 * retry state rather than accepting a submission we could not check. Never true on an error.
 */
function botCheck(): BotCheck | null {
  const secret = env('TURNSTILE_SECRET_KEY');
  if (!secret) return null;
  return {
    async verify(token, ip) {
      if (!token) return false;
      try {
        const body = new URLSearchParams({ secret, response: token, ...(ip ? { remoteip: ip } : {}) });
        const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body });
        if (!response.ok) return false;
        return ((await response.json()) as { success?: boolean }).success === true;
      } catch {
        return false;
      }
    },
  };
}

let configured = false;

/** Idempotent: the composition root calls this at module load, before any 23 command or query can run. */
export function configureContentPorts(): void {
  if (configured) return;
  configured = true;
  configureContent({
    source: null,
    cache: null,
    botCheck: botCheck(),
    nda: null,
    hasher: hasher(),
  });
}
