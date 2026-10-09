import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { t } from '@/i18n/messages';
import { SURFACE_HEADER, isSurface, type Surface } from '@/server/surface';
import { MarketingNotFound } from './(marketing)/not-found';
import './(marketing)/marketing.css';
import '../src/components/placeholder.css';

/**
 * S-06 404 for unmatched URLs on every host (Next renders the root `not-found` inside the root
 * layout). The middleware has already resolved the surface into `x-pa-surface`: the marketing
 * host gets the public-site 404 with its chrome, search and exits; the app, labs and ops hosts
 * get a neutral 404 that never says whether a resource exists elsewhere (S-06 "lab 404": same
 * page for "not found" and "no access"). Their own shells' 404s replace this when those shells
 * are built.
 */
async function currentSurface(): Promise<Surface> {
  const value = (await headers()).get(SURFACE_HEADER);
  return isSurface(value) ? value : 'marketing';
}

export async function generateMetadata(): Promise<Metadata> {
  return { title: t('S-06.title') };
}

export default async function NotFound() {
  const surface = await currentSurface();
  if (surface === 'marketing') return <MarketingNotFound />;
  return (
    <main id="main" className="pa-placeholder" data-page-id="S-06">
      <p className="pa-eyebrow">{t('S-06.eyebrow')}</p>
      <h1 className="pa-h1">{t('S-06.title')}</h1>
      <p className="pa-lede">
        {t(surface === 'labs' ? 'S-06.neutral.reasonLabs' : 'S-06.neutral.reason')}
      </p>
      <p>
        <a href={surface === 'app' ? '/home' : '/'} className="pa-link pa-link--arrow">
          {t('component.nav.backHome')} <span aria-hidden="true">→</span>
        </a>
      </p>
    </main>
  );
}
