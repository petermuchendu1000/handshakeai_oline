/**
 * Host → surface routing (pure, edge-safe; used by middleware.ts).
 *
 * Sources: 01 §1.2 (shells and hosts), 33 §3.4 (local hosts), 33 §4.1–§4.2 (staging hosts,
 * flat `staging-*` names, `pa_surface` cookie outside production), 00 §2 (route groups).
 *
 * Route groups do not add URL segments, and several surfaces own `/` (M-01, L-01, A-01).
 * The middleware therefore rewrites non-marketing hosts into an internal shell segment:
 *   app.  /home     → /app-shell/home      (app/(app)/app-shell/…)
 *   app.  /w/:id    → /app-shell/w/:id     (app/(workspace)/app-shell/w/…)
 *   labs. /         → /labs-shell          (app/(labs)/labs-shell/…)
 *   ops.  /         → /ops-shell           (app/(ops)/ops-shell/…)
 * Marketing paths are served as-is. A request that names an internal shell segment directly
 * is refused on every host, so a shell is reachable only through its own host.
 */

export const SURFACES = ['marketing', 'app', 'labs', 'ops'] as const;
export type Surface = (typeof SURFACES)[number];

export const ENVIRONMENTS = ['local', 'ci', 'preview', 'staging', 'production'] as const;
export type Environment = (typeof ENVIRONMENTS)[number];

/** Internal path segment per surface; `null` means served at its public path. */
export const SHELL_SEGMENT: Readonly<Record<Surface, string | null>> = {
  marketing: null,
  app: 'app-shell',
  labs: 'labs-shell',
  ops: 'ops-shell',
};

const INTERNAL_SEGMENTS: ReadonlySet<string> = new Set(
  Object.values(SHELL_SEGMENT).filter((s): s is string => s !== null),
);

export const APEX_HOST = 'pantheonsai.com';
/** Request header the middleware sets to the resolved surface (read by pages and route handlers). */
export const SURFACE_HEADER = 'x-pa-surface';
/**
 * Request header the middleware sets to the request target (`pathname` + `search`). `requireActor`
 * reads it so a re-auth bounce returns the person to the exact URL they were on, query string and
 * all, rather than the bare path constant the page passed. It is only ever trusted when it starts
 * with the caller's own path, so it can restore a query but never redirect someone elsewhere.
 */
export const PATHNAME_HEADER = 'x-pa-pathname';
export const SURFACE_COOKIE = 'pa_surface';
/**
 * Which front door a visitor chose, so the apex can send them back to it.
 *
 * The public site serves two audiences and the apex is where they part. A visitor who has already chosen
 * should not be asked again, so clicking either side of the header fork is remembered here and the apex
 * honours it. The cookie carries a word, never an identifier, and it is read by nothing but this routing:
 * it is the "remember a choice you make" case the cookie policy already names, which is why there is no
 * banner attached to it.
 *
 * Deciding at the edge rather than in the browser means the right page is served first, with no flash of the
 * wrong one, and it keeps working with JavaScript off. A crawler, which carries no cookie, always gets the
 * apex itself.
 */
export const AUDIENCE_COOKIE = 'pa_audience';
export const AUDIENCES = ['practitioners', 'labs'] as const;
export type Audience = (typeof AUDIENCES)[number];

/** The audience a path declares by being itself: the two front doors the fork points at. */
export function audienceOfPath(pathname: string): Audience | null {
  if (pathname === '/labs' || pathname.startsWith('/labs/')) return 'labs';
  if (pathname === '/practitioners' || pathname.startsWith('/practitioners/')) return 'practitioners';
  return null;
}

/** `?for=labs` or `?for=practitioners` on any page: an explicit choice that overrides the cookie. */
export function audienceOfQuery(search: URLSearchParams): Audience | null {
  const value = search.get('for');
  return value === 'labs' || value === 'practitioners' ? value : null;
}

export const SURFACE_CHOOSER_PATH = '/__surface';

/** Known hosts. Production names (01 §1.2), staging flat names (33 §4.1–§4.2), local (33 §3.4). */
const HOSTS: ReadonlyMap<string, Surface> = new Map<string, Surface>([
  ['pantheonsai.com', 'marketing'],
  ['app.pantheonsai.com', 'app'],
  ['labs.pantheonsai.com', 'labs'],
  ['ops.pantheonsai.com', 'ops'],
  ['staging.pantheonsai.com', 'marketing'],
  ['staging-app.pantheonsai.com', 'app'],
  ['staging-labs.pantheonsai.com', 'labs'],
  ['staging-ops.pantheonsai.com', 'ops'],
  ['localhost', 'marketing'],
  ['app.localhost', 'app'],
  ['labs.localhost', 'labs'],
  ['ops.localhost', 'ops'],
]);

/** Hosts that only redirect to the apex. */
const REDIRECT_TO_APEX: ReadonlySet<string> = new Set(['www.pantheonsai.com']);

export function isSurface(value: unknown): value is Surface {
  return typeof value === 'string' && (SURFACES as readonly string[]).includes(value);
}

export function isEnvironment(value: unknown): value is Environment {
  return typeof value === 'string' && (ENVIRONMENTS as readonly string[]).includes(value);
}

/** Lower-cases and strips the port and a trailing dot from a Host header value. */
export function normaliseHost(hostHeader: string | null | undefined): string {
  if (!hostHeader) return '';
  let host = hostHeader.trim().toLowerCase();
  if (host.startsWith('[')) {
    const end = host.indexOf(']');
    return end === -1 ? host : host.slice(0, end + 1);
  }
  const colon = host.indexOf(':');
  if (colon !== -1) host = host.slice(0, colon);
  if (host.endsWith('.')) host = host.slice(0, -1);
  return host;
}

export type HostDecision =
  | { kind: 'surface'; surface: Surface; via: 'host' | 'cookie' | 'default' }
  | { kind: 'redirect-apex' }
  | { kind: 'unknown-host' };

/**
 * Decides which surface serves a request.
 * - A known host always wins.
 * - Outside production, an unknown host (workers.dev, preview URLs, 127.0.0.1) uses the
 *   `pa_surface` cookie set by the chooser at `/__surface`, else marketing (33 §4.2).
 * - In production an unknown host is refused.
 */
export function resolveHost(
  hostHeader: string | null | undefined,
  environment: Environment,
  surfaceCookie: string | null | undefined,
): HostDecision {
  const host = normaliseHost(hostHeader);
  if (REDIRECT_TO_APEX.has(host)) return { kind: 'redirect-apex' };
  const known = HOSTS.get(host);
  if (known) return { kind: 'surface', surface: known, via: 'host' };
  if (environment === 'production') return { kind: 'unknown-host' };
  if (isSurface(surfaceCookie)) return { kind: 'surface', surface: surfaceCookie, via: 'cookie' };
  return { kind: 'surface', surface: 'marketing', via: 'default' };
}

/** Files in `public/` shared by every host (Workers static assets serve them before the Worker). */
export const PUBLIC_FILES: readonly string[] = ['/favicon.ico', '/favicon.svg', '/apple-touch-icon.png'];

/** Paths that are never rewritten into a shell: shared API, Next internals, public files, robots, chooser. */
export function isPassThroughPath(pathname: string): boolean {
  return (
    pathname === '/api' ||
    pathname.startsWith('/api/') ||
    pathname.startsWith('/_next/') ||
    PUBLIC_FILES.includes(pathname) ||
    pathname === '/robots.txt' ||
    pathname === SURFACE_CHOOSER_PATH
  );
}

/** True when the first path segment is an internal shell segment (direct access is refused). */
export function namesInternalShell(pathname: string): boolean {
  const first = pathname.split('/')[1] ?? '';
  return INTERNAL_SEGMENTS.has(first.toLowerCase());
}

/** Internal path for a public path on a surface. */
export function shellPath(surface: Surface, pathname: string): string {
  const segment = SHELL_SEGMENT[surface];
  if (segment === null) return pathname;
  const rest = pathname === '/' ? '' : pathname;
  return `/${segment}${rest}`;
}
