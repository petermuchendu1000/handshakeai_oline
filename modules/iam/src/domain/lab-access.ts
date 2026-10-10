/**
 * Lab access rules (10 §2.2, §3.4–§3.6, §3.10, §4.4, §4.6; L-17, L-21), pure. No clock, no I/O.
 *
 * The ones that matter:
 *   · a tenant always keeps at least one active `lab_admin` (I-10-08) — a database trigger as well as this;
 *   · a guest membership always expires, within the organisation's own cap (L-03 guest signers);
 *   · enforcing SSO cannot lock a tenant out (I-10-17): an admin must have signed in through the IdP first;
 *   · an API key always expires and never carries a scope outside the four L-17 scopes (I-10-12).
 */
import { z } from 'zod';

export const LAB_ROLE_CODES = [
  'lab_admin',
  'lab_project_manager',
  'lab_researcher',
  'lab_engineer',
  'lab_security_reviewer',
  'lab_finance',
  'lab_signer',
  'lab_guest',
  'lab_auditor',
] as const;
export type LabRoleCode = (typeof LAB_ROLE_CODES)[number];

export const INVITATION_KINDS = ['member', 'guest'] as const;
export type InvitationKind = (typeof INVITATION_KINDS)[number];

/** Roles that must always carry an expiry: a guest's access is time-boxed by definition (L-03, L-21). */
export const TIME_BOXED_ROLES: readonly string[] = ['lab_guest', 'lab_signer'];

export function guestExpiryRequired(roleCode: string, kind: InvitationKind): boolean {
  return kind === 'guest' || roleCode === 'lab_guest';
}

export type ExpiryRefusal = 'required' | 'too_long' | 'in_the_past' | null;

/** Checks a guest expiry against the organisation's cap. `null` means the expiry is acceptable. */
export function checkGuestExpiry(expiresAt: string | null, now: string, maxDays: number): ExpiryRefusal {
  if (expiresAt === null) return 'required';
  const at = Date.parse(expiresAt);
  const from = Date.parse(now);
  if (Number.isNaN(at)) return 'required';
  if (at <= from) return 'in_the_past';
  if (at - from > maxDays * 86_400_000) return 'too_long';
  return null;
}

/** `all` means every project of the tenant; `selected` must actually name projects (L-21). */
export function projectScopeInvalid(projectScope: 'all' | 'selected', projectIds: readonly string[]): boolean {
  return projectScope === 'selected' && projectIds.length === 0;
}

/**
 * Whether a member must reach `aal2` before their role's permissions apply (`35` R-080): every role that can
 * read tenant content, plus any role when the organisation turns on `mfa_required_all`. `lab_finance` is
 * nudged, not required; `lab_guest` only when the role grants `content:read`.
 */
export function roleRequiresMfa(args: { readonly roleRequiresMfa: boolean; readonly orgRequiresMfaForAll: boolean }): boolean {
  return args.roleRequiresMfa || args.orgRequiresMfaForAll;
}

// ---------------------------------------------------------------------------------------------------------
// SSO (10 §3.6, §4.4)
// ---------------------------------------------------------------------------------------------------------

export const SSO_PROTOCOLS = ['saml', 'oidc'] as const;
export type SsoProtocol = (typeof SSO_PROTOCOLS)[number];

export const domainSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9.-]+\.[a-z]{2,}$/, { message: 'domain_invalid' });

/** The public DNS TXT value a tenant publishes to prove it owns a domain (10 §2.2). */
export function verificationRecord(token: string): string {
  return `pantheons-verify=${token}`;
}

export function txtRecordsProveDomain(records: readonly string[], token: string): boolean {
  const expected = verificationRecord(token);
  // A TXT answer often arrives quoted and chunked; compare on the stripped, trimmed value.
  return records.some((r) => r.replace(/"/g, '').trim() === expected);
}

/**
 * I-10-17: enforcement is only allowed once an admin has actually signed in through this IdP recently, so a
 * broken connection cannot lock every member out. Fails closed: an unknown last sign-in is not a sign-in.
 */
export function mayEnforceSso(args: {
  readonly status: string;
  readonly lastAdminSsoSignInAt: string | null;
  readonly now: string;
  readonly withinHours: number;
}): boolean {
  if (args.status !== 'active') return false;
  if (args.lastAdminSsoSignInAt === null) return false;
  const at = Date.parse(args.lastAdminSsoSignInAt);
  if (Number.isNaN(at)) return false;
  return Date.parse(args.now) - at <= args.withinHours * 3_600_000;
}

// ---------------------------------------------------------------------------------------------------------
// API keys (10 §2.2, §3.10, §4.6; L-17)
// ---------------------------------------------------------------------------------------------------------

export const API_KEY_SCOPES = ['items:write', 'deliveries:read', 'quality:read', 'standards:read'] as const;
export type ApiKeyScope = (typeof API_KEY_SCOPES)[number];

export const apiKeyScopesSchema = z.array(z.enum(API_KEY_SCOPES)).min(1);

/** `pak_<8 lowercase base36>`: shown in tables; the secret half is shown once and never stored in clear. */
export function apiKeyPrefix(random: (bytes: number) => Uint8Array): string {
  const alphabet = '0123456789abcdefghijklmnopqrstuvwxyz';
  const bytes = random(8);
  let out = '';
  for (const b of bytes) out += alphabet[b % alphabet.length];
  return `pak_${out}`;
}

export const KEY_PREFIX_PATTERN = /^pak_[0-9a-z]{8}$/;
/** The whole key as the lab sees it once: `pak_<8>_<43 base64url>` (10 §2.2). */
export const FULL_KEY_PATTERN = /^pak_[0-9a-z]{8}_[A-Za-z0-9_-]{43}$/;

export function formatApiKey(prefix: string, secret: string): string {
  return `${prefix}_${secret}`;
}

export interface ParsedApiKey {
  readonly prefix: string;
  readonly secret: string;
}

/** Splits a presented bearer key. `null` when it is not even the right shape (401 without a database read). */
export function parseApiKey(presented: string): ParsedApiKey | null {
  const value = presented.trim().replace(/^Bearer\s+/i, '');
  if (!FULL_KEY_PATTERN.test(value)) return null;
  const at = value.lastIndexOf('_');
  return { prefix: value.slice(0, at), secret: value.slice(at + 1) };
}

export type ExpiryRule = 'ok' | 'required' | 'too_long' | 'in_the_past';

/** I-10-12: there is no "never expires" option, and the cap is a parameter, not a literal. */
export function checkApiKeyExpiry(expiresAt: string | null, now: string, maxDays: number): ExpiryRule {
  if (expiresAt === null) return 'required';
  const at = Date.parse(expiresAt);
  if (Number.isNaN(at)) return 'required';
  const from = Date.parse(now);
  if (at <= from) return 'in_the_past';
  if (at - from > maxDays * 86_400_000) return 'too_long';
  return 'ok';
}

/**
 * Whether a caller's address is allowed. An empty allowlist means "anywhere" (the field is optional, L-17);
 * an allowlist with an unparsable caller address refuses, because a missing address is not a match.
 */
export function ipAllowed(allowlist: readonly string[], callerIp: string | null): boolean {
  if (allowlist.length === 0) return true;
  if (callerIp === null) return false;
  return allowlist.some((entry) => cidrContains(entry, callerIp));
}

/** IPv4 CIDR containment; an IPv6 entry matches only on exact equality (no IPv6 maths here on purpose). */
export function cidrContains(entry: string, ip: string): boolean {
  const [network, bitsText] = entry.split('/');
  if (network === undefined) return false;
  if (!network.includes('.')) return network === ip;
  const bits = bitsText === undefined ? 32 : Number(bitsText);
  if (!Number.isInteger(bits) || bits < 0 || bits > 32) return false;
  const toInt = (value: string): number | null => {
    const parts = value.split('.');
    if (parts.length !== 4) return null;
    let n = 0;
    for (const part of parts) {
      const octet = Number(part);
      if (!Number.isInteger(octet) || octet < 0 || octet > 255) return null;
      n = n * 256 + octet;
    }
    return n;
  };
  const net = toInt(network);
  const addr = toInt(ip);
  if (net === null || addr === null) return false;
  if (bits === 0) return true;
  const mask = bits === 32 ? 0xffffffff : ~(2 ** (32 - bits) - 1) >>> 0;
  return (net & mask) >>> 0 === (addr & mask) >>> 0;
}

/** The derived state of a key (10 §3.10); the clock decides, so an expired key never needs a job to be refused. */
export function apiKeyState(args: { readonly status: string; readonly expiresAt: string; readonly now: string }): 'active' | 'revoked' | 'expired' {
  if (args.status === 'revoked') return 'revoked';
  if (Date.parse(args.expiresAt) <= Date.parse(args.now)) return 'expired';
  return 'active';
}
