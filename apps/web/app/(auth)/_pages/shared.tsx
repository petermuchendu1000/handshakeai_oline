import type { ReactNode } from 'react';
import { Banner } from '@pantheons/ui';
import { t, tDynamic } from '../_lib/messages';

export type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export function param(params: Record<string, string | string[] | undefined>, name: string): string | null {
  const value = params[name];
  return typeof value === 'string' ? value : null;
}

/** "14:32 UTC": an absolute time, never a countdown (P5, S-01 rate-limited state). */
export function clockTime(iso: string): string | null {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return null;
  return `${new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }).format(ms)} UTC`;
}

/** Inline error from `?error=` (cause and fix in one sentence, 00 §11) with the ERR- reference when there is one. */
export function ErrorNotice({ code, retryAt, refCode }: { code: string | null; retryAt: string | null; refCode: string | null }): ReactNode {
  if (code === null) return null;
  let message: string;
  if (code === 'IAM.RATE_LIMITED') {
    const time = retryAt ? clockTime(retryAt) : null;
    message = time ? t('errors.IAM.RATE_LIMITED', { time }) : t('errors.IAM.RATE_LIMITED.noTime');
  } else {
    message = tDynamic(`errors.${code}`);
  }
  return (
    <Banner tone="restricted" live="polite">
      {message}
      {refCode ? <span className="pa-auth__ref"> {t('component.authShell.reference', { ref: refCode })}</span> : null}
    </Banner>
  );
}
