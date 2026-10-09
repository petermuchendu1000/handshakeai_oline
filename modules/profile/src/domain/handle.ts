/** Handles (11 §2.2, §5.1 ClaimHandle; 35 R-014): 3–30 lower-case letters, digits and inner hyphens. */
export const HANDLE_PATTERN = /^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$/;

export type HandleCheck = 'ok' | 'invalid' | 'reserved';

export function checkHandle(raw: string, reserved: readonly string[]): { result: HandleCheck; handle: string } {
  const handle = raw.trim().toLowerCase();
  if (!HANDLE_PATTERN.test(handle)) return { result: 'invalid', handle };
  if (reserved.map((r) => r.toLowerCase()).includes(handle)) return { result: 'reserved', handle };
  return { result: 'ok', handle };
}
