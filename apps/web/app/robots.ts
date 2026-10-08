import type { MetadataRoute } from 'next';
import { getServerEnv } from '@/server/env';

/** `robots.txt`: disallow everything outside production (33 §4.2). */
export const dynamic = 'force-dynamic';

export default function robots(): MetadataRoute.Robots {
  const { ENVIRONMENT } = getServerEnv();
  return ENVIRONMENT === 'production'
    ? { rules: { userAgent: '*', allow: '/' } }
    : { rules: { userAgent: '*', disallow: '/' } };
}
