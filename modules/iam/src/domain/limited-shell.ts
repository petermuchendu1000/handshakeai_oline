/**
 * The limited-access shell allowlist (10 §4.3 item 4, I-10-07, C4, D-04, D-66): under an account-scope
 * restriction these routes stay reachable. A constant in domain code, never a flag or parameter
 * (`iam.limited_shell_keeps_pay_and_standing`).
 */
export const LIMITED_SHELL_ALLOWLIST: readonly string[] = Object.freeze([
  '/pay/*',
  '/standing/*',
  '/help/*',
  '/support/*',
  '/settings/privacy',
  '/settings/security',
  '/settings/delete',
  '/notifications',
]);

export function isReachableWhenLimited(path: string): boolean {
  const clean = path.split(/[?#]/)[0] ?? '';
  return LIMITED_SHELL_ALLOWLIST.some((pattern) =>
    pattern.endsWith('/*') ? clean === pattern.slice(0, -2) || clean.startsWith(pattern.slice(0, -1)) : clean === pattern,
  );
}
