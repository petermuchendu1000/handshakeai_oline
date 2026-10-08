import type { Metadata } from 'next';
import { Checkbox, Field, Input } from '@pantheons/ui';
import { definePage } from '../../../../content/schema';
import json from '../../../../content/pages/m-05-listing.json';
import { PostForm } from '../../_components/forms';
import { Hero, Section, firstParam, type SearchParams } from '../../_components/sections';
import { MarketingSite } from '../../_components/site';

/**
 * M-05 Engagement listing (public, template), `/briefs/:slug`. No brief is published yet, so
 * every slug renders the template's structure with a clearly labelled empty state and the
 * three-field start form, which posts to the not-open endpoint. Not indexed.
 */
export const pageId = 'M-05';

const page = definePage(json);
const s = page.strings;

function str(key: string): string {
  return s[key] ?? '';
}

export const metadata: Metadata = {
  title: page.meta.title,
  description: page.meta.description,
  robots: { index: false, follow: true },
};

type Params = Promise<{ slug: string }>;

export default async function Page({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const { slug } = await params;
  const safeSlug = /^[a-z0-9-]{1,80}$/.test(slug) ? slug : 'brief';
  const notOpen = firstParam((await searchParams).status) === 'not-open';
  return (
    <MarketingSite audience="practitioners" currentHref="/briefs" cta={{ href: '#form', label: str('rail.submit') }}>
      <div className="mk-page mk-listing" data-page-id={pageId}>
        <div className="mk-listing__main">
          <Hero hero={page.hero} />
          {page.sections.map((section) => (
            <Section key={section.id} section={section} />
          ))}
        </div>
        <aside className="mk-listing__rail" aria-labelledby="apply-title">
          <h2 className="mk-panel__title" id="apply-title">
            {str('rail.title')}
          </h2>
          <PostForm form="apply" returnPath={`/briefs/${safeSlug}`} submitLabel={str('rail.submit')} notOpen={notOpen}>
            <Field label={str('rail.name')} required>
              <Input name="name" autoComplete="name" required />
            </Field>
            <Field label={str('rail.email')} required>
              <Input name="email" type="email" autoComplete="email" required />
            </Field>
            <Field label={str('rail.linkedin')} hint={str('rail.linkedinHint')}>
              <Input name="linkedin" type="url" inputMode="url" />
            </Field>
            <Checkbox name="no_linkedin" label={str('rail.noLinkedin')} />
            <p className="mk-form__note">
              {str('rail.consent')}{' '}
              <a href="/agreement" className="pa-link">
                {str('rail.agreement')}
              </a>
              {' · '}
              <a href="/legal/privacy/practitioners" className="pa-link">
                {str('rail.privacy')}
              </a>
            </p>
          </PostForm>
        </aside>
      </div>
    </MarketingSite>
  );
}
