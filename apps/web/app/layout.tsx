import type { Metadata } from 'next';
import { headers } from 'next/headers';
import type { ReactNode } from 'react';
import { EnvironmentBanner } from '@pantheons/ui';
import { fontVariables } from '@/fonts';
import { t } from '@/i18n/messages';
import { getServerEnv } from '@/server/env';
import { NONCE_HEADER } from '@/server/security-headers';
import '@pantheons/ui/styles.css';
import './fonts.css';

export const metadata: Metadata = {
  title: { template: `%s · ${t('component.shell.productName')}`, default: t('component.shell.productName') },
  icons: {
    icon: [
      { url: '/favicon.svg', type: 'image/svg+xml' },
      { url: '/favicon.ico', sizes: '16x16 32x32 48x48' },
    ],
    apple: '/apple-touch-icon.png',
  },
};

/**
 * Root layout. The environment banner ("Staging · synthetic data", 33 §4.1) renders here for
 * every surface, so shells are not given a second one. Public configuration the browser needs
 * is rendered from server environment into a JSON data block (33 §4.3, build once: no
 * NEXT_PUBLIC_* values). Reading request headers makes every page dynamic, which the
 * per-request CSP nonce (30 §3.5) requires, and keeps the environment out of prerendered HTML.
 */
export default async function RootLayout({ children }: { children: ReactNode }) {
  const nonce = (await headers()).get(NONCE_HEADER) ?? undefined;
  const env = getServerEnv();
  const publicConfig = { environment: env.ENVIRONMENT, release: env.RELEASE_SHA };
  return (
    <html lang="en" className={fontVariables}>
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
