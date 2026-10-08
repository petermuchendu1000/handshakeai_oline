import type { Metadata } from 'next';
import { headers } from 'next/headers';
import type { ReactNode } from 'react';
import { EnvironmentBanner } from '@/components/environment-banner';
import { t } from '@/i18n/messages';
import { getServerEnv } from '@/server/env';
import { NONCE_HEADER } from '@/server/security-headers';
import './globals.css';

export const metadata: Metadata = {
  title: { template: `%s · ${t('component.shell.productName')}`, default: t('component.shell.productName') },
};

/**
 * Root layout. Public configuration the browser needs is rendered from server environment
 * into a JSON data block (33 §4.3, build once: no NEXT_PUBLIC_* values). Reading the server
 * environment at request time makes every page dynamic, which the per-request CSP nonce
 * (30 §3.5) requires anyway.
 */
export default async function RootLayout({ children }: { children: ReactNode }) {
  // Reading request headers opts every page into dynamic rendering: the environment must never
  // be baked into prerendered HTML (DV5), and scripts carry the per-request nonce.
  const nonce = (await headers()).get(NONCE_HEADER) ?? undefined;
  const env = getServerEnv();
  const publicConfig = { environment: env.ENVIRONMENT, release: env.RELEASE_SHA };
  return (
    <html lang="en">
      <body>
        <EnvironmentBanner environment={env.ENVIRONMENT} />
        {children}
        <script
          type="application/json"
          id="public-config"
          nonce={nonce}
          // JSON data block, not executed; `<` is escaped so the content cannot close the tag.
          dangerouslySetInnerHTML={{ __html: JSON.stringify(publicConfig).replace(/</g, '\\u003c') }}
        />
      </body>
    </html>
  );
}
