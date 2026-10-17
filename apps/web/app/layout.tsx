import type { Metadata } from 'next';
import { headers } from 'next/headers';
import type { ReactNode } from 'react';
import { EnvironmentBanner, environmentBannerText } from '@pantheons/ui';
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
 * every surface, so shells are not given a second one, inside a labelled `complementary` landmark so no
 * page content sits outside a landmark (axe `region`). Public configuration the browser needs
 * is rendered from server environment into a JSON data block (33 §4.3, build once: no
 * NEXT_PUBLIC_* values). Reading request headers makes every page dynamic, which the
 * per-request CSP nonce (30 §3.5) requires, and keeps the environment out of prerendered HTML.
 */
export default async function RootLayout({ children }: { children: ReactNode }) {
  const nonce = (await headers()).get(NONCE_HEADER) ?? undefined;
  const env = getServerEnv();
  const publicConfig = { environment: env.ENVIRONMENT, release: env.RELEASE_SHA };
  // Production (and CI) render no strip, so no empty landmark is left behind there.
  const showsEnvironmentBanner = environmentBannerText(env.ENVIRONMENT) !== null;
  return (
    /*
      `data-theme="system"` is what turns the dark scale on: tokens.css defines the dark values
      under `[data-theme='dark']` and under `@media (prefers-color-scheme: dark) [data-theme='system']`.
      Until this attribute existed the second block could never match, so the device's own setting
      did nothing and every surface rendered light. A section or shell that needs one fixed mood
      (the lab mood) still sets `data-theme="dark"` on itself and wins by being nearer.
    */
    <html lang="en" data-theme="system" className={fontVariables}>
      <body>
        {/*
          The strip is a direct child of <body>, so without a landmark every page in a non-production
          environment reports an axe `region` violation on it, one false positive on every page, which is how a
          real violation gets missed. <aside> is the landmark that fits (tangential, site-level, not the page's
          own content) and it cannot collide with the shells' own <header>/banner landmark. It is labelled rather
          than left anonymous so the landmark list names it.
        */}
        {showsEnvironmentBanner ? (
          <aside aria-label={t('component.shell.environmentRegion')}>
            <EnvironmentBanner environment={env.ENVIRONMENT} />
          </aside>
        ) : null}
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
