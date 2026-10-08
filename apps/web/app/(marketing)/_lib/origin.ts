/**
 * Cross-host links from the marketing site to the practitioner app (`01` §1.2, `33` §4.1–§4.2).
 * Sign-in (S-01) and the application status page live on `app.`; the marketing host must link
 * to the app host of the same environment, never to production from staging.
 */
import { headers } from 'next/headers';

const APP_HOST_FOR: Readonly<Record<string, string>> = {
  'pantheonsai.com': 'https://app.pantheonsai.com',
  'staging.pantheonsai.com': 'https://staging-app.pantheonsai.com',
};

/** Pure mapping, exported for tests. Unknown hosts (previews, 127.0.0.1) get a relative link. */
export function appOriginForHost(hostHeader: string | null | undefined): string {
  if (!hostHeader) return '';
  const host = hostHeader.trim().toLowerCase();
  const [name = '', port] = host.split(':');
  const known = APP_HOST_FOR[name];
  if (known) return known;
  if (name === 'localhost') return `http://app.localhost${port ? `:${port}` : ''}`;
  return '';
}

export async function appOrigin(): Promise<string> {
  return appOriginForHost((await headers()).get('host'));
}

/** S-01 sign in on the app host. */
export const SIGN_IN_PATH = '/auth';
