/**
 * `next` handling (10 §2.2 sign_in_attempts.next_path, C1 `iam.reauth_preserves_next`): same-origin paths only, the
 * open-redirect guard mirrored by the column check `next_path ~ '^/' and next_path !~ '^//'`. Pure.
 */
export const NEXT_PATH_MAX_LENGTH = 512;

export function safeNextPath(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (value.length === 0 || value.length > NEXT_PATH_MAX_LENGTH) return null;
  if (!value.startsWith('/') || value.startsWith('//')) return null;
  // Backslashes and control characters let some browsers treat the path as another origin.
  if (value.includes('\\') || [...value].some((c) => c.charCodeAt(0) < 0x20 || c.charCodeAt(0) === 0x7f)) return null;
  // Never bounce back into the sign-in flow itself.
  if (value === '/auth' || value.startsWith('/auth/') || value.startsWith('/api/')) return null;
  return value;
}
