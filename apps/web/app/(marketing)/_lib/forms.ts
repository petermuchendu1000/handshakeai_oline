/** Public forms that post to `/forms/<name>` (see `forms/[form]/route.ts`). */
export const FORM_NAMES = [
  'apply',
  'waitlist',
  'eligibility',
  'scope',
  'diligence',
  'security-documents',
  'privacy-request',
  'vulnerability-report',
] as const;
export type FormName = (typeof FORM_NAMES)[number];

export function isFormName(value: string): value is FormName {
  return (FORM_NAMES as readonly string[]).includes(value);
}

const SAFE_PATH = /^\/[a-z0-9\-/]{0,120}$/;

/** The not-open redirect target, or `/` when the return path is not a plain site path. */
export function notOpenLocation(returnPath: unknown): string {
  const path =
    typeof returnPath === 'string' && SAFE_PATH.test(returnPath) && !returnPath.includes('//')
      ? returnPath
      : '/';
  return `${path}?status=not-open#form`;
}
