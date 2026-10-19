import type { Metadata } from 'next';
import { PageHeader } from '@pantheons/ui';
import { photographs } from '../../../content/rates';
import { MarketingSite } from '../_components/site';
import { t } from '@/i18n/messages';

/**
 * Photograph credits, `/credits`.
 *
 * Most of the brief photographs are CC BY, which asks for the title, the author, the source and the licence
 * wherever the work appears. That was four lines of someone else's paperwork under every brief card, so the
 * credits are collected here instead and the footer links to them. The licence asks for attribution "in a
 * manner reasonable to the medium"; one page carrying all seventy-seven, linked from every page, is the
 * ordinary way to do that on the web, and it is the same information with nothing dropped.
 */
export const pageId = 'M-25';
// The footer follows the reader's side of the site (ADR-0045), which is a cookie read, so the page renders
// per request. It holds no data of its own, so that costs nothing.
export const dynamic = 'force-dynamic';

/**
 * Not indexed. The page exists for a reader who wants to know where a photograph came from, and for the
 * licences, which ask that the credit be reachable. It is not something to rank for: `follow` stays on so the
 * links out to each photographer's page still count for them, which is the point of the credit.
 */
export const metadata: Metadata = {
  title: t('component.credits.title'),
  description: t('component.credits.lede'),
  robots: { index: false, follow: true },
};

/** Openverse records an absent photographer as "Unknown", which is not a credit. */
function named(creator: string): boolean {
  return creator.trim() !== '' && !/^unknown$/i.test(creator.trim());
}

export default function Page() {
  const rows = photographs();
  return (
    <MarketingSite audience="shared">
      <div className="mk-page mk-credits">
        <PageHeader title={t('component.credits.title')} lede={t('component.credits.lede')} />
        {/* A list, not a table: a credit is a title and the two facts about it, and on a phone three columns
            of prose put the licence off the side of the screen, which is the one thing it may not be. */}
        <dl className="mk-dl mk-credits__list">
          {rows.map((row) => (
            <div key={row.key} className="mk-dl__row">
              <dt>
                <a href={row.credit.source} rel="nofollow noopener" className="pa-link">
                  {row.credit.title}
                </a>
              </dt>
              <dd>
                {named(row.credit.creator) ? row.credit.creator : t('component.credits.noName')}
                {' · '}
                <a href={row.credit.licenseUrl} rel="nofollow noopener license" className="pa-link">
                  {row.credit.license}
                </a>
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </MarketingSite>
  );
}
